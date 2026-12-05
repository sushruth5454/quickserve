import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Ionicons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../theme';
import { categoryVisual } from '../CategoryIcon';
import { Card } from './Card';
import { Divider } from './Divider';
import { Text } from './Text';

/** Below this window width the row uses the compact geometry so long names still fit in two lines. */
const COMPACT_BELOW = 360;

/** Left inset of the divider (16 padding + 56 thumbnail + 16 gap) so it starts under the text; 68 when compact. */
export const CATEGORY_ROW_INSET = 88;
export const CATEGORY_ROW_INSET_COMPACT = 68;

function useRowGeometry() {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const compact = width < COMPACT_BELOW;
  return compact
    ? { compact, thumb: 48, gap: t.spacing.sm, padding: t.spacing.md, inset: CATEGORY_ROW_INSET_COMPACT }
    : { compact, thumb: 56, gap: t.spacing.lg, padding: t.spacing.lg, inset: CATEGORY_ROW_INSET };
}

export interface CategoryRowProps {
  name: string;
  /** One-line action or count under the name. */
  caption: string;
  /** Category icon key, shown on `primarySoft` when there is no photo or it fails to load. */
  icon: string | null | undefined;
  /** Public photo URL. Omit to always show the icon. */
  imageUri?: string | null;
  onPress: () => void;
  testID?: string;
}

/** One service or category row: 56x56 photo-or-icon thumbnail, one-line name, caption, chevron. */
export function CategoryRow({ name, caption, icon, imageUri, onPress, testID }: CategoryRowProps) {
  const t = useTheme();
  const geo = useRowGeometry();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const showImage = !!imageUri && failedUri !== imageUri;
  const visual = categoryVisual(icon, t.dark);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${caption}`}
      onPress={() => {
        haptics.select();
        onPress();
      }}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: geo.gap,
          minHeight: 72,
          paddingVertical: t.spacing.md,
          paddingHorizontal: geo.padding,
        },
        pressed && { backgroundColor: t.colors.surfaceAlt },
      ]}
    >
      <View
        style={{
          width: geo.thumb,
          height: geo.thumb,
          flexShrink: 0,
          borderRadius: t.radii.md,
          backgroundColor: t.colors.primarySoft,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        {showImage ? <RowImage uri={imageUri!} onError={() => setFailedUri(imageUri!)} /> : <MaterialCommunityIcons name={visual.icon} size={geo.compact ? 24 : 28} color={visual.tint} />}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong" numberOfLines={2} ellipsizeMode="tail" android_hyphenationFrequency="none">
          {name}
        </Text>
        <Text variant="footnote" color="muted" numberOfLines={1}>
          {caption}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={t.colors.muted} />
    </Pressable>
  );
}

/** One card holding the rows of a section, with a hairline divider inset to the text start. */
export function CategoryRowGroup({ children, delay = 0 }: { children: ReactNode[]; delay?: number }) {
  const t = useTheme();
  const geo = useRowGeometry();
  const rows = children.filter(Boolean);
  return (
    <Animated.View entering={FadeInDown.delay(Math.min(delay, 10) * 20).duration(220)}>
      <Card padding={0} gap={0} style={{ overflow: 'hidden', borderRadius: t.radii.lg }}>
        {rows.map((row, index) => (
          <View key={index}>
            {index > 0 ? <Divider inset={geo.inset} /> : null}
            {row}
          </View>
        ))}
      </Card>
    </Animated.View>
  );
}

function RowImage({ uri, onError }: { uri: string; onError: () => void }) {
  const { Image } = require('expo-image') as typeof import('expo-image');
  return (
    <Image
      source={{ uri }}
      contentFit="cover"
      cachePolicy="memory-disk"
      transition={120}
      accessible={false}
      onError={onError}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
    />
  );
}
