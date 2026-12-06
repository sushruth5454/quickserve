import React from 'react';
import type { BusinessMember } from '../../merchantStaff/api';
import type { EnquirySummary } from '../../shops/api';
import type { SupplierRfqSummary } from '../../rfq/api';

const mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) };
const mockAuth = { userId: 'owner-current', loading: false };
const mockRouteParams: Record<string, string | string[]> = {};
const mockFlags: Record<string, boolean> = {};
const mockListShopProductEnquiries = jest.fn();
const mockListMySupplierRfqs = jest.fn();
const mockListBusinessMembers = jest.fn();
const mockAddBusinessMember = jest.fn();
const mockListMyBusinessMemberships = jest.fn();
const mockRpc = jest.fn();
const mockToast = jest.fn();

const mockDom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
Object.defineProperty(globalThis, 'window', { configurable: true, value: mockDom.window });
Object.defineProperty(globalThis, 'document', { configurable: true, value: mockDom.window.document });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: mockDom.window.navigator });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.doMock('expo-router', () => {
  const ReactModule = require('react') as typeof React;
  return {
    router: mockRouter,
    useLocalSearchParams: () => mockRouteParams,
    useFocusEffect(callback: () => void | (() => void)) {
      ReactModule.useEffect(() => {
        const cleanup = callback();
        return () => { if (typeof cleanup === 'function') cleanup(); };
      }, [callback]);
    },
  };
});
jest.doMock('react-native', () => ({ Pressable: 'button', View: 'div' }));
jest.doMock('@expo/vector-icons', () => ({ Ionicons: 'span' }));
jest.doMock('../../../components/ui', () => {
  const ReactModule = require('react') as typeof React;
  const h = ReactModule.createElement;
  return {
    Button: ({ title, onPress, disabled, loading, cx }: { title: string; onPress?: () => void; disabled?: boolean; loading?: boolean; cx?: boolean }) =>
      h('button', { type: 'button', 'aria-label': title, 'data-cx': cx ? 'on' : 'off', disabled: !!disabled || !!loading, onClick: onPress }, title),
    Card: ({ children }: { children: React.ReactNode }) => h('section', null, children),
    EmptyState: ({ title, message, actionLabel, onAction, secondaryLabel, onSecondary }: {
      title: string; message?: string; actionLabel?: string; onAction?: () => void; secondaryLabel?: string; onSecondary?: () => void;
    }) => h('section', { 'data-testid': 'empty' }, title, message,
      actionLabel ? h('button', { type: 'button', 'aria-label': actionLabel, onClick: onAction }, actionLabel) : null,
      secondaryLabel ? h('button', { type: 'button', 'aria-label': secondaryLabel, onClick: onSecondary }, secondaryLabel) : null),
    ErrorState: ({ message }: { message?: string | null }) => h('section', { 'data-testid': 'error' }, message),
    Header: ({ title, subtitle, cx }: { title: string; subtitle?: string; cx?: boolean }) =>
      h('header', { 'data-cx': cx ? 'on' : 'off' }, title, subtitle),
    InlineAlert: ({ message }: { message?: string | null }) => message ? h('div', { role: 'alert' }, message) : null,
    Input: ({ label, value, onChangeText, placeholder }: { label: string; value: string; onChangeText: (value: string) => void; placeholder?: string }) =>
      h('label', null, label, h('input', {
        'aria-label': label,
        placeholder,
        value,
        onInput: (event: { currentTarget: { value: string } }) => onChangeText(event.currentTarget.value),
      })),
    ListItem: ({ title, subtitle, onPress, cx }: { title: string; subtitle?: string; onPress?: () => void; cx?: boolean }) =>
      h('button', { type: 'button', 'aria-label': `List item ${title}`, 'data-cx': cx ? 'on' : 'off', onClick: onPress }, title, subtitle),
    Screen: ({ children, header }: { children: React.ReactNode; header?: React.ReactNode }) => h('main', null, header, children),
    Skeleton: () => h('div', { 'data-testid': 'skeleton' }, 'Loading'),
    Text: ({ children }: { children: React.ReactNode }) => h('span', null, children),
    useConfirm: () => jest.fn(async () => false),
    useToast: () => mockToast,
  };
});
jest.doMock('../../../lib/auth', () => ({ useAuth: () => mockAuth }));
jest.doMock('../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({ isOn: (key: string) => mockFlags[key] === true }),
}));
jest.doMock('../../merchantStaff/api', () => ({
  addBusinessMember: (...args: unknown[]) => mockAddBusinessMember(...args),
  listBusinessMembers: (...args: unknown[]) => mockListBusinessMembers(...args),
  listMyBusinessMemberships: (...args: unknown[]) => mockListMyBusinessMemberships(...args),
  removeBusinessMember: jest.fn(),
}));
jest.doMock('../../shops/api', () => ({
  listShopProductEnquiries: (...args: unknown[]) => mockListShopProductEnquiries(...args),
}));
jest.doMock('../../shops/components', () => ({
  useShopFeatureFlags: () => ({ products: true, enquiries: true }),
}));
jest.doMock('../../rfq/api', () => ({
  listMySupplierRfqs: (...args: unknown[]) => mockListMySupplierRfqs(...args),
  supplierRfqDetailRouteParams: (rfq: SupplierRfqSummary) => ({ id: rfq.rfq_id, shopId: rfq.shop_id }),
}));
jest.doMock('../../rfq/components', () => ({ useRfqFeatureFlags: () => ({ rfq: true }) }));
jest.doMock('../../../branding/useBrandIdentity', () => ({ useBrandIdentity: () => ({ displayName: 'Oorva', tagline: null }) }));
jest.doMock('../../../lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));
jest.doMock('../../../theme', () => ({
  useTheme: () => ({
    spacing: { xs: 4, sm: 8, md: 12, lg: 20, xl: 28 },
    radii: { md: 8, lg: 12 },
    colors: { border: '#ddd', muted: '#777', primary: '#111', surface: '#fff', text: '#111' },
  }),
}));

const MerchantEnquiriesScreen = require('../MerchantEnquiriesScreen').default as React.ComponentType;
const MerchantRfqsScreen = require('../MerchantRfqsScreen').default as React.ComponentType;
const MerchantWorkQueues = require('../MerchantWorkQueues').default as React.ComponentType<{
  shopId: string;
  enquiriesEnabled: boolean;
  rfqEnabled: boolean;
  refreshKey: boolean;
  onOpenEnquiries: () => void;
  onOpenRfqs: () => void;
}>;
const MerchantWorkScreen = require('../../identityScreens/MerchantWorkScreen').default as React.ComponentType;
const MerchantStaffScreen = require('../../identityScreens/MerchantStaffScreen').default as React.ComponentType;
const { createRoot } = require('react-dom/client') as { createRoot: (container: Element) => TestRoot };
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;

type TestRoot = { render: (element: React.ReactElement) => void; unmount: () => void };
let root: TestRoot | undefined;
let container: HTMLDivElement;

const CX_ON = { oorva_brand: true, oorva_cx_merchant: true, merchant_staff: true, product_enquiries: true, product_rfq: true };
const CX_OFF = { ...CX_ON, oorva_cx_merchant: false };

function setFlags(flags: Record<string, boolean>) {
  for (const key of Object.keys(mockFlags)) delete mockFlags[key];
  Object.assign(mockFlags, flags);
}

async function flush() {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

async function mount(element: React.ReactElement) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await testAct(async () => {
    root?.render(element);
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

async function change(label: string, value: string) {
  const control = container.querySelector(`[aria-label="${label}"]`) as HTMLInputElement | null;
  if (!control) throw new Error(`Missing control ${label}; DOM=${container.textContent}`);
  await testAct(async () => {
    control.value = value;
    control.dispatchEvent(new window.Event('input', { bubbles: true }));
    await flush();
  });
}

const text = () => container.textContent ?? '';

function enquiry(id: string, overrides: Partial<EnquirySummary>): EnquirySummary {
  return {
    id,
    shop_id: 'shop-a',
    product_id: null,
    shop_name: 'Shop A',
    product_name: `Product ${id}`,
    status: 'open',
    last_message_at: '2030-04-05T06:07:08.000Z',
    ...overrides,
  };
}

function rfq(id: string, overrides: Partial<SupplierRfqSummary>): SupplierRfqSummary {
  return {
    shop_id: 'shop-a', shop_name: 'Shop A', rfq_id: id, title: `Request ${id}`, category_name: 'Tools',
    city: 'City', area: 'Area', needs_delivery: false, needed_by: '2099-04-20', expires_at: '2099-04-12T06:07:08.000Z',
    created_at: '2030-04-05T06:07:08.000Z', item_count: 1, quote_status: null, rfq_status: 'open', my_outcome: null,
    business_role: 'manager', ...overrides,
  };
}

const member: BusinessMember = {
  member_id: '11111111-2222-3333-4444-555555555555',
  full_name: 'Asha',
  role: 'staff',
  active: true,
} as BusinessMember;

beforeEach(() => {
  setFlags(CX_ON);
  for (const key of Object.keys(mockRouteParams)) delete mockRouteParams[key];
  mockRouter.back.mockReset();
  mockRouter.push.mockReset();
  mockRouter.replace.mockReset();
  mockRouter.canGoBack.mockReset().mockReturnValue(true);
  mockToast.mockReset();
  mockRpc.mockReset();
  mockAddBusinessMember.mockReset().mockResolvedValue(undefined);
  mockListBusinessMembers.mockReset().mockResolvedValue([member]);
  mockListMyBusinessMemberships.mockReset().mockResolvedValue([]);
  mockListShopProductEnquiries.mockReset().mockResolvedValue([]);
  mockListMySupplierRfqs.mockReset().mockResolvedValue([]);
});

afterEach(async () => {
  if (root) await testAct(() => root?.unmount());
  container?.remove();
  root = undefined;
});

describe('E-03 merchant enquiries', () => {
  const rows = [
    enquiry('read', { shop_unread: 0 }),
    enquiry('unread', { shop_unread: 2 }),
    enquiry('done', { status: 'closed' }),
  ];

  it('CX8-E03-OFF: keeps the flat API order with the raw status value', async () => {
    setFlags(CX_OFF);
    mockListShopProductEnquiries.mockResolvedValue(rows);
    await mount(React.createElement(MerchantEnquiriesScreen));
    expect(text()).not.toContain('Needs reply');
    expect(text()).toContain(' · open · ');
    expect(text()).toContain(' · closed · ');
    const titles = [...container.querySelectorAll('button[aria-label^="List item"]')].map((item) => item.getAttribute('aria-label'));
    expect(titles).toEqual(['List item Product read', 'List item Product unread', 'List item Product done']);
  });

  it('CX8-E03-ON: groups Needs reply, Waiting, Closed with a human status label', async () => {
    mockListShopProductEnquiries.mockResolvedValue(rows);
    await mount(React.createElement(MerchantEnquiriesScreen));
    expect(text()).toContain('Needs reply (1)');
    expect(text()).toContain('Waiting (1)');
    expect(text()).toContain('Closed (1)');
    expect(text()).not.toContain(' · open · ');
    expect(text()).toContain(' · Open · ');
    const titles = [...container.querySelectorAll('button[aria-label^="List item"]')].map((item) => item.getAttribute('aria-label'));
    expect(titles).toEqual(['List item Product unread', 'List item Product read', 'List item Product done']);
    expect(text().indexOf('Manage my shop')).toBeGreaterThan(text().indexOf('Closed (1)'));
  });
});

describe('E-04 merchant RFQs', () => {
  const rows = [
    rfq('closed', { rfq_status: 'closed' }),
    rfq('quoted', { quote_status: 'sent' }),
    rfq('needed', {}),
  ];

  it('CX8-E04-OFF: keeps the flat API order', async () => {
    setFlags(CX_OFF);
    mockListMySupplierRfqs.mockResolvedValue(rows);
    await mount(React.createElement(MerchantRfqsScreen));
    expect(text()).not.toContain('Quote needed');
    const titles = [...container.querySelectorAll('button[aria-label^="List item"]')].map((item) => item.getAttribute('aria-label'));
    expect(titles).toEqual(['List item Request closed', 'List item Request quoted', 'List item Request needed']);
  });

  it('CX8-E04-ON: groups Quote needed, Quoted, Closed', async () => {
    mockListMySupplierRfqs.mockResolvedValue(rows);
    await mount(React.createElement(MerchantRfqsScreen));
    expect(text()).toContain('Quote needed (1)');
    expect(text()).toContain('Quoted (1)');
    expect(text()).toContain('Closed (1)');
    const titles = [...container.querySelectorAll('button[aria-label^="List item"]')].map((item) => item.getAttribute('aria-label'));
    expect(titles).toEqual(['List item Request needed', 'List item Request quoted', 'List item Request closed']);
  });
});

describe('E-05 shop work queues', () => {
  const props = { shopId: 'shop-a', enquiriesEnabled: true, rfqEnabled: true, refreshKey: true };

  it('CX8-E05-ON: shows live counts for this shop and opens the queues', async () => {
    mockListShopProductEnquiries.mockResolvedValue([enquiry('a', { shop_unread: 1 }), enquiry('b', { shop_id: 'shop-b', shop_unread: 4 })]);
    mockListMySupplierRfqs.mockResolvedValue([rfq('a', {}), rfq('b', { shop_id: 'shop-b' }), rfq('c', { quote_status: 'sent' })]);
    const onOpenEnquiries = jest.fn();
    const onOpenRfqs = jest.fn();
    await mount(React.createElement(MerchantWorkQueues, { ...props, onOpenEnquiries, onOpenRfqs }));
    await testAct(async () => { await flush(); });
    expect(text()).toContain('Today\u2019s work');
    expect(text()).toContain('1 needs a reply');
    expect(text()).toContain('1 needs a quote');
    await press('List item Customer enquiries');
    await press('List item Supplier RFQs');
    expect(onOpenEnquiries).toHaveBeenCalledTimes(1);
    expect(onOpenRfqs).toHaveBeenCalledTimes(1);
  });

  it('CX8-E05-ON: a failed read leaves the queue usable without a number', async () => {
    mockListShopProductEnquiries.mockRejectedValue(new Error('denied'));
    mockListMySupplierRfqs.mockRejectedValue(new Error('denied'));
    await mount(React.createElement(MerchantWorkQueues, { ...props, onOpenEnquiries: jest.fn(), onOpenRfqs: jest.fn() }));
    await testAct(async () => { await flush(); });
    expect(text()).toContain('Open the queue');
  });

  it('CX8-E05-ON: says history only while a domain is turned off and does not read it', async () => {
    await mount(React.createElement(MerchantWorkQueues, { ...props, enquiriesEnabled: false, rfqEnabled: false, onOpenEnquiries: jest.fn(), onOpenRfqs: jest.fn() }));
    expect(text()).toContain('History only while enquiries are turned off');
    expect(mockListShopProductEnquiries).not.toHaveBeenCalled();
    expect(mockListMySupplierRfqs).not.toHaveBeenCalled();
  });
});

describe('E-06 merchant work no-access state', () => {
  it('CX8-E06-OFF: keeps the legacy empty state without actions', async () => {
    setFlags(CX_OFF);
    await mount(React.createElement(MerchantWorkScreen));
    expect(text()).toContain('Ask a business owner to add your existing Oorva user ID.');
    expect(container.querySelector('button[aria-label="Go back"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Check again"]')).toBeNull();
  });

  it('CX8-E06-ON: explains who grants access and offers check again and go back', async () => {
    await mount(React.createElement(MerchantWorkScreen));
    expect(text()).toContain('Only a business owner can give you access');
    await press('Check again');
    expect(mockListMyBusinessMemberships).toHaveBeenCalledTimes(2);
    await press('Go back');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    mockRouter.canGoBack.mockReturnValue(false);
    await press('Go back');
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });
});

describe('E-07 merchant staff', () => {
  it('CX8-E07-OFF: keeps the user UUID form and member ids', async () => {
    setFlags(CX_OFF);
    await mount(React.createElement(MerchantStaffScreen));
    expect(container.querySelector('input[placeholder="User UUID"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Mobile number"]')).toBeNull();
    expect(text()).toContain(member.member_id);
    await change('Oorva user ID', 'user-uuid-1');
    await press('Add staff access');
    expect(mockAddBusinessMember).toHaveBeenCalledWith('owner-current', 'user-uuid-1', 'staff');
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('CX8-E07-ON: adds by phone through the server function and never shows member ids', async () => {
    mockRpc.mockResolvedValue({ data: 'added', error: null });
    await mount(React.createElement(MerchantStaffScreen));
    expect(container.querySelector('input[placeholder="User UUID"]')).toBeNull();
    expect(text()).not.toContain(member.member_id);
    await change('Mobile number', '98765 43210');
    await press('Add staff access');
    expect(mockRpc).toHaveBeenCalledWith('add_business_member_by_phone', {
      p_owner_id: 'owner-current',
      p_phone: '+919876543210',
      p_role: 'staff',
    });
    expect(mockAddBusinessMember).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith({ message: 'Staff access added', tone: 'success' });
  });

  it('CX8-E07-ON: tells the owner they need an account first and keeps the number', async () => {
    mockRpc.mockResolvedValue({ data: 'no_account', error: null });
    await mount(React.createElement(MerchantStaffScreen));
    await change('Mobile number', '9876543210');
    await press('Add staff access');
    expect(text()).toContain('They need an Oorva account first');
    expect((container.querySelector('[aria-label="Mobile number"]') as HTMLInputElement).value).toBe('9876543210');
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('CX8-E07-ON: rejects an invalid number without calling the server', async () => {
    await mount(React.createElement(MerchantStaffScreen));
    await change('Mobile number', '12345');
    await press('Add staff access');
    expect(mockRpc).not.toHaveBeenCalled();
  });
});
