import React from 'react';

const mockRouter = { push: jest.fn(), replace: jest.fn() };
const mockGetProduct = jest.fn();
const mockListProductCategories = jest.fn();
const mockListMyProductEnquiries = jest.fn();
const mockSearchShops = jest.fn();
const mockStartProductEnquiry = jest.fn();
const mockRequireSignIn = jest.fn();
const mockShopFeatures = { products: true, enquiries: true };
const mockFlags: Record<string, boolean> = {};
let mockUserId: string | null = null;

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
jest.doMock('../../../lib/auth', () => ({ useAuth: () => ({ userId: mockUserId, loading: false }) }));
jest.doMock('../../../lib/authGate', () => ({ requireSignIn: (...args: unknown[]) => mockRequireSignIn(...args) }));
jest.doMock('../../../lib/config', () => ({ isDemoMode: false }));
jest.doMock('../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({ isOn: (key: string) => mockFlags[key] === true }),
}));
jest.doMock('../../../lib/locationContext', () => ({
  useSelectedLocation: () => ({ location: { lat: 16.5, lng: 80.6, city: 'Vijayawada', area: 'Benz Circle' } }),
}));
jest.doMock('../../shops/api', () => ({
  getProduct: (...args: unknown[]) => mockGetProduct(...args),
  listMyProductEnquiries: (...args: unknown[]) => mockListMyProductEnquiries(...args),
  listProductCategories: (...args: unknown[]) => mockListProductCategories(...args),
  searchShops: (...args: unknown[]) => mockSearchShops(...args),
  signedProductImage: jest.fn(async () => null),
  startProductEnquiry: (...args: unknown[]) => mockStartProductEnquiry(...args),
}));
jest.doMock('../../shops/components', () => ({
  FeatureUnavailable: () => React.createElement('div', null, 'Feature unavailable'),
  IndicativePrice: () => React.createElement('span', null, 'Indicative price'),
  useShopFeatureFlags: () => mockShopFeatures,
}));
jest.doMock('../../../components/ui', () => {
  const ReactModule = require('react') as typeof React;
  const h = ReactModule.createElement;
  const FooterActions = ({ primary }: { primary: { title: string; onPress?: () => void; disabled?: boolean; loading?: boolean } }) =>
    h('button', { type: 'button', 'aria-label': primary.title, 'data-footer': 'on', disabled: !!primary.disabled || !!primary.loading, onClick: primary.onPress }, primary.title);
  return {
    Badge: ({ label }: { label: string }) => h('span', { 'data-testid': 'badge' }, label),
    BottomSheet: ({ visible, title, children, footer }: { visible: boolean; title: string; children: React.ReactNode; footer?: React.ReactNode }) =>
      visible ? h('div', { role: 'dialog', 'aria-label': title }, children, footer) : null,
    Button: ({ title, onPress, disabled, loading, testID }: { title: string; onPress?: () => void; disabled?: boolean; loading?: boolean; testID?: string }) =>
      h('button', { type: 'button', 'aria-label': title, 'data-testid': testID, disabled: !!disabled || !!loading, onClick: onPress }, title),
    Card: ({ children }: { children: React.ReactNode }) => h('section', null, children),
    Chip: ({ label }: { label: string }) => h('button', { type: 'button' }, label),
    EmptyState: ({ title }: { title: string }) => h('section', null, title),
    ErrorState: ({ message }: { message?: string | null }) => h('section', null, message),
    FooterActions,
    Header: ({ title, cx }: { title: string; cx?: boolean }) => h('header', { 'data-cx': cx ? 'on' : 'off' }, title),
    InlineAlert: ({ message }: { message?: string | null }) => message ? h('div', { role: 'alert' }, message) : null,
    Input: ({ label }: { label: string }) => h('label', null, label),
    ListItem: ({ title, subtitle, right, onPress, testID }: { title: string; subtitle?: string; right?: React.ReactNode; onPress?: () => void; testID?: string }) =>
      h('button', { type: 'button', 'aria-label': title, 'data-testid': testID, onClick: onPress }, title, subtitle, right),
    Screen: ({ children, header, footer }: { children: React.ReactNode; header?: React.ReactNode; footer?: React.ReactNode }) =>
      h('main', null, header, children, footer ? h('footer', null, footer) : null),
    Skeleton: () => h('div', null, 'Loading'),
    Text: ({ children, testID }: { children: React.ReactNode; testID?: string }) => h('span', { 'data-testid': testID }, children),
    TextArea: ({ label, value, onChangeText }: { label: string; value: string; onChangeText: (value: string) => void }) =>
      h('label', null, label, h('textarea', {
        'aria-label': label,
        value,
        onInput: (event: { currentTarget: { value: string } }) => onChangeText(event.currentTarget.value),
      })),
  };
});
jest.doMock('../../../theme', () => ({
  useTheme: () => ({
    spacing: { xs: 4, sm: 8, md: 12, lg: 20 },
    radii: { sm: 4, md: 8, lg: 12 },
    colors: { surfaceAlt: '#eee', primary: '#111', surface: '#fff', border: '#ddd', text: '#111', textSecondary: '#444', muted: '#777' },
  }),
}));

const ProductDetailScreen = require('../ProductDetailScreen').default as React.ComponentType;
const ShopIndexScreen = require('../ShopIndexScreen').default as React.ComponentType;
const { createRoot } = require('react-dom/client') as { createRoot: (container: Element) => TestRoot };
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;

type TestRoot = { render: (element: React.ReactElement) => void; unmount: () => void };
let root: TestRoot | undefined;
let container: HTMLDivElement;

