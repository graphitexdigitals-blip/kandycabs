import * as FileSystem from 'expo-file-system';
import { driverApiClient } from './api';

export type DriverUploadFolder =
  | 'temporary/verification'
  | 'temporary/trip-images'
  | 'temporary/odometer-photos'
  | 'temporary/temporary-documents'
  | 'permanent/driver-profiles'
  | 'permanent/vehicle-images';

/**
 * Uploads a local image (file://, content://, or data URI) directly to S3 via /api/uploads/presign
 * using FileSystem.uploadAsync so large sensor photos do not allocate multi-MB base64 strings in JS memory.
 * Falls back to a base64 data URI only when S3 presigning is unavailable.
 */
export async function uploadLocalPhotoToS3(
  uri: string | null | undefined,
  folder: DriverUploadFolder,
  customName: string,
  bookingId?: string | null,
  options?: { allowBase64Fallback?: boolean }
): Promise<string | null> {
  if (!uri) return null;
  if (
    uri.startsWith('demo_') ||
    uri.startsWith('temporary/') ||
    uri.startsWith('permanent/') ||
    uri.startsWith('http')
  ) {
    return uri;
  }

  const contentType = 'image/jpeg';

  try {
    if (uri.startsWith('file://') || uri.startsWith('content://')) {
      const info: any = await FileSystem.getInfoAsync(uri).catch(() => null);
      let fileSizeBytes = Number(info?.size || 0);
      if (fileSizeBytes <= 0) {
        const blob = await (await fetch(uri)).blob().catch(() => null);
        fileSizeBytes = Number(blob?.size || 0);
      }

      if (fileSizeBytes > 0) {
        const presignRes: any = await driverApiClient
          .fetch('/api/uploads/presign', {
            method: 'POST',
            body: JSON.stringify({
              folder,
              contentType,
              fileSizeBytes,
              bookingId: bookingId || undefined,
              customName,
            }),
          })
          .catch(() => null);

        if (presignRes?.success && presignRes?.uploadUrl && presignRes?.objectKey) {
          const uploadRes = await FileSystem.uploadAsync(presignRes.uploadUrl, uri, {
            httpMethod: 'PUT',
            uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
            headers: { 'Content-Type': contentType },
          });
          if (uploadRes.status >= 200 && uploadRes.status < 300) {
            return presignRes.objectKey as string;
          }
        }
      }

      if (options?.allowBase64Fallback !== false) {
        const b64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        }).catch(() => null);
        if (b64) {
          return `data:image/jpeg;base64,${b64}`;
        }
      }
      return null;
    }

    // Data URI / web blob fallback
    const blob = await (await fetch(uri)).blob().catch(() => null);
    if (!blob || blob.size <= 0) {
      return options?.allowBase64Fallback !== false ? uri : null;
    }
    const blobContentType =
      blob.type && blob.type.startsWith('image/') ? blob.type : contentType;
    const presignRes: any = await driverApiClient
      .fetch('/api/uploads/presign', {
        method: 'POST',
        body: JSON.stringify({
          folder,
          contentType: blobContentType,
          fileSizeBytes: blob.size,
          bookingId: bookingId || undefined,
          customName,
        }),
      })
      .catch(() => null);

    if (presignRes?.success && presignRes?.uploadUrl && presignRes?.objectKey) {
      const putRes = await fetch(presignRes.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': blobContentType },
        body: blob,
      });
      if (putRes.ok) {
        return presignRes.objectKey as string;
      }
    }

    return options?.allowBase64Fallback !== false ? uri : null;
  } catch (err) {
    console.warn(`[uploadLocalPhotoToS3] Upload failed for ${customName}:`, err);
    if (
      options?.allowBase64Fallback !== false &&
      (uri.startsWith('file://') || uri.startsWith('content://'))
    ) {
      try {
        const b64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        if (b64) return `data:image/jpeg;base64,${b64}`;
      } catch (_) {}
    }
    return null;
  }
}
