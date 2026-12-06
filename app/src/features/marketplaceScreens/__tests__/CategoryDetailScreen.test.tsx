import type React from 'react';

const mockRuntime: {
  hookIndex: number;
  states: unknown[];
  flagsOn: string[];
} = { hookIndex: 0, states: [], flagsOn: [] };

const mockApplyUpdate = (next: unknown, current: unknown): unknown => (
  typeof next === 'function' ? (next as (value: unknown) => unknown)(current) : next
);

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
          mockRuntime.states[index] = mockApplyUpdate(next, mockRuntime.states[index]);
        },
      ];
    },
  };
});

jest.mock('react-native', () => ({
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: unknown) => styles },
  Switch: 'Switch',
  View: 'View',
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  FadeInDown: { delay: jest.fn().mockReturnThis(), duration: jest.fn().mockReturnThis() },
}));
jest.mock('expo-router', () => ({
  router: { navigate: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => ({ slug: 'cleaning', name: 'Cleaning' }),
}));
jest.mock('../../../branding/useBrandIdentity', () => ({
  useBrandIdentity: () => ({ displayName: 'Oorva', tagline: null, source: 'bundled' }),
}));
jest.mock('../../../components/ProviderCard', () => ({
  ProviderCard: 'ProviderCard',
  skillLabel: { skilled: 'Skilled', expert: 'Expert', certified: 'Certified' },
}));
jest.mock('../../../components/market/ListingCard', () => ({ ListingCard: 'ListingCard' }));
jest.mock('../../../components/ui', () => ({
  BottomSheet: 'BottomSheet',
  Button: 'Button',
  Card: 'Card',
  Chip: 'Chip',
  Dot: 'Dot',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  Header: 'Header',
  IconButton: 'IconButton',
  Screen: 'Screen',
  SkeletonProviderCard: 'SkeletonProviderCard',
  Text: 'Text',
}));
jest.mock('../../../lib/api', () => ({ listCategories: jest.fn(), searchProviders: jest.fn() }));
jest.mock('../../../lib/config', () => ({ aiAssistantEnabled: false }));
jest.mock('../../catalogue/api', () => ({ getCatalogueCategory: jest.fn() }));
jest.mock('../../catalogue/ArchetypeCategory', () => ({ ArchetypeCategory: 'ArchetypeCategory' }));
jest.mock('../../../lib/haptics', () => ({ haptics: { select: jest.fn() } }));
jest.mock('../../../lib/locationContext', () => ({
  useSelectedLocation: () => ({
    location: { city: 'City A', area: 'Area A' },
    coords: { lat: 10, lng: 20 },
  }),
}));
jest.mock('../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({ isOn: (key: string) => mockRuntime.flagsOn.includes(key) }),
}));
jest.mock('../../../lib/money', () => ({
  formatINR: (paise: number) => `Rs ${paise}`,
  rupeesToPaise: (rupees: number) => rupees * 100,
}));
jest.mock('../../../theme', () => ({
  useTheme: () => ({ spacing: { sm: 4, md: 8, lg: 12, xl: 16 }, colors: {} }),
}));
jest.mock('../../../i18n', () => ({ useT: () => (key: string) => key }));
jest.mock('../../../lib/useEntityRefresh', () => ({
  useEntityRefresh: () => ({ refreshing: false, refresh: jest.fn() }),
}));

const ReactRuntime = require('react') as typeof import('react');
const { default: CategoryDetailScreen } = require('../CategoryDetailScreen') as {
  default: () => React.ReactElement<{ key?: string }>;
};

const DEFAULT_FILTERS = { sort: 'recommended', minRating: null, skillLevel: null, maxVisitFee: null, onlineOnly: false };
const FILTERED = { ...DEFAULT_FILTERS, minRating: 4 };
const CONTROLLER_SCOPE = JSON.stringify(['cleaning', 'City A']);
const INSPECT_SCOPE = JSON.stringify(['cleaning', 'City A', 10, 20, FILTERED]);

function provider(id: string) {
  return {
    provider_service_id: `service-${id}`,
    provider_id: `provider-${id}`,
    full_name: `Pro ${id}`,
    skill_level: 'expert',
    rating_avg: 4.5,
    rating_count: 3,
    is_online: true,
    visit_fee: 199,
    years_experience: 4,
    jobs_completed: 12,
    distance_km: 1.2,
  };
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

function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (!ReactRuntime.isValidElement(node)) return '';
  return textOf((node as React.ReactElement<{ children?: unknown }>).props.children);
}

// Renders the inspect-quote branch: the controller is seeded with a non-catalogue
// category, then InspectQuoteCategory's hooks are seeded in declaration order
// (filters, draft, draftCount, results, category, failure, sheet).
function renderInspectQuote(flagsOn: string[], rows = [provider('a'), provider('b')]) {
  mockRuntime.flagsOn = flagsOn;
  mockRuntime.states = [{ scope: CONTROLLER_SCOPE, value: { archetype: null, id: 'cat-1', name: 'Cleaning' } }];
  mockRuntime.hookIndex = 0;
  const branch = CategoryDetailScreen();
  mockRuntime.states = [
    FILTERED,
    FILTERED,
    null,
    { scope: INSPECT_SCOPE, value: rows },
    { scope: INSPECT_SCOPE, value: null },
    null,
    null,
  ];
  mockRuntime.hookIndex = 0;
  return (branch.type as unknown as () => React.ReactElement)();
}

beforeEach(() => {
  mockRuntime.flagsOn = [];
  mockRuntime.states = [];
  mockRuntime.hookIndex = 0;
});

describe('CategoryDetailScreen filter summary (oorva_cx_discovery)', () => {
  it('shows the active-filter summary and a Clear filters action by default', () => {
    const rendered = renderInspectQuote(['oorva_brand', 'oorva_cx_discovery']);
    const summary = elements(rendered, 'Text').map(textOf).join('|');
    const clear = elements(rendered, 'Button').find((button) => button.props.title === 'Clear filters');

    expect(summary).toContain('1 filter applied · 2 pros');
    expect(clear).toBeDefined();
  });

  it('omits the summary and Clear filters button when oorva_cx_discovery is OFF', () => {
    const rendered = renderInspectQuote(['oorva_brand']);
    const summary = elements(rendered, 'Text').map(textOf).join('|');
    const clear = elements(rendered, 'Button').find((button) => button.props.title === 'Clear filters');

    expect(summary).not.toContain('filter applied');
    expect(clear).toBeUndefined();
  });

  it('omits the summary and Clear filters button when oorva_brand is OFF', () => {
    const rendered = renderInspectQuote(['oorva_cx_discovery']);
    const clear = elements(rendered, 'Button').find((button) => button.props.title === 'Clear filters');

    expect(clear).toBeUndefined();
  });
});
