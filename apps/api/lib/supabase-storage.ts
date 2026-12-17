import { createClient, SupabaseClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import {
  S3UploadFolder,
  ALLOWED_DOC_MIME_TYPES,
  MAX_UPLOAD_SIZE_BYTES,
  buildS3ObjectKey,
  createPresignedGetUrl,
  isS3Configured,
  isS3ObjectKey,
  uploadBufferToS3,
} from './s3';

export const TRIP_PHOTOS_BUCKET = 'kandy-trip-photos';

let supabaseAdminClient: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !serviceKey || url.includes('placeholder') || serviceKey.includes('placeholder')) {
    return null;
  }

  if (!supabaseAdminClient) {
    supabaseAdminClient = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  return supabaseAdminClient;
}

/**
 * Uploads a trip or inspection photo to Supabase Storage.
 * Accepts Base64 data URI, raw Base64, or file buffer.
 * Returns the permanent storage URL or path to be stored in PostgreSQL.
 * If Supabase Storage is constrained (e.g. free tier quota limit), gracefully
 * saves to local server public uploads directory so the database NEVER stores raw Base64.
 */
export async function uploadTripPhoto({
  bookingId,
  category,
  imageBase64OrUri,
  customName,
}: {
  bookingId: string;
  category: 'start' | 'complete' | 'inspection';
  imageBase64OrUri: string;
  customName?: string;
}): Promise<string> {
  if (!imageBase64OrUri || typeof imageBase64OrUri !== 'string') {
    return '';
  }

  // If it's already an HTTP / HTTPS URL, S3 object key, or storage path, return as is
  if (
    imageBase64OrUri.startsWith('http://') ||
    imageBase64OrUri.startsWith('https://') ||
    imageBase64OrUri.startsWith('/uploads/') ||
    isS3ObjectKey(imageBase64OrUri)
  ) {
    return imageBase64OrUri;
  }

  // Extract mime type and clean Base64 data
  let mimeType = 'image/jpeg';
  let base64Data = imageBase64OrUri;

  const match = imageBase64OrUri.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
  if (match) {
    mimeType = match[1].toLowerCase();
    base64Data = match[2];
  }

  if (!ALLOWED_DOC_MIME_TYPES.has(mimeType)) {
    throw new Error(`Unsupported upload MIME type: ${mimeType}`);
  }

  const extension = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
  const cleanCategory = category.replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanBookingId = bookingId.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `${customName ? customName.replace(/[^a-zA-Z0-9_-]/g, '') : 'photo'}_${Date.now()}.${extension}`;
  const storagePath = `bookings/${cleanBookingId}/${cleanCategory}/${fileName}`;

  const buffer = Buffer.from(base64Data, 'base64');
  if (buffer.byteLength > MAX_UPLOAD_SIZE_BYTES) {
    throw new Error(`Image exceeds maximum allowed size of ${MAX_UPLOAD_SIZE_BYTES} bytes`);
  }

  // 0. Primary Production Storage: Amazon S3 (temporary/ prefix with 7-day lifecycle rule)
  if (isS3Configured()) {
    const s3Folder: S3UploadFolder =
      cleanCategory === 'inspection' ? 'temporary/trip-images' : 'temporary/odometer-photos';
    const objectKey = buildS3ObjectKey({
      folder: s3Folder,
      ownerId: cleanBookingId,
      customName: customName || cleanCategory,
      mimeType,
    });
    return uploadBufferToS3({ objectKey, buffer, contentType: mimeType });
  }

  const supabase = getSupabaseAdmin();

  if (supabase) {
    try {
      // 1. Attempt upload to Supabase Storage
      const { data, error } = await supabase.storage
        .from(TRIP_PHOTOS_BUCKET)
        .upload(storagePath, buffer, {
          contentType: mimeType,
          upsert: true,
        });

      if (!error && data) {
        const { data: publicData } = supabase.storage
          .from(TRIP_PHOTOS_BUCKET)
          .getPublicUrl(storagePath);

        if (publicData?.publicUrl) {
          return publicData.publicUrl;
        }
        return storagePath;
      }

      console.warn(`[Supabase Storage Notice] Upload to '${TRIP_PHOTOS_BUCKET}' encountered notice:`, error?.message);
    } catch (storageErr: any) {
      console.warn('[Supabase Storage Warning]:', storageErr.message);
    }
  }

  // 2. High-reliability fallback: Store in web public uploads directory so PostgreSQL only receives lightweight URL path
  try {
    const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'bookings', cleanBookingId, cleanCategory);
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    const fullFilePath = path.join(uploadDir, fileName);
    fs.writeFileSync(fullFilePath, buffer);
    const localUrl = `/uploads/bookings/${cleanBookingId}/${cleanCategory}/${fileName}`;
    return localUrl;
  } catch (fsErr: any) {
    console.error('[Storage Fallback Error]:', fsErr.message);
    // If local write fails, return a safe relative reference
    return `bookings/${cleanBookingId}/${cleanCategory}/${fileName}`;
  }
}

/**
 * Uploads an array of inspection photos in parallel.
 * Returns array of storage URLs/paths.
 */
