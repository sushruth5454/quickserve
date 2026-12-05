import { categoryActionCaption } from '../categoryCaption';
import { categoryImageUrl, validateCategoryImage } from '../categoryImage';

const BASE = 'https://abc.supabase.co';

describe('categoryImageUrl', () => {
  it('builds the public bucket URL and trims a trailing slash', () => {
    expect(categoryImageUrl('categories/ac-repair.webp', BASE)).toBe(`${BASE}/storage/v1/object/public/category-images/categories/ac-repair.webp`);
    expect(categoryImageUrl('sports/tennis.jpg', `${BASE}/`)).toBe(`${BASE}/storage/v1/object/public/category-images/sports/tennis.jpg`);
  });

  it('returns null for missing config, empty or malformed paths', () => {
    expect(categoryImageUrl(null, BASE)).toBeNull();
    expect(categoryImageUrl(undefined, BASE)).toBeNull();
    expect(categoryImageUrl('', BASE)).toBeNull();
    expect(categoryImageUrl('categories/a.webp', '')).toBeNull();
    expect(categoryImageUrl('../secret.webp', BASE)).toBeNull();
    expect(categoryImageUrl('categories/a..b.webp', BASE)).toBeNull();
    expect(categoryImageUrl('categories/a.png', BASE)).toBeNull();
    expect(categoryImageUrl('Categories/A.webp', BASE)).toBeNull();
  });
});

describe('validateCategoryImage', () => {
  it('accepts WebP and JPEG up to 200 KB', () => {
    expect(validateCategoryImage({ mimeType: 'image/webp', size: 204800 })).toEqual({ ok: true, ext: 'webp', contentType: 'image/webp' });
    expect(validateCategoryImage({ mimeType: 'image/jpeg', size: 1000 })).toEqual({ ok: true, ext: 'jpg', contentType: 'image/jpeg' });
  });

  it('rejects other types, oversize and unknown sizes with a message', () => {
    expect(validateCategoryImage({ mimeType: 'image/png', size: 1000 })).toEqual({ ok: false, error: 'Use a WebP or JPEG image.' });
    expect(validateCategoryImage({ mimeType: 'image/webp', size: 204801 })).toMatchObject({ ok: false });
    expect(validateCategoryImage({ mimeType: 'image/webp', size: 0 })).toMatchObject({ ok: false });
    expect(validateCategoryImage({ mimeType: null, size: 10 })).toMatchObject({ ok: false });
  });
});

describe('categoryActionCaption', () => {
  it('maps each archetype to its booking action', () => {
    expect(categoryActionCaption({ archetype: 'proposal' })).toBe('Compare quotes');
    expect(categoryActionCaption({ archetype: 'time_based' })).toBe('Book a session');
    expect(categoryActionCaption({ archetype: 'fixed' })).toBe('View packages');
    expect(categoryActionCaption({ archetype: 'inspect_quote' })).toBe('Request a quote');
    expect(categoryActionCaption({})).toBe('Request a quote');
  });
});
