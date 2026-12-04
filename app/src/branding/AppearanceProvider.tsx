import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Image as NativeImage, Platform } from 'react-native';
import {
  useFeatureControlState,
  type FeatureControlFreshness,
} from './FeatureFlagsProvider';
import { validateAppearanceCandidate, preloadAppearanceAssets } from './api';
import { OORVA_BRANDING_CANDIDATE } from './defaults';
import { isFeatureOn } from '../lib/featureFlagModel';
import {
  createBrandIdentityState,
  resolveBrandIdentity,
  type BrandHeadController,
  syncBrandHeadMetadata,
  type ResolvedBrandIdentity,
} from './identity';
import type { BrandingV1 } from './types';

export interface AppearanceState {
  brandingEnabled: boolean;
  runtimeEnabled: boolean;
  config: BrandingV1 | null;
  refresh: () => Promise<void>;
}

const noRefresh = async () => undefined;
const DEFAULT_APPEARANCE_STATE: AppearanceState = {
  brandingEnabled: false,
  runtimeEnabled: false,
  config: null,
  refresh: noRefresh,
};

const AppearanceContext = createContext<AppearanceState>(DEFAULT_APPEARANCE_STATE);

export function resolveEffectiveBrandHeadFlags(
  features: Record<string, unknown>,
  freshness: FeatureControlFreshness,
): { brandOn: boolean; externalBrandOn: boolean } {
  if (freshness !== 'cache' && freshness !== 'live') {
    return { brandOn: false, externalBrandOn: false };
  }

  return {
    brandOn: isFeatureOn(features, 'oorva_brand'),
    externalBrandOn: isFeatureOn(features, 'oorva_external_brand'),
  };
}

function faviconHref(identity: ResolvedBrandIdentity): string | null {
  const asset = identity.compactLight ?? identity.compactDark ?? identity.logoLight ?? identity.logoDark;
  if (typeof asset === 'string') return asset;
  if (typeof asset === 'number') return NativeImage.resolveAssetSource(asset)?.uri ?? null;
  return null;
}

function BrandHeadMetadata({
  identity,
  brandOn,
  externalBrandOn,
}: {
  identity: ResolvedBrandIdentity;
  brandOn: boolean;
  externalBrandOn: boolean;
}) {
  const controller = useRef<BrandHeadController | null>(null);
  const iconHref = faviconHref(identity);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    controller.current = syncBrandHeadMetadata({
      platform: Platform.OS,
      documentRef: document,
      controller: controller.current,
      brandOn,
      externalBrandOn,
      faviconHref: iconHref,
    });
  }, [
    brandOn,
    externalBrandOn,
    iconHref,
    identity.compactDark,
    identity.compactLight,
    identity.displayName,
    identity.logoDark,
    identity.logoLight,
    identity.source,
  ]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    return () => controller.current?.restore();
  }, []);

  return null;
}

export interface PreloadedAppearance {
  key: string;
  config: BrandingV1 | null;
}

export function resolveAppearanceConfig(input: {
  brandingEnabled: boolean;
  runtimeFlag: boolean;
  candidate: BrandingV1 | null;
  candidateKey: string;
  preloaded: PreloadedAppearance | null;
}): BrandingV1 | null {
  if (!input.brandingEnabled) return null;
  if (!input.runtimeFlag || !input.candidate) return OORVA_BRANDING_CANDIDATE;
  if (input.preloaded?.key === input.candidateKey) {
    return input.preloaded.config ?? OORVA_BRANDING_CANDIDATE;
  }
  return input.preloaded?.config ?? OORVA_BRANDING_CANDIDATE;
}

export function createAppearanceProviderElement(
  value: AppearanceState,
  children: ReactNode,
): ReactElement {
  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const { features, freshness, appearanceCandidate, refresh } = useFeatureControlState();
  const brandingEnabled = features.oorva_brand === true;
  const runtimeFlag = features.branding_runtime === true;
  const runtimeEnabled = brandingEnabled && runtimeFlag;
  const headFlags = useMemo(
    () => resolveEffectiveBrandHeadFlags(features, freshness),
    [features, freshness],
  );
  const candidate = useMemo(
    () => validateAppearanceCandidate(appearanceCandidate),
    [appearanceCandidate],
  );
  const candidateKey = candidate ? JSON.stringify(candidate) : '';
  const [preloaded, setPreloaded] = useState<PreloadedAppearance | null>(null);

  useEffect(() => {
    if (!runtimeEnabled || !candidate || !candidateKey) {
      setPreloaded(null);
      return;
    }
    if (preloaded?.key === candidateKey) return;

    let active = true;
    void preloadAppearanceAssets(candidate).then((ready) => {
      if (active) setPreloaded({ key: candidateKey, config: ready ? candidate : null });
    });
    return () => {
      active = false;
    };
  }, [runtimeEnabled, candidate, candidateKey, preloaded]);

  const config = useMemo(() => {
    return resolveAppearanceConfig({
      brandingEnabled,
      runtimeFlag,
      candidate,
      candidateKey,
      preloaded,
    });
  }, [brandingEnabled, runtimeFlag, candidate, candidateKey, preloaded]);
  const brandIdentity = useMemo(
    () => resolveBrandIdentity(
      'home',
      createBrandIdentityState(brandingEnabled, runtimeEnabled, config),
    ),
    [brandingEnabled, config, runtimeEnabled],
  );

  const value = useMemo<AppearanceState>(
    () => ({ brandingEnabled, runtimeEnabled, config, refresh }),
    [brandingEnabled, runtimeEnabled, config, refresh],
  );

  return createAppearanceProviderElement(
    value,
    <>
      {children}
      <BrandHeadMetadata
        identity={brandIdentity}
        brandOn={headFlags.brandOn}
        externalBrandOn={headFlags.externalBrandOn}
      />
    </>,
  );
}

export function useAppearance(): AppearanceState {
  return useContext(AppearanceContext);
}
