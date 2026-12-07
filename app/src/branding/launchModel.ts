export const LAUNCH_LIVE_FLAG_DEADLINE_MS = 800;
export const LAUNCH_WATCHDOG_MS = 2500;
export const LAUNCH_DEFAULT_DURATION_MS = 1800;
export const LAUNCH_MAX_DURATION_MS = 1800;
export const LAUNCH_STATIC_FADE_MS = 120;
export const LAUNCH_HANDOFF_SLACK_MS = 200;
export const LAUNCH_TAGLINE_BASE_DELAY_MS = 60;

export type LaunchOffReason =
  | 'not-binary'
  | 'assets-missing'
  | 'switch-off'
  | 'flags-timeout'
  | 'not-cold-start'
  | 'completed'
  | 'failed';

export type LaunchPlan =
  | { kind: 'pending' }
  | { kind: 'off'; reason: LaunchOffReason }
  | { kind: 'static'; reason: 'reduce-motion' | 'zero-duration' | 'reduce-motion-unknown' }
  | { kind: 'animate'; durationMs: number };

export interface LaunchEnvironment {
  platform: string;
  isExpoGo: boolean;
  hasCandidateCapability: boolean;
  hasSplashModule: boolean;
}

export interface LaunchInputs {
  binaryEligible: boolean;
  assetsBundled: boolean;
  flags: { launchOn: boolean; brandOn: boolean } | null;
  reduceMotion: boolean | null;
  deadlineElapsed: boolean;
  durationMs: number;
}

export const LAUNCH_APP_VARIANTS: readonly string[] = ['oorva-candidate', 'production'];

export function isLaunchAppVariant(appVariant: unknown): boolean {
  return typeof appVariant === 'string' && LAUNCH_APP_VARIANTS.includes(appVariant);
}

export function isBinaryEligible(env: LaunchEnvironment): boolean {
  return (
    (env.platform === 'ios' || env.platform === 'android') &&
    !env.isExpoGo &&
    env.hasCandidateCapability &&
    env.hasSplashModule
  );
}

export function clampDurationMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return LAUNCH_DEFAULT_DURATION_MS;
  return Math.min(LAUNCH_MAX_DURATION_MS, Math.max(0, value));
}

export function resolveLaunchPlan(input: LaunchInputs): LaunchPlan {
  if (!input.binaryEligible) return { kind: 'off', reason: 'not-binary' };
  if (!input.assetsBundled) return { kind: 'off', reason: 'assets-missing' };
  if (input.flags === null) {
    return input.deadlineElapsed ? { kind: 'off', reason: 'flags-timeout' } : { kind: 'pending' };
  }
  if (!input.flags.brandOn || !input.flags.launchOn) return { kind: 'off', reason: 'switch-off' };
  if (input.reduceMotion === null) {
    return input.deadlineElapsed
      ? { kind: 'static', reason: 'reduce-motion-unknown' }
      : { kind: 'pending' };
  }
  if (input.reduceMotion) return { kind: 'static', reason: 'reduce-motion' };
  const durationMs = clampDurationMs(input.durationMs);
  if (durationMs === 0) return { kind: 'static', reason: 'zero-duration' };
  return { kind: 'animate', durationMs };
}

export const LAUNCH_PHASE = {
  symbolStart: 1 / 6,
  symbolEnd: 1 / 2,
  wordmarkStart: 1 / 2,
  wordmarkEnd: 7 / 9,
  handoffStart: 7 / 9,
} as const;

export function taglineDelayMs(durationMs: number): number {
  return (LAUNCH_TAGLINE_BASE_DELAY_MS * durationMs) / LAUNCH_DEFAULT_DURATION_MS;
}

export function wordmarkWidth(windowWidth: number): number {
  return Math.max(0, Math.min(240, windowWidth - 48));
}

export function createColdStartLatch() {
  let claimed = false;
  return {
    claim(): boolean {
      if (claimed) return false;
      claimed = true;
      return true;
    },
  };
}