async function flush() {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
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

async function type(label: string, value: string) {
  const control = container.querySelector(`textarea[aria-label="${label}"]`) as HTMLTextAreaElement | null;
  if (!control) throw new Error(`Missing control ${label}`);
  await testAct(async () => {
    control.value = value;
    control.dispatchEvent(new window.Event('input', { bubbles: true }));
    await flush();
  });
}

function product(overrides: Record<string, unknown> = {}) {
  return {
    id: 'product-1', shop_id: 'shop-1', category_id: 'c', category_slug: 'tiles', category_name: 'Tiles', name: 'Floor tile',
    brand: 'O18', model: '', description: 'Description', specs: { size: '10x10' }, unit: 'box', indicative_price_paise: 12500,
    price_updated_at: null, in_stock: true, active: true, image_paths: [], shop_name: 'Verified shop', city: 'Vijayawada',
    area: 'Benz Circle', can_enquire: true, enquiry_block_reason: null, ...overrides,
  };
}

const enquiries = (count: number, unread = 0) => Array.from({ length: count }, (_, index) => ({
  id: `enquiry-${index + 1}`, product_name: `Product ${index + 1}`, shop_name: 'Verified shop', status: 'open', customer_unread: unread,
}));

beforeEach(() => {
  jest.clearAllMocks();
  Object.keys(mockFlags).forEach((key) => delete mockFlags[key]);
  mockUserId = 'customer-1';
  mockShopFeatures.products = true;
  mockShopFeatures.enquiries = true;
  mockFlags.oorva_brand = true;
  mockFlags.oorva_cx_merchant = true;
  mockGetProduct.mockResolvedValue(product());
  mockListProductCategories.mockResolvedValue([]);
  mockListMyProductEnquiries.mockResolvedValue([]);
  mockSearchShops.mockResolvedValue([]);
  mockStartProductEnquiry.mockResolvedValue('enquiry-1');
  mockRequireSignIn.mockResolvedValue(false);
});

afterEach(async () => {
  if (root) await testAct(() => root?.unmount());
  container?.remove();
  root = undefined;
});

describe('E-01 product detail Ask shop', () => {
  it('CX8-E01-OFF: keeps the legacy inline composer and no sticky footer', async () => {
    mockFlags.oorva_cx_merchant = false;
    await mount(ProductDetailScreen);
    expect(container.querySelector('footer')).toBeNull();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).toContain('Enquire with the shop');
    expect(container.querySelector('textarea[aria-label="Message"]')).not.toBeNull();
  });

  it('CX8-E01-ON: offers one sticky Ask shop action that opens the composer in a sheet and sends through the existing enquiry call', async () => {
    await mount(ProductDetailScreen);
    const asks = container.querySelectorAll('button[aria-label="Ask shop"]');
    expect(asks).toHaveLength(1);
    expect(asks[0]?.getAttribute('data-footer')).toBe('on');
    expect(container.querySelector('textarea[aria-label="Message"]')).toBeNull();

    await press('Ask shop');
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect((container.querySelector('button[aria-label="Send enquiry"]') as HTMLButtonElement).disabled).toBe(true);
    await type('Message', 'Is this in stock?');
    await press('Send enquiry');
    expect(mockStartProductEnquiry).toHaveBeenCalledTimes(1);
    expect(mockStartProductEnquiry.mock.calls[0]).toContain('Is this in stock?');
  });

  it('CX8-E01-ON: hands signed-out visitors to the existing sign-in flow', async () => {
    mockUserId = null;
    await mount(ProductDetailScreen);
    await press('Sign in to ask shop');
    expect(mockRequireSignIn).toHaveBeenCalledWith('/product/product-1');
  });

  it('CX8-E01-ON: sends the owner of the shop to Manage shop instead of a composer', async () => {
    mockGetProduct.mockResolvedValue(product({ can_enquire: false, enquiry_block_reason: 'own_shop' }));
    await mount(ProductDetailScreen);
    await press('Manage shop');
    expect(mockRouter.push).toHaveBeenCalledWith('/merchant-shop');
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('CX8-E01-ON: shows no Ask action while enquiries are turned off', async () => {
    mockShopFeatures.enquiries = false;
    await mount(ProductDetailScreen);
    expect(container.querySelector('footer')).toBeNull();
    expect(container.textContent).toContain('Product enquiries are not available right now.');
  });
});

describe('E-02 shop index enquiries link row', () => {
  it('CX8-E02-OFF: keeps the legacy enquiries block between categories and nearby shops', async () => {
    mockFlags.oorva_cx_merchant = false;
    mockListMyProductEnquiries.mockResolvedValue(enquiries(6));
    await mount(ShopIndexScreen);
    expect(container.textContent).toContain('Product 1');
    expect(container.textContent).not.toContain('Product 6');
    expect(container.querySelector('[data-testid="shops-enquiries-view-all"]')).not.toBeNull();
    const text = container.textContent ?? '';
    expect(text.indexOf('Your product enquiries')).toBeLessThan(text.indexOf('Nearby shops'));
  });

  it('CX8-E02-ON: lists nearby shops first and shows enquiries as one compact link row', async () => {
    mockListMyProductEnquiries.mockResolvedValue(enquiries(6, 1));
    await mount(ShopIndexScreen);
    const text = container.textContent ?? '';
    expect(text.indexOf('Nearby shops')).toBeLessThan(text.indexOf('Your product enquiries'));
    expect(text).not.toContain('Product 1');
    expect(text).toContain('6 conversations · View all');
    expect(container.querySelector('[data-testid="badge"]')?.textContent).toBe('6');
    await press('Your product enquiries');
    expect(mockRouter.push).toHaveBeenCalledWith('/bookings?segment=shop');
  });

  it('CX8-E02-ON: says honestly when there are no conversations yet', async () => {
    await mount(ShopIndexScreen);
    expect(container.textContent).toContain('Your shop conversations will appear here.');
  });
});
