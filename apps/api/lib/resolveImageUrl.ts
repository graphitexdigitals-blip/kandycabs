import { isS3ObjectKey } from './s3';
import { resolveStoredAssetUrl } from './supabase-storage';

/**
 * Resolves any image identifier (AWS S3 key, Supabase Storage path, relative local path, external URL, or legacy Base64 string)
 * into a valid browser image source URL.
 * Ensures 100% backward compatibility with legacy bookings.
 */
export async function resolveImageUrlAsync(urlOrPath: string | null | undefined): Promise<string> {
  if (!urlOrPath || typeof urlOrPath !== 'string') {
    return '';
  }
  const trimmed = urlOrPath.trim();
  if (!trimmed) return '';

  const s3Resolved = await resolveStoredAssetUrl(trimmed, 3600);
  if (s3Resolved && s3Resolved !== trimmed) {
    return s3Resolved;
  }

  return resolveImageUrl(trimmed);
}

export function resolveImageUrl(urlOrPath: string | null | undefined): string {
  if (!urlOrPath || typeof urlOrPath !== 'string') {
    return '';
  }

  const trimmed = urlOrPath.trim();
  if (!trimmed) return '';

  // 1. Legacy Base64 or absolute external HTTP(S) URL
  if (trimmed.startsWith('data:image') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }

  // 2. Relative API proxy or local upload path (served/rewritten via admin/api)
  if (trimmed.startsWith('/api/') || trimmed.startsWith('/uploads/')) {
    return trimmed;
  }

  // 3. Private S3 object key fallback -> authenticated view proxy
  const cleanPath = trimmed.replace(/^\/+/, '');
  if (isS3ObjectKey(cleanPath)) {
    return `/api/uploads/view?key=${encodeURIComponent(cleanPath)}`;
  }

  // 4. Supabase Storage path (e.g. "bookings/123/start/odometer.jpg")
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://kkerjotsahmkwbldjdhf.supabase.co';
  return `${supabaseUrl}/storage/v1/object/public/kandy-trip-photos/${cleanPath}`;
}
