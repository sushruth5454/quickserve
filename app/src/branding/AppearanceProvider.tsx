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
import { useFeatureControlState } from './FeatureFlagsProvider';
import { validateAppearanceCandidate, preloadAppearanceAssets } from './api';
import { OORVA_BRANDING_CANDIDATE } from './defaults';
import {
  createBrandHeadController,
  createBrandIdentityState,
  resolveBrandIdentity,
  type BrandHeadController,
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

function faviconHref(identity: ResolvedBrandIdentity): string | null {
  const asset = identity.compactLight ?? identity.compactDark ?? identity.logoLight ?? identity.logoDark;
  if (typeof asset === 'string') return asset;
  if (typeof asset === 'number') return NativeImage.resolveAssetSource(asset)?.uri ?? null;
  return null;
}

function BrandHeadMetadata({ identity }: { identity: ResolvedBrandIdentity }) {
  const controller = useRef<BrandHeadController | null>(null);
  const iconHref = faviconHref(identity);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    controller.current ??= createBrandHeadController(document);
    if (identity.source === 'legacy') controller.current.restore();
    else controller.current.show(identity, iconHref);
    return () => controller.current?.restore();
  }, [
    iconHref,
    identity.compactDark,
    identity.compactLight,
    identity.displayName,
    identity.logoDark,
    identity.logoLight,
    identity.source,
  ]);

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
  const { features, appearanceCandidate, refresh } = useFeatureControlState();
  const brandingEnabled = features.oorva_brand === true;
  const runtimeFlag = features.branding_runtime === true;
  const runtimeEnabled = brandingEnabled && runtimeFlag;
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
      <BrandHeadMetadata identity={brandIdentity} />
    </>,
  );
}

export function useAppearance(): AppearanceState {
  return useContext(AppearanceContext);
}
