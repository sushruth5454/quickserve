import React from 'react';

const mockRouter = { back: jest.fn(), push: jest.fn() };
const mockFlags: Record<string, boolean> = {};
const mockListSchedule = jest.fn();

const mockDom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
Object.defineProperty(globalThis, 'window', { configurable: true, value: mockDom.window });
Object.defineProperty(globalThis, 'document', { configurable: true, value: mockDom.window.document });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: mockDom.window.navigator });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.doMock('expo-router', () => ({ router: mockRouter, useLocalSearchParams: () => ({}) }));
jest.doMock('react-native', () => ({ View: 'div' }));
jest.doMock('../../../components/status', () => ({ StatusPill: () => null }));
jest.doMock('../../../components/ui', () => {
  const ReactModule = require('react') as typeof React;
  const h = ReactModule.createElement;
  return {
    Button: ({ title, onPress, disabled, accessibilityLabel, cx }: {
      title: string; onPress?: () => void; disabled?: boolean; accessibilityLabel?: string; cx?: boolean;
    }) => h('button', { type: 'button', 'aria-label': accessibilityLabel ?? title, 'data-title': title, 'data-cx': cx ? 'on' : 'off', disabled: !!disabled, onClick: onPress }, title),
    Card: ({ children }: { children: React.ReactNode }) => h('section', null, children),
    EmptyState: ({ title, actionLabel, onAction }: { title: string; actionLabel?: string; onAction?: () => void }) =>
      h('section', { 'data-testid': 'empty' }, title, actionLabel ? h('button', { type: 'button', 'aria-label': actionLabel, onClick: onAction }, actionLabel) : null),
    ErrorState: ({ message }: { message?: string | null }) => h('section', null, message),
    Header: ({ title, cx }: { title: string; cx?: boolean }) => h('header', { 'data-cx': cx ? 'on' : 'off' }, title),
    InlineAlert: ({ message }: { message?: string | null }) => message ? h('div', { role: 'alert' }, message) : null,
    Screen: ({ children, header }: { children: React.ReactNode; header?: React.ReactNode }) => h('main', null, header, children),
    SkeletonCard: () => h('div', null, 'Loading'),
    Text: ({ children }: { children: React.ReactNode }) => h('span', null, children),
  };
});
jest.doMock('../../../branding/useBrandIdentity', () => ({ useBrandIdentity: () => ({ displayName: 'Oorva' }) }));
jest.doMock('../../../lib/auth', () => ({ useAuth: () => ({ userId: 'provider-1' }) }));
jest.doMock('../../../lib/featureFlags', () => ({ useAppFeatureFlags: () => ({ isOn: (key: string) => mockFlags[key] === true }) }));
jest.doMock('../../../lib/money', () => ({ formatINR: (value: number) => `₹${value}` }));
jest.doMock('../../../lib/onboarding', () => ({ onboardingApi: { getProviderSchedule: jest.fn(async () => ({ timezone: 'Asia/Kolkata' })) } }));
jest.doMock('../../merchantStaff/api', () => ({
  getMyProviderBusinessContext: jest.fn(async () => ({ id: 'provider-1', city: 'Vijayawada' })),
  listMyBusinessMemberships: jest.fn(async () => []),
}));
jest.doMock('../../recurring/providerApi', () => ({
  listProviderRecurringSchedule: (...args: unknown[]) => mockListSchedule(...args),
}));
jest.doMock('../../serviceLifecycle/useFocusedServiceRefresh', () => {
  const ReactModule = require('react') as typeof React;
  return {
    useFocusedServiceRefresh: (load: (guard: { isCurrent: () => boolean }) => Promise<void>) => {
      ReactModule.useEffect(() => {
        let current = true;
        void load({ isCurrent: () => current });
        return () => { current = false; };
      }, [load]);
      return { refresh: () => load({ isCurrent: () => true }), refreshing: false };
    },
  };
});
jest.doMock('../../../theme', () => ({
  useTheme: () => ({ spacing: { xs: 4, sm: 8, md: 12 }, radii: {}, colors: {} }),
}));

const MerchantCalendarScreen = require('../MerchantCalendarScreen').default as React.ComponentType;
const { createRoot } = require('react-dom/client') as { createRoot: (container: Element) => TestRoot };
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;

type TestRoot = { render: (element: React.ReactElement) => void; unmount: () => void };
let root: TestRoot | undefined;
let container: HTMLDivElement;

async function flush() {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

async function mount() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await testAct(async () => {
    root?.render(React.createElement(MerchantCalendarScreen));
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

const visitToday = () => ({
  id: 'visit-1',
  recurring_schedule_id: 'plan-1',
  scheduled_at: new Date().toISOString(),
  service_name: 'Weekly clean',
  status: 'confirmed',
  frequency: 'weekly',
  total_amount: null,
});

beforeEach(() => {
  jest.clearAllMocks();
  Object.keys(mockFlags).forEach((key) => delete mockFlags[key]);
  Object.assign(mockFlags, { merchant_calendar: true, recurring_bookings: true, oorva_brand: true, oorva_cx_merchant: true });
  mockListSchedule.mockResolvedValue([visitToday()]);
});

afterEach(async () => {
  if (root) await testAct(() => root?.unmount());
  container?.remove();
  root = undefined;
});

describe('E-08 merchant calendar Today anchor', () => {
  it('CX8-E08-OFF: has no Today control or Today heading', async () => {
    mockFlags.oorva_cx_merchant = false;
    await mount();
    expect(container.querySelector('button[data-title="Today"]')).toBeNull();
    expect(container.textContent).not.toContain('Today ·');
    expect(container.textContent).toContain('Weekly clean');
  });

  it('CX8-E08-ON: opens on the current period, marks today and disables Today while already there', async () => {
    await mount();
    const today = container.querySelector('button[data-title="Today"]') as HTMLButtonElement;
    expect(today).not.toBeNull();
    expect(today.getAttribute('aria-label')).toBe('Showing today');
    expect(today.disabled).toBe(true);
    expect(container.textContent).toContain('Today ·');
  });

  it('CX8-E08-ON: Today returns from another week and the empty period offers Go to today', async () => {
    mockListSchedule.mockResolvedValue([]);
    await mount();
    expect(container.querySelector('button[aria-label="Go to today"]')).toBeNull();
    await press('Next');
    expect((container.querySelector('button[data-title="Today"]') as HTMLButtonElement).disabled).toBe(false);
    expect(container.querySelector('[data-testid="empty"] button[aria-label="Go to today"]')).not.toBeNull();
    await press('Go to today');
    expect((container.querySelector('button[data-title="Today"]') as HTMLButtonElement).disabled).toBe(true);
  });
});
