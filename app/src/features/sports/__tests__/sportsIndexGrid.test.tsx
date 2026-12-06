import React from 'react';

const mockFlags: Record<string, boolean> = {};
const mockRpc = jest.fn();
const mockPush = jest.fn();

const mockDom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
Object.defineProperty(globalThis, 'window', { configurable: true, value: mockDom.window });
Object.defineProperty(globalThis, 'document', { configurable: true, value: mockDom.window.document });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: mockDom.window.navigator });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.doMock('expo-router', () => ({
  router: { back: jest.fn(), push: (...args: unknown[]) => mockPush(...args), replace: jest.fn() },
  useFocusEffect: (effect: () => void) => {
    (require('react') as typeof React).useEffect(effect, [effect]);
  },
}));
jest.doMock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.doMock('react-native', () => ({
  View: 'div',
  useWindowDimensions: () => ({ width: 320, height: 640, fontScale: 1, scale: 1 }),
}));
jest.doMock('../../../components/market/ListingCard', () => ({ ListingCard: () => null }));
jest.doMock('../../../components/ui', () => {
  const h = (require('react') as typeof React).createElement;
  const passthrough = ({ children }: { children?: React.ReactNode }) => h('section', null, children);
  return {
    Card: passthrough,
    CategoryTile: ({ title, imageUri }: { title: string; imageUri?: string | null }) =>
      h('button', { type: 'button', 'data-testid': 'tile', 'data-image': imageUri ?? '' }, title),
    Chip: () => null,
    EmptyState: () => null,
    ErrorState: () => null,
    Header: ({ title }: { title: string }) => h('header', null, title),
    InlineAlert: () => null,
    Screen: ({ children, header }: { children: React.ReactNode; header?: React.ReactNode }) => h('main', null, header, children),
    Skeleton: () => null,
    Text: ({ children }: { children: React.ReactNode }) => h('span', null, children),
    TileGrid: ({ items, renderItem, keyExtractor }: {
      items: unknown[];
      renderItem: (item: never) => React.ReactNode;
      keyExtractor: (item: never) => string;
    }) => h('div', { 'data-testid': 'legacy-tile-grid' },
      items.map((item) => h('div', { key: keyExtractor(item as never) }, renderItem(item as never)))),
  };
});
jest.doMock('../api', () => ({
  getSportsHomePresentation: (input: { familyUxEnabled: boolean }) => ({
    composition: input.familyUxEnabled ? 'family' : 'legacy',
    showHistoryNavigation: false,
    showDiscovery: true,
    discoveryState: 'ready',
    businessActions: [],
  }),
  listMyBusinessSportsVenues: jest.fn(async () => []),
  shouldLoadSportsBusinessVenues: () => false,
}));
jest.doMock('../model', () => ({
  getSportsHomePaymentNotice: () => '',
}));
jest.doMock('../../../lib/auth', () => ({ useAuth: () => ({ userId: null }) }));
jest.doMock('../../../lib/categoryImage', () => ({
  categoryImageUrl: (path: string | null | undefined) => (path ? `https://cdn.test/${path}` : null),
}));
jest.doMock('../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({ isOn: (key: string) => mockFlags[key] === true }),
}));
jest.doMock('../../../lib/supabase', () => ({
  supabase: { rpc: (...args: unknown[]) => mockRpc(...args) },
}));
jest.doMock('../../../branding/useBrandIdentity', () => ({
  useBrandIdentity: () => ({ displayName: 'Oorva' }),
}));
jest.doMock('../../../theme', () => ({
  useTheme: () => ({
    spacing: { xs: 4, sm: 8, md: 12, lg: 20, xl: 28 },
    radii: { md: 8, lg: 12, pill: 99 },
    iconSize: { lg: 24 },
    colors: { catSports: '#000', catSportsSoft: '#eee' },
  }),
}));

const SportsIndexScreen = require('../../sportsScreens/SportsIndexScreen').default as React.ComponentType;
const { createRoot } = require('react-dom/client') as { createRoot: (container: Element) => TestRoot };
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;

type TestRoot = { render: (element: React.ReactElement) => void; unmount: () => void };
let root: TestRoot | undefined;
let container: HTMLDivElement;

const activities = [
  { id: 'a1', slug: 'badminton', name: 'Badminton', icon: 'tennisball-outline', image_path: 'sports/badminton.jpg', sort_order: 1 },
  { id: 'a2', slug: 'cricket', name: 'Cricket turf', icon: 'baseball-outline', image_path: null, sort_order: 2 },
];

async function flush() {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

async function mount() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await testAct(async () => {
    root?.render(React.createElement(SportsIndexScreen));
    await flush();
  });
}

function setFlags(flags: Record<string, boolean>) {
  for (const key of Object.keys(mockFlags)) delete mockFlags[key];
  Object.assign(mockFlags, flags);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRpc.mockResolvedValue({ data: activities, error: null });
});

afterEach(() => {
  testAct(() => { root?.unmount(); });
  root = undefined;
  container?.remove();
});

describe('SportsIndexScreen activity grid (WP-CX7 D-02)', () => {
  it('gate ON: renders the two-column grid and keeps activity photos', async () => {
    setFlags({ oorva_brand: true, oorva_cx_sports: true, oorva_sports_ux: true, category_images: true, sports: true });
    await mount();

    expect(container.querySelector('[data-testid="legacy-tile-grid"]')).toBeNull();
    const tiles = Array.from(container.querySelectorAll('[data-testid="tile"]'));
    expect(tiles.map((tile) => tile.textContent)).toEqual(['Badminton', 'Cricket turf']);
    expect(tiles[0]?.getAttribute('data-image')).toBe('https://cdn.test/sports/badminton.jpg');
  });

  it('oorva_cx_sports OFF: keeps the legacy TileGrid', async () => {
    setFlags({ oorva_brand: true, oorva_cx_sports: false, oorva_sports_ux: true, category_images: true, sports: true });
    await mount();

    expect(container.querySelector('[data-testid="legacy-tile-grid"]')).not.toBeNull();
  });

  it('oorva_brand OFF: renders the legacy composition without the gated grid', async () => {
    setFlags({ oorva_brand: false, oorva_cx_sports: true, oorva_sports_ux: true, category_images: true, sports: true });
    await mount();

    expect(container.querySelector('[data-testid="legacy-tile-grid"]')).toBeNull();
    expect(container.querySelector('[data-testid="tile"]')).toBeNull();
    expect(container.textContent).toContain('Badminton');
  });
});