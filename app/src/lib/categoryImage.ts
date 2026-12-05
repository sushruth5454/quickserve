export const CATEGORY_IMAGE_BUCKET = 'category-images';
export const CATEGORY_IMAGE_MAX_BYTES = 204800;

const PATH_SHAPE = /^[a-z0-9][a-z0-9/_.-]*\.(webp|jpe?g)$/;

/** Public URL of a file in the `category-images` bucket, or null when the path is missing or malformed. */
export function categoryImageUrl(path: string | null | undefined, baseUrl: string = process.env.EXPO_PUBLIC_SUPABASE_URL ?? ''): string | null {
  const base = baseUrl.trim().replace(/\/+$/, '');
  if (!base || !path || path.length > 300 || !PATH_SHAPE.test(path) || path.includes('..')) return null;
  return `${base}/storage/v1/object/public/${CATEGORY_IMAGE_BUCKET}/${path}`;
}

export type CategoryImageCheck = { ok: true; ext: 'webp' | 'jpg'; contentType: 'image/webp' | 'image/jpeg' } | { ok: false; error: string };

/** Mirrors the bucket rules (migration 0155): WebP or JPEG, at most 200 KB. */
export function validateCategoryImage(file: { mimeType?: string | null; size?: number | null }): CategoryImageCheck {
  const mime = (file.mimeType ?? '').toLowerCase();
  if (mime !== 'image/webp' && mime !== 'image/jpeg' && mime !== 'image/jpg') return { ok: false, error: 'Use a WebP or JPEG image.' };
  if (!file.size || file.size <= 0) return { ok: false, error: 'Could not read the image size.' };
  if (file.size > CATEGORY_IMAGE_MAX_BYTES) return { ok: false, error: 'Image is larger than 200 KB. Compress it and try again.' };
  return mime === 'image/webp'
    ? { ok: true, ext: 'webp', contentType: 'image/webp' }
    : { ok: true, ext: 'jpg', contentType: 'image/jpeg' };
}
