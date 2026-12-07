import type { ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { getRuntimeBrandName } from '../branding/runtimeBrandName';
import { fallbackPalette, fallbackTypography } from '../theme/fallback';
import { reportError } from '../lib/clientErrors/reporter';

/**
 * Shown by Expo Router when a screen throws while rendering. Without it a published build shows a blank screen.
 * Uses only plain React Native views and dependency-free fallback values so provider failures cannot hide it.
 */
export function RouteErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const brandName = getRuntimeBrandName();
  useEffect(() => {
    reportError(error, { source: 'boundary' });
  }, [error]);
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 12, backgroundColor: fallbackPalette.surface }}>
      <Text accessibilityRole="header" style={{ ...fallbackTypography.title2, color: fallbackPalette.text }}>Something went wrong on this screen</Text>
      <Text style={{ ...fallbackTypography.callout, color: fallbackPalette.textSecondary }}>Please send a screenshot of this message to the {brandName} team.</Text>
      <View style={{ padding: 12, borderRadius: 8, backgroundColor: fallbackPalette.surfaceAlt }}>
        <Text selectable style={{ ...fallbackTypography.footnote, color: fallbackPalette.dangerText }}>
          {error?.message || String(error)}
        </Text>
        {error?.stack ? (
          <Text selectable style={{ ...fallbackTypography.micro, color: fallbackPalette.muted, marginTop: 8 }} numberOfLines={12}>
            {error.stack}
          </Text>
        ) : null}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Try again"
        onPress={() => void retry()}
        style={{ minHeight: 48, borderRadius: 12, backgroundColor: fallbackPalette.primary, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ ...fallbackTypography.button, color: fallbackPalette.onPrimary }}>Try again</Text>
      </Pressable>
    </ScrollView>
  );
}
