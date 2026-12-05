/**
 * Brand name for non-component code (message builders in `lib/`) that cannot call `useBrandIdentity`.
 * `LanguageProvider` keeps it in sync with the resolved identity; the legacy name applies until then.
 */
const LEGACY_BRAND_NAME = 'QuickServe';

let current = LEGACY_BRAND_NAME;

export function setRuntimeBrandName(name: string | null | undefined): void {
  current = name || LEGACY_BRAND_NAME;
}

export function getRuntimeBrandName(): string {
  return current;
}
