import React from 'react';

const mockFlags: Record<string, boolean> = {};
let mockReturnTo: string | undefined;

const mockDom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
Object.defineProperty(globalThis, 'window', { configurable: true, value: mockDom.window });
Object.defineProperty(globalThis, 'document', { configurable: true, value: mockDom.window.document });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: mockDom.window.navigator });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Token stubs: every theme token resolves to a numeric value so arithmetic in the screen is safe.
const tokenLeaf = new Proxy({}, { get: () => 8 });
const themeTokens = new Proxy({}, { get: () => tokenLeaf });

jest.doMock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({ returnTo: mockReturnTo }),
}));
jest.doMock('@expo/vector-icons', () => ({ Ionicons: () => null, MaterialCommunityIcons: () => null }));
jest.doMock('expo-linear-gradient', () => ({ LinearGradient: ({ children }: { children?: React.ReactNode }) => children ?? null }));
jest.doMock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.doMock('react-native', () => ({ View: 'div', Pressable: 'button' }));
jest.doMock('../../../components/ui', () => {
  const h = (require('react') as typeof React).createElement;
  return {
    Button: ({ title }: { title: string }) => h('button', { type: 'button' }, title),
    InlineAlert: () => null,
    Input: () => null,
    Screen: ({ children }: { children?: React.ReactNode }) => h('main', null, children),
    Text: ({ children }: { children?: React.ReactNode }) => h('span', null, children),
  };
});
jest.doMock('../../../branding/BrandLogo', () => ({ BrandLogo: () => null }));
jest.doMock('../../../branding/useBrandIdentity', () => ({
  useBrandIdentity: () => ({ source: 'legacy', displayName: 'Quickserve' }),
}));
jest.doMock('../../../branding/FeatureFlagsProvider', () => ({
  useFeature: (key: string) => mockFlags[key] === true,
}));
jest.doMock('../../../lib/api', () => ({ isDemoMode: false, sendOtp: jest.fn() }));
jest.doMock('../../../lib/authErrors', () => ({ authErrorMessage: () => '' }));
jest.doMock('../../../i18n', () => ({ useT: () => ({ t: (key: string) => key, tr: (key: string) => key }) }));
jest.doMock('../../../lib/authGate', () => ({
  safeReturnTo: (value: string | undefined) => (value && value.startsWith('/') ? value : null),
}));
jest.doMock('../../../lib/phone', () => ({ normalizeIndianPhone: () => null }));
jest.doMock('../../../theme', () => ({ useTheme: () => themeTokens }));

const AuthLoginScreen = require('../../platformScreens/AuthLoginScreen').default as React.ComponentType;
const { createRoot } = require('react-dom/client') as { createRoot: (container: Element) => TestRoot };
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;

type TestRoot = { render: (element: React.ReactElement) => void; unmount: () => void };
let root: TestRoot | undefined;
let container: HTMLDivElement;

const SPORTS_KEYS = ['login.sports.benefit.confirmedSlot', 'login.sports.benefit.verifiedVenue', 'login.sports.benefit.payAfterConfirm'];
const LEGACY_KEYS = ['login.benefit.verifiedPros', 'login.benefit.itemisedQuote', 'login.benefit.heldPayments'];

async function mount(returnTo: string | undefined, flags: Record<string, boolean>) {
  for (const key of Object.keys(mockFlags)) delete mockFlags[key];
  Object.assign(mockFlags, flags);
  mockReturnTo = returnTo;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await testAct(async () => {
    root?.render(React.createElement(AuthLoginScreen));
  });
  return container.textContent ?? '';
}

afterEach(() => {
  testAct(() => { root?.unmount(); });
  root = undefined;
  container?.remove();
});

describe('AuthLoginScreen sports benefit copy (WP-CX7 D-01)', () => {
  it('gate ON and sports return: shows sports-specific benefit keys', async () => {
    const text = await mount('/sports/badminton', { oorva_brand: true, oorva_cx_sports: true });
    for (const key of SPORTS_KEYS) expect(text).toContain(key);
    for (const key of LEGACY_KEYS) expect(text).not.toContain(key);
  });

  it('oorva_cx_sports OFF: shows the legacy home-service benefit keys', async () => {
    const text = await mount('/sports/badminton', { oorva_brand: true, oorva_cx_sports: false });
    for (const key of LEGACY_KEYS) expect(text).toContain(key);
    for (const key of SPORTS_KEYS) expect(text).not.toContain(key);
  });

  it('oorva_brand OFF: shows the legacy home-service benefit keys', async () => {
    const text = await mount('/sports/badminton', { oorva_brand: false, oorva_cx_sports: true });
    for (const key of LEGACY_KEYS) expect(text).toContain(key);
    for (const key of SPORTS_KEYS) expect(text).not.toContain(key);
  });

  it('gate ON but non-sports return: keeps the legacy benefit keys', async () => {
    const text = await mount('/requests', { oorva_brand: true, oorva_cx_sports: true });
    for (const key of LEGACY_KEYS) expect(text).toContain(key);
  });
});
