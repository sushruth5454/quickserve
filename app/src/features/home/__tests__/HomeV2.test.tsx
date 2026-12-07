import type React from 'react';
import type { Catalogue } from '../../catalogue/model';

// Index of selectedFamilySlug among HomeV2's useState calls (see HomeV2.tsx).
const SELECTED_FAMILY_SLOT = 8;

const mockRuntime: {
  city: string;
  hookIndex: number;
  states: unknown[];
  load: ((guard: { isCurrent: () => boolean }) => Promise<void>) | null;
  lastRefresh: Promise<void> | null;
  aiAssistantEnabled: boolean;
  creatorCx: boolean;
  identitySource: 'legacy' | 'bundled' | 'published';
  identityContexts: string[];
  pillars: string[];
  width: number;
} = {
  width: 390,
  city: 'City A',
  hookIndex: 0,
  states: [],
  load: null,
  lastRefresh: null,
  aiAssistantEnabled: false,
  creatorCx: false,
  identitySource: 'legacy',
  identityContexts: [],
  pillars: ['home'],
};

jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    useCallback: (callback: unknown) => {
      mockRuntime.hookIndex++;
      return callback;
    },
    useEffect: () => { mockRuntime.hookIndex++; },
    useMemo: (factory: () => unknown) => {
      mockRuntime.hookIndex++;
      return factory();
    },
    useRef: (initial: unknown) => {
      const index = mockRuntime.hookIndex++;
      if (!(index in mockRuntime.states)) mockRuntime.states[index] = { current: initial };
      return mockRuntime.states[index];
    },
    useState: (initial: unknown) => {
      const index = mockRuntime.hookIndex++;
      if (!(index in mockRuntime.states)) mockRuntime.states[index] = initial;
      return [
        mockRuntime.states[index],
        (next: unknown) => {
          mockRuntime.states[index] = typeof next === 'function'
            ? (next as (mockPreviousValue: unknown) => unknown)(mockRuntime.states[index])
            : next;
        },
      ];
    },
  };
});