export async function uploadInspectionPhotos(
  bookingId: string,
  photos: string[]
): Promise<string[]> {
  if (!Array.isArray(photos) || photos.length === 0) {
    return [];
  }

  const uploadPromises = photos.map((photo, index) => {
    if (!photo) return Promise.resolve('');
    return uploadTripPhoto({
      bookingId,
      category: 'inspection',
      imageBase64OrUri: photo,
      customName: `inspection_${index + 1}`,
    });
  });

  const results = await Promise.all(uploadPromises);
  return results.filter(Boolean);
}

/**
 * Uploads generated bulk invoices ZIP package to Supabase Cloud Storage.
 * Returns public storage URL or null if upload fails.
 */
export async function uploadBulkInvoicesZip({
  zipBuffer,
  fileName,
}: {
  zipBuffer: Buffer | Uint8Array;
  fileName: string;
}): Promise<string | null> {
  if (isS3Configured()) {
    try {
      const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '');
      const objectKey = `invoices/exports/${Date.now()}_${safeName}`;
      await uploadBufferToS3({
        objectKey,
        buffer: Buffer.from(zipBuffer),
        contentType: 'application/zip',
      });
      return createPresignedGetUrl({ objectKey, expiresInSeconds: 3600 });
    } catch (s3Err: any) {
      console.warn('[S3 Invoices Export Notice]:', s3Err.message);
    }
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  try {
    const storagePath = `exports/${fileName}`;
    const { data, error } = await supabase.storage
      .from(TRIP_PHOTOS_BUCKET)
      .upload(storagePath, Buffer.from(zipBuffer), {
        contentType: 'application/zip',
        upsert: true,
      });

    if (!error && data) {
      const { data: publicData } = supabase.storage
        .from(TRIP_PHOTOS_BUCKET)
        .getPublicUrl(storagePath);

      return publicData?.publicUrl || null;
    }
  } catch (err: any) {
    console.warn('[Supabase Invoices Export Notice]:', err.message);
  }

  return null;
}

/**
 * Converts a Base64 data URI into a private S3 object when S3 is configured,
 * returning the S3 object key (e.g. permanent/driver-profiles/...).
 * Passes through existing HTTP URLs, S3 keys, or non-S3 dev payloads safely.
 */
export async function uploadBase64AssetIfS3({
  folder,
  ownerId,
  value,
  customName,
}: {
  folder: S3UploadFolder;
  ownerId: string;
  value?: string | null;
  customName?: string;
}): Promise<string | null | undefined> {
  if (value === undefined || value === null || typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  if (!trimmed) return value;

  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  ) {
    try {
      const parsed = new URL(trimmed);
      const cleanPath = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
      if (parsed.hostname.includes('.amazonaws.com') && isS3ObjectKey(cleanPath)) {
        return cleanPath;
      }
    } catch {}
    return trimmed;
  }

  if (
    trimmed.startsWith('/uploads/') ||
    isS3ObjectKey(trimmed)
  ) {
    return trimmed;
  }

  if (!isS3Configured()) {
    return trimmed;
  }

  const match = trimmed.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
  if (!match) {
    return trimmed;
  }

  const mimeType = match[1].toLowerCase();
  if (!ALLOWED_DOC_MIME_TYPES.has(mimeType)) {
    throw new Error(`Unsupported file MIME type: ${mimeType}`);
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength <= 0 || buffer.byteLength > MAX_UPLOAD_SIZE_BYTES) {
    throw new Error(`Uploaded file exceeds ${MAX_UPLOAD_SIZE_BYTES} byte limit`);
  }

  const objectKey = buildS3ObjectKey({ folder, ownerId, customName, mimeType });
  return uploadBufferToS3({ objectKey, buffer, contentType: mimeType });
}

const presignedUrlCache = new Map<string, { url: string; cacheUntilMs: number }>();

/**
 * Resolves a stored S3 object key (e.g. permanent/driver-profiles/...) to a fresh
 * presigned HTTPS GET URL for clients/mobile apps. Caches the signed URL in memory
 * so repeated polling returns the exact same URL and mobile Image caches stay intact.
 */
export async function resolveStoredAssetUrl(
  value?: string | null,
  expiresInSeconds = 3600
): Promise<string | null | undefined> {
  if (!value || typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed || !isS3ObjectKey(trimmed) || !isS3Configured()) {
    return value;
  }

  const cacheKey = `${trimmed}:${expiresInSeconds}`;
  const now = Date.now();
  const cached = presignedUrlCache.get(cacheKey);
  if (cached && cached.cacheUntilMs > now) {
    return cached.url;
  }

  try {
    const signedUrl = await createPresignedGetUrl({ objectKey: trimmed, expiresInSeconds });
    if (presignedUrlCache.size > 500) {
      presignedUrlCache.clear();
    }
    const hasStaticAwsCreds = Boolean(
      process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
    );
    const requestedTtlMs = Math.max(30_000, (expiresInSeconds - 300) * 1000);
    // EC2 IAM Role STS credentials rotate independently of presign expiry,
    // so keep the in-memory STS presigned URL cache short-lived (max 2 minutes).
    const ttlMs = hasStaticAwsCreds ? requestedTtlMs : Math.min(120_000, requestedTtlMs);
    presignedUrlCache.set(cacheKey, { url: signedUrl, cacheUntilMs: now + ttlMs });
    return signedUrl;
  } catch (err) {
    console.warn('Failed to presign S3 asset URL:', err);
    return value;
  }
}
