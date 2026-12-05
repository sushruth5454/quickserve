import type { ReactElement } from 'react';
import { CATEGORY_ROW_INSET, CategoryRow, CategoryRowGroup } from '../CategoryRow';

type TestElement = ReactElement<Record<string, any>>;

const mockStateOverrides: unknown[] = [];

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useState: (initial: unknown) => [mockStateOverrides.length ? mockStateOverrides.shift() : initial, jest.fn()],
}));
const mockWindow = { width: 393 };
jest.mock('react-native', () => ({ Pressable: 'Pressable', View: 'View', useWindowDimensions: () => mockWindow }));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  FadeInDown: { delay: () => ({ duration: () => undefined }) },
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons', MaterialCommunityIcons: 'MaterialCommunityIcons' }));
jest.mock('../../CategoryIcon', () => ({ categoryVisual: () => ({ icon: 'broom', tint: 'teal' }) }));
jest.mock('../../../lib/haptics', () => ({ haptics: { select: jest.fn() } }));
jest.mock('../Text', () => ({ Text: 'Text' }));
jest.mock('../Card', () => ({ Card: 'Card' }));
jest.mock('../Divider', () => ({ Divider: 'Divider' }));
jest.mock('../../../theme', () => ({
  useTheme: () => ({
    dark: false,
    colors: { primarySoft: 'primarySoftColor', surfaceAlt: 'surfaceAltColor', muted: 'mutedColor' },
    radii: { md: 12, lg: 16 },
    spacing: { sm: 8, md: 12, lg: 16 },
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

const base = { name: 'Fridge & washing machine repair', caption: 'Request a quote', icon: 'tv', onPress: jest.fn() };

beforeEach(() => {
  mockStateOverrides.length = 0;
  mockWindow.width = 393;
});

describe('CategoryRow', () => {
  it('shows the photo when a URI is given and the icon otherwise, in the same 56px box', () => {
    const withPhoto = CategoryRow({ ...base, imageUri: 'https://x.test/a.webp' }) as TestElement;
    expect(findByName(withPhoto, 'RowImage')).toHaveLength(1);
    expect(find(withPhoto, 'MaterialCommunityIcons')).toHaveLength(0);

    const withoutPhoto = CategoryRow({ ...base, imageUri: null }) as TestElement;
    expect(findByName(withoutPhoto, 'RowImage')).toHaveLength(0);
    expect(find(withoutPhoto, 'MaterialCommunityIcons')[0]?.props.size).toBe(28);

    const box = (tree: TestElement) => find(tree, 'View')[0]!.props.style;
    expect(box(withPhoto)).toMatchObject({ width: 56, height: 56 });
    expect(box(withoutPhoto)).toMatchObject({ width: 56, height: 56 });
  });

  it('uses the compact geometry below 360 px and keeps the name at two lines', () => {
    mockWindow.width = 320;
    const tree = CategoryRow({ ...base, imageUri: 'https://x.test/a.webp' }) as TestElement;
    expect(find(tree, 'View')[0]!.props.style).toMatchObject({ width: 48, height: 48 });
    expect(tree.props.style({ pressed: false })[0]).toMatchObject({ gap: 8, paddingHorizontal: 12, minHeight: 72 });
    expect(find(tree, 'Text')[0]?.props.numberOfLines).toBe(2);
    const group = CategoryRowGroup({ children: [<View key="a" />, <View key="b" />] }) as TestElement;
    expect(find(group, 'Divider')[0]?.props.inset).toBe(68);
  });

  it('falls back to the icon after a load error', () => {
    mockStateOverrides.push('https://x.test/a.webp');
    const tree = CategoryRow({ ...base, imageUri: 'https://x.test/a.webp' }) as TestElement;
    expect(findByName(tree, 'RowImage')).toHaveLength(0);
    expect(find(tree, 'MaterialCommunityIcons')).toHaveLength(1);
  });

  it('wraps the name to at most two lines at spaces and labels the row', () => {
    const tree = CategoryRow(base) as TestElement;
    const [name, caption] = find(tree, 'Text');
    expect(tree.props.accessibilityLabel).toBe('Fridge & washing machine repair, Request a quote');
    expect(name?.props).toMatchObject({ variant: 'bodyStrong', numberOfLines: 2, android_hyphenationFrequency: 'none' });
    expect(caption?.props).toMatchObject({ variant: 'footnote', color: 'muted', numberOfLines: 1 });
    expect(tree.props.style({ pressed: false })).toEqual([expect.objectContaining({ minHeight: 72 }), false]);
  });
});

describe('CategoryRowGroup', () => {
  it('puts the rows in one card with an inset divider between them only', () => {
    const tree = CategoryRowGroup({ children: [<View key="a" />, <View key="b" />, <View key="c" />] }) as TestElement;
    expect(find(tree, 'Card')).toHaveLength(1);
    const dividers = find(tree, 'Divider');
    expect(dividers).toHaveLength(2);
    expect(dividers[0]?.props.inset).toBe(CATEGORY_ROW_INSET);
    expect(CATEGORY_ROW_INSET).toBe(88);
  });
});

function View(_props: { key?: string }) {
  return null;
}
