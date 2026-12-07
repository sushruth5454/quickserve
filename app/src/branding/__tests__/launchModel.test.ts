import {
  LAUNCH_DEFAULT_DURATION_MS,
  LAUNCH_PHASE,
  clampDurationMs,
  createColdStartLatch,
  isBinaryEligible,
  isLaunchAppVariant,
  resolveLaunchPlan,
  taglineDelayMs,
  wordmarkWidth,
  type LaunchInputs,
} from '../launchModel';

const nativeCandidate = {
  platform: 'android',
  isExpoGo: false,
  hasCandidateCapability: true,
  hasSplashModule: true,
};

const base: LaunchInputs = {
  binaryEligible: true,
  assetsBundled: true,
  flags: { launchOn: true, brandOn: true },
  reduceMotion: false,
  deadlineElapsed: false,
  durationMs: LAUNCH_DEFAULT_DURATION_MS,
};

describe('binary eligibility', () => {
  it('is false on web and in Expo Go, so the animation never plays there', () => {
    expect(isBinaryEligible({ ...nativeCandidate, platform: 'web' })).toBe(false);
    expect(isBinaryEligible({ ...nativeCandidate, isExpoGo: true })).toBe(false);
  });

  it('requires the candidate capability and splash module on native', () => {
    expect(isBinaryEligible(nativeCandidate)).toBe(true);
    expect(isBinaryEligible({ ...nativeCandidate, hasCandidateCapability: false })).toBe(false);
    expect(isBinaryEligible({ ...nativeCandidate, hasSplashModule: false })).toBe(false);
  });
});

describe('launch app variants', () => {
  it('allows the candidate and the Play production variant only', () => {
    expect(isLaunchAppVariant('oorva-candidate')).toBe(true);
    expect(isLaunchAppVariant('production')).toBe(true);
    expect(isLaunchAppVariant('development')).toBe(false);
    expect(isLaunchAppVariant('preview')).toBe(false);
    expect(isLaunchAppVariant(undefined)).toBe(false);
  });
});

describe('launch plan', () => {
  it('never plays when the binary is not eligible, even with both switches ON', () => {
    expect(resolveLaunchPlan({ ...base, binaryEligible: false })).toEqual({
      kind: 'off',
      reason: 'not-binary',
    });
  });

  it('keeps legacy behaviour when either switch is OFF', () => {
    expect(
      resolveLaunchPlan({ ...base, flags: { launchOn: false, brandOn: true } }),
    ).toEqual({ kind: 'off', reason: 'switch-off' });
    expect(
      resolveLaunchPlan({ ...base, flags: { launchOn: true, brandOn: false } }),
    ).toEqual({ kind: 'off', reason: 'switch-off' });
  });

  it('plays the animation on the default-ON path', () => {
    expect(resolveLaunchPlan(base)).toEqual({ kind: 'animate', durationMs: 1800 });
  });

  it('turns off when assets are missing', () => {
    expect(resolveLaunchPlan({ ...base, assetsBundled: false })).toEqual({
      kind: 'off',
      reason: 'assets-missing',
    });
  });

  it('waits for live flags until the deadline, then hands off with the bundled OFF fallback', () => {
    const pending = resolveLaunchPlan({ ...base, flags: null });
    expect(pending).toEqual({ kind: 'pending' });
    expect(resolveLaunchPlan({ ...base, flags: null, deadlineElapsed: true })).toEqual({
      kind: 'off',
      reason: 'flags-timeout',
    });
  });

  it('uses a static frame under reduce motion and waits for the preference until the deadline', () => {
    expect(resolveLaunchPlan({ ...base, reduceMotion: true })).toEqual({
      kind: 'static',
      reason: 'reduce-motion',
    });
    expect(resolveLaunchPlan({ ...base, reduceMotion: null })).toEqual({ kind: 'pending' });
    expect(
      resolveLaunchPlan({ ...base, reduceMotion: null, deadlineElapsed: true }),
    ).toEqual({ kind: 'static', reason: 'reduce-motion-unknown' });
  });

  it('clamps the frozen duration and degrades zero duration to static', () => {
    expect(clampDurationMs(NaN)).toBe(1800);
    expect(clampDurationMs(-5)).toBe(0);
    expect(clampDurationMs(5000)).toBe(1800);
    expect(resolveLaunchPlan({ ...base, durationMs: -5 })).toEqual({
      kind: 'static',
      reason: 'zero-duration',
    });
    expect(resolveLaunchPlan({ ...base, durationMs: 5000 })).toEqual({
      kind: 'animate',
      durationMs: 1800,
    });
  });
});

describe('timing contract', () => {
  it('matches the motion reference phase boundaries at 1800 ms', () => {
    const d = LAUNCH_DEFAULT_DURATION_MS;
    expect(LAUNCH_PHASE.symbolStart * d).toBe(300);
    expect(LAUNCH_PHASE.symbolEnd * d).toBe(900);
    expect(LAUNCH_PHASE.wordmarkEnd * d).toBe(1400);
    expect(taglineDelayMs(d)).toBe(60);
  });

  it('caps the wordmark width at 240 and keeps a 24-unit gutter per side', () => {
    expect(wordmarkWidth(400)).toBe(240);
    expect(wordmarkWidth(200)).toBe(152);
    expect(wordmarkWidth(10)).toBe(0);
  });
});

describe('cold-start latch', () => {
  it('claims only once per process so resume and login never replay', () => {
    const latch = createColdStartLatch();
    expect(latch.claim()).toBe(true);
    expect(latch.claim()).toBe(false);
  });
});
