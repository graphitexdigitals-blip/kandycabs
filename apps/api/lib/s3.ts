import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export type S3UploadFolder =
  | 'temporary/trip-images'
  | 'temporary/odometer-photos'
  | 'temporary/verification'
  | 'temporary/temporary-documents'
  | 'permanent/customer-profiles'
  | 'permanent/driver-profiles'
  | 'permanent/vehicle-images'
  | 'permanent/blog'
  | 'invoices';

export const ALLOWED_S3_FOLDERS: ReadonlySet<S3UploadFolder> = new Set<S3UploadFolder>([
  'temporary/trip-images',
  'temporary/odometer-photos',
  'temporary/verification',
  'temporary/temporary-documents',
  'permanent/customer-profiles',
  'permanent/driver-profiles',
  'permanent/vehicle-images',
  'permanent/blog',
  'invoices',
]);

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
]);

export const ALLOWED_DOC_MIME_TYPES = new Set([
  ...Array.from(ALLOWED_IMAGE_MIME_TYPES),
  'application/pdf',
]);

export const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

let s3ClientInstance: S3Client | null = null;

export function isS3Configured(): boolean {
  return Boolean(
    process.env.AWS_S3_BUCKET &&
      process.env.AWS_S3_BUCKET.trim() !== '' &&
      process.env.AWS_REGION &&
      process.env.AWS_REGION.trim() !== ''
  );
}

export function getS3BucketName(): string {
  const bucket = process.env.AWS_S3_BUCKET?.trim();
  if (!bucket) {
    throw new Error('AWS_S3_BUCKET is not configured');
  }
  return bucket;
}

/**
 * Uses the default AWS SDK credential provider chain (EC2 IAM Instance Role in production).
 * Never hardcode AWS access keys in application code.
 */
export function getS3Client(): S3Client {
  if (!s3ClientInstance) {
    s3ClientInstance = new S3Client({
      region: process.env.AWS_REGION?.trim() || 'ap-south-1',
    });
  }
  return s3ClientInstance;
}

export function sanitizeSegment(value: string): string {
  return String(value || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
}

export function extensionFromMime(mimeType: string): string {
  const normalized = (mimeType || '').toLowerCase();
  if (normalized.includes('png')) return 'png';
  if (normalized.includes('webp')) return 'webp';
  if (normalized.includes('avif')) return 'avif';
  if (normalized.includes('pdf')) return 'pdf';
  return 'jpg';
}

export function validateMimeForFolder(folder: S3UploadFolder, mimeType: string): boolean {
  const normalized = (mimeType || '').toLowerCase().trim();
  if (
    folder === 'temporary/verification' ||
    folder === 'temporary/temporary-documents' ||
    folder === 'invoices'
  ) {
    return ALLOWED_DOC_MIME_TYPES.has(normalized);
  }
  return ALLOWED_IMAGE_MIME_TYPES.has(normalized);
}

export function buildS3ObjectKey({
  folder,
  ownerId,
  customName,
  mimeType,
}: {
  folder: S3UploadFolder;
  ownerId: string;
  customName?: string;
  mimeType: string;
}): string {
  const safeOwner = sanitizeSegment(ownerId) || 'shared';
  const safeName = sanitizeSegment(customName || 'file') || 'file';
  const ext = extensionFromMime(mimeType);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${folder}/${safeOwner}/${safeName}_${Date.now()}_${rand}.${ext}`;
}

export function isS3ObjectKey(value: string | null | undefined): boolean {
  if (!value || typeof value !== 'string') return false;
  return (
    value.startsWith('temporary/') ||
    value.startsWith('permanent/') ||
    value.startsWith('invoices/')
  );
}

export async function createPresignedPutUrl({
  folder,
  ownerId,
  contentType,
  fileSizeBytes,
  customName,
  expiresInSeconds = 300,
}: {
  folder: S3UploadFolder;
  ownerId: string;
  contentType: string;
  fileSizeBytes: number;
  customName?: string;
  expiresInSeconds?: number;
}): Promise<{ uploadUrl: string; objectKey: string; bucket: string; expiresIn: number }> {
  if (!ALLOWED_S3_FOLDERS.has(folder)) {
    throw new Error('Invalid S3 upload folder');
  }
  if (!validateMimeForFolder(folder, contentType)) {
    throw new Error(`Unsupported MIME type '${contentType}' for folder '${folder}'`);
  }
  if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0 || fileSizeBytes > MAX_UPLOAD_SIZE_BYTES) {
    throw new Error(`File size must be between 1 byte and ${MAX_UPLOAD_SIZE_BYTES} bytes`);
  }

  const bucket = getS3BucketName();
  const objectKey = buildS3ObjectKey({ folder, ownerId, customName, mimeType: contentType });
  const client = getS3Client();

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    ContentType: contentType,
    ContentLength: fileSizeBytes,
  });

  const uploadUrl = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
  return { uploadUrl, objectKey, bucket, expiresIn: expiresInSeconds };
}

export async function createPresignedGetUrl({
  objectKey,
  expiresInSeconds = 300,
}: {
  objectKey: string;
  expiresInSeconds?: number;
}): Promise<string> {
  if (!isS3ObjectKey(objectKey)) {
    throw new Error('Invalid S3 object key');
  }
  const bucket = getS3BucketName();
  const client = getS3Client();

  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: objectKey,
  });

  return getSignedUrl(client, command, { expiresIn: expiresInSeconds });
}

export async function uploadBufferToS3({
  objectKey,
  buffer,
  contentType,
}: {
  objectKey: string;
  buffer: Buffer | Uint8Array;
  contentType: string;
}): Promise<string> {
  if (buffer.byteLength <= 0 || buffer.byteLength > MAX_UPLOAD_SIZE_BYTES) {
    throw new Error(`Upload buffer exceeds ${MAX_UPLOAD_SIZE_BYTES} byte limit`);
  }
  const bucket = getS3BucketName();
  const client = getS3Client();

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      Body: buffer,
      ContentType: contentType,
    })
  );

  return objectKey;
}

export async function verifyS3ObjectExists(objectKey: string): Promise<{
  exists: boolean;
  contentLength?: number;
  contentType?: string;
}> {
  if (!isS3ObjectKey(objectKey)) {
    return { exists: false };
  }
  try {
    const bucket = getS3BucketName();
    const client = getS3Client();
    const head = await client.send(
      new HeadObjectCommand({
        Bucket: bucket,
        Key: objectKey,
      })
    );
    return {
      exists: true,
      contentLength: head.ContentLength,
      contentType: head.ContentType,
    };
  } catch {
    return { exists: false };
  }
}
