import { useState, type ReactNode } from 'react';
import { useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useTheme } from '../../theme';

/** Below this window width, or at this font scale and above, the grid collapses to one column (doc 20 section 5). */
export const TILE_GRID_MIN_TWO_COLUMN_WIDTH = 360;
export const TILE_GRID_SINGLE_COLUMN_FONT_SCALE = 1.3;

export function resolveTileGrid({
  containerWidth,
  windowWidth,
  fontScale,
  columns = 2,
  gap,
}: {
  containerWidth: number;
  windowWidth: number;
  fontScale: number;
  /** Columns wanted at normal size and width. */
  columns?: number;
  gap: number;
}): { columns: number; tileWidth: number } {
  const collapsed = windowWidth < TILE_GRID_MIN_TWO_COLUMN_WIDTH || fontScale >= TILE_GRID_SINGLE_COLUMN_FONT_SCALE;
  const count = collapsed ? 1 : Math.max(1, Math.floor(columns));
  const tileWidth = Math.max(0, Math.floor((containerWidth - gap * (count - 1)) / count));
  return { columns: count, tileWidth };
}

export interface TileGridProps<T> {
  items: readonly T[];
  keyExtractor: (item: T, index: number) => string;
  /** Render one tile. The tile fills the width it is given, so use `CategoryTile` or any width-flexible view. */
  renderItem: (item: T, index: number) => ReactNode;
  /** Columns at normal size and width (default 2). Collapses to 1 below 360 px or at font scale >= 1.3. */
  columns?: number;
  /** Space between tiles in both directions (default `spacing.md` = 12). */
  gap?: number;
  testID?: string;
}

/**
 * Responsive grid primitive that replaces fixed `width: '47%'` card grids. Tile widths are measured pixels,
 * not percentages, so rows stay aligned and the last odd tile is never stretched or misplaced.
 */
export function TileGrid<T>({ items, keyExtractor, renderItem, columns = 2, gap, testID }: TileGridProps<T>) {
  const t = useTheme();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const space = gap ?? t.spacing.md;
  const containerWidth = measured ?? Math.max(0, windowWidth - t.spacing.lg * 2);
  const { tileWidth } = resolveTileGrid({ containerWidth, windowWidth, fontScale, columns, gap: space });

  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next > 0 && next !== measured) setMeasured(next);
  };

  return (
    <View testID={testID} onLayout={onLayout} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space }}>
      {items.map((item, index) => (
        <View key={keyExtractor(item, index)} style={{ width: tileWidth }}>
          {renderItem(item, index)}
        </View>
      ))}
    </View>
  );
}
