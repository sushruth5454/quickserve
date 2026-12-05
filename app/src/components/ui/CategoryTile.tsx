import { useState, type ReactNode } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { haptics } from '../../lib/haptics';
import { maxFontScale, typography, useTheme } from '../../theme';
import { Text } from './Text';

const TITLE_VARIANT = 'subheadStrong' as const;
const TITLE_LINES = 2;

/** Height of the reserved title block: two lines at the current font scale, capped like the Text variant. */
export function categoryTileTitleHeight(fontScale: number): number {
  const scale = Math.min(Math.max(fontScale, 1), maxFontScale[TITLE_VARIANT]);
  return Math.ceil(typography[TITLE_VARIANT].lineHeight! * TITLE_LINES * scale);
}

function withAlpha(color: string, alpha: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return color;
  return `${color}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`;
}

export interface CategoryTileProps {
  title: string;
  /** One-line description under the title (`stacked` only). Truncated, never wrapped. */
  subtitle?: string;
  /** Remote photo. When absent or when loading fails, `fallback` is shown instead. */
  imageUri?: string | null;
  /** Bundled photo (a `require` asset id); takes precedence over `imageUri`. */
  imageSource?: number | null;
  /** Blurhash shown while the photo loads (stored with the image path). */
  blurhash?: string | null;
  /** Shown when there is no photo or it fails to load, e.g. a `CategoryIcon`. Centered in the media area. */
  fallback?: ReactNode;
  /** Media width / height. 4/3 for pillars and activities (default), 1 for categories. */
  aspectRatio?: number;
  /** `stacked`: media on top, title block below. `overlay`: title sits on a brand scrim over the media. */
  variant?: 'stacked' | 'overlay';
  onPress: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
}

/**
 * Image-or-icon tile with a fixed two-line title block, so every tile in a `TileGrid` row has the same height
 * and a long name wraps at spaces instead of changing the card size.
 */
export function CategoryTile({
  title,
  subtitle,
  imageUri,
  imageSource,
  blurhash,
  fallback,
  aspectRatio = 4 / 3,
  variant = 'stacked',
  onPress,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: CategoryTileProps) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const showImage = imageSource != null || (!!imageUri && failedUri !== imageUri);
  const titleHeight = categoryTileTitleHeight(fontScale);
  const overlay = variant === 'overlay';

  const media = (
    <View
      style={{
        aspectRatio,
        backgroundColor: t.colors.primarySoft,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {showImage ? <TileImage source={imageSource ?? { uri: imageUri! }} blurhash={blurhash} onError={() => setFailedUri(imageUri ?? null)} /> : fallback}
    </View>
  );

  const titleText = (color: 'text' | 'onHero') => (
    <Text
      variant={TITLE_VARIANT}
      color={color}
      numberOfLines={TITLE_LINES}
      android_hyphenationFrequency="none"
      style={{ minHeight: titleHeight }}
    >
      {title}
    </Text>
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (subtitle ? `${title}, ${subtitle}` : title)}
      accessibilityHint={accessibilityHint}
      testID={testID}
      onPress={() => {
        haptics.select();
        onPress();
      }}
      style={({ pressed }) => ({
        borderRadius: t.radii.lg,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: t.colors.border,
        backgroundColor: pressed ? t.colors.surfaceAlt : t.colors.surface,
      })}
    >
      {media}
      {overlay ? (
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            padding: t.spacing.md,
            backgroundColor: withAlpha(t.colors.primary, 0.8),
          }}
        >
          {titleText('onHero')}
        </View>
      ) : (
        <View style={{ padding: t.spacing.md, gap: t.spacing.xxs }}>
          {titleText('text')}
          {subtitle ? (
            <Text variant="footnote" color="muted" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

function TileImage({ source, blurhash, onError }: { source: number | { uri: string }; blurhash?: string | null; onError: () => void }) {
  const { Image } = require('expo-image') as typeof import('expo-image');
  return (
    <Image
      source={source}
      placeholder={blurhash ? { blurhash } : undefined}
      contentFit="cover"
      cachePolicy="memory-disk"
      transition={120}
      accessible={false}
      onError={onError}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
    />
  );
}