jest.mock('react-native', () => ({
  Platform: { OS: 'web' },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  TextInput: 'TextInput',
  View: 'View',
  useWindowDimensions: () => ({ width: mockRuntime.width }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('../../../branding/BrandLogo', () => ({ BrandLogo: 'BrandLogo' }));
jest.mock('../../../branding/useBrandIdentity', () => ({
  useBrandIdentity: (context: string) => {
    mockRuntime.identityContexts.push(context);
    return { displayName: 'Oorva', tagline: null, source: mockRuntime.identitySource };
  },
}));
jest.mock('../../../components/CategoryIcon', () => ({
  CategoryIcon: 'CategoryIcon',
  iconForCategory: () => 'construct-outline',
}));
jest.mock('../../../components/market/ChipRow', () => ({ ChipRow: 'ChipRow' }));
jest.mock('../../../components/market/PillarCard', () => ({ PillarCard: 'PillarCard' }));
jest.mock('../../../components/market/SearchField', () => ({ SearchField: 'SearchField' }));
jest.mock('../../../components/market/TrustStrip', () => ({ TrustStrip: 'TrustStrip' }));
jest.mock('../../../components/market/pillars', () => ({ visiblePillars: () => mockRuntime.pillars }));
jest.mock('../../../components/NotServedCard', () => ({ NotServedCard: 'NotServedCard' }));
jest.mock('../../../components/TopRatedCard', () => ({ TopRatedCard: 'TopRatedCard' }));
jest.mock('../../../components/status', () => ({
  StatusPill: 'StatusPill',
  activeStatuses: ['confirmed'],
  nextStepCopy: {},
}));
jest.mock('../../../components/StatusTimeline', () => ({ ProgressBar: 'ProgressBar' }));
jest.mock('../../../components/ui', () => ({
  Card: 'Card',
  CategoryTile: 'CategoryTile',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  IconButton: 'IconButton',
  InlineAlert: 'InlineAlert',
  Screen: 'Screen',
  Section: 'Section',
  Skeleton: 'Skeleton',
  Text: 'Text',
  TileGrid: 'TileGrid',
}));
jest.mock('../../../i18n', () => ({ useT: () => (key: string) => key }));
jest.mock('../../../lib/api', () => ({
  listMyBookings: jest.fn(),
  listMyBookingsPage: jest.fn(),
  listTopRated: jest.fn(),
}));
jest.mock('../../../lib/config', () => ({
  get aiAssistantEnabled() { return mockRuntime.aiAssistantEnabled; },
}));
jest.mock('../../../lib/locationContext', () => ({
  useSelectedLocation: () => ({ location: { city: mockRuntime.city, area: mockRuntime.city, source: 'area' } }),
}));
jest.mock('../../../lib/locationModel', () => ({ needsLocationPrompt: () => false }));
jest.mock('../../../lib/unreadContext', () => ({ useUnread: () => ({ total: () => 0, notifications: 0 }) }));
jest.mock('../../../theme', () => ({
  useTheme: () => ({
    spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, section: 24 },
    radii: { md: 12, lg: 16, pill: 999 },
    colors: { bg: '#fff', text: '#111', muted: '#666', surface: '#fff', surfaceAlt: '#eee', primary: '#123', primarySoft: '#def', primaryText: '#123', onPrimary: '#fff', border: '#ccc', borderStrong: '#aaa', subtle: '#888', textSecondary: '#444' },
    typography: { body: {} },
    shadows: { sm: {} },
    dark: false,
  }),
}));
jest.mock('../../catalogue/api', () => ({ getCatalogue: jest.fn() }));
jest.mock('../../serviceScreens/creatorCx', () => ({ useCreatorCx: () => mockRuntime.creatorCx }));
jest.mock('../../catalogue/CatalogueSections', () => ({ CatalogueSections: 'CatalogueSections' }));
jest.mock('../../../lib/useEntityRefresh', () => ({
  useEntityRefresh: (load: (guard: { isCurrent: () => boolean }) => Promise<void>) => {
    mockRuntime.load = load;
    return {
      refreshing: false,
      refresh: () => {
        mockRuntime.lastRefresh = load({ isCurrent: () => true });
        return mockRuntime.lastRefresh;
      },
    };
  },
}));

const ReactRuntime = require('react') as typeof import('react');
const { listMyBookings, listMyBookingsPage, listTopRated } = require('../../../lib/api') as {
  listMyBookings: jest.Mock;
  listMyBookingsPage: jest.Mock;
  listTopRated: jest.Mock;
};
const { getCatalogue } = require('../../catalogue/api') as { getCatalogue: jest.Mock };
const { activeStatuses } = require('../../../components/status') as { activeStatuses: string[] };
// Mirrors the server RPC: active-only filter, newest first, then the page limit.
listMyBookingsPage.mockImplementation(async ({ activeOnly, limit }: { activeOnly?: boolean; limit: number }) => {
  const rows = (await listMyBookings()) as Array<{ status: string }>;
  const filtered = activeOnly
    ? rows.filter((row) => activeStatuses.includes(row.status) && row.status !== 'pending_payment')
    : rows;
  return { bookings: filtered.slice(0, limit), hasMore: filtered.length > limit };
});
const { HomeV2 } = require('../HomeV2') as typeof import('../HomeV2');

function catalogue(slug: string): Catalogue {
  return {
    categories: [{ id: slug, slug, name: slug, icon: 'construct', pricing_mode: 'quote', sort_order: 1, vertical: 'home-repairs', archetype: 'inspect_quote' }],
    verticals: [],
  } as Catalogue;
}

function renderHome(values: Record<string, boolean> = {}) {
  mockRuntime.hookIndex = 0;
  return HomeV2({ flags: { isOn: (key) => values[key] ?? false } });
}

function elements(node: unknown, type: string): Array<React.ReactElement<Record<string, unknown>>> {
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, type));
  if (!ReactRuntime.isValidElement(node)) return [];
  const element = node as React.ReactElement<Record<string, unknown>>;
  return [
    ...(element.type === type ? [element] : []),
    ...elements(element.props.children, type),
  ];
}

function allElements(node: unknown): Array<React.ReactElement<Record<string, unknown>>> {
  if (Array.isArray(node)) return node.flatMap(allElements);
  if (!ReactRuntime.isValidElement(node)) return [];
  const element = node as React.ReactElement<Record<string, unknown>>;
  return [element, ...allElements(element.props.children)];
}

async function loadHome(
  flags: Record<string, boolean>,
  bookings: unknown[] = [],
): Promise<unknown> {
  mockRuntime.hookIndex = 0;
  mockRuntime.states = [];
  mockRuntime.load = null;
  getCatalogue.mockResolvedValue(catalogue('city-a-service'));
  listTopRated.mockResolvedValue([{ id: 'rated-provider' }]);
  listMyBookings.mockResolvedValue(bookings);
  renderHome(flags);
  await mockRuntime.load!({ isCurrent: () => true });
  return renderHome(flags);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  mockRuntime.city = 'City A';
  mockRuntime.hookIndex = 0;
  mockRuntime.states = [];
  mockRuntime.load = null;
  mockRuntime.lastRefresh = null;
  mockRuntime.aiAssistantEnabled = false;
  mockRuntime.creatorCx = false;
  mockRuntime.identitySource = 'legacy';
  mockRuntime.identityContexts = [];
  mockRuntime.pillars = ['home'];
  mockRuntime.width = 390;
  getCatalogue.mockReset();
  listTopRated.mockReset();
  listMyBookings.mockReset();
  (require('expo-router') as { router: { push: jest.Mock } }).router.push.mockReset();
});

