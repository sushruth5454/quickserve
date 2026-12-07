import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { createColdStartLatch, isBinaryEligible, isLaunchAppVariant, LAUNCH_WATCHDOG_MS } from './launchModel';

type SplashModule = {
  preventAutoHideAsync?: () => Promise<unknown>;
  hideAsync?: () => Promise<unknown>;
};

function getSplashModule(): SplashModule | null {
  const expoGlobal = (globalThis as { expo?: { modules?: Record<string, unknown> } }).expo;
  const module = expoGlobal?.modules?.ExpoSplashScreen as SplashModule | undefined;
  return module ?? null;
}

const splashModule = getSplashModule();

export const launchBinaryEligible = isBinaryEligible({
  platform: Platform.OS,
  isExpoGo: Constants.executionEnvironment === ExecutionEnvironment.StoreClient,
  hasCandidateCapability: isLaunchAppVariant(Constants.expoConfig?.extra?.appVariant),
  hasSplashModule: splashModule !== null,
});

let splashHeld = false;
let watchdog: ReturnType<typeof setTimeout> | null = null;

function callSplash(method: keyof SplashModule) {
  try {
    const result = splashModule?.[method]?.();
    if (result && typeof (result as Promise<unknown>).catch === 'function') {
      (result as Promise<unknown>).catch(() => undefined);
    }
  } catch {
    // The native splash is best-effort; the app must still start.
  }
}

export function releaseNativeSplash(reason: string): void {
  if (!splashHeld) return;
  splashHeld = false;
  if (watchdog !== null) {
    clearTimeout(watchdog);
    watchdog = null;
  }
  if (__DEV__) console.log(`[launch] native splash released: ${reason}`);
  callSplash('hideAsync');
}

if (launchBinaryEligible) {
  callSplash('preventAutoHideAsync');
  splashHeld = true;
  watchdog = setTimeout(() => releaseNativeSplash('watchdog'), LAUNCH_WATCHDOG_MS);
}

export const coldStartLatch = createColdStartLatch();
