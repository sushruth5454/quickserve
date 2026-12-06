import type React from 'react';
import type { Category } from '../../../lib/types';
import type { CataloguePackage } from '../api';

const mockRuntime: {
  city: string;
  slug: string;
  name: string;
  hookIndex: number;
  states: unknown[];
  load: ((guard: { isCurrent: () => boolean }) => Promise<void>) | null;
  flagsOn: string[];
} = { city: 'City A', slug: 'cleaning', name: 'Cleaning', hookIndex: 0, states: [], load: null, flagsOn: [] };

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

jest.mock('react-native', () => ({ View: 'View' }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('../../../components/market/ListingCard', () => ({ ListingCard: 'ListingCard' }));
jest.mock('../../../branding/useBrandIdentity', () => ({
  useBrandIdentity: () => ({ displayName: 'Oorva', tagline: null, source: 'bundled' }),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  FadeInDown: { delay: jest.fn().mockReturnThis(), duration: jest.fn().mockReturnThis() },
}));
jest.mock('expo-router', () => ({
  router: { navigate: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => ({ slug: mockRuntime.slug, name: mockRuntime.name }),
}));
jest.mock('../../../components/ProviderCard', () => ({ ProviderCard: 'ProviderCard' }));
jest.mock('../../../lib/haptics', () => ({ haptics: { select: jest.fn() } }));
jest.mock('../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({ isOn: (key: string) => mockRuntime.flagsOn.includes(key) }),
}));
jest.mock('../../../i18n', () => ({ useT: () => (key: string) => key }));
jest.mock('../../../components/ui', () => ({
  Badge: 'Badge',
  Button: 'Button',
  Card: 'Card',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  Header: 'Header',
  Screen: 'Screen',
  Section: 'Section',
  Skeleton: 'Skeleton',
  SkeletonProviderCard: 'SkeletonProviderCard',
  Text: 'Text',
}));
jest.mock('../../../lib/api', () => ({ searchProviders: jest.fn() }));
jest.mock('../../../lib/locationContext', () => ({
  useSelectedLocation: () => ({
    location: { city: mockRuntime.city },
    coords: { lat: 10, lng: mockRuntime.city === 'City A' ? 20 : 30 },
  }),
}));
jest.mock('../../../theme', () => ({
  useTheme: () => ({
    spacing: { md: 16, lg: 24 },
    radii: { lg: 16 },
    colors: { primarySoft: 'primarySoft', primaryText: 'primaryText' },
  }),
}));
jest.mock('../../booking/packages/PackageCard', () => ({ PackageCard: 'PackageCard' }));
jest.mock('../../booking/packages/packageModel', () => ({ canPayInstantly: () => true }));
jest.mock('../api', () => ({
  getCatalogueCategory: jest.fn(),
  listCataloguePackages: jest.fn(),
}));
jest.mock('../../../lib/useEntityRefresh', () => ({
  useEntityRefresh: (load: (guard: { isCurrent: () => boolean }) => Promise<void>) => {
    mockRuntime.load = load;
    return { refreshing: false, refresh: () => load({ isCurrent: () => true }) };
  },
}));

const ReactRuntime = require('react') as typeof import('react');
const { getCatalogueCategory, listCataloguePackages } = require('../api') as {
  getCatalogueCategory: jest.Mock;
  listCataloguePackages: jest.Mock;
};
const { ArchetypeCategory } = require('../ArchetypeCategory') as typeof import('../ArchetypeCategory');
const { default: CategoryDetailScreen } = require('../../marketplaceScreens/CategoryDetailScreen') as {
  default: () => React.ReactElement<{ header: React.ReactElement<{ title: string }> }>;
};

function category(): Category {
  return {
    id: 'category-fixed',
    slug: 'cleaning',
    name: 'Cleaning',
    archetype: 'fixed',
  } as Category;
}

function packageFor(providerName: string): CataloguePackage {
  return {
    package: { id: `package-${providerName}`, active: true, price_type: 'fixed', price: 500, price_min: null, sort_order: 1 },
    providerName,
    providerServiceId: `service-${providerName}`,
    providerId: `provider-${providerName}`,
    city: mockRuntime.city,
    providerOnline: true,
    providerPaused: false,
    rating: 5,
    ratingCount: 1,
  } as unknown as CataloguePackage;
}

function renderCategory() {
  mockRuntime.hookIndex = 0;
  return ArchetypeCategory({ category: category() });
}

function renderCategoryDetailScreen() {
  mockRuntime.hookIndex = 0;
  return CategoryDetailScreen();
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  mockRuntime.city = 'City A';
  mockRuntime.slug = 'cleaning';
  mockRuntime.name = 'Cleaning';
  mockRuntime.hookIndex = 0;
  mockRuntime.states = [];
  mockRuntime.load = null;
  mockRuntime.flagsOn = [];
  getCatalogueCategory.mockReset();
  getCatalogueCategory.mockResolvedValue(null);
  listCataloguePackages.mockReset();
});

