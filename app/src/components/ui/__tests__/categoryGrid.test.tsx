import type { ReactElement } from 'react';
import {
  CATEGORY_GRID_IMAGE_SIZE,
  CategoryGrid,
  CategoryGridTile,
  categoryGridLabelHeight,
  resolveCategoryGridColumns,
} from '../CategoryGrid';

type TestElement = ReactElement<Record<string, any>>;

const mockStateOverrides: unknown[] = [];

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useState: (initial: unknown) => [mockStateOverrides.length ? mockStateOverrides.shift() : initial, jest.fn()],
}));
const mockWindow = { width: 393, fontScale: 1 };
jest.mock('react-native', () => ({ Pressable: 'Pressable', View: 'View', useWindowDimensions: () => mockWindow }));
jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: 'MaterialCommunityIcons' }));
jest.mock('../../CategoryIcon', () => ({ categoryVisual: () => ({ icon: 'broom', tint: 'teal' }) }));
jest.mock('../../../lib/haptics', () => ({ haptics: { select: jest.fn() } }));
jest.mock('../Text', () => ({ Text: 'Text' }));
jest.mock('../../../theme', () => ({
  maxFontScale: { footnoteStrong: 2 },
  typography: { footnoteStrong: { lineHeight: 18 } },
  useTheme: () => ({
    dark: false,
    colors: { primarySoft: 'primarySoftColor' },
    radii: { md: 12, lg: 16 },
    spacing: { xs: 4, sm: 8, md: 12, lg: 16, xxl: 24 },
  }),
}));

function find(node: unknown, type: unknown): TestElement[] {
  if (Array.isArray(node)) return node.flatMap((child) => find(child, type));
  if (!node || typeof node !== 'object') return [];
  const element = node as TestElement;
  return [...(element.type === type ? [element] : []), ...find(element.props?.children, type)];
}

function findByName(node: unknown, name: string): TestElement[] {
  if (Array.isArray(node)) return node.flatMap((child) => findByName(child, name));
  if (!node || typeof node !== 'object') return [];
  const element = node as TestElement;
  return [
    ...(typeof element.type === 'function' && element.type.name === name ? [element] : []),
    ...findByName(element.props?.children, name),
  ];
}

function item(id: string, overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id,
    label: `Label ${id}`,
    name: `Full name ${id}`,
    caption: 'Request a quote',
    icon: 'tv',
    imageUri: null,
    onPress: jest.fn(),
    ...overrides,
  };
}

const items = ['a', 'b', 'c', 'd', 'e'].map((id) => item(id));

beforeEach(() => {
  mockStateOverrides.length = 0;
  mockWindow.width = 393;
  mockWindow.fontScale = 1;
});

describe('resolveCategoryGridColumns', () => {
  it('uses three columns at 393 px and at the 360 px boundary', () => {
    expect(resolveCategoryGridColumns(393, 1)).toBe(3);
    expect(resolveCategoryGridColumns(360, 1)).toBe(3);
  });

  it('uses two columns below 360 px or at fontScale 1.3', () => {
    expect(resolveCategoryGridColumns(320, 1)).toBe(2);
    expect(resolveCategoryGridColumns(393, 1.3)).toBe(2);
  });
});

describe('CategoryGrid', () => {
  it('lays tiles out in three columns on a 393 px screen and pads an incomplete last row', () => {
    const tree = CategoryGrid({ items }) as TestElement;
    const rows = tree.props.children as TestElement[];
    expect(rows).toHaveLength(2);
    expect(findByName(rows[0], 'CategoryGridTile')).toHaveLength(3);
    expect(findByName(rows[1], 'CategoryGridTile')).toHaveLength(2);
    expect(find(rows[1], 'View')).toHaveLength(2);
  });

  it('switches to two columns at 320 px and at fontScale 1.3', () => {
    mockWindow.width = 320;
    const narrow = CategoryGrid({ items }) as TestElement;
    expect(findByName(narrow.props.children[0], 'CategoryGridTile')).toHaveLength(2);

    mockWindow.width = 393;
    mockWindow.fontScale = 1.3;
    const largeText = CategoryGrid({ items }) as TestElement;
    expect(findByName(largeText.props.children[0], 'CategoryGridTile')).toHaveLength(2);
  });

  it('keeps 24 px between rows, 16 px between columns and a 36 px two-line label slot', () => {
    const tree = CategoryGrid({ items }) as TestElement;
    expect(tree.props.style).toMatchObject({ gap: 24 });
    const rows = tree.props.children as TestElement[];
    expect(rows[0]?.props.style).toMatchObject({ flexDirection: 'row', gap: 16 });
    expect(categoryGridLabelHeight(1)).toBe(36);
    expect(categoryGridLabelHeight(3)).toBe(72);
  });
});

describe('CategoryGridTile', () => {
  const base = { label: 'Fridge repair', name: 'Fridge & washing machine repair', caption: 'Request a quote', icon: 'tv', onPress: jest.fn() };

  it('shows the short label, labels the tile with name and caption, and keeps two label lines', () => {
    const tree = CategoryGridTile(base) as TestElement;
    expect(tree.props.accessibilityRole).toBe('button');
    expect(tree.props.accessibilityLabel).toBe('Fridge & washing machine repair, Request a quote');
    const label = find(tree, 'Text')[0];
    expect(label?.props.children).toBe('Fridge repair');
    expect(label?.props).toMatchObject({ numberOfLines: 2, variant: 'footnoteStrong' });
  });

  it('shows the photo when a URI is given and the icon on primarySoft otherwise', () => {
    const withPhoto = CategoryGridTile({ ...base, imageUri: 'https://x.test/a.webp' }) as TestElement;
    expect(findByName(withPhoto, 'GridImage')).toHaveLength(1);
    expect(find(withPhoto, 'MaterialCommunityIcons')).toHaveLength(0);

    const withoutPhoto = CategoryGridTile({ ...base, imageUri: null }) as TestElement;
    expect(findByName(withoutPhoto, 'GridImage')).toHaveLength(0);
    expect(find(withoutPhoto, 'MaterialCommunityIcons')[0]?.props.size).toBe(32);
    const box = find(withoutPhoto, 'View')[0]!.props.style;
    expect(box).toMatchObject({
      width: CATEGORY_GRID_IMAGE_SIZE,
      height: CATEGORY_GRID_IMAGE_SIZE,
      borderRadius: 16,
      backgroundColor: 'primarySoftColor',
    });
  });

  it('falls back to the icon after an image load error', () => {
    mockStateOverrides.push('https://x.test/a.webp');
    const tree = CategoryGridTile({ ...base, imageUri: 'https://x.test/a.webp' }) as TestElement;
    expect(findByName(tree, 'GridImage')).toHaveLength(0);
    expect(find(tree, 'MaterialCommunityIcons')).toHaveLength(1);
  });
});
