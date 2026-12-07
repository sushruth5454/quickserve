import React from 'react';

const mockFlags: Record<string, boolean> = {};
const mockPush = jest.fn();
const mockList = jest.fn();

const mockDom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
Object.defineProperty(globalThis, 'window', { configurable: true, value: mockDom.window });
Object.defineProperty(globalThis, 'document', { configurable: true, value: mockDom.window.document });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: mockDom.window.navigator });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.doMock('expo-router', () => ({
  router: { back: jest.fn(), push: (...args: unknown[]) => mockPush(...args), replace: jest.fn(), canGoBack: jest.fn(() => true) },
}));
jest.doMock('react-native', () => ({ View: 'div' }));
jest.doMock('../../../components/ui', () => {
  const h = (require('react') as typeof React).createElement;
  const passthrough = ({ children }: { children?: React.ReactNode }) => h('section', null, children);
  return {
    Badge: () => null,
    Card: passthrough,
    EmptyState: ({ title, actionLabel, onAction }: { title: string; actionLabel?: string; onAction?: () => void }) =>
      h('section', { 'data-testid': 'empty' }, title,
        actionLabel ? h('button', { type: 'button', 'aria-label': actionLabel, onClick: onAction }, actionLabel) : null),
    ErrorState: () => null,
    Header: ({ title }: { title: string }) => h('header', null, title),
    InlineAlert: () => null,
    Screen: ({ children, header }: { children: React.ReactNode; header?: React.ReactNode }) => h('main', null, header, children),
    Skeleton: () => h('div', null, 'Loading'),
    Text: ({ children }: { children: React.ReactNode }) => h('span', null, children),
  };
});
jest.doMock('../../sports/SportsBookingCard', () => ({
  getSportsBookingCardPresentation: () => ({}),
  SportsBookingCard: () => null,
}));
jest.doMock('../api', () => ({
  listMyCustomerSportsBookings: (...args: unknown[]) => mockList(...args),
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
jest.doMock('../../../lib/auth', () => ({ useAuth: () => ({ userId: 'cust-1' }) }));
jest.doMock('../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({ isOn: (key: string) => mockFlags[key] === true }),
}));
jest.doMock('../../../theme', () => ({
  useTheme: () => ({
    spacing: { xs: 4, sm: 8, md: 12, lg: 20, xl: 28 },
    radii: { md: 8, lg: 12 },
  }),
}));

const SportsBookingsScreen = require('../../sportsScreens/SportsBookingsScreen').default as React.ComponentType;
const { createRoot } = require('react-dom/client') as { createRoot: (container: Element) => TestRoot };
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;

type TestRoot = { render: (element: React.ReactElement) => void; unmount: () => void };
let root: TestRoot | undefined;
let container: HTMLDivElement;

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
    root?.render(React.createElement(SportsBookingsScreen));
    await flush();
  });
}

function setFlags(flags: Record<string, boolean>) {
  for (const key of Object.keys(mockFlags)) delete mockFlags[key];
  Object.assign(mockFlags, flags);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockList.mockResolvedValue([]);
});

afterEach(() => {
  testAct(() => { root?.unmount(); });
  root = undefined;
  container?.remove();
});

describe('SportsBookingsScreen empty state (WP-CX7 D-08)', () => {
  it('gate ON: empty state offers Find a venue, which opens the sports index', async () => {
    setFlags({ oorva_brand: true, oorva_cx_sports: true });
    await mount();

    const action = container.querySelector('[aria-label="Find a venue"]') as HTMLButtonElement | null;
    expect(action).not.toBeNull();
    await testAct(async () => {
      action?.click();
      await flush();
    });
    expect(mockPush).toHaveBeenCalledWith('/sports');
  });

  it('oorva_cx_sports OFF: empty state has no action, as today', async () => {
    setFlags({ oorva_brand: true, oorva_cx_sports: false });
    await mount();

    expect(container.textContent).toContain('No sports bookings yet');
    expect(container.querySelector('[aria-label="Find a venue"]')).toBeNull();
  });

  it('oorva_brand OFF: empty state has no action, as today', async () => {
    setFlags({ oorva_brand: false, oorva_cx_sports: true });
    await mount();

    expect(container.querySelector('[aria-label="Find a venue"]')).toBeNull();
  });
});
