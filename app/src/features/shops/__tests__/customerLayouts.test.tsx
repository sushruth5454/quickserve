import React from 'react';

const mockRouter = { push: jest.fn(), replace: jest.fn() };
const mockGetProduct = jest.fn();
const mockGetShop = jest.fn();
const mockListShopProducts = jest.fn();
const mockListMyProductEnquiries = jest.fn();
const mockListProductCategories = jest.fn();
const mockSearchProducts = jest.fn();
const mockSearchShops = jest.fn();
const mockStartProductEnquiry = jest.fn();
const mockRequireSignIn = jest.fn();
const mockSearchProductsWithAi = jest.fn();
const mockShopFeatures = { products: true, enquiries: true };
const mockFlags: Record<string, boolean> = {};
let mockUserId: string | null = null;
let mockAuthLoading = false;

const mockDom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
Object.defineProperty(globalThis, 'window', { configurable: true, value: mockDom.window });
Object.defineProperty(globalThis, 'document', { configurable: true, value: mockDom.window.document });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: mockDom.window.navigator });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.doMock('expo-router', () => {
  const ReactModule = require('react') as typeof React;
  return {
    router: mockRouter,
    useFocusEffect(callback: () => void | (() => void)) {
      ReactModule.useEffect(() => callback(), [callback]);
    },
    useLocalSearchParams: () => ({ id: 'product-1' }),
  };
});

