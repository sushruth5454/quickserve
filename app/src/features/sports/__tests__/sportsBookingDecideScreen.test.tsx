import React from 'react';
import type { CustomerSportsBookingDetail } from '../api';

const mockFlags: Record<string, boolean> = {};
const mockGetBooking = jest.fn();
const mockDecide = jest.fn();
const mockToast = jest.fn();

const mockDom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
Object.defineProperty(globalThis, 'window', { configurable: true, value: mockDom.window });
Object.defineProperty(globalThis, 'document', { configurable: true, value: mockDom.window.document });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: mockDom.window.navigator });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FUTURE = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
const FUTURE_END = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString();

const requestedBooking = {
  id: 'b1',
  status: 'requested',
  owner_id: 'owner-1',
  customer_id: 'cust-1',
  venue_name: 'Smash Arena',
  activity_name: 'Badminton',
  resource_name: 'Court 1',
  starts_at: FUTURE,
  ends_at: FUTURE_END,
  expires_at: FUTURE,
  hold_expires_at: null,
  pay_by: null,
  payment_mode: 'offline',
  paid_at: null,
  price_paise: 50000,
  total_paise: 50000,
  participants: 1,
  customer_name: 'Asha',
  note: null,
  decision_reason: null,
  refund_paise: null,
  customer_fee_paise: null,
} as unknown as CustomerSportsBookingDetail;

jest.doMock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: () => ({ id: 'b1' }),
}));
jest.doMock('react-native', () => ({ View: 'div' }));
jest.doMock('../../../components/ui', () => {
  const h = (require('react') as typeof React).createElement;
  return {
    Button: ({ title, onPress, disabled, loading }: { title: string; onPress?: () => void; disabled?: boolean; loading?: boolean }) =>
      h('button', { type: 'button', 'aria-label': title, disabled: !!disabled || !!loading, onClick: onPress }, title),
    Card: ({ children }: { children: React.ReactNode }) => h('section', null, children),
    ErrorState: ({ message }: { message?: string | null }) => h('section', null, message),
    Header: ({ title }: { title: string }) => h('header', null, title),
    InlineAlert: ({ message }: { message?: string | null }) => (message ? h('div', { role: 'alert' }, message) : null),
    Input: ({ label, value, onChangeText }: { label: string; value: string; onChangeText: (value: string) => void }) =>
      h('label', null, label, h('input', {
        'aria-label': label,
        value,
        onInput: (event: { currentTarget: { value: string } }) => onChangeText(event.currentTarget.value),
      })),
    Screen: ({ children, header }: { children: React.ReactNode; header?: React.ReactNode }) => h('main', null, header, children),
    Skeleton: () => h('div', null, 'Loading'),
    Text: ({ children }: { children: React.ReactNode }) => h('span', null, children),
    useConfirm: () => jest.fn(async () => false),
    useToast: () => mockToast,
  };
});
jest.doMock('../../../branding/FeatureFlagsProvider', () => ({
  useFeature: (key: string) => mockFlags[key] === true,
}));
jest.doMock('../../../branding/useBrandIdentity', () => ({
  useBrandIdentity: () => ({ displayName: 'Oorva', tagline: null }),
}));
jest.doMock('../../../lib/auth', () => ({ useAuth: () => ({ userId: 'owner-1' }) }));
jest.doMock('../../../lib/money', () => ({ formatINR: (paise: number) => `INR ${paise / 100}` }));
jest.doMock('../../../theme', () => ({
  useTheme: () => ({
    spacing: { xs: 4, sm: 8, md: 12, lg: 20, xl: 28 },
    radii: { md: 8, lg: 12 },
  }),
}));
jest.doMock('../api', () => ({
  cancelSportsBooking: jest.fn(),
  decideSportsBooking: (...args: unknown[]) => mockDecide(...args),
  getCustomerSportsBooking: (...args: unknown[]) => mockGetBooking(...args),
  previewSportsCancellation: jest.fn(),
}));
jest.doMock('../useSportsReadRefresh', () => {
  const ReactModule = require('react') as typeof React;
  return {
    useSportsReadRefresh: (loader: (guard: { isCurrent: () => boolean }) => Promise<void>) => {
      ReactModule.useEffect(() => { void loader({ isCurrent: () => true }); }, []);
      return { refresh: () => loader({ isCurrent: () => true }) };
    },
  };
});