describe('CategoryDetailScreen route host', () => {
  it('MK-S40-host-uses-route-slug-and-city-for-category-loads', async () => {
    mockRuntime.slug = 'route-cleaning';
    mockRuntime.name = 'Route cleaning';

    const screen = renderCategoryDetailScreen();
    await mockRuntime.load!({ isCurrent: () => true });

    const actual = {
      title: screen.props.header.props.title,
      categoryCalls: getCatalogueCategory.mock.calls,
    };
    const expected = {
      title: 'Route cleaning',
      categoryCalls: [['route-cleaning', 'City A']],
    };
    expect(JSON.stringify(actual)).toBe(JSON.stringify(expected));
  });
});

describe('ArchetypeCategory freshness', () => {
  it('MK-FRESH-city-race never displays a slower prior-city package result', async () => {
    const cityA = deferred<CataloguePackage[]>();
    const cityB = deferred<CataloguePackage[]>();
    listCataloguePackages.mockImplementation((slug: string, city: string) =>
      city === 'City A' ? cityA.promise : cityB.promise);

    renderCategory();
    let activeA = true;
    const pendingA = mockRuntime.load!({ isCurrent: () => activeA });

    mockRuntime.city = 'City B';
    renderCategory();
    activeA = false;
    const pendingB = mockRuntime.load!({ isCurrent: () => true });
    cityB.resolve([packageFor('City B Provider')]);
    await pendingB;
    cityA.resolve([packageFor('City A Provider')]);
    await pendingA;

    const cards = elements(renderCategory(), 'PackageCard');
    expect(cards.map((card) => card.props.providerName)).toEqual(['City B Provider']);
  });
});

describe('ArchetypeCategory Oorva discovery gate', () => {
  const proposalCategory = () => ({ ...category(), archetype: 'proposal' }) as Category;

  function renderProposal() {
    const wrapper = ArchetypeCategory({ category: proposalCategory() }) as React.ReactElement<{ category: Category }>;
    mockRuntime.states = [];
    mockRuntime.hookIndex = 0;
    const render = wrapper.type as (props: { category: Category }) => React.ReactElement;
    return render(wrapper.props);
  }

  it('keeps legacy proposal label when oorva_cx_discovery is off', () => {
    const screen = renderProposal();
    const titles = elements(screen, 'Button').map((button) => button.props.title);
    expect(titles).toContain('Get proposals from several pros');
    expect(titles).not.toContain('Compare proposals');
  });

  it('names the proposal path as the primary action when oorva_brand and oorva_cx_discovery are on', () => {
    mockRuntime.flagsOn = ['oorva_brand', 'oorva_cx_discovery'];
    const screen = renderProposal();
    const buttons = elements(screen, 'Button');
    const compare = buttons.find((button) => button.props.title === 'Compare proposals');
    expect(compare?.props.variant).toBe('primary');
  });
});

describe('ArchetypeCategory catalogue package copy (oorva_cx_discovery)', () => {
  function quotePackage(): CataloguePackage {
    return {
      package: {
        id: 'package-quote', title: 'Quote package', active: true, price_type: 'quote', price: null,
        price_min: null, price_max: null, unit: 'session', sort_order: 1, turnaround_days: 0, revisions_included: 0,
      },
      providerName: 'Quote Provider', providerServiceId: 'service-quote', providerId: 'provider-quote',
      city: 'City A', providerOnline: true, providerPaused: false, rating: 0, ratingCount: 0,
    } as unknown as CataloguePackage;
  }

  function findCatalogueCards(node: unknown): Array<React.ReactElement<{ item: CataloguePackage; actionLabel: string }>> {
    if (Array.isArray(node)) return node.flatMap(findCatalogueCards);
    if (!ReactRuntime.isValidElement(node)) return [];
    const element = node as React.ReactElement<{ children?: unknown }>;
    const own = typeof element.type === 'function' && element.type.name === 'CataloguePackageCard'
      ? [element as React.ReactElement<{ item: CataloguePackage; actionLabel: string }>]
      : [];
    return [...own, ...findCatalogueCards(element.props.children)];
  }

  function renderQuotePackageCard(): string {
    mockRuntime.flagsOn = ['oorva_catalogue_ux', 'oorva_brand', 'oorva_cx_discovery'];
    mockRuntime.states = [{ scope: JSON.stringify(['cleaning', 'City A']), packages: [quotePackage()] }, null];
    mockRuntime.hookIndex = 0;
    const screen = ArchetypeCategory({ category: category() });
    const cards = findCatalogueCards(screen);
    const card = cards[0];
    if (!card) throw new Error('CataloguePackageCard not rendered');
    const render = card.type as (props: unknown) => React.ReactElement;
    return JSON.stringify(render(card.props));
  }

  it('shows quote-priced packages as "Price on request" without a unit suffix and hides zero chips', () => {
    const rendered = renderQuotePackageCard();
    expect(rendered).toContain('Price on request');
    expect(rendered).not.toContain('per session');
    expect(rendered).not.toContain('0 revisions');
    expect(rendered).not.toContain('0 day delivery');
  });
});