jest.doMock('react-native', () => ({ View: 'div', AppState: undefined }));
jest.doMock('expo-image', () => ({ Image: 'img' }));
jest.doMock('../../../lib/auth', () => ({
  useAuth: () => ({ userId: mockUserId, loading: mockAuthLoading }),
}));
jest.doMock('../../../lib/authGate', () => ({
  requireSignIn: (...args: unknown[]) => mockRequireSignIn(...args),
}));
jest.doMock('../../../lib/config', () => ({ isDemoMode: false }));
jest.doMock('../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({
    isOn: (key: string) => mockFlags[key] === true
      && (key !== 'oorva_shops_ux' || mockFlags.oorva_brand === true),
  }),
}));
jest.doMock('../../../lib/locationContext', () => ({
  useSelectedLocation: () => ({ location: { lat: 16.5, lng: 80.6, city: 'Vijayawada', area: 'Benz Circle' } }),
}));
jest.doMock('../../../lib/onboarding/validation', () => ({ parseRupees: (value: string) => Number(value) * 100 }));
jest.doMock('../../rfq/components', () => ({
  useRfqFeatureFlags: () => ({ rfq: mockFlags.product_rfq === true }),
}));
jest.doMock('../../ai/productSearch', () => ({
  searchProductsWithAi: (...args: unknown[]) => mockSearchProductsWithAi(...args),
}));
jest.doMock('../api', () => ({
  getProduct: (...args: unknown[]) => mockGetProduct(...args),
  getShop: (...args: unknown[]) => mockGetShop(...args),
  listShopProducts: (...args: unknown[]) => mockListShopProducts(...args),
  listMyProductEnquiries: (...args: unknown[]) => mockListMyProductEnquiries(...args),
  listProductCategories: (...args: unknown[]) => mockListProductCategories(...args),
  searchProducts: (...args: unknown[]) => mockSearchProducts(...args),
  searchShops: (...args: unknown[]) => mockSearchShops(...args),
  signedProductImage: jest.fn(async () => null),
  startProductEnquiry: (...args: unknown[]) => mockStartProductEnquiry(...args),
}));
jest.doMock('../components', () => ({
  FeatureUnavailable: () => React.createElement('div', null, 'Feature unavailable'),
  IndicativePrice: ({ unit }: { unit: string }) => React.createElement('span', null, `Indicative price per ${unit}`),
  ShopProductCard: ({ product, onPress }: { product: { name: string }; onPress: () => void }) =>
    React.createElement('button', { type: 'button', onClick: onPress }, product.name),
  useShopFeatureFlags: () => mockShopFeatures,
}));
jest.doMock('../../../components/ui', () => {
  const ReactModule = require('react') as typeof React;
  return {
    Badge: ({ label }: { label: string }) => ReactModule.createElement('span', null, label),
    Button: ({ title, onPress, disabled, loading, testID }: {
      title: string;
      onPress?: () => void;
      disabled?: boolean;
      loading?: boolean;
      testID?: string;
    }) => ReactModule.createElement('button', {
      type: 'button',
      'aria-label': title,
      'data-testid': testID,
      disabled: !!disabled || !!loading,
      onClick: onPress,
    }, title),
    Card: ({ children, onPress }: { children: React.ReactNode; onPress?: () => void }) =>
      ReactModule.createElement('section', { onClick: onPress }, children),
    Chip: ({ label }: { label: string }) => ReactModule.createElement('button', { type: 'button' }, label),
    EmptyState: ({ title, message }: { title: string; message?: string }) =>
      ReactModule.createElement('section', null, title, message),
    ErrorState: ({ message, onRetry }: { message?: string | null; onRetry?: () => void }) =>
      ReactModule.createElement('section', null, message,
        onRetry ? ReactModule.createElement('button', { type: 'button', onClick: onRetry }, 'Retry') : null),
    Header: ({ title, subtitle }: { title: string; subtitle?: string }) =>
      ReactModule.createElement('header', null, title, subtitle),
    InlineAlert: ({ message }: { message?: string | null }) =>
      message ? ReactModule.createElement('div', { role: 'alert' }, message) : null,
    Input: ({ label, value, onChangeText }: { label: string; value: string; onChangeText: (value: string) => void }) =>
      ReactModule.createElement('label', null, label, ReactModule.createElement('input', {
        'aria-label': label,
        value,
        onChange: (event: { currentTarget: { value: string } }) => onChangeText(event.currentTarget.value),
      })),
    ListItem: ({ title, subtitle, onPress }: { title: string; subtitle?: string; onPress?: () => void }) =>
      ReactModule.createElement('button', { type: 'button', onClick: onPress }, title, subtitle),
    Screen: ({ children, header }: { children: React.ReactNode; header?: React.ReactNode }) =>
      ReactModule.createElement('main', null, header, children),
    Skeleton: () => ReactModule.createElement('div', null, 'Loading'),
    Text: ({ children }: { children: React.ReactNode }) => ReactModule.createElement('span', null, children),
    TextArea: ({ label, value, onChangeText }: { label: string; value: string; onChangeText: (value: string) => void }) =>
      ReactModule.createElement('label', null, label, ReactModule.createElement('textarea', {
        'aria-label': label,
        value,
        onChange: (event: { currentTarget: { value: string } }) => onChangeText(event.currentTarget.value),
      })),
  };
});
jest.doMock('../../../theme', () => ({
  useTheme: () => ({
    spacing: { xs: 4, sm: 8, md: 12, lg: 20 },
    radii: { sm: 4, md: 8, lg: 12 },
    colors: { surfaceAlt: '#eee', primary: '#111', surface: '#fff', border: '#ddd', primarySoft: '#eee', text: '#111', textSecondary: '#444', muted: '#777' },
  }),
}));

const ProductDetailScreen = require('../../marketplaceScreens/ProductDetailScreen').default as React.ComponentType;
const ShopDetailScreen = require('../../marketplaceScreens/ShopDetailScreen').default as React.ComponentType;
const ProductsScreen = require('../../marketplaceScreens/ProductsScreen').default as React.ComponentType;
const ShopIndexScreen = require('../../marketplaceScreens/ShopIndexScreen').default as React.ComponentType;
const { createRoot } = require('react-dom/client') as { createRoot: (container: Element) => TestRoot };
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;

type TestRoot = { render: (element: React.ReactElement) => void; unmount: () => void };
let root: TestRoot | undefined;
let container: HTMLDivElement;

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function mount(Component: React.ComponentType) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await testAct(async () => {
    root?.render(React.createElement(Component));
    await flush();
  });
}

async function press(label: string) {
  const button = [...container.querySelectorAll('button')].find((item) => item.getAttribute('aria-label') === label);
  if (!button) throw new Error(`Missing button ${label}; DOM=${container.textContent}`);
  await testAct(async () => {
    button.click();
    await flush();
  });
}

function appearsAfter(first: Element, second: Element) {
  return Boolean(first.compareDocumentPosition(second) & 4);
}

