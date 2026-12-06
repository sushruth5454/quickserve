import type { ReactElement } from 'react';
import { lightPalette } from '../../../theme/tokens';
import { Button } from '../Button';
import { FooterActions } from '../FooterActions';
import { ListItem } from '../ListItem';
import { Header } from '../Screen';

type TestElement = ReactElement<Record<string, any>>;

const mockColors = lightPalette;

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return { ...actual, useContext: () => false };
});

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Platform: { OS: 'ios' },
  Pressable: 'Pressable',
  RefreshControl: 'RefreshControl',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  View: 'View',
}));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => false, replace: jest.fn() },
  useFocusEffect: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  Easing: { bezier: jest.fn(() => ({})) },
  useAnimatedStyle: (factory: () => unknown) => factory(),
  useReducedMotion: () => true,
  useSharedValue: (value: unknown) => ({ value }),
  withSpring: jest.fn((value: unknown) => value),
}));
jest.mock('../../../theme', () => ({
  useTheme: () => ({
    colors: mockColors,
    motion: { spring: {} },
    radii: { md: 12, sm: 8 },
    shadows: { footer: {} },
    spacing: { xs: 4, sm: 8, md: 12, lg: 16 },
  }),
}));
jest.mock('../../../lib/config', () => ({ isSeedDemoMode: true }));
jest.mock('../../../lib/haptics', () => ({ haptics: { select: jest.fn(), tap: jest.fn() } }));
jest.mock('../IconButton', () => ({ IconButton: 'IconButton' }));
jest.mock('../Toast', () => ({ useToastOffset: () => jest.fn() }));
jest.mock('../../DemoDataIndicator', () => ({ getDemoDisclosureSlotHeight: () => 0 }));
jest.mock('../Text', () => ({ Text: 'Text' }));

function findElements(node: unknown, type: unknown): TestElement[] {
  if (Array.isArray(node)) return node.flatMap((child) => findElements(child, type));
  if (!node || typeof node !== 'object') return [];
  const element = node as TestElement;
  return [...(element.type === type ? [element] : []), ...findElements(element.props?.children, type)];
}

function flattenStyle(style: unknown): Record<string, any> {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flattenStyle));
  return style && typeof style === 'object' ? (style as Record<string, any>) : {};
}

function renderButton(props: { cx?: boolean }) {
  const tree = Button({ title: 'Send request', onPress: jest.fn(), leftIcon: 'send', ...props });
  const pressable = findElements(tree, 'Pressable')[0]!;
  const style = pressable.props.style as (state: { pressed: boolean }) => unknown;
  const label = findElements(tree, 'Text')[0]!;
  const row = findElements(tree, 'View')[0]!;
  return { padding: flattenStyle(style({ pressed: false })), label, row };
}

describe('oorva_cx_foundations opt-in props', () => {
  it('Header keeps the one-line subtitle unless cx is set, then allows two lines and honours overrides', () => {
    const subtitleLines = (props: Record<string, unknown>) =>
      findElements(Header({ title: 'Top rated', subtitle: 'Sorted by rating', ...props }), 'Text')[1]!.props.numberOfLines;

    expect(subtitleLines({})).toBe(1);
    expect(subtitleLines({ subtitleLines: 3 })).toBe(1);
    expect(subtitleLines({ cx: false })).toBe(1);
    expect(subtitleLines({ cx: true })).toBe(2);
    expect(subtitleLines({ cx: true, subtitleLines: 3 })).toBe(3);
    const titleLines = (props: Record<string, unknown>) =>
      findElements(Header({ title: 'Venue', ...props }), 'Text')[0]!.props.numberOfLines;
    expect(titleLines({ cx: true })).toBe(1);
    expect(titleLines({ cx: true, titleLines: 2 })).toBe(2);
    expect(titleLines({ titleLines: 2 })).toBe(1);
  });

  it('ListItem keeps the two-line clamp unless cx is set, then applies the requested limits (0 = unlimited)', () => {
    const lines = (props: Record<string, unknown>) => {
      const texts = findElements(ListItem({ title: 'Add a photo', subtitle: 'Customers see it first', ...props }), 'Text');
      return [texts[0]!.props.numberOfLines, texts[1]!.props.numberOfLines];
    };

    expect(lines({})).toEqual([2, 2]);
    expect(lines({ titleLines: 4, subtitleLines: 4 })).toEqual([2, 2]);
    expect(lines({ cx: true })).toEqual([2, 2]);
    expect(lines({ cx: true, subtitleLines: 4 })).toEqual([2, 4]);
    expect(lines({ cx: true, titleLines: 0, subtitleLines: 0 })).toEqual([0, 0]);
  });

  it('Button is unchanged without cx and keeps the icon beside a wrapping label with cx', () => {
    const off = renderButton({});
    expect(off.row.props.style).toMatchObject({ flexWrap: 'wrap' });
    expect(off.padding.paddingHorizontal).toBe(20);
    expect(off.padding.paddingVertical).toBeUndefined();
    expect(flattenStyle(off.label.props.style).textAlign).toBeUndefined();
    expect(renderButton({ cx: false }).row.props.style).toEqual(off.row.props.style);

    const on = renderButton({ cx: true });
    expect(on.row.props.style).toMatchObject({ flexWrap: 'nowrap' });
    expect(on.padding.paddingHorizontal).toBe(12);
    expect(on.padding.paddingVertical).toBe(8);
    expect(on.padding.minHeight).toBe(48);
    expect(flattenStyle(on.label.props.style)).toMatchObject({ flexShrink: 1, textAlign: 'center' });
    expect(on.label.props.numberOfLines).toBeUndefined();
  });

  it('FooterActions forwards cx to every button and leaves it unset otherwise', () => {
    const buttons = (cx?: boolean) =>
      findElements(
        FooterActions({
          primary: { title: 'Send request to Asha', onPress: jest.fn() },
          secondary: { title: 'Back', onPress: jest.fn() },
          tertiary: { title: 'Skip', onPress: jest.fn() },
          cx,
        }),
        Button,
      );

    expect(buttons().map((b) => b.props.cx)).toEqual([undefined, undefined, undefined]);
    expect(buttons(true).map((b) => b.props.cx)).toEqual([true, true, true]);
  });
});