describe('HomeV2 freshness', () => {
  it('MK-FRESH-home-independent-results keeps catalogue and work errors independently retryable', async () => {
    getCatalogue.mockResolvedValue(catalogue('city-a-service'));
    listTopRated.mockRejectedValue(new Error('ratings unavailable'));
    listMyBookings.mockRejectedValue(new Error('bookings unavailable'));
    renderHome();
    await mockRuntime.load!({ isCurrent: () => true });

    let tree = renderHome();
    expect(elements(tree, 'ChipRow')).toHaveLength(1);
    expect(elements(tree, 'ErrorState')).toHaveLength(0);
    const alerts = elements(tree, 'InlineAlert');
    expect(alerts).toHaveLength(2);
    expect(alerts.map((alert) => alert.props.message)).toEqual(
      expect.arrayContaining(['ratings unavailable', 'bookings unavailable']),
    );

    getCatalogue.mockResolvedValue(catalogue('city-a-service'));
    listTopRated.mockResolvedValue([]);
    listMyBookings.mockResolvedValue([]);
    (alerts[0]!.props.onAction as () => void)();
    await mockRuntime.lastRefresh;
    tree = renderHome();
    expect(elements(tree, 'InlineAlert')).toHaveLength(0);
  });

  it('MK-FRESH-home-scope-cleanup ignores a slower prior-city result', async () => {
    const cityA = deferred<Catalogue>();
    const cityB = deferred<Catalogue>();
    getCatalogue.mockImplementation((city: string) => city === 'City A' ? cityA.promise : cityB.promise);
    listTopRated.mockResolvedValue([]);
    listMyBookings.mockResolvedValue([]);

    renderHome();
    let activeA = true;
    const pendingA = mockRuntime.load!({ isCurrent: () => activeA });

    mockRuntime.city = 'City B';
    renderHome();
    activeA = false;
    const pendingB = mockRuntime.load!({ isCurrent: () => true });
    cityB.resolve(catalogue('city-b-service'));
    await pendingB;
    cityA.resolve(catalogue('city-a-service'));
    await pendingA;

    const rows = elements(renderHome(), 'ChipRow');
    expect((rows[0]?.props.options as Array<{ value: string }>).map(({ value }) => value)).toEqual(['city-b-service']);
  });

  it('MK-HOME-Oorva-hierarchy puts urgent work before the single exploration hub and browse content', async () => {
    mockRuntime.identitySource = 'bundled';
    const activeBooking = {
      id: 'booking-1',
      status: 'confirmed',
      categories: { name: 'Boiler repair', slug: 'city-a-service' },
      providers: { city: 'City A' },
      archetype: 'inspect_quote',
    };
    const tree = await loadHome({
      oorva_brand: true,
      oorva_home_ux: true,
      unified_search: true,
    }, [activeBooking]);
    const nodes = allElements(tree);
    const locationIndex = nodes.findIndex((element) =>
      element.type === 'Pressable' && String(element.props.accessibilityLabel).startsWith('Service location:'));
    const activeIndex = nodes.findIndex((element) =>
      element.type === 'Card' && String(element.props.accessibilityLabel).startsWith('Active booking'));
    const searchIndex = nodes.findIndex((element) => element.type === 'SearchField');
    const familyIndex = nodes.findIndex((element) =>
      element.type === 'TileGrid' && element.props.testID === 'home-pillar-grid');
    const popularIndex = nodes.findIndex((element) => element.type === 'ChipRow');
    const ratedIndex = nodes.findIndex((element) =>
      element.type === 'Section' && element.props.title === 'Top rated in City A');
    const trustIndex = nodes.findIndex((element) => element.type === 'TrustStrip');
    const order = [locationIndex, activeIndex, searchIndex, familyIndex, popularIndex, ratedIndex, trustIndex];

    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((left, right) => left - right));
    expect(mockRuntime.identityContexts).toContain('home');

    const { router } = require('expo-router') as { router: { push: jest.Mock } };
    (nodes[activeIndex]!.props.onPress as () => void)();
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'booking-1' } });
  });

  it('F-03 creator drilldown lists Choose a service before the active booking, search and AI at 320 px', async () => {
    mockRuntime.identitySource = 'bundled';
    mockRuntime.aiAssistantEnabled = true;
    const activeBooking = {
      id: 'booking-1',
      status: 'confirmed',
      categories: { name: 'Portrait shoot', slug: 'portrait' },
      providers: { city: 'City A' },
      archetype: 'inspect_quote',
    };
    const flags = { oorva_brand: true, oorva_home_ux: true, unified_search: true, ai_assistant: true };
    const creatorCatalogue = {
      ...catalogue('city-a-service'),
      verticals: [{ slug: 'creators', label: 'Creators', categories: [] }],
    } as Catalogue;
    const drilldownNodes = async (creatorCx: boolean, homeFlags: Record<string, boolean> = flags) => {
      mockRuntime.creatorCx = creatorCx;
      mockRuntime.hookIndex = 0;
      mockRuntime.states = [];
      mockRuntime.load = null;
      getCatalogue.mockResolvedValue(creatorCatalogue);
      listTopRated.mockResolvedValue([{ id: 'rated-provider' }]);
      listMyBookings.mockResolvedValue([activeBooking]);
      renderHome(homeFlags);
      await mockRuntime.load!({ isCurrent: () => true });
      renderHome(homeFlags);
      mockRuntime.states[SELECTED_FAMILY_SLOT] = 'creative-events';
      return allElements(renderHome(homeFlags));
    };

    const nodes = await drilldownNodes(true);
    const choicesIndex = nodes.findIndex((element) =>
      element.type === 'Section' && element.props.title === 'Choose a service');
    const activeIndex = nodes.findIndex((element) =>
      element.type === 'Card' && String(element.props.accessibilityLabel).startsWith('Active booking'));
    const searchIndex = nodes.findIndex((element) => element.type === 'SearchField');
    const aiIndex = nodes.findIndex((element) =>
      element.type === 'Pressable' && element.props.accessibilityLabel === 'Ask Oorva AI');

    expect(choicesIndex).toBeGreaterThanOrEqual(0);
    expect([activeIndex, searchIndex, aiIndex].every((index) => index >= 0)).toBe(true);
    expect(choicesIndex).toBeLessThan(activeIndex);
    expect(activeIndex).toBeLessThan(searchIndex);
    expect(searchIndex).toBeLessThan(aiIndex);

    const legacyNodes = await drilldownNodes(false);
    const legacyChoices = legacyNodes.findIndex((element) =>
      element.type === 'Section' && element.props.title === 'Choose a service');
    const legacyActive = legacyNodes.findIndex((element) =>
      element.type === 'Card' && String(element.props.accessibilityLabel).startsWith('Active booking'));
    expect(legacyActive).toBeLessThan(legacyChoices);

    const stripLabel = (element: { type: unknown; props: Record<string, unknown> }) =>
      element.type === 'Pressable' && String(element.props.accessibilityLabel).startsWith('Active booking');
    const discoveryFlags = { ...flags, oorva_cx_discovery: true };
    const discoveryNodes = await drilldownNodes(true, discoveryFlags);
    const discoveryChoices = discoveryNodes.findIndex((element) =>
      element.type === 'Section' && element.props.title === 'Choose a service');
    const discoveryStrip = discoveryNodes.findIndex(stripLabel);
    expect(discoveryChoices).toBeGreaterThanOrEqual(0);
    expect(discoveryStrip).toBeGreaterThan(discoveryChoices);

    const legacyDiscovery = await drilldownNodes(false, discoveryFlags);
    expect(legacyDiscovery.findIndex(stripLabel)).toBeLessThan(legacyDiscovery.findIndex((element) =>
      element.type === 'Section' && element.props.title === 'Choose a service'));
  });

  it('MK-HOME-single-AI keeps one AI entry in the shared hub and removes it when AI is off', async () => {
    mockRuntime.aiAssistantEnabled = true;
    const flags = {
      oorva_brand: true,
      oorva_home_ux: true,
      unified_search: true,
      ai_assistant: true,
    };
    const tree = await loadHome(flags);
    const nodes = allElements(tree);
    const searchIndices = nodes.flatMap((element, index) => element.type === 'SearchField' ? [index] : []);
    const aiIndices = nodes.flatMap((element, index) =>
      element.type === 'Pressable' && element.props.accessibilityLabel === 'Ask Oorva AI' ? [index] : []);

    expect(searchIndices).toHaveLength(1);
    expect(aiIndices).toHaveLength(1);
    expect(searchIndices[0]!).toBeLessThan(aiIndices[0]!);

    const { router } = require('expo-router') as { router: { push: jest.Mock } };
    (nodes[aiIndices[0]!]!.props.onPress as () => void)();
    expect(router.push).toHaveBeenCalledWith('/assistant');

    const aiOffTree = renderHome({ ...flags, ai_assistant: false });
    expect(allElements(aiOffTree).filter((element) =>
      element.type === 'Pressable' && element.props.accessibilityLabel === 'Ask Oorva AI')).toHaveLength(0);
    expect(elements(aiOffTree, 'SearchField')).toHaveLength(1);

    mockRuntime.pillars = [];
    const familyOffTree = renderHome(flags);
    expect(allElements(familyOffTree).filter((element) =>
      element.type === 'Pressable' && element.props.accessibilityLabel === 'Ask Oorva AI')).toHaveLength(0);
  });

  it('MK-HOME-logo hides the home BrandLogo under oorva_home_ux and keeps it otherwise', async () => {
    mockRuntime.identitySource = 'bundled';
    const isLogo = (element: React.ReactElement<Record<string, unknown>>) =>
      typeof element.type === 'function' && element.type.name === 'OorvaHomeBrandLogo';
    const uxOnNodes = allElements(renderHome({ oorva_brand: true, oorva_home_ux: true, unified_search: true }));
    expect(uxOnNodes.filter(isLogo)).toHaveLength(0);

    const uxOffNodes = allElements(renderHome({ oorva_brand: true, oorva_home_ux: false, unified_search: true }));
    expect(uxOffNodes.filter(isLogo)).toHaveLength(1);
  });

  it('MK-HOME-leaf-parent-off does not select Oorva composition without the brand parent', async () => {
    const activeBooking = {
      id: 'booking-1',
      status: 'confirmed',
      categories: { name: 'Boiler repair', slug: 'city-a-service' },
    };
    const brandOffTree = await loadHome({
      oorva_brand: false,
      oorva_home_ux: true,
      unified_search: true,
    }, [activeBooking]);
    const brandOffNodes = allElements(brandOffTree);
    const brandOffSearch = brandOffNodes.findIndex((element) => element.type === 'SearchField');
    const brandOffActive = brandOffNodes.findIndex((element) =>
      element.type === 'Card' && String(element.props.accessibilityLabel).startsWith('Active booking'));
    expect(brandOffSearch).toBeLessThan(brandOffActive);

    mockRuntime.identitySource = 'bundled';
    const leafOffTree = await loadHome({
      oorva_brand: true,
      oorva_home_ux: false,
      unified_search: true,
    }, [activeBooking]);
    const leafOffNodes = allElements(leafOffTree);
    const leafOffSearch = leafOffNodes.findIndex((element) => element.type === 'SearchField');
    const leafOffActive = leafOffNodes.findIndex((element) =>
      element.type === 'Card' && String(element.props.accessibilityLabel).startsWith('Active booking'));
    expect(leafOffSearch).toBeLessThan(leafOffActive);
  });
});

