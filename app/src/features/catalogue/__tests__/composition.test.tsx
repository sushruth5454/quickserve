import type React from 'react';
import type { Category, ProviderSearchResult, SearchFilters } from '../../../lib/types';
import type { TopRatedProvider } from '../../../lib/apiTypes';
import type { CataloguePackage } from '../api';

jest.mock('../../../branding/useBrandIdentity', () => ({
  useBrandIdentity: () => ({ displayName: 'Oorva', tagline: null, source: 'bundled' }),
}));

const mockRuntime = {
  hookIndex: 0,
  states: [] as unknown[],
  pending: [] as Promise<unknown>[],
  loadedContexts: new Set<string>(),
  features: { oorva_brand: true, oorva_catalogue_ux: true } as Record<string, unknown>,
  category: null as Category | null,
  providers: [] as ProviderSearchResult[],
  ranked: [] as TopRatedProvider[],
  packages: [] as unknown[],
  params: { slug: 'cleaning', name: 'Cleaning' },
  city: 'Hyderabad',
  role: 'guest',
};

jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    useCallback: (callback: (...args: never[]) => unknown) => callback,
    useEffect: () => undefined,
    useRef: (initial: unknown) => {
      const index = mockRuntime.hookIndex++;
      if (mockRuntime.states[index] === undefined) mockRuntime.states[index] = { current: initial };
      return mockRuntime.states[index];
    },
    useState: (initial: unknown) => {
      const index = mockRuntime.hookIndex++;
      if (mockRuntime.states[index] === undefined) mockRuntime.states[index] = initial;
      return [
        mockRuntime.states[index],
        (next: unknown) => {
          mockRuntime.states[index] = typeof next === 'function'
            ? (next as (mockPrevious: unknown) => unknown)(mockRuntime.states[index])
            : next;
        },
      ];
    },
  };
});

