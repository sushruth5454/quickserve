import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { setClientErrorReportingFromFeatures } from '../lib/clientErrors/reporter';
import { getAppFeatures, type AdminFeatures } from '../lib/adminApi';
import { isFeatureOn } from '../lib/featureFlagModel';
import { setPerfClientEfficiencyFromFeatures } from '../lib/perfClientEfficiency';

export type AppFeatures = AdminFeatures;
export type FeatureControlFreshness = 'cache' | 'live' | 'fallback' | 'error';

export interface FeatureControlDataState {
  features: AppFeatures;
  freshness: FeatureControlFreshness;
  appearanceCandidate: unknown;
}

export type GuestRouteDisposition = 'wait' | 'guest' | 'redirect' | 'continue';

export const DEFAULT_FEATURES: AppFeatures = {
  ai_assistant: true,
  urgent_requests: true,
  fixed_asap: true,
  // Oorva is the final brand and default-on (migration 0173). Mirrors the server default for offline/first-run use.
  // guest_browse, branding_runtime and branding_editor deliberately stay absent (fail-closed).
  oorva_brand: true,
  oorva_launch_animation: true,
  oorva_external_brand: true,
  oorva_home_ux: true,
  oorva_auth_ux: true,
  oorva_catalogue_ux: true,
  oorva_booking_ux: true,
  oorva_recurring_ux: true,
  oorva_shops_ux: true,
  oorva_rfq_ux: true,
  oorva_sports_ux: true,
  oorva_creators_ux: true,
  oorva_account_ux: true,
  oorva_comms_ux: true,
  oorva_provider_ux: true,
  oorva_onboarding_ux: true,
  oorva_merchant_shop_ux: true,
  oorva_business_staff_ux: true,
  oorva_venue_ops_ux: true,
  oorva_admin_ops_ux: true,
  oorva_admin_config_ux: true,
  oorva_admin_money_ux: true,
  oorva_ai_ux: true,
  category_images: true,
  home_v2: true,
  unified_search: true,
  creators_landing: true,
  booking_steps: true,
  book_again: true,
  perf_client_efficiency: true,
  payout_status_clarity: true,
  client_error_reporting: true,
  archetypes: {
    inspect_quote: true,
    fixed: true,
    time_based: true,
    proposal: true,
  },
};

interface FeatureControlSnapshot {
  features: AppFeatures;
  freshness: FeatureControlFreshness;
  appearanceCandidate: unknown;
  refresh: () => Promise<void>;
  hydrationReady: boolean;
}

export interface ParsedFeatureResponse {
  features: AppFeatures;
  appearanceCandidate?: unknown;
  hasAppearanceCandidate: boolean;
}

const CACHE_VERSION = 1;
const CACHE_HYDRATION_DEADLINE_MS = 250;
const FOREGROUND_REFRESH_MS = 60_000;
const PROJECT_NAMESPACE = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'demo')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '') || 'demo';
const FLAGS_CACHE_KEY = `quickserve:${PROJECT_NAMESPACE}:feature-flags:v${CACHE_VERSION}`;
const APPEARANCE_CACHE_KEY = `quickserve:${PROJECT_NAMESPACE}:appearance:v${CACHE_VERSION}`;

const FeatureControlContext = createContext<FeatureControlSnapshot | null>(null);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBooleanRecord(value: unknown): value is Record<string, boolean> {
  return isRecord(value) && Object.values(value).every((item) => typeof item === 'boolean');
}

function isAppFeatures(value: unknown): value is AppFeatures {
  if (!isRecord(value) || !isBooleanRecord(value.archetypes)) return false;
  return Object.entries(value).every(([key, item]) =>
    key === 'archetypes' ? isBooleanRecord(item) : typeof item === 'boolean' || isBooleanRecord(item),
  );
}

export function parseFeatureResponse(value: unknown): ParsedFeatureResponse | null {
  if (!isRecord(value)) return null;

  const hasAppearanceCandidate = Object.prototype.hasOwnProperty.call(value, 'appearanceCandidate');
  const appearanceCandidate = hasAppearanceCandidate ? value.appearanceCandidate : undefined;
  const featureValue = Object.prototype.hasOwnProperty.call(value, 'features')
    ? value.features
    : hasAppearanceCandidate
      ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'appearanceCandidate'))
      : value;

  if (!isAppFeatures(featureValue)) return null;
  return { features: featureValue, appearanceCandidate, hasAppearanceCandidate };
}

export function parseFlagsCache(value: string | null): AppFeatures | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!isRecord(parsed) || parsed.version !== CACHE_VERSION || !isAppFeatures(parsed.features)) return null;
    return parsed.features;
  } catch {
    return null;
  }
}

