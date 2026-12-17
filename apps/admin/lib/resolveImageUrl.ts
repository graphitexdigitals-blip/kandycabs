/**
 * Resolves any image identifier (Supabase Storage path, relative local path, external URL, or legacy Base64 string)
 * into a valid browser image source URL.
 * Ensures 100% backward compatibility with legacy bookings.
 */
import type { SyntheticEvent } from 'react';

const S3_KEY_PREFIXES = ['temporary/', 'permanent/', 'invoices/'];

export function isS3ObjectKeyClient(value: string | null | undefined): boolean {
  if (!value || typeof value !== 'string') return false;
  const clean = value.trim().replace(/^\/+/, '');
  return S3_KEY_PREFIXES.some((prefix) => clean.startsWith(prefix));
}

/**
 * Extracts a private S3 object key from raw keys, S3 presigned/direct URLs,
 * broken Supabase fallback URLs wrapping an S3 key, or /api/uploads/view URLs.
 */
export function extractS3ObjectKey(urlOrPath: string | null | undefined): string | null {
  if (!urlOrPath || typeof urlOrPath !== 'string') return null;
  const trimmed = urlOrPath.trim();
  if (!trimmed || trimmed.startsWith('data:image')) return null;

  const clean = trimmed.replace(/^\/+/, '');
  if (isS3ObjectKeyClient(clean)) {
    return clean;
  }

  try {
    const parsed = trimmed.startsWith('http')
      ? new URL(trimmed)
      : new URL(trimmed, 'https://admin.kandycabs.in');

    if (parsed.pathname === '/api/uploads/view') {
      const keyParam = parsed.searchParams.get('key');
      if (keyParam) {
        const cleanKey = keyParam.trim().replace(/^\/+/, '');
        if (isS3ObjectKeyClient(cleanKey)) return cleanKey;
      }
    }

    const pathname = parsed.pathname.replace(/^\/+/, '');
    if (parsed.hostname.includes('.amazonaws.com')) {
      if (isS3ObjectKeyClient(pathname)) {
        return pathname;
      }
      // Handle path-style S3 URLs: /<bucket>/<key>
      const slashIdx = pathname.indexOf('/');
      if (slashIdx > 0) {
        const withoutBucket = pathname.slice(slashIdx + 1);
        if (isS3ObjectKeyClient(withoutBucket)) {
          return withoutBucket;
        }
      }
    }

    const supabaseMarker = 'storage/v1/object/public/kandy-trip-photos/';
    const markerIdx = pathname.indexOf(supabaseMarker);
    if (markerIdx !== -1) {
      const remainder = pathname.slice(markerIdx + supabaseMarker.length).replace(/^\/+/, '');
      if (isS3ObjectKeyClient(remainder)) {
        return remainder;
      }
    }
  } catch {
    // Ignore malformed URLs
  }

  return null;
}

export function getS3ProxyViewUrl(objectKey: string): string {
  return `/api/uploads/view?key=${encodeURIComponent(objectKey.replace(/^\/+/, ''))}`;
}

export function resolveImageUrl(urlOrPath: string | null | undefined): string {
  if (!urlOrPath || typeof urlOrPath !== 'string') {
    return '';
  }

  const trimmed = urlOrPath.trim();
  if (!trimmed) return '';

  // 1. Legacy Base64
  if (trimmed.startsWith('data:image')) {
    return trimmed;
  }

  // 2. Relative proxy or local upload paths (proxied by admin next.config.mjs to API_URL)
  if (trimmed.startsWith('/api/') || trimmed.startsWith('/uploads/')) {
    return trimmed;
  }

  // 3. Raw S3 key OR broken Supabase wrapper around an S3 key -> same-origin view proxy
  const cleanPath = trimmed.replace(/^\/+/, '');
  if (isS3ObjectKeyClient(cleanPath)) {
    return getS3ProxyViewUrl(cleanPath);
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    if (trimmed.includes('/storage/v1/object/public/kandy-trip-photos/')) {
      const extracted = extractS3ObjectKey(trimmed);
      if (extracted) {
        return getS3ProxyViewUrl(extracted);
      }
    }
    return trimmed;
  }

  // 4. Legacy Supabase Storage path (e.g. "bookings/123/start/odometer.jpg")
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://kkerjotsahmkwbldjdhf.supabase.co';
  return `${supabaseUrl}/storage/v1/object/public/kandy-trip-photos/${cleanPath}`;
}

/**
 * Fallback onError handler for Admin <img> elements: if a direct S3 presigned URL
 * fails (e.g. expired EC2 STS token, S3 CORS, or blocked host), retry once through
 * the authenticated same-origin /api/uploads/view proxy before using any final fallback.
 */
export function handleAdminImageError(
  event: SyntheticEvent<HTMLImageElement>,
  rawUrlOrPath?: string | null,
  fallbackSrc?: string
): void {
  const img = event.currentTarget;
  const s3Key =
    extractS3ObjectKey(rawUrlOrPath) || extractS3ObjectKey(img.currentSrc || img.src);

  if (s3Key && img.dataset.s3FallbackTried !== '1') {
    img.dataset.s3FallbackTried = '1';
    img.src = getS3ProxyViewUrl(s3Key);
    return;
  }

  if (fallbackSrc && img.dataset.fallbackSrcTried !== '1') {
    img.dataset.fallbackSrcTried = '1';
    img.src = fallbackSrc;
  }
}
