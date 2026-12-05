import { maxFontScale, typography } from '../../../theme/tokens';
import { categoryTileTitleHeight } from '../CategoryTile';
import { resolveTileGrid, TILE_GRID_MIN_TWO_COLUMN_WIDTH } from '../TileGrid';

jest.mock('react-native-reanimated', () => ({ Easing: { bezier: jest.fn(() => ({})) } }));
jest.mock('react-native', () => ({ Pressable: 'Pressable', useWindowDimensions: jest.fn(), View: 'View' }));
jest.mock('../../../theme', () => {
  const tokens = jest.requireActual('../../../theme/tokens');
  return { maxFontScale: tokens.maxFontScale, typography: tokens.typography, useTheme: jest.fn() };
});
jest.mock('../../../lib/haptics', () => ({ haptics: {} }));
jest.mock('../Text', () => ({ Text: 'Text' }));

describe('resolveTileGrid', () => {
  it('uses two equal measured columns on a normal phone', () => {
    expect(resolveTileGrid({ containerWidth: 343, windowWidth: 375, fontScale: 1, gap: 12 })).toEqual({ columns: 2, tileWidth: 165 });
  });

  it('collapses to one full-width column on narrow windows', () => {
    expect(TILE_GRID_MIN_TWO_COLUMN_WIDTH).toBe(360);
    expect(resolveTileGrid({ containerWidth: 296, windowWidth: 320, fontScale: 1, gap: 12 })).toEqual({ columns: 1, tileWidth: 296 });
    expect(resolveTileGrid({ containerWidth: 328, windowWidth: 360, fontScale: 1, gap: 12 }).columns).toBe(2);
  });

  it('collapses to one column at large font scale', () => {
    expect(resolveTileGrid({ containerWidth: 343, windowWidth: 412, fontScale: 1.3, gap: 12 })).toEqual({ columns: 1, tileWidth: 343 });
    expect(resolveTileGrid({ containerWidth: 343, windowWidth: 412, fontScale: 1.29, gap: 12 }).columns).toBe(2);
  });

  it('supports three columns and never returns a negative width', () => {
    expect(resolveTileGrid({ containerWidth: 400, windowWidth: 800, fontScale: 1, columns: 3, gap: 8 })).toEqual({ columns: 3, tileWidth: 128 });
    expect(resolveTileGrid({ containerWidth: 0, windowWidth: 800, fontScale: 1, gap: 12 }).tileWidth).toBe(0);
  });
});

describe('categoryTileTitleHeight', () => {
  it('reserves two lines and grows with font scale up to the type cap', () => {
    const line = typography.subheadStrong.lineHeight!;
    expect(categoryTileTitleHeight(1)).toBe(Math.ceil(line * 2));
    expect(categoryTileTitleHeight(0.8)).toBe(Math.ceil(line * 2));
    expect(categoryTileTitleHeight(1.2)).toBe(Math.ceil(line * 2 * 1.2));
    expect(categoryTileTitleHeight(3)).toBe(Math.ceil(line * 2 * maxFontScale.subheadStrong));
  });
});
