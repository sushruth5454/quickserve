import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { isFeatureOn } from '../lib/featureFlagModel';
import { useTheme } from '../theme';
import launchGeometry from '../../assets/brand/launch-geometry.json';
import { useFeatureControlHydrationReady, useFeatureControlState } from './FeatureFlagsProvider';
import { coldStartLatch, launchBinaryEligible, releaseNativeSplash } from './launchBootstrap';
import {
  clampDurationMs,
  LAUNCH_HANDOFF_SLACK_MS,
  LAUNCH_LIVE_FLAG_DEADLINE_MS,
  LAUNCH_PHASE,
  LAUNCH_STATIC_FADE_MS,
  resolveLaunchPlan,
  taglineDelayMs,
  wordmarkWidth,
  type LaunchOffReason,
  type LaunchPlan,
} from './launchModel';

const MOTION_DURATION_MS = clampDurationMs(launchGeometry.motionReference.durationMs);
const SYMBOL_SIZE = launchGeometry.imageWidth;
const SYMBOL_GAP = 16;
const WORDMARK_GAP = 12;
const TAGLINE_LINE_HEIGHT = 24;

const symbolImages = {
  light: require('../../assets/brand/native/splash-icon.png'),
  dark: require('../../assets/brand/native/splash-icon-dark.png'),
};
const wordmarkImages = {
  light: require('../../assets/brand/oorva-wordmark-light.png'),
  dark: require('../../assets/brand/oorva-wordmark-dark.png'),
};

type OverlayMode = 'hold' | 'static' | 'animate';

/**
 * Holds the first frame until the launch decision is known, then plays the reveal once per cold start.
 * The app is always mounted underneath, so every outcome (off, static, completed, failed) hands off to it.
 */
export function LaunchGate({ children }: { children: ReactNode }) {
  const { features } = useFeatureControlState();
  const hydrated = useFeatureControlHydrationReady();
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  const [deadlineElapsed, setDeadlineElapsed] = useState(false);
  const [committed, setCommitted] = useState<LaunchPlan | null>(null);

  useEffect(() => {
    if (!launchBinaryEligible) return;
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduceMotion(enabled);
      })
      .catch(() => undefined);
    const deadline = setTimeout(() => {
      if (active) setDeadlineElapsed(true);
    }, LAUNCH_LIVE_FLAG_DEADLINE_MS);
    return () => {
      active = false;
      clearTimeout(deadline);
    };
  }, []);

  const flags = hydrated
    ? {
        launchOn: isFeatureOn(features, 'oorva_launch_animation'),
        brandOn: isFeatureOn(features, 'oorva_brand'),
      }
    : null;
  const plan = resolveLaunchPlan({
    binaryEligible: launchBinaryEligible,
    assetsBundled: true,
    flags,
    reduceMotion,
    deadlineElapsed,
    durationMs: MOTION_DURATION_MS,
  });

  useLayoutEffect(() => {
    if (committed !== null || plan.kind === 'pending') return;
    if (plan.kind === 'off') {
      setCommitted(plan);
      return;
    }
    setCommitted(coldStartLatch.claim() ? plan : { kind: 'off', reason: 'not-cold-start' });
  }, [committed, plan]);

  const finish = useCallback((reason: LaunchOffReason) => setCommitted({ kind: 'off', reason }), []);

  const shown = committed ?? plan;
  const offReason = shown.kind === 'off' ? shown.reason : null;
  useEffect(() => {
    if (offReason !== null) releaseNativeSplash(offReason);
  }, [offReason]);

  const overlayMode: OverlayMode | null =
    shown.kind === 'pending' ? 'hold' : shown.kind === 'static' ? 'static' : shown.kind === 'animate' ? 'animate' : null;

  return (
    <View style={{ flex: 1 }}>
      {children}
      {overlayMode !== null ? (
        <LaunchErrorBoundary onFailed={() => finish('failed')}>
          <LaunchOverlay
            mode={overlayMode}
            durationMs={shown.kind === 'animate' ? shown.durationMs : MOTION_DURATION_MS}
            onFinish={finish}
          />
        </LaunchErrorBoundary>
      ) : null}
    </View>
  );
}

class LaunchErrorBoundary extends Component<{ children: ReactNode; onFailed: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    releaseNativeSplash('launch-error');
    this.props.onFailed();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function LaunchOverlay({
  mode,
  durationMs,
  onFinish,
}: {
  mode: OverlayMode;
  durationMs: number;
  onFinish: (reason: LaunchOffReason) => void;
}) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const [progress] = useState(() => new Animated.Value(0));
  const [handoff] = useState(() => new Animated.Value(0));
  const palette = t.dark ? launchGeometry.dark : launchGeometry.light;
  const wordmarkPx = wordmarkWidth(width);
  const wordmarkHeightPx = wordmarkPx / 4;
  const columnHeight = SYMBOL_SIZE + SYMBOL_GAP + wordmarkHeightPx + WORDMARK_GAP + TAGLINE_LINE_HEIGHT;
  const symbolStartY = columnHeight / 2 - SYMBOL_SIZE / 2;
  const taglineShift = durationMs > 0 ? taglineDelayMs(durationMs) / durationMs : 0;