jest.mock('react-native', () => ({
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { hairlineWidth: 1 },
  Switch: 'Switch',
  View: 'View',
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  FadeInDown: { delay: () => ({ duration: () => undefined }) },
}));
jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
  MaterialCommunityIcons: 'MaterialCommunityIcons',
}));
jest.mock('expo-router', () => ({
  router: { navigate: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => mockRuntime.params,
}));
jest.mock('../../../components/ui', () => ({
  Avatar: 'Avatar',
  Badge: 'Badge',
  BottomSheet: 'BottomSheet',
  Button: 'Button',
  Card: 'Card',
  Chip: 'Chip',
  Dot: 'Dot',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  Header: 'Header',
  IconButton: 'IconButton',
  InlineAlert: 'InlineAlert',
  RatingStars: 'RatingStars',
  Screen: 'Screen',
  Section: 'Section',
  Skeleton: 'Skeleton',
  SkeletonProviderCard: 'SkeletonProviderCard',
  Text: 'Text',
  hashHue: () => 1,
  lighten: () => '#fff',
}));
jest.mock('../../../components/market/ListingCard', () => ({ ListingCard: 'ListingCard' }));
jest.mock('../../booking/packages/PackageCard', () => ({ PackageCard: 'PackageCard' }));
jest.mock('../../../lib/api', () => ({
  listCategories: jest.fn(async () => mockRuntime.category ? [mockRuntime.category] : []),
  listTopRated: jest.fn(async () => mockRuntime.ranked),
  searchProviders: jest.fn(async (_slug: string, _coords: unknown, _filters: SearchFilters) => mockRuntime.providers),
}));
jest.mock('../api', () => ({
  getCatalogueCategory: jest.fn(async () => mockRuntime.category),
  listCataloguePackages: jest.fn(async () => mockRuntime.packages),
}));
jest.mock('../../../lib/featureFlags', () => {
  const { isFeatureOn } = jest.requireActual<typeof import('../../../lib/featureFlagModel')>(
    '../../../lib/featureFlagModel',
  );
  return {
    useAppFeatureFlags: () => ({
      isOn: (key: string) => isFeatureOn(mockRuntime.features, key),
    }),
  };
});
jest.mock('../../../lib/locationContext', () => ({
  useSelectedLocation: () => ({
    coords: { lat: 17.385, lng: 78.4867 },
    location: { area: 'Madhapur', city: mockRuntime.city },
  }),
}));
jest.mock('../../../lib/useEntityRefresh', () => ({
  useEntityRefresh: (load: (guard: { isCurrent: () => boolean }) => Promise<unknown>, options: { contextKey: string; enabled?: boolean }) => {
    if (options.enabled !== false && !mockRuntime.loadedContexts.has(options.contextKey)) {
      mockRuntime.loadedContexts.add(options.contextKey);
      mockRuntime.pending.push(load({ isCurrent: () => true }));
    }
    return {
      refreshing: false,
      refresh: () => load({ isCurrent: () => true }),
    };
  },
}));
jest.mock('../../../lib/config', () => ({ aiAssistantEnabled: false }));
jest.mock('../../../lib/haptics', () => ({ haptics: { select: jest.fn() } }));
jest.mock('../../../i18n', () => ({ useT: () => (key: string) => key }));
jest.mock('../../../theme', () => ({
  categoryGlyphTints: new Proxy({}, { get: () => ({ light: '#123', dark: '#fff' }) }),
  useTheme: () => ({
    dark: false,
    minTouch: 44,
    radii: { lg: 12, md: 8, pill: 999 },
    shadows: { md: {} },
    spacing: { xs: 4, sm: 8, md: 16, lg: 24 },
    colors: {
      bg: '#fff',
      border: '#ddd',
      borderStrong: '#bbb',
      muted: '#777',
      onPrimary: '#fff',
      outline: '#aaa',
      primary: '#123',
      primaryText: '#123',
      star: '#ca0',
      success: '#080',
      surface: '#fff',
      surfaceAlt: '#eee',
      surfaceRaised: '#ddd',
      text: '#111',
      textSecondary: '#444',
    },
  }),
}));

const ReactRuntime = require('react') as typeof import('react');
const { router } = require('expo-router') as { router: { navigate: jest.Mock; push: jest.Mock } };
const { listTopRated } = require('../../../lib/api') as { listTopRated: jest.Mock };
const { listCataloguePackages } = require('../api') as { listCataloguePackages: jest.Mock };
const { ArchetypeCategory, cataloguePackageAction } = require('../ArchetypeCategory') as typeof import('../ArchetypeCategory');
const { iconForCategory } = require('../../../components/CategoryIcon') as typeof import('../../../components/CategoryIcon');
const { TopRatedCard, TopRatedRow } = require('../../../components/TopRatedCard') as typeof import('../../../components/TopRatedCard');
const { default: CategoryDetailScreen } = require('../../marketplaceScreens/CategoryDetailScreen') as typeof import('../../marketplaceScreens/CategoryDetailScreen');
const { default: TopRatedScreen } = require('../../marketplaceScreens/TopRatedScreen') as typeof import('../../marketplaceScreens/TopRatedScreen');

const disabledFlagCases: Array<[string, Record<string, unknown>]> = [
  ['leaf OFF', { oorva_brand: true, oorva_catalogue_ux: false }],
  ['parent OFF', { oorva_brand: false, oorva_catalogue_ux: true }],
];

const themeCategory = (archetype: Category['archetype']): Category => ({
  id: `category-${archetype}`,
  slug: archetype === 'proposal' ? 'bridal-makeup' : 'cleaning',
  name: archetype === 'proposal' ? 'Bridal makeup' : 'Cleaning',
  icon: 'sparkles',
  pricing_mode: 'quote',
  sort_order: 1,
  vertical: archetype === 'proposal' ? 'beauty' : 'home-services',
  archetype,
});

const provider = {
  provider_service_id: 'service-1',
  provider_id: 'provider-1',
  full_name: 'A real provider name',
  avatar_url: null,
  visit_fee: 35000,
  rating_avg: 4.8,
  rating_count: 12,
  jobs_completed: 37,
  years_experience: 8,
  distance_km: 2.4,
  is_online: true,
  skill_level: 'certified',
} as unknown as ProviderSearchResult;

const rankedProvider = {
  id: 'provider-1',
  city: 'Hyderabad',
  rating_avg: 4.8,
  rating_count: 12,
  jobs_completed: 37,
  years_experience: 8,
  is_online: true,
  on_leave_until: null,
  profiles: { full_name: 'A real provider name', avatar_url: null },
  private_payout_reference: 'private-only-fixture',
  provider_services: [{
    id: 'service-1',
    visit_fee: 35000,
    skill_level: 'certified',
    active: true,
    categories: { name: 'Home Tutor', slug: 'home-tutor', archetype: 'inspect_quote', sort_order: 1 },
    service_packages: [],
  }],
} as unknown as TopRatedProvider;

function packageItem(category: Category, overrides: Record<string, unknown> = {}) {
  return {
    package: {
      id: 'package-1',
      title: 'Math tutoring',
      description: 'One-to-one lessons',
      price_type: 'fixed',
      price: 120000,
      price_min: null,
      price_max: null,
      unit: 'session',
      duration_min: 60,
      turnaround_days: null,
      revisions_included: 0,
      usage_rights: null,
      travel_included_km: 0,
      deliverables: [],
      inclusions: ['One hour lesson'],
      qty_min: 1,
      qty_max: 1,
    },
    providerServiceId: 'service-1',
    providerId: 'provider-1',
    providerName: 'A real provider name',
    city: 'Hyderabad',
    providerOnline: true,
    providerPaused: false,
    rating: 4.8,
    ratingCount: 12,
    category,
    ...overrides,
  } as unknown as CataloguePackage;
}

function findElements(node: unknown, type: string): Array<React.ReactElement<Record<string, unknown>>> {
  if (Array.isArray(node)) return node.flatMap((child) => findElements(child, type));
  if (!ReactRuntime.isValidElement(node)) return [];
  const element = node as React.ReactElement<Record<string, unknown>>;
  return [
    ...(element.type === type ? [element] : []),
    ...findElements(element.props.children, type),
    ...findElements(element.props.header, type),
  ];
}

function textContent(node: unknown): string {
  if (Array.isArray(node)) return node.map(textContent).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (ReactRuntime.isValidElement(node)) {
    return textContent((node as React.ReactElement<Record<string, unknown>>).props.children);
  }
  return '';
}

function renderNode(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(renderNode);
  if (!ReactRuntime.isValidElement(node)) return node;
  const element = node as React.ReactElement<Record<string, unknown>>;
  if (typeof element.type === 'function') {
    return renderNode((element.type as (props: Record<string, unknown>) => unknown)(element.props));
  }
  const child = element.type === 'Pressable' && typeof element.props.children === 'function'
    ? (element.props.children as (state: { pressed: boolean }) => unknown)({ pressed: false })
    : element.props.children;
  return ReactRuntime.cloneElement(element, {
    ...element.props,
    children: renderNode(child),
  });
}

function renderScreen(component: () => unknown) {
  mockRuntime.hookIndex = 0;
  return renderNode(component());
}

async function settleScreen(component: () => unknown) {
  let tree = renderScreen(component);
  while (mockRuntime.pending.length > 0) {
    await Promise.all(mockRuntime.pending.splice(0));
    tree = renderScreen(component);
  }
  return tree;
}

function resetRuntime() {
  mockRuntime.hookIndex = 0;
  mockRuntime.states = [];
  mockRuntime.pending = [];
  mockRuntime.loadedContexts = new Set<string>();
  mockRuntime.features = { oorva_brand: true, oorva_catalogue_ux: true };
  mockRuntime.category = themeCategory('inspect_quote');
  mockRuntime.providers = [provider];
  mockRuntime.ranked = [rankedProvider];
  mockRuntime.packages = [];
  mockRuntime.params = { slug: 'cleaning', name: 'Cleaning' };
  mockRuntime.city = 'Hyderabad';
  mockRuntime.role = 'guest';
  listTopRated.mockClear();
  listCataloguePackages.mockClear();
  router.navigate.mockReset();
  router.push.mockReset();
}

beforeEach(resetRuntime);

describe('O14C catalogue and ranked-provider composition', () => {
  it('uses the effective catalogue leaf for inspect/provider composition and preserves provider destinations', async () => {
    const tree = await settleScreen(CategoryDetailScreen);
    const listing = findElements(tree, 'ListingCard')[0];
    const action = findElements(tree, 'Button')[0];

    expect(listing?.props.presentation).toBe('oorva');
    expect(listing?.props.title).toBe('A real provider name');
    expect(listing?.props.rating).toBe(4.8);
    expect(listing?.props.ratingCount).toBe(12);
    expect(listing?.props.priceLabel).toBe('Visit fee ₹350 · adjusted in bill');
    (listing?.props.onPress as (() => void) | undefined)?.();
    (action?.props.onPress as (() => void) | undefined)?.();
    expect(router.push).toHaveBeenNthCalledWith(1, { pathname: '/provider/[id]', params: { id: 'provider-1' } });
    expect(router.push).toHaveBeenNthCalledWith(2, { pathname: '/book/[providerServiceId]', params: { providerServiceId: 'service-1' } });
  });

  it('shows a real fixed package amount/unit and routes by its existing package and provider-service IDs', async () => {
    const category = themeCategory('fixed');
    mockRuntime.packages = [packageItem(category)];
    const tree = await settleScreen(() => ArchetypeCategory({ category }));
    const action = findElements(tree, 'Button')[0];

    expect(findElements(tree, 'Text').map((item) => item.props.children)).toContain('₹1,200 per session');
    expect(findElements(tree, 'Text').map((item) => item.props.children)).toContain('A real provider name');
    expect(action?.props.title).toBe('Book package');
    expect(listCataloguePackages).toHaveBeenCalledWith('cleaning', 'Hyderabad');
    (action?.props.onPress as (() => void) | undefined)?.();
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/book/[providerServiceId]',
      params: { providerServiceId: 'service-1', packageId: 'package-1', archetype: 'fixed' },
    });
  });

  it('does not replace a missing fixed-package amount with zero', async () => {
    const category = themeCategory('fixed');
    const item = packageItem(category);
    mockRuntime.packages = [{ ...item, package: { ...item.package, price: null } }];
    const tree = await settleScreen(() => ArchetypeCategory({ category }));
    const labels = findElements(tree, 'Text').map((element) => element.props.children);

    expect(labels).toContain('Price to be confirmed');
    expect(labels).not.toContain('₹0 per session');
    expect(findElements(tree, 'Button')[0]?.props.title).toBe('Request final quote');
  });

  it.each(disabledFlagCases)('keeps the legacy inspect composition when %s', async (_label, features) => {
    mockRuntime.features = features;
    const tree = await settleScreen(CategoryDetailScreen);

    expect(findElements(tree, 'ListingCard')[0]?.props.presentation).toBeUndefined();
    expect(findElements(tree, 'Button')[0]?.props.fullWidth).toBeUndefined();
  });

  it('places proposal intent before proposal packages and providers', async () => {
    const category = themeCategory('proposal');
    mockRuntime.packages = [packageItem(category)];
    mockRuntime.providers = [provider];
    const tree = await settleScreen(() => ArchetypeCategory({ category }));
    const screen = findElements(tree, 'Screen')[0];
    const children = ReactRuntime.Children.toArray(screen?.props.children as React.ReactNode);

    expect((children[0] as React.ReactElement).type).toBe('Card');
    expect((children[1] as React.ReactElement).type).toBe('Section');
    expect((children[2] as React.ReactElement).type).toBe('Section');
    expect(findElements(tree, 'Button')[0]?.props.title).toBe('Get proposals from several pros');
  });

  it('preserves fixed, time-based and proposal package actions with actual package IDs', () => {
    const fixedCategory = themeCategory('fixed');
    const timeCategory = themeCategory('time_based');
    const proposalCategory = themeCategory('proposal');
    const fixed = packageItem(fixedCategory);

    expect(cataloguePackageAction(fixedCategory, fixed)).toMatchObject({
      label: 'Book package',
      route: { pathname: '/book/[providerServiceId]', params: { providerServiceId: 'service-1', packageId: 'package-1', archetype: 'fixed' } },
    });
    expect(cataloguePackageAction(timeCategory, packageItem(timeCategory))).toMatchObject({
      label: 'Choose session',
      route: { pathname: '/book/[providerServiceId]', params: { providerServiceId: 'service-1', packageId: 'package-1', archetype: 'time_based' } },
    });
    expect(cataloguePackageAction(themeCategory('remote'), packageItem(themeCategory('remote')))).toMatchObject({
      label: 'Book package',
      route: { pathname: '/book/[providerServiceId]', params: { providerServiceId: 'service-1', packageId: 'package-1', archetype: 'remote' } },
    });
    expect(cataloguePackageAction(proposalCategory, packageItem(proposalCategory), 'proposal')).toMatchObject({
      label: 'Get proposal',
      route: { pathname: '/request/new', params: { categoryId: 'category-proposal', providerId: 'provider-1', package: 'package-1' } },
    });
    expect(cataloguePackageAction(fixedCategory, packageItem(fixedCategory, { providerPaused: true }))).toMatchObject({
      label: 'On holiday',
      route: null,
    });
  });

  it('shows selected-city ranked facts and profile-only actions under the effective leaf', async () => {
    const tree = await settleScreen(TopRatedScreen);
    const header = findElements(tree, 'Header')[0];
    const row = findElements(tree, 'Pressable')[0];

    expect(header?.props.title).toBe('Top rated in Hyderabad');
    expect(listTopRated).toHaveBeenCalledWith(50, 'Hyderabad');
    expect(row?.props.accessibilityLabel).toContain('4.8 from 12 reviews');
    expect(row?.props.accessibilityLabel).toContain('Visit fee ₹350');
    expect(row?.props.accessibilityLabel).toContain('Online');
    expect(row?.props.accessibilityLabel).not.toContain('private-only-fixture');
    expect(findElements(tree, 'Text').map((item) => item.props.children).join(' ')).not.toContain('private-only-fixture');
    expect(findElements(tree, 'Button')).toHaveLength(0);
    (row?.props.onPress as (() => void) | undefined)?.();
    expect(router.push).toHaveBeenCalledWith({ pathname: '/provider/[id]', params: { id: 'provider-1' } });
  });

  it('does not present an active-leave ranked provider as online', () => {
    const onLeave = { ...rankedProvider, on_leave_until: '2026-12-01T00:00:00.000Z' };
    const tree = renderScreen(() => TopRatedRow({ provider: onLeave, onPress: jest.fn() }));
    const row = findElements(tree, 'Pressable')[0];

    expect(row?.props.accessibilityLabel).toContain('On leave');
    expect(findElements(tree, 'Text').map((item) => item.props.children)).toContain('On leave');
    expect(row?.props.accessibilityLabel).not.toContain('; Online;');
  });

  it.each(disabledFlagCases)('retains the ranked legacy row when %s', async (_label, features) => {
    mockRuntime.features = features;
    const tree = await settleScreen(TopRatedScreen);

    expect(findElements(tree, 'Pressable')[0]?.props.accessibilityLabel).toContain('rated 4.8');
    expect(findElements(tree, 'Text').some((item) => item.props.children === 'Rated 4.8 from 12 reviews')).toBe(false);
  });

  it.each(['guest', 'customer', 'provider'])('keeps the public ranked projection role-neutral for %s', async (role) => {
    mockRuntime.role = role;
    const tree = await settleScreen(TopRatedScreen);
    const row = findElements(tree, 'Pressable')[0];

    expect(row?.props.accessibilityLabel).toContain('A real provider name');
    expect(row?.props.accessibilityLabel).toContain('4.8 from 12 reviews');
    expect(findElements(tree, 'Button')).toHaveLength(0);
  });

  it('reflows the top-rated home card without hiding provider, unit, amount or trust facts', () => {
    const tree = renderScreen(() => TopRatedCard({ provider: rankedProvider, width: 240, onPress: jest.fn() }));
    const labels = findElements(tree, 'Text').map((item) => textContent(item.props.children));

    expect(labels).toContain('A real provider name');
    expect(labels).toContain('Home Tutor · Certified');
    expect(labels).toContain('Visit fee ₹350');
    expect(labels).toContain('Rated 4.8 from 12 reviews');
    expect(labels).toContain('Hyderabad');
  });

  it('maps existing learning and beauty destinations to their family glyphs', () => {
    expect(iconForCategory({ slug: 'home-tutor', icon: 'home' })).toBe('school');
    expect(iconForCategory({ slug: 'learning', icon: 'home' })).toBe('school');
    expect(iconForCategory({ slug: 'beauty-wellness', icon: 'home' })).toBe('beauty');
    expect(iconForCategory({ slug: 'bridal-makeup', icon: 'home' })).toBe('bridal-makeup');
  });
});
