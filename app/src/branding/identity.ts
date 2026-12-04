import {
  OORVA_BRANDING_CANDIDATE,
  OORVA_SELECTED_BRAND_EXPORTS,
} from './defaults';
import type { BrandingV1 } from './types';

export type BrandContext =
  | 'login' | 'auth' | 'home' | 'account' | 'providerShare' | 'protectedInvite'
  | 'ai' | 'assistant' | 'support' | 'byo' | 'recurring' | 'rfq'
  | 'nearoReceipt' | 'receiptChrome' | 'quoteFunding' | 'paymentOverlay'
  | 'statusTimeline' | 'nearoCheckout' | 'checkoutPage' | 'gatewayDescription'
  | 'onboardingAgreement';

export type BrandAssetReference = string | number | null;

export type BrandIdentityState = {
  brandOn: boolean;
  runtimeOn: boolean;
  bundledIdentityReady: boolean;
  published: {
    schemaVersion?: number;
    displayName: string;
    tagline: string;
    logoLight: string | null;
    logoDark: string | null;
    compactLight: string | null;
    compactDark: string | null;
  } | null;
};

export type ResolvedBrandIdentity = {
  displayName: string;
  tagline: string | null;
  logoLight: BrandAssetReference;
  logoDark: BrandAssetReference;
  compactLight: BrandAssetReference;
  compactDark: BrandAssetReference;
  source: 'legacy' | 'bundled' | 'published';
};

export interface BrandHeadController {
  setTitle(title: string | null): void;
  setFavicon(faviconHref: string | null): void;
  restore(): void;
}

export const OUTBOUND_WEB_DOCUMENT_TITLE = 'Oorva — Your world, closer.';

export function createBrandIdentityState(
  brandOn: boolean,
  runtimeOn: boolean,
  config: BrandingV1 | null,
): BrandIdentityState {
  const published =
    runtimeOn &&
    config &&
    config !== OORVA_BRANDING_CANDIDATE &&
    config.assets &&
    typeof config.assets === 'object'
      ? {
          displayName: config.displayName,
          tagline: config.tagline,
          logoLight: config.assets.logoLight,
          logoDark: config.assets.logoDark,
          compactLight: config.assets.compactLight,
          compactDark: config.assets.compactDark,
        }
      : null;

  return {
    brandOn,
    runtimeOn,
    bundledIdentityReady: brandOn,
    published,
  };
}

export function createBrandHeadController(documentRef: Document): BrandHeadController {
  const originalTitle = documentRef.title;
  const originalIcon = documentRef.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  const originalIconHadHref = originalIcon?.hasAttribute('href') ?? false;
  const originalIconHref = originalIcon?.getAttribute('href') ?? null;
  let activeIcon = originalIcon;
  let createdIcon = false;
  let titleManaged = false;
  let faviconManaged = false;

  const restoreTitle = () => {
    if (!titleManaged) return;
    documentRef.title = originalTitle;
    titleManaged = false;
  };

  const restoreFavicon = () => {
    if (!faviconManaged) return;
    if (createdIcon) {
      activeIcon?.remove();
      activeIcon = originalIcon;
      createdIcon = false;
    } else if (originalIcon) {
      if (originalIconHadHref) originalIcon.setAttribute('href', originalIconHref ?? '');
      else originalIcon.removeAttribute('href');
    }
    faviconManaged = false;
  };

  return {
    setTitle(title) {
      if (title === null) {
        restoreTitle();
        return;
      }
      documentRef.title = title;
      titleManaged = true;
    },
    setFavicon(faviconHref) {
      if (!faviconHref) {
        restoreFavicon();
        return;
      }
      if (!activeIcon) {
        activeIcon = documentRef.createElement('link');
        activeIcon.setAttribute('rel', 'icon');
        documentRef.head.appendChild(activeIcon);
        createdIcon = true;
      }
      activeIcon.setAttribute('href', faviconHref);
      faviconManaged = true;
    },
    restore() {
      restoreTitle();
      restoreFavicon();
    },
  };
}