function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (!ReactRuntime.isValidElement(node)) return '';
  return textOf((node as React.ReactElement<{ children?: unknown }>).props.children);
}

function signature(tree: unknown): string[] {
  return allElements(tree).map((element) => {
    const type = typeof element.type === 'string' ? element.type : (element.type as { name?: string }).name;
    return [
      type,
      element.props.accessibilityLabel ?? '',
      element.props.placeholder ?? '',
      element.props.numberOfLines ?? '',
    ].join('|');
  });
}

const cxActiveBooking = {
  id: 'booking-1',
  status: 'confirmed',
  categories: { name: 'Boiler repair', slug: 'city-a-service' },
  providers: { city: 'City A' },
  archetype: 'inspect_quote',
};
const cxFlags = {
  oorva_brand: true,
  oorva_home_ux: true,
  oorva_cx_discovery: true,
  unified_search: true,
};
const isActiveStrip = (element: React.ReactElement<Record<string, unknown>>) =>
  element.type === 'Pressable' && String(element.props.accessibilityLabel).startsWith('Active booking');
const isActiveCard = (element: React.ReactElement<Record<string, unknown>>) =>
  element.type === 'Card' && String(element.props.accessibilityLabel).startsWith('Active booking');

describe('HomeV2 CX discovery (oorva_brand and oorva_cx_discovery)', () => {
  it('orders location, search, then the compact active strip, with no full active card', async () => {
    const nodes = allElements(await loadHome(cxFlags, [cxActiveBooking]));
    const location = nodes.findIndex((element) =>
      element.type === 'Pressable' && String(element.props.accessibilityLabel).startsWith('Service location:'));
    const search = nodes.findIndex((element) => element.type === 'SearchField');
    const strip = nodes.findIndex(isActiveStrip);

    expect(nodes.some(isActiveCard)).toBe(false);
    expect(location).toBeGreaterThanOrEqual(0);
    expect(location).toBeLessThan(search);
    expect(search).toBeLessThan(strip);
  });

  it('routes the compact active strip to the same booking destination', async () => {
    const nodes = allElements(await loadHome(cxFlags, [cxActiveBooking]));
    const { router } = require('expo-router') as { router: { push: jest.Mock } };
    (nodes.find(isActiveStrip)!.props.onPress as () => void)();
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'booking-1' } });
  });

  it('keeps the full active card and no strip when oorva_cx_discovery is off', async () => {
    const nodes = allElements(await loadHome({ ...cxFlags, oorva_cx_discovery: false }, [cxActiveBooking]));
    expect(nodes.some(isActiveCard)).toBe(true);
    expect(nodes.some(isActiveStrip)).toBe(false);
  });

  it('renders the same tree as an absent switch when oorva_cx_discovery is off', async () => {
    const { oorva_cx_discovery: _ignored, ...absent } = cxFlags;
    const off = await loadHome({ ...cxFlags, oorva_cx_discovery: false }, [cxActiveBooking]);
    const absentTree = await loadHome(absent, [cxActiveBooking]);
    expect(signature(off)).toEqual(signature(absentTree));
  });

  it('renders the same tree with oorva_cx_discovery on or off when oorva_brand is off', async () => {
    const brandOff = { ...cxFlags, oorva_brand: false };
    const on = await loadHome(brandOff, [cxActiveBooking]);
    const off = await loadHome({ ...brandOff, oorva_cx_discovery: false }, [cxActiveBooking]);
    expect(signature(on)).toEqual(signature(off));
    expect(allElements(on).some(isActiveStrip)).toBe(false);
  });

  it('shortens the search prompt only below 360 px under the gate', async () => {
    mockRuntime.width = 320;
    const narrow = await loadHome(cxFlags);
    expect(elements(narrow, 'SearchField').map((element) => element.props.placeholder)).toEqual(['Search services']);

    mockRuntime.width = 390;
    const wide = await loadHome(cxFlags);
    expect(elements(wide, 'SearchField').map((element) => element.props.placeholder)).toEqual(['home.searchPlaceholder']);

    mockRuntime.width = 320;
    const off = await loadHome({ ...cxFlags, oorva_cx_discovery: false });
    expect(elements(off, 'SearchField').map((element) => element.props.placeholder)).toEqual(['home.searchPlaceholder']);
  });

  it('does not clip the location name under the gate and keeps today line caps otherwise', async () => {
    const locationLines = (tree: unknown) =>
      elements(tree, 'Text')
        .filter((element) => textOf(element) === 'City A')
        .map((element) => element.props.numberOfLines);

    expect(locationLines(await loadHome(cxFlags))).toEqual([undefined]);
    expect(locationLines(await loadHome({ ...cxFlags, oorva_cx_discovery: false }))).toContain(2);
    expect(locationLines(await loadHome({ ...cxFlags, oorva_brand: false, oorva_home_ux: false, oorva_cx_discovery: false }))).toContain(1);
  });
});