  const { symbolY, wordmarkOpacity, wordmarkY, taglineOpacity, handoffOpacity } = useMemo(
    () => ({
      symbolY: progress.interpolate({
        inputRange: [0, LAUNCH_PHASE.symbolStart, LAUNCH_PHASE.symbolEnd, 1],
        outputRange: [symbolStartY, symbolStartY, 0, 0],
        extrapolate: 'clamp',
      }),
      wordmarkOpacity: progress.interpolate({
        inputRange: [0, LAUNCH_PHASE.wordmarkStart, LAUNCH_PHASE.wordmarkEnd, 1],
        outputRange: [0, 0, 1, 1],
        extrapolate: 'clamp',
      }),
      wordmarkY: progress.interpolate({
        inputRange: [0, LAUNCH_PHASE.wordmarkStart, LAUNCH_PHASE.wordmarkEnd, 1],
        outputRange: [8, 8, 0, 0],
        extrapolate: 'clamp',
      }),
      taglineOpacity: progress.interpolate({
        inputRange: [0, LAUNCH_PHASE.wordmarkStart + taglineShift, LAUNCH_PHASE.wordmarkEnd + taglineShift, 1],
        outputRange: [0, 0, 1, 1],
        extrapolate: 'clamp',
      }),
      handoffOpacity: handoff.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
    }),
    [progress, handoff, symbolStartY, taglineShift],
  );

  useEffect(() => {
    if (mode === 'hold') return;
    const animations: Animated.CompositeAnimation[] = [];
    if (mode === 'static') {
      progress.setValue(1);
      animations.push(
        Animated.timing(handoff, { toValue: 1, duration: LAUNCH_STATIC_FADE_MS, easing: Easing.linear, useNativeDriver: true }),
      );
    } else {
      animations.push(
        Animated.timing(progress, { toValue: 1, duration: durationMs, easing: Easing.linear, useNativeDriver: true }),
        Animated.timing(handoff, {
          toValue: 1,
          delay: LAUNCH_PHASE.handoffStart * durationMs,
          duration: (1 - LAUNCH_PHASE.handoffStart) * durationMs,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      );
    }
    animations.forEach((animation) => animation.start());
    const settleMs = mode === 'static' ? LAUNCH_STATIC_FADE_MS : durationMs;
    // Time-boxed: hands off even if the native animation driver never reports completion.
    const timer = setTimeout(() => onFinish('completed'), settleMs + LAUNCH_HANDOFF_SLACK_MS);
    return () => {
      animations.forEach((animation) => animation.stop());
      clearTimeout(timer);
    };
  }, [mode, durationMs, onFinish, progress, handoff]);

  useEffect(() => {
    if (mode !== 'hold') releaseNativeSplash('overlay-ready');
  }, [mode]);

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { backgroundColor: palette.backgroundColor, opacity: handoffOpacity }]}
    >
      <View style={[styles.column, { top: (height - columnHeight) / 2, height: columnHeight }]}>
        <Animated.View style={{ width: SYMBOL_SIZE, height: SYMBOL_SIZE, transform: [{ translateY: symbolY }] }}>
          <Image source={t.dark ? symbolImages.dark : symbolImages.light} style={styles.symbol} resizeMode="contain" />
        </Animated.View>
        <Animated.View
          style={{
            marginTop: SYMBOL_GAP,
            width: wordmarkPx,
            height: wordmarkHeightPx,
            opacity: wordmarkOpacity,
            transform: [{ translateY: wordmarkY }],
          }}
        >
          <Image
            source={t.dark ? wordmarkImages.dark : wordmarkImages.light}
            style={{ width: wordmarkPx, height: wordmarkHeightPx }}
            resizeMode="contain"
          />
        </Animated.View>
        <Animated.Text
          style={[
            t.typography.callout,
            styles.tagline,
            { color: t.colors.textSecondary, height: TAGLINE_LINE_HEIGHT, opacity: taglineOpacity },
          ]}
        >
          {launchGeometry.tagline}
        </Animated.Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  column: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  symbol: { width: SYMBOL_SIZE, height: SYMBOL_SIZE },
  tagline: { marginTop: WORDMARK_GAP, textAlign: 'center' },
});