export function syncBrandHeadMetadata(input: {
  platform: string;
  documentRef: Document | undefined;
  controller: BrandHeadController | null;
  brandOn: boolean;
  externalBrandOn: boolean;
  faviconHref: string | null;
}): BrandHeadController | null {
  if (input.platform !== 'web' || !input.documentRef) return input.controller;

  const controller =
    input.controller ?? createBrandHeadController(input.documentRef);
  if (!input.brandOn) {
    controller.restore();
    return controller;
  }

  controller.setFavicon(input.faviconHref);
  controller.setTitle(
    input.externalBrandOn ? OUTBOUND_WEB_DOCUMENT_TITLE : null,
  );
  return controller;
}

const LEGACY_NAME_BY_CONTEXT: Record<BrandContext, 'QuickServe' | 'Nearo'> = {
  login: 'QuickServe',
  auth: 'QuickServe',
  home: 'QuickServe',
  account: 'QuickServe',
  providerShare: 'QuickServe',
  protectedInvite: 'QuickServe',
  ai: 'QuickServe',
  assistant: 'QuickServe',
  support: 'QuickServe',
  byo: 'QuickServe',
  recurring: 'Nearo',
  rfq: 'Nearo',
  nearoReceipt: 'Nearo',
  receiptChrome: 'Nearo',
  quoteFunding: 'Nearo',
  paymentOverlay: 'QuickServe',
  statusTimeline: 'QuickServe',
  nearoCheckout: 'Nearo',
  checkoutPage: 'Nearo',
  gatewayDescription: 'Nearo',
  onboardingAgreement: 'QuickServe',
};

function legacyIdentity(context: BrandContext): ResolvedBrandIdentity {
  return {
    displayName: LEGACY_NAME_BY_CONTEXT[context] ?? 'QuickServe',
    tagline: null,
    logoLight: null,
    logoDark: null,
    compactLight: null,
    compactDark: null,
    source: 'legacy',
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAsset(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && value.trim().length > 0);
}

function isValidPublishedIdentity(
  value: unknown,
): value is NonNullable<BrandIdentityState['published']> {
  if (!isRecord(value)) return false;
  return (
    (value.schemaVersion === undefined || value.schemaVersion === 1) &&
    typeof value.displayName === 'string' &&
    value.displayName.trim().length > 0 &&
    typeof value.tagline === 'string' &&
    isAsset(value.logoLight) &&
    isAsset(value.logoDark) &&
    isAsset(value.compactLight) &&
    isAsset(value.compactDark)
  );
}

function hasBundledAssets(): boolean {
  return (
    Object.values(OORVA_SELECTED_BRAND_EXPORTS) as Array<{ source: unknown }>
  ).every(
    ({ source }) =>
      source !== null &&
      source !== undefined &&
      (typeof source !== 'string' || source.trim().length > 0),
  );
}

function bundledIdentity(): ResolvedBrandIdentity | null {
  const assets = OORVA_SELECTED_BRAND_EXPORTS;
  if (!hasBundledAssets()) return null;

  const { displayName, tagline } = OORVA_BRANDING_CANDIDATE;
  return {
    displayName,
    tagline,
    logoLight: assets.logoLight.source,
    logoDark: assets.logoDark.source,
    compactLight: assets.compactLight.source,
    compactDark: assets.compactDark.source,
    source: 'bundled',
  };
}

export function resolveBrandIdentity(
  context: BrandContext,
  state: BrandIdentityState,
): ResolvedBrandIdentity {
  const legacy = legacyIdentity(context);
  if (state?.brandOn !== true || legacy.displayName === 'Nearo') return legacy;

  if (state.runtimeOn === true) {
    if (!isValidPublishedIdentity(state.published)) return legacy;

    const { displayName, tagline, logoLight, logoDark, compactLight, compactDark } =
      state.published;
    return {
      displayName,
      tagline,
      logoLight,
      logoDark,
      compactLight,
      compactDark,
      source: 'published',
    };
  }

  if (state.bundledIdentityReady === true) {
    const bundled = bundledIdentity();
    if (bundled) return bundled;
  }
  return legacy;
}