function product(overrides: Record<string, unknown> = {}) {
  return {
    id: 'product-1',
    shop_id: 'shop-1',
    category_id: 'category-1',
    category_slug: 'tiles',
    category_name: 'Tiles',
    name: 'Floor tile',
    brand: 'O18',
    model: '',
    description: 'A long product description that remains below the contextual Ask shop action.',
    specs: {
      size: '10x10',
      finish: 'matte',
      material: 'ceramic',
      thickness: '8mm',
    },
    unit: 'box',
    indicative_price_paise: 12500,
    price_updated_at: null,
    in_stock: false,
    active: true,
    image_paths: [],
    shop_name: 'Verified shop',
    city: 'Vijayawada',
    area: 'Benz Circle',
    can_enquire: true,
    enquiry_block_reason: null,
    ...overrides,
  };
}

function shop(overrides: Record<string, unknown> = {}) {
  return {
    id: 'shop-1',
    name: 'Verified shop',
    description: '',
    address_line: null,
    city: 'Vijayawada',
    area: 'Benz Circle',
    lat: null,
    lng: null,
    delivery_radius_km: 20,
    offers_delivery: true,
    offers_pickup: true,
    whatsapp_contact: false,
    category_slugs: ['tiles'],
    can_enquire: true,
    enquiry_block_reason: null,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.keys(mockFlags).forEach((key) => delete mockFlags[key]);
  mockUserId = 'customer-1';
  mockAuthLoading = false;
  mockShopFeatures.products = true;
  mockShopFeatures.enquiries = true;
  mockFlags.products = true;
  mockFlags.product_enquiries = true;
  mockFlags.product_rfq = true;
  mockFlags.ai_assistant = true;
  mockFlags.ai_product_search = true;
  mockGetProduct.mockResolvedValue(product());
  mockGetShop.mockResolvedValue(shop());
  mockListShopProducts.mockResolvedValue([]);
  mockListMyProductEnquiries.mockResolvedValue([]);
  mockListProductCategories.mockResolvedValue([]);
  mockSearchProducts.mockResolvedValue([]);
  mockSearchShops.mockResolvedValue([]);
  mockStartProductEnquiry.mockResolvedValue('enquiry-1');
  mockRequireSignIn.mockResolvedValue(false);
  mockSearchProductsWithAi.mockResolvedValue({ filters: {}, products: [] });
});

afterEach(async () => {
  if (root) await testAct(() => root?.unmount());
  container?.remove();
  root = undefined;
});