export function parseAppearanceCache(value: string | null): { found: boolean; candidate?: unknown } {
  if (!value) return { found: false };
  try {
    const parsed: unknown = JSON.parse(value);
    if (!isRecord(parsed) || parsed.version !== CACHE_VERSION) return { found: false };
    return { found: true, candidate: parsed.candidate };
  } catch {
    return { found: false };
  }
}

export function acceptsFeatureControlSequence(sequence: number, latestSettledSequence: number): boolean {
  return sequence >= latestSettledSequence;
}

export function featureControlAfterRefreshError(
  current: FeatureControlDataState,
  hasValidFeatures: boolean,
): FeatureControlDataState {
  return { ...current, freshness: hasValidFeatures ? 'error' : 'fallback' };
}

export function hasFeatureControlDecision(input: {
  hasValidSnapshot: boolean;
  cacheReadSettled: boolean;
  latestLiveFetchFailed: boolean;
}): boolean {
  return input.hasValidSnapshot || (input.cacheReadSettled && input.latestLiveFetchFailed);
}

export function getGuestRouteDisposition(input: {
  controlsReady: boolean;
  restoreStatus: 'pending' | 'error' | 'known-null' | 'session';
  inAuthGroup: boolean;
  onPublicPage: boolean;
  potentialGuestEntryRoute: boolean;
  canEnterAsGuest: boolean;
}): GuestRouteDisposition {
  if (input.restoreStatus !== 'known-null' || input.inAuthGroup || input.onPublicPage) return 'continue';
  if (input.potentialGuestEntryRoute && !input.controlsReady) return 'wait';
  return input.canEnterAsGuest ? 'guest' : 'redirect';
}

export function featureFlagsView(features: AppFeatures) {
  return { ...features, isOn: (key: string) => isFeatureOn(features, key) };
}

function persistCache(key: string, value: unknown): void {
  try {
    void AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => undefined);
  } catch {
    // Cache serialization is best-effort and must not affect accepted flags.
  }
}