const SportsBookingDetailScreen = require('../../sportsScreens/SportsBookingDetailScreen').default as React.ComponentType;
const { createRoot } = require('react-dom/client') as { createRoot: (container: Element) => TestRoot };
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;

type TestRoot = { render: (element: React.ReactElement) => void; unmount: () => void };
let root: TestRoot | undefined;
let container: HTMLDivElement;

const ALL_ON = { oorva_brand: true, oorva_cx_sports: true };
const CX_SPORTS_OFF = { oorva_brand: true, oorva_cx_sports: false };
const BRAND_OFF = { oorva_brand: false, oorva_cx_sports: true };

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
    root?.render(React.createElement(SportsBookingDetailScreen));
    await flush();
  });
}

function findButton(label: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find((item) => item.getAttribute('aria-label') === label);
}

async function press(label: string) {
  const button = findButton(label);
  if (!button) throw new Error(`Missing button ${label}; DOM=${container.textContent}`);
  await testAct(async () => {
    button.click();
    await flush();
  });
}

async function typeReason(text: string) {
  const input = container.querySelector('[aria-label="Decline reason (required to decline)"]') as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(mockDom.window.HTMLInputElement.prototype, 'value')?.set;
  await testAct(async () => {
    setter?.call(input, text);
    input.dispatchEvent(new mockDom.window.Event('input', { bubbles: true }));
    await flush();
  });
}

function reasonInput() {
  return container.querySelector('[aria-label="Decline reason (required to decline)"]');
}

function setFlags(flags: Record<string, boolean>) {
  for (const key of Object.keys(mockFlags)) delete mockFlags[key];
  Object.assign(mockFlags, flags);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetBooking.mockResolvedValue(requestedBooking);
  mockDecide.mockResolvedValue(undefined);
});

afterEach(() => {
  testAct(() => { root?.unmount(); });
  root = undefined;
  container?.remove();
});

describe('SportsBookingDetailScreen owner decide flow (WP-CX7 D-04, D-05, D-09)', () => {
  it('gate ON: owner sees actor-specific label, inline Accept/Decline, and no reason field until Decline', async () => {
    setFlags(ALL_ON);
    await mount();

    expect(container.textContent).toContain('Needs your response');
    expect(container.textContent).not.toContain('Waiting for venue');
    expect(findButton('Accept')).toBeDefined();
    expect(findButton('Decline')).toBeDefined();
    expect(reasonInput()).toBeNull();
  });

  it('gate ON: Decline reveals the reason; it stays disabled under 3 chars, then declines once with the trimmed reason', async () => {
    setFlags(ALL_ON);
    await mount();

    await press('Decline');
    expect(reasonInput()).not.toBeNull();
    expect(findButton('Decline')?.disabled).toBe(true);

    await typeReason('ab');
    expect(findButton('Decline')?.disabled).toBe(true);

    await typeReason('  abc  ');
    expect(findButton('Decline')?.disabled).toBe(false);

    await press('Decline');
    expect(mockDecide).toHaveBeenCalledTimes(1);
    expect(mockDecide).toHaveBeenCalledWith('b1', false, 'abc');
  });

  it('gate ON: Accept calls the existing handler once with no reason', async () => {
    setFlags(ALL_ON);
    await mount();

    await press('Accept');
    expect(mockDecide).toHaveBeenCalledTimes(1);
    expect(mockDecide).toHaveBeenCalledWith('b1', true);
  });

  it('oorva_cx_sports OFF: legacy label, reason field shown at once, Accept/Decline unchanged', async () => {
    setFlags(CX_SPORTS_OFF);
    await mount();

    expect(container.textContent).toContain('Waiting for venue');
    expect(container.textContent).not.toContain('Needs your response');
    expect(reasonInput()).not.toBeNull();
    expect(findButton('Accept')).toBeDefined();
    expect(findButton('Decline')?.disabled).toBe(true);

    await press('Accept');
    expect(mockDecide).toHaveBeenCalledWith('b1', true);
  });

  it('oorva_brand OFF: legacy label and reason field shown at once', async () => {
    setFlags(BRAND_OFF);
    await mount();

    expect(container.textContent).toContain('Waiting for venue');
    expect(reasonInput()).not.toBeNull();
    expect(findButton('Decline')?.disabled).toBe(true);
  });
});