describe('marketplace browse-first layouts', () => {
  it('MK-SHOPS-search-catalogue-action-order puts manual search ahead of optional AI and secondary filters/RFQ', async () => {
    mockFlags.oorva_brand = true;
    mockFlags.oorva_shops_ux = true;

    await mount(ProductsScreen);

    const manualSearch = container.querySelector('input[aria-label="Search products"]');
    const aiSearch = container.querySelector(`button[aria-label="Describe what you're looking for"]`);
    const filters = container.querySelector('button[aria-label="Filters"]');
    const rfq = container.querySelector('button[aria-label="Request quotes from multiple shops"]');
    expect(manualSearch).not.toBeNull();
    expect(aiSearch).not.toBeNull();
    expect(filters).not.toBeNull();
    expect(rfq).not.toBeNull();
    expect(appearsAfter(manualSearch!, aiSearch!)).toBe(true);
    expect(container.querySelector('input[aria-label="Ask in your words"]')).toBeNull();
    expect(container.querySelector('input[aria-label="Maximum price (₹)"]')).toBeNull();
  });

  it('MK-SHOPS-detail-before-after keeps Ask shop reachable and expands full specifications on demand', async () => {
    mockFlags.oorva_brand = true;
    mockFlags.oorva_shops_ux = true;
    mockGetProduct.mockResolvedValue(product({
      description: 'Long description '.repeat(80),
      specs: { size: '10x10', finish: 'matte', material: 'ceramic', thickness: '8mm' },
    }));

    await mount(ProductDetailScreen);

    const askShop = container.querySelector('button[aria-label="Ask shop"]');
    const specToggle = container.querySelector('button[aria-label="Show all specifications"]');
    expect(askShop).not.toBeNull();
    expect(specToggle).not.toBeNull();
    expect(appearsAfter(askShop!, specToggle!)).toBe(true);
    expect(container.textContent).not.toContain('thickness: 8mm');
    expect(container.textContent).toContain('Indicative price per box');
    expect(container.textContent).toContain('Currently unavailable');

    await press('Show all specifications');
    expect(container.textContent).toContain('thickness: 8mm');
    await press('Ask shop');
    expect(container.querySelector('textarea[aria-label="Message"]')).not.toBeNull();
  });

  it('places the shop enquiry composer after its catalogue and opens it from Ask this shop', async () => {
    mockFlags.oorva_brand = true;
    mockFlags.oorva_shops_ux = true;
    mockGetShop.mockResolvedValue(shop());

    await mount(ShopDetailScreen);

    const catalogue = [...container.querySelectorAll('span')].find((item) => item.textContent === 'Catalogue');
    const askShop = container.querySelector('button[aria-label="Ask this shop"]');
    expect(catalogue).toBeDefined();
    expect(askShop).not.toBeNull();
    expect(appearsAfter(catalogue!, askShop!)).toBe(true);
    expect(container.querySelector('textarea[aria-label="Message"]')).toBeNull();

    await press('Ask this shop');
    expect(container.querySelector('textarea[aria-label="Message"]')).not.toBeNull();
  });

  it('MK-SHOPS-sixth-enquiry-view-all routes the five-item preview to Shop activity', async () => {
    mockListMyProductEnquiries.mockResolvedValue(Array.from({ length: 6 }, (_, index) => ({
      id: `enquiry-${index + 1}`,
      product_name: `Product ${index + 1}`,
      shop_name: 'Verified shop',
      status: 'open',
      customer_unread: 0,
    })));

    await mount(ShopIndexScreen);

    expect(container.textContent).toContain('Product 5');
    expect(container.textContent).not.toContain('Product 6');
    expect(container.querySelector('[data-testid="shops-enquiries-view-all"]')).not.toBeNull();
    mockShopFeatures.products = false;
    mockShopFeatures.enquiries = false;
    await testAct(async () => {
      root?.render(React.createElement(ShopIndexScreen));
      await flush();
    });
    expect(container.textContent).toContain('Existing product enquiry history is read-only while enquiries are turned off.');
    expect(container.querySelector('[data-testid="shops-enquiries-view-all"]')).not.toBeNull();
    await press('View all');
    expect(mockRouter.push).toHaveBeenCalledWith('/bookings?segment=shop');
  });

  it('MK-SHOPS-leaf-off retains the legacy product and shop composition', async () => {
    mockFlags.oorva_brand = true;
    mockFlags.oorva_shops_ux = false;

    await mount(ShopDetailScreen);

    const askHeading = [...container.querySelectorAll('span')].find((item) => item.textContent === 'Ask this shop');
    const catalogue = [...container.querySelectorAll('span')].find((item) => item.textContent === 'Catalogue');
    expect(container.querySelector('textarea[aria-label="Message"]')).not.toBeNull();
    expect(askHeading).toBeDefined();
    expect(catalogue).toBeDefined();
    expect(appearsAfter(askHeading!, catalogue!)).toBe(true);

    if (root) await testAct(() => root?.unmount());
    root = undefined;
    container.remove();
    mockGetProduct.mockResolvedValue(product());
    await mount(ProductDetailScreen);

    expect(container.querySelector('textarea[aria-label="Message"]')).not.toBeNull();
    expect(container.textContent).toContain('thickness: 8mm');
    expect(container.querySelector('button[aria-label="Show all specifications"]')).toBeNull();

    if (root) await testAct(() => root?.unmount());
    root = undefined;
    container.remove();
    mockFlags.oorva_brand = false;
    mockFlags.oorva_shops_ux = true;
    await mount(ProductDetailScreen);

    expect(container.querySelector('textarea[aria-label="Message"]')).not.toBeNull();
    expect(container.textContent).toContain('thickness: 8mm');
    expect(container.querySelector('button[aria-label="Show all specifications"]')).toBeNull();
  });
});