export function FeatureFlagsProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Omit<FeatureControlSnapshot, 'refresh' | 'hydrationReady'>>({
    features: DEFAULT_FEATURES,
    freshness: 'fallback',
    appearanceCandidate: undefined,
  });
  const [hydrationReady, setHydrationReady] = useState(false);
  const requestSequence = useRef(0);
  const latestSettledSequence = useRef(0);
  const latestSuccessfulSequence = useRef(0);
  const latestAppearanceSequence = useRef(0);
  const latestErrorSequence = useRef(0);
  const hasValidFeatures = useRef(false);
  const cacheReadSettled = useRef(false);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    const sequence = ++requestSequence.current;
    try {
      const response = parseFeatureResponse(await getAppFeatures());
      if (!mounted.current) return;
      if (!response) throw new Error('Invalid app feature response');
      if (!acceptsFeatureControlSequence(sequence, latestSettledSequence.current)) return;

      latestSettledSequence.current = sequence;
      latestSuccessfulSequence.current = sequence;
      hasValidFeatures.current = true;
      setHydrationReady(
        hasFeatureControlDecision({
          hasValidSnapshot: true,
          cacheReadSettled: cacheReadSettled.current,
          latestLiveFetchFailed: false,
        }),
      );
      setSnapshot((current) => ({
        features: response.features,
        freshness: 'live',
        appearanceCandidate: response.hasAppearanceCandidate
          ? response.appearanceCandidate
          : current.appearanceCandidate,
      }));
      persistCache(FLAGS_CACHE_KEY, { version: CACHE_VERSION, features: response.features });
      if (response.hasAppearanceCandidate) {
        latestAppearanceSequence.current = sequence;
        persistCache(APPEARANCE_CACHE_KEY, {
          version: CACHE_VERSION,
          candidate: response.appearanceCandidate,
        });
      }
    } catch {
      if (!mounted.current) return;
      if (!acceptsFeatureControlSequence(sequence, latestSettledSequence.current)) return;
      latestSettledSequence.current = sequence;
      latestErrorSequence.current = sequence;
      setSnapshot((current) => featureControlAfterRefreshError(current, hasValidFeatures.current));
      setHydrationReady(
        hasFeatureControlDecision({
          hasValidSnapshot: hasValidFeatures.current,
          cacheReadSettled: cacheReadSettled.current,
          latestLiveFetchFailed: sequence === requestSequence.current,
        }),
      );
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    let activeTimer: ReturnType<typeof setInterval> | null = null;
    let refreshStarted = false;
    let cacheDeadline: ReturnType<typeof setTimeout>;

    const startRefreshOnce = () => {
      if (!mounted.current) return;
      if (!refreshStarted) {
        refreshStarted = true;
        void refresh();
      }
    };

    const finishLocalHydration = () => {
      if (!mounted.current) return;
      cacheReadSettled.current = true;
      setHydrationReady(
        hasFeatureControlDecision({
          hasValidSnapshot: hasValidFeatures.current,
          cacheReadSettled: cacheReadSettled.current,
          latestLiveFetchFailed:
            requestSequence.current > 0 &&
            latestSettledSequence.current === requestSequence.current &&
            latestErrorSequence.current === requestSequence.current,
        }),
      );
      startRefreshOnce();
    };

    const handleCacheDeadline = () => {
      if (!mounted.current) return;
      setHydrationReady(
        hasFeatureControlDecision({
          hasValidSnapshot: hasValidFeatures.current,
          cacheReadSettled: cacheReadSettled.current,
          latestLiveFetchFailed:
            requestSequence.current > 0 &&
            latestSettledSequence.current === requestSequence.current &&
            latestErrorSequence.current === requestSequence.current,
        }),
      );
      startRefreshOnce();
    };

    const hydrateCache = async () => {
      const [flagsValue, appearanceValue] = await Promise.all([
        AsyncStorage.getItem(FLAGS_CACHE_KEY).catch(() => null),
        AsyncStorage.getItem(APPEARANCE_CACHE_KEY).catch(() => null),
      ]);
      if (!mounted.current) return;

      const cachedFeatures = parseFlagsCache(flagsValue);
      const cachedAppearance = parseAppearanceCache(appearanceValue);
      if (cachedFeatures && latestSuccessfulSequence.current === 0) {
        hasValidFeatures.current = true;
        setSnapshot((current) => ({
          features: cachedFeatures,
          freshness: latestErrorSequence.current > 0 ? 'error' : 'cache',
          appearanceCandidate:
            cachedAppearance.found && latestAppearanceSequence.current === 0
              ? cachedAppearance.candidate
              : current.appearanceCandidate,
        }));
      } else if (cachedAppearance.found && latestAppearanceSequence.current === 0) {
        setSnapshot((current) => ({
          ...current,
          appearanceCandidate: cachedAppearance.candidate,
        }));
      }

      clearTimeout(cacheDeadline);
      finishLocalHydration();
    };

    cacheDeadline = setTimeout(handleCacheDeadline, CACHE_HYDRATION_DEADLINE_MS);
    void hydrateCache().catch(() => {
      if (!mounted.current) return;
      clearTimeout(cacheDeadline);
      finishLocalHydration();
    });

    const startForegroundTimer = () => {
      if (activeTimer) return;
      activeTimer = setInterval(() => void refresh(), FOREGROUND_REFRESH_MS);
    };
    const stopForegroundTimer = () => {
      if (!activeTimer) return;
      clearInterval(activeTimer);
      activeTimer = null;
    };

    if (AppState.currentState === 'active') startForegroundTimer();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refresh();
        startForegroundTimer();
      } else {
        stopForegroundTimer();
      }
    });

    return () => {
      mounted.current = false;
      clearTimeout(cacheDeadline);
      stopForegroundTimer();
      subscription.remove();
    };
  }, [refresh]);

  useEffect(() => {
    setPerfClientEfficiencyFromFeatures(snapshot.features);
    setClientErrorReportingFromFeatures(snapshot.features);
  }, [snapshot.features]);

  const contextValue = useMemo<FeatureControlSnapshot>(
    () => ({ ...snapshot, refresh, hydrationReady }),
    [snapshot, refresh, hydrationReady],
  );

  return <FeatureControlContext.Provider value={contextValue}>{children}</FeatureControlContext.Provider>;
}

function useFeatureControlContext(): FeatureControlSnapshot {
  const context = useContext(FeatureControlContext);
  if (!context) throw new Error('Feature control hooks must be used inside FeatureFlagsProvider');
  return context;
}

export function useFeatureControlState(): {
  features: AppFeatures;
  freshness: 'cache' | 'live' | 'fallback' | 'error';
  appearanceCandidate: unknown;
  refresh: () => Promise<void>;
} {
  const { features, freshness, appearanceCandidate, refresh } = useFeatureControlContext();
  return { features, freshness, appearanceCandidate, refresh };
}

export function useFeatureControlHydrationReady(): boolean {
  return useFeatureControlContext().hydrationReady;
}

export function useAppFeatureFlags() {
  const { features } = useFeatureControlState();
  return useMemo(() => featureFlagsView(features), [features]);
}

export function useFeature(key: string): boolean {
  return useAppFeatureFlags().isOn(key);
}
