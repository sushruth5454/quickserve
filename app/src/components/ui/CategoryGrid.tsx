import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { haptics } from '../../lib/haptics';
import { maxFontScale, typography, useTheme } from '../../theme';
import { categoryVisual } from '../CategoryIcon';
import { Text } from './Text';

/** Below this window width the grid drops from three columns to two. */
export const CATEGORY_GRID_TWO_COLUMN_WIDTH = 360;
/** At or above this font scale the grid drops to two columns so labels keep their room. */
export const CATEGORY_GRID_TWO_COLUMN_FONT_SCALE = 1.3;

/** Square photo or icon box, centred in its column so tiles keep white space around them. */
export const CATEGORY_GRID_IMAGE_SIZE = 72;
const CATEGORY_GRID_ICON_SIZE = 32;
const LABEL_VARIANT = 'footnoteStrong' as const;
const LABEL_LINES = 2;

/** Reserved height for a two-line label, so every row of tiles lines up at any font scale. */
export function categoryGridLabelHeight(fontScale: number): number {
  const scale = Math.min(Math.max(fontScale, 1), maxFontScale[LABEL_VARIANT]);
  return Math.ceil(typography[LABEL_VARIANT].lineHeight! * LABEL_LINES * scale);
}

export function resolveCategoryGridColumns(width: number, fontScale: number): 2 | 3 {
  return width < CATEGORY_GRID_TWO_COLUMN_WIDTH || fontScale >= CATEGORY_GRID_TWO_COLUMN_FONT_SCALE ? 2 : 3;
}

export interface CategoryGridTileProps {
  /** Visible label, already shortened by the caller when a short name exists. */
  label: string;
  /** Full name, announced first by screen readers. */
  name: string;
  /** One-line action or count, announced after the name (same text as `CategoryRow`). */
  caption: string;
  /** Category icon key, shown on `primarySoft` when there is no photo or it fails to load. */
  icon: string | null | undefined;
  /** Public photo URL. Omit to always show the icon. */
  imageUri?: string | null;
  onPress: () => void;
  testID?: string;
}

export interface CategoryGridProps {
  items: Array<CategoryGridTileProps & { id: string }>;
  testID?: string;
}

/**
 * Photo grid: a 72 px image centred in each column with its name below. Three columns by default, two on
 * narrow or large-text screens. Rows are 24 px apart and columns 16 px apart so tiles do not crowd.
 * An incomplete last row keeps its tiles at column width and left-aligned.
 */
export function CategoryGrid({ items, testID }: CategoryGridProps) {
  const t = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const columns = resolveCategoryGridColumns(width, fontScale);
  const rows: Array<Array<CategoryGridTileProps & { id: string }>> = [];
  for (let index = 0; index < items.length; index += columns) {
    rows.push(items.slice(index, index + columns));
  }

  return (
    <View testID={testID} style={{ gap: t.spacing.xxl }}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={{ flexDirection: 'row', gap: t.spacing.lg }}>
          {row.map(({ id, ...item }) => (
            <CategoryGridTile key={id} {...item} />
          ))}
          {Array.from({ length: columns - row.length }, (_, index) => (
            <View key={`pad-${index}`} style={{ flex: 1, minWidth: 0 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** One centred square photo-or-icon with a reserved two-line label beneath it. */
export function CategoryGridTile({ label, name, caption, icon, imageUri, onPress, testID }: CategoryGridTileProps) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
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
      style={({ pressed }) => [{ flex: 1, minWidth: 0, alignItems: 'center', gap: t.spacing.sm }, pressed && { opacity: 0.8 }]}
    >
      <View
        style={{
          width: CATEGORY_GRID_IMAGE_SIZE,
          height: CATEGORY_GRID_IMAGE_SIZE,
          borderRadius: t.radii.lg,
          backgroundColor: t.colors.primarySoft,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        {showImage ? (
          <GridImage uri={imageUri!} onError={() => setFailedUri(imageUri!)} />
        ) : (
          <MaterialCommunityIcons name={visual.icon} size={CATEGORY_GRID_ICON_SIZE} color={visual.tint} />
        )}
      </View>
      <View style={{ width: '100%', minHeight: categoryGridLabelHeight(fontScale), alignItems: 'center' }}>
        <Text variant={LABEL_VARIANT} align="center" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.85}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

function GridImage({ uri, onError }: { uri: string; onError: () => void }) {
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
