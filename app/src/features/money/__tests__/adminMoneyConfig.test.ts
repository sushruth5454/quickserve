import React from 'react';
import {
  commissionConfigToDraft,
  diffAdminMoneyConfig,
  filterCommissionCategories,
  feesConfigToDraft,
  formatBasisPointsPreview,
  formatPaisePreview,
  parseCommissionDraft,
  parseFeesDraft,
  parseCoinsDraft,
  coinsConfigToDraft,
} from '../adminMoneyConfig';
import type { AdminCommissionCategory, AdminCommissionConfig, AdminPlatformFees } from '../../../lib/adminApi';
import type { CoinsConfig } from '../../../lib/coins';
import { isFeatureOn } from '../../../lib/featureFlagModel';
import { MoneyReadbackController, reconcileMoneyDraft } from '../moneyReadback';

const mockDom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
Object.defineProperty(globalThis, 'window', { configurable: true, value: mockDom.window });
Object.defineProperty(globalThis, 'document', { configurable: true, value: mockDom.window.document });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: mockDom.window.navigator });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockToast = jest.fn();
const mockRouterPush = jest.fn();
const mockSetCategoryCommission = jest.fn();
const mockListCommissionCategories = jest.fn();
const mockGetCommissionConfig = jest.fn();
const mockSetCommissionConfig = jest.fn();
const mockGetPlatformFees = jest.fn();
const mockSetPlatformFees = jest.fn();
const mockGetAdminCoinsConfig = jest.fn();
const mockGetAdminCoinSummary = jest.fn();
const mockSetAdminCoinsConfig = jest.fn();
const mockSetCoinsFeature = jest.fn();
const mockFlags: Record<string, boolean> = {};
const mockConfirm = jest.fn();
let mockReadbackData: unknown;
let mockCommissionConfig: AdminCommissionConfig;
let mockServerCategories: AdminCommissionCategory[];
let mockFeesConfig: AdminPlatformFees;
let mockCoinsConfig: CoinsConfig;
let mockReadbackReloadCount = 0;
let mockReadbackLatestOnly = false;
let mockCategoryReadbackOverride: { id: string; commission_bp: number | null } | null = null;
let mockCategoryListError: Error | null = null;
let mockCoinConfigReadError: Error | null = null;
let mockFeeReadError: Error | null = null;

jest.doMock('expo-router', () => ({ router: { push: mockRouterPush } }));
jest.doMock('react-native', () => {
  const ReactModule = require('react') as typeof React;
  return {
    View: 'div',
    Switch: ({ value, disabled, onValueChange }: {
      value: boolean;
      disabled?: boolean;
      onValueChange: (value: boolean) => void;
    }) => ReactModule.createElement('input', {
      type: 'checkbox',
      checked: value,
      disabled,
      onChange: (event: { currentTarget: { checked: boolean } }) => onValueChange(event.currentTarget.checked),
    }),
  };
});
jest.doMock('../../../components/ui', () => {
  const ReactModule = require('react') as typeof React;
  return {
    Button: ({ title, onPress, disabled, loading }: {
      title: string;
      onPress?: () => void;
      disabled?: boolean;
      loading?: boolean;
    }) => ReactModule.createElement('button', {
      type: 'button',
      'aria-label': title,
      disabled: Boolean(disabled || loading),
      onClick: onPress,
    }, title),
    Card: ({ children }: { children: React.ReactNode }) => ReactModule.createElement('section', null, children),
    EmptyState: ({ title, message, actionLabel, onAction }: {
      title: string;
      message?: string;
      actionLabel?: string;
      onAction?: () => void;
    }) => ReactModule.createElement('section', null, title, message,
      actionLabel && onAction
        ? ReactModule.createElement('button', { type: 'button', 'aria-label': actionLabel, onClick: onAction }, actionLabel)
        : null),
    ErrorState: ({ message, onRetry }: { message: string; onRetry?: () => void }) =>
      ReactModule.createElement('section', null, message,
        onRetry ? ReactModule.createElement('button', { type: 'button', onClick: onRetry }, 'Retry') : null),
    Header: ({ title }: { title: string }) => ReactModule.createElement('header', null, title),
    InlineAlert: ({ message }: { message?: string | null }) =>
      message ? ReactModule.createElement('div', { role: 'alert' }, message) : null,
    Input: ({ label, value, placeholder, editable, onChangeText }: {
      label: string;
      value?: string;
      placeholder?: string;
      editable?: boolean;
      onChangeText?: (value: string) => void;
    }) => ReactModule.createElement('label', null, label,
      ReactModule.createElement('input', {
        'aria-label': label,
        placeholder,
        disabled: editable === false,
        value: value ?? '',
        onChange: (event: { currentTarget: { value: string } }) => onChangeText?.(event.currentTarget.value),
      })),
    Screen: ({ children, header, onRefresh }: {
      children: React.ReactNode;
      header?: React.ReactNode;
      onRefresh?: () => void | Promise<void>;
    }) => ReactModule.createElement('main', null, header,
      onRefresh
        ? ReactModule.createElement('button', { type: 'button', 'aria-label': 'Refresh screen', onClick: () => void onRefresh() }, 'Refresh screen')
        : null,
      children),
    Skeleton: () => ReactModule.createElement('div', null, 'Loading'),
    Text: ({ children }: { children: React.ReactNode }) => ReactModule.createElement('span', null, children),
    useConfirm: () => mockConfirm,
    useToast: () => mockToast,
  };
});
jest.doMock('../../../lib/adminApi', () => ({
  getCommissionConfig: () => mockGetCommissionConfig(),
  listCommissionCategories: () => mockListCommissionCategories(),
  setCategoryCommission: (id: string, bp: number | null) => mockSetCategoryCommission(id, bp),
  setCommissionConfig: (config: AdminCommissionConfig) => mockSetCommissionConfig(config),
  getPlatformFees: () => mockGetPlatformFees(),
  setPlatformFees: (config: AdminPlatformFees) => mockSetPlatformFees(config),
}));
jest.doMock('../../../lib/coinsConfigApi', () => ({
  getAdminCoinSummary: () => mockGetAdminCoinSummary(),
  getAdminCoinsConfig: () => mockGetAdminCoinsConfig(),
  setAdminCoinsConfig: (config: CoinsConfig) => mockSetAdminCoinsConfig(config),
  setCoinsFeature: (key: string, enabled: boolean) => mockSetCoinsFeature(key, enabled),
}));
jest.doMock('../../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({
    isOn: (key: string) => key === 'oorva_admin_money_ux'
      ? mockFlags[key] === true && mockFlags.oorva_brand === true
      : mockFlags[key] === true,
  }),
}));
jest.doMock('../../../lib/auth', () => ({
  useAuth: () => ({ userId: 'admin-test', activeRole: 'admin' }),
}));
jest.doMock('../../../theme', () => ({
  useTheme: () => ({ spacing: { xs: 4, sm: 8, md: 12, lg: 16 }, radii: { lg: 12 } }),
}));
jest.doMock('../useMoneyReadback', () => {
  const ReactModule = require('react') as typeof React;
  return {
    useMoneyReadback: ({
      key,
      enabled,
      read,
    }: {
      key: string;
      enabled: boolean;
      read: () => Promise<unknown>;
    }) => {
      const readbackData = mockReadbackData as {
        config?: CoinsConfig;
        summary?: unknown;
      } | null;
      const initialData = key.startsWith('admin-coins:') && key.endsWith(':configuration')
        ? readbackData?.config
          ? {
            config: readbackData.config,
            featureWriteRequestVersionsAtStart: {
              coins_earning_enabled: 0,
              coins_redemption_enabled: 0,
            },
            featureWriteInFlightAtStart: {
              coins_earning_enabled: 0,
              coins_redemption_enabled: 0,
            },
            configWriteVersionAtStart: 0,
          }
          : null
        : key.startsWith('admin-coins:') && key.endsWith(':summary')
          ? readbackData?.summary ?? null
          : mockReadbackData;
      const [snapshot, setSnapshot] = ReactModule.useState(() => ({
        data: initialData,
        hasData: initialData != null,
        loading: false,
        refreshing: false,
        error: null as string | null,
        lastSuccessfulAt: initialData == null ? null : 1,
      }));
      const requestVersionRef = ReactModule.useRef(0);
      const reload = ReactModule.useCallback(async () => {
        if (!enabled) return;
        const requestVersion = ++requestVersionRef.current;
        if (!(key.startsWith('admin-coins:') && key.endsWith(':summary'))) {
          mockReadbackReloadCount += 1;
        }
        setSnapshot((current) => ({
          ...current,
          loading: !current.hasData,
          refreshing: current.hasData,
          error: null,
        }));
        try {
          const data = await read();
          if (mockReadbackLatestOnly && requestVersion !== requestVersionRef.current) return;
          setSnapshot({
            data,
            hasData: true,
            loading: false,
            refreshing: false,
            error: null,
            lastSuccessfulAt: 2,
          });
        } catch (error) {
          if (mockReadbackLatestOnly && requestVersion !== requestVersionRef.current) return;
          setSnapshot((current) => ({
            ...current,
            loading: false,
            refreshing: false,
            error: error instanceof Error ? error.message : String(error),
          }));
        }
      }, [enabled, key, read]);
      return { ...snapshot, key, enabled, reload };
    },
  };
});

const AdminCoinsScreen =
  require('../../moneyScreens/AdminCoinsScreen').default as React.ComponentType;
const AdminFeesScreen =
  require('../../moneyScreens/AdminFeesScreen').default as React.ComponentType;
const AdminCommissionScreen =
  require('../../moneyScreens/AdminCommissionScreen').default as React.ComponentType;
const { createRoot } = require('react-dom/client') as {
  createRoot: (container: Element) => { render: (node: React.ReactElement) => void; unmount: () => void };
};
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;

const adminCommissionConfig: AdminCommissionConfig = {
  founding_days: 30,
  tiers: [{ min_jobs: 0, bp: 1200 }],
  repeat_discount_bp: 400,
  repeat_floor_bp: 500,
  time_based: { one_off_bp: 1000, recurring_bp: 800 },
  fixed: { tiers: [{ min_jobs: 0, bp: 1500 }] },
  proposal: { bp: 800, cap_paise: 500000 },
};
const adminCommissionCategories: AdminCommissionCategory[] = [
  { id: 'air', name: 'Air Repair', archetype: 'inspect_quote', active: true, commission_bp: 400 },
  { id: 'yoga', name: 'Yoga Session', archetype: 'time_based', active: true, commission_bp: null },
];
const adminCoinsConfig: CoinsConfig = {
  coin_paise: 10,
  earn_rate_bp: 100,
  per_txn_cap_paise: null,
  first_txn_bonus_paise: 1000,
  monthly_cap_paise: 100000,
  redeem_cap_bp: 1000,
  expiry_months: 6,
  pilot_budget_paise: 1000000,
};
const adminCoinSummary = {
  issued_paise: 1000,
  redeemed_paise: 0,
  expired_paise: 0,
  outstanding_paise: 1000,
  budget_paise: 1000000,
  budget_left_paise: 999000,
};
const adminPlatformFees: AdminPlatformFees = {
  inspect_quote: 2900,
  time_based_session: 2900,
  pack: 4900,
  proposal: { bp: 100, min: 9900, max: 49900 },
};

type TestRoot = { render: (node: React.ReactElement) => void; unmount: () => void };
let testRoot: TestRoot | undefined;
let testContainer: HTMLDivElement | undefined;

async function flushMoneyScreen() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function mountMoneyScreen(ScreenComponent: React.ComponentType) {
  testContainer = document.createElement('div');
  document.body.appendChild(testContainer);
  testRoot = createRoot(testContainer);
  await testAct(async () => {
    testRoot?.render(React.createElement(ScreenComponent));
    await flushMoneyScreen();
  });
}

async function changeMoneyInput(label: string, value: string, index = 0) {
  const input = testContainer?.querySelectorAll<HTMLInputElement>(`input[aria-label="${label}"]`)[index];
  if (!input) throw new Error(`Missing input ${label}; DOM=${testContainer?.textContent}`);
  await testAct(async () => {
    const valueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    valueSetter?.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await flushMoneyScreen();
  });
}

async function pressMoneyButton(label: string) {
  const button = testContainer?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!button) throw new Error(`Missing button ${label}; DOM=${testContainer?.textContent}`);
  await testAct(async () => {
    button.click();
    await flushMoneyScreen();
  });
}

function moneySwitchInput(label: string): HTMLInputElement | null {
  const text = [...(testContainer?.querySelectorAll('span') ?? [])]
    .find((element) => element.textContent === label);
  return text?.parentElement?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? null;
}

async function toggleMoneySwitch(label: string) {
  const input = moneySwitchInput(label);
  if (!input) throw new Error(`Missing ${label} switch; DOM=${testContainer?.textContent}`);
  await testAct(async () => {
    input.click();
    await flushMoneyScreen();
  });
}

function categoryRow(name: string): HTMLElement | null {
  const label = [...(testContainer?.querySelectorAll('span') ?? [])]
    .find((element) => element.textContent === name);
  return label?.parentElement?.parentElement ?? null;
}

async function changeCategoryInput(categoryName: string, value: string) {
  const input = categoryRow(categoryName)?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]');
  if (!input) throw new Error(`Missing commission input for ${categoryName}; DOM=${testContainer?.textContent}`);
  await testAct(async () => {
    const valueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    valueSetter?.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await flushMoneyScreen();
  });
}

async function pressCategorySave(categoryName: string) {
  const button = categoryRow(categoryName)?.querySelector<HTMLButtonElement>('button[aria-label="Save"]');
  if (!button) throw new Error(`Missing Save button for ${categoryName}; DOM=${testContainer?.textContent}`);
  await testAct(async () => {
    button.click();
    await flushMoneyScreen();
  });
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockConfirm.mockResolvedValue(true);
  delete mockFlags.oorva_cx_admin;
  mockFlags.oorva_brand = true;
  mockFlags.oorva_admin_money_ux = true;
  mockFlags.platform_fee_settings = true;
  mockReadbackData = { config: adminCommissionConfig, rows: adminCommissionCategories };
  mockCommissionConfig = adminCommissionConfig;
  mockServerCategories = adminCommissionCategories.map((row) => ({ ...row }));
  mockFeesConfig = adminPlatformFees;
  mockCoinsConfig = adminCoinsConfig;
  mockReadbackReloadCount = 0;
  mockReadbackLatestOnly = false;
  mockCategoryReadbackOverride = null;
  mockCategoryListError = null;
  mockCoinConfigReadError = null;
  mockFeeReadError = null;
  mockGetCommissionConfig.mockImplementation(async () => mockCommissionConfig);
  mockListCommissionCategories.mockImplementation(async () => {
    if (mockCategoryListError) throw mockCategoryListError;
    return mockServerCategories.map((row) => ({ ...row }));
  });
  mockSetCategoryCommission.mockImplementation(async (id: string, bp: number | null) => {
    const readbackOverride = mockCategoryReadbackOverride;
    mockServerCategories = mockServerCategories.map((row) => row.id === id
      ? { ...row, commission_bp: readbackOverride?.id === id
        ? readbackOverride.commission_bp
        : bp }
      : row);
  });
  mockSetCommissionConfig.mockImplementation(async (config: AdminCommissionConfig) => {
    mockCommissionConfig = config;
    return config;
  });
  mockGetPlatformFees.mockImplementation(async () => {
    if (mockFeeReadError) throw mockFeeReadError;
    return mockFeesConfig;
  });
  mockSetPlatformFees.mockImplementation(async (config: AdminPlatformFees) => {
    mockFeesConfig = config;
    return config;
  });
  mockGetAdminCoinsConfig.mockImplementation(async () => {
    if (mockCoinConfigReadError) throw mockCoinConfigReadError;
    return mockCoinsConfig;
  });
  mockGetAdminCoinSummary.mockImplementation(async () => adminCoinSummary);
  mockSetAdminCoinsConfig.mockImplementation(async (config: CoinsConfig) => {
    mockCoinsConfig = config;
    return config;
  });
  mockSetCoinsFeature.mockResolvedValue(undefined);
});

afterEach(async () => {
  if (testRoot) {
    await testAct(async () => {
      testRoot?.unmount();
      await flushMoneyScreen();
    });
  }
  testContainer?.remove();
  testRoot = undefined;
  testContainer = undefined;
  document.body.innerHTML = '';
});

afterAll(() => mockDom.window.close());

describe('admin money configuration editors', () => {
  it('MN-CATEGORY-OVERRIDES-SEARCH filters names, service types and status without changing row identity', () => {
    const categories = [
      { id: 'air', name: 'Air-Conditioner Repair', archetype: 'inspect_quote', active: true, commission_bp: null },
      { id: 'yoga', name: 'Yoga Session', archetype: 'time_based', active: true, commission_bp: 0 },
      { id: 'plumbing', name: 'Plumbing', archetype: 'fixed', active: false, commission_bp: null },
    ];

    const nameMatches = filterCommissionCategories(categories, '  air conditioner  ');
    expect(nameMatches).toEqual([categories[0]]);
    expect(nameMatches[0]).toBe(categories[0]);
    expect(filterCommissionCategories(categories, 'TIME BASED')).toEqual([categories[1]]);
    expect(filterCommissionCategories(categories, 'active')).toEqual([categories[0], categories[1]]);
    expect(filterCommissionCategories(categories, 'inactive')).toEqual([categories[2]]);
    expect(filterCommissionCategories(categories, '   ')).toEqual(categories);
    expect(filterCommissionCategories(categories, 'no such category')).toEqual([]);
    expect(categories.map((category) => category.id)).toEqual(['air', 'yoga', 'plumbing']);
  });

  it('MN-CATEGORY-ZERO-IS-OVERRIDE distinguishes a stored 0 bp override from inherit-default', async () => {
    mockServerCategories = adminCommissionCategories.map((row) => row.id === 'yoga'
      ? { ...row, commission_bp: 0 }
      : { ...row });
    mockReadbackData = { config: adminCommissionConfig, rows: mockServerCategories };
    await mountMoneyScreen(AdminCommissionScreen);

    const yogaInput = categoryRow('Yoga Session')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]');
    expect(yogaInput?.value).toBe('0');
    expect(categoryRow('Yoga Session')?.textContent).toContain('Current: 0 bp override · Draft: 0 bp override');
    expect(categoryRow('Yoga Session')?.textContent).not.toContain('Current: Inherit default');
  });

  it('MN-COIN-PAISE-BP-PREVIEWS converts stored units only for display', () => {
    expect(formatPaisePreview('10')).toBe('10 paise = ₹0.10');
    expect(formatPaisePreview('1000')).toBe('1000 paise = ₹10');
    expect(formatPaisePreview('')).toBeNull();
    expect(formatPaisePreview('1.5')).toBeNull();
    expect(formatBasisPointsPreview('100')).toBe('100 bp = 1.00%');
    expect(formatBasisPointsPreview('1000')).toBe('1000 bp = 10.00%');
    expect(formatBasisPointsPreview('')).toBeNull();
    expect(parseCoinsDraft(coinsConfigToDraft(adminCoinsConfig))).toEqual(adminCoinsConfig);
  });

  it('MN-COIN-SUMMARY-AS-OF-STALE-READ renders server liability and retains it when refresh fails', async () => {
    const serverSummary = {
      issued_paise: 10000,
      redeemed_paise: 9000,
      expired_paise: 100,
      outstanding_paise: 9999,
      budget_paise: 20000,
      budget_left_paise: 10000,
    };
    mockReadbackData = { config: adminCoinsConfig, summary: serverSummary };
    await mountMoneyScreen(AdminCoinsScreen);
    const summaryValue = (label: string) => {
      const labelText = [...(testContainer?.querySelectorAll('span') ?? [])]
        .find((element) => element.textContent === label);
      return labelText?.parentElement?.querySelectorAll('span')[1]?.textContent;
    };

    const summaryPosition = (testContainer?.textContent ?? '').indexOf('Program summary');
    const switchPosition = (testContainer?.textContent ?? '').indexOf('Feature switches');
    expect(summaryPosition).toBeGreaterThanOrEqual(0);
    expect(summaryPosition).toBeLessThan(switchPosition);
    expect(summaryValue('Outstanding liability')).toBe('₹99.99');
    expect(summaryValue('Earned and bonus issued')).toBe('₹100');
    expect(testContainer?.textContent).toContain('As of');

    mockGetAdminCoinSummary.mockRejectedValueOnce(new Error('summary refresh unavailable'));
    await pressMoneyButton('Refresh screen');
    expect(testContainer?.textContent).toContain('Refresh failed; showing the last successful coin summary. summary refresh unavailable');
    expect(summaryValue('Outstanding liability')).toBe('₹99.99');
    expect(testContainer?.textContent).toContain('As of');

    await pressMoneyButton('Retry coin summary refresh');
    expect(testContainer?.textContent).not.toContain('summary refresh unavailable');
    expect(summaryValue('Outstanding liability')).toBe('₹10');
  });

  it('MN-COIN-FEATURE-SWITCHES-SUCCESS saves earning and redemption independently with server feedback', async () => {
    const enabledConfig: CoinsConfig = {
      ...adminCoinsConfig,
      coins_earning_enabled: true,
      coins_redemption_enabled: true,
    };
    const pendingWrite = deferred<void>();
    mockCoinsConfig = enabledConfig;
    mockReadbackData = { config: enabledConfig, summary: adminCoinSummary };
    mockSetCoinsFeature.mockImplementation(async (key: 'coins_earning' | 'coins_redemption', enabled: boolean) => {
      await pendingWrite.promise;
      mockCoinsConfig = {
        ...mockCoinsConfig,
        ...(key === 'coins_earning'
          ? { coins_earning_enabled: enabled }
          : { coins_redemption_enabled: enabled }),
      };
    });
    await mountMoneyScreen(AdminCoinsScreen);

    expect(moneySwitchInput('Earning')?.checked).toBe(true);
    expect(moneySwitchInput('Redemption')?.checked).toBe(true);
    await toggleMoneySwitch('Earning');
    expect(moneySwitchInput('Earning')).toBeNull();
    expect(moneySwitchInput('Redemption')?.disabled).toBe(true);
    expect(testContainer?.textContent).toContain('Saving earning switch…');
    await testAct(async () => {
      pendingWrite.resolve(undefined);
      await flushMoneyScreen();
    });
    expect(mockSetCoinsFeature).toHaveBeenNthCalledWith(1, 'coins_earning', false);
    expect(moneySwitchInput('Earning')?.checked).toBe(false);
    expect(moneySwitchInput('Redemption')?.checked).toBe(true);
    expect(moneySwitchInput('Earning')?.disabled).toBe(false);
    expect(mockToast).toHaveBeenLastCalledWith({ message: 'Earning paused', tone: 'success' });

    await toggleMoneySwitch('Redemption');
    expect(mockSetCoinsFeature).toHaveBeenNthCalledWith(2, 'coins_redemption', false);
    expect(moneySwitchInput('Earning')?.checked).toBe(false);
    expect(moneySwitchInput('Redemption')?.checked).toBe(false);
    expect(mockToast).toHaveBeenLastCalledWith({ message: 'Redemption paused', tone: 'success' });
    expect(mockCoinsConfig).toMatchObject(adminCoinsConfig);
    expect(testContainer?.textContent).toContain('Outstanding liability₹10');
    expect(mockSetAdminCoinsConfig).not.toHaveBeenCalled();
  });

  it('MN-COIN-FEATURE-SWITCH-FAILURE marks the state unverified and recovers after a refresh', async () => {
    const enabledConfig: CoinsConfig = {
      ...adminCoinsConfig,
      coins_earning_enabled: true,
      coins_redemption_enabled: true,
    };
    mockCoinsConfig = enabledConfig;
    mockReadbackData = { config: enabledConfig, summary: adminCoinSummary };
    mockSetCoinsFeature.mockRejectedValueOnce(new Error('feature update refused'));
    await mountMoneyScreen(AdminCoinsScreen);

    await toggleMoneySwitch('Earning');
    expect(mockSetCoinsFeature).toHaveBeenCalledWith('coins_earning', false);
    expect(moneySwitchInput('Earning')).toBeNull();
    expect(moneySwitchInput('Redemption')?.checked).toBe(true);
    expect(testContainer?.textContent).toContain('feature update refused');
    expect(testContainer?.textContent).toContain('Feature switch status is UNVERIFIED.');
    expect(mockToast).not.toHaveBeenCalled();
    expect(mockReadbackReloadCount).toBe(0);

    await pressMoneyButton('Refresh feature status');
    expect(moneySwitchInput('Earning')?.checked).toBe(true);
    expect(moneySwitchInput('Redemption')?.checked).toBe(true);
    expect(testContainer?.textContent).not.toContain('Feature switch status is UNVERIFIED.');
    expect(testContainer?.textContent).not.toContain('feature update refused');
    expect(mockReadbackReloadCount).toBe(1);
  });

  it('MN-COIN-SUMMARY-READ-FAILURE keeps independently confirmed switches visible and retryable', async () => {
    const enabledConfig: CoinsConfig = {
      ...adminCoinsConfig,
      coins_earning_enabled: true,
      coins_redemption_enabled: true,
    };
    mockCoinsConfig = enabledConfig;
    mockReadbackData = { config: enabledConfig, summary: null };
    mockSetCoinsFeature.mockImplementation(async (key: 'coins_earning' | 'coins_redemption', enabled: boolean) => {
      mockCoinsConfig = {
        ...mockCoinsConfig,
        ...(key === 'coins_earning'
          ? { coins_earning_enabled: enabled }
          : { coins_redemption_enabled: enabled }),
      };
    });
    await mountMoneyScreen(AdminCoinsScreen);
    mockGetAdminCoinSummary.mockRejectedValueOnce(new Error('summary refresh unavailable'));

    await toggleMoneySwitch('Earning');
    expect(moneySwitchInput('Earning')?.checked).toBe(false);
    expect(moneySwitchInput('Redemption')?.checked).toBe(true);
    expect(testContainer?.textContent).toContain('Coin summary unavailable. summary refresh unavailable');
    expect(testContainer?.textContent).not.toContain('Feature switch status is UNVERIFIED.');
    expect(mockToast).toHaveBeenLastCalledWith({ message: 'Earning paused', tone: 'success' });

    await pressMoneyButton('Retry coin summary refresh');
    expect(moneySwitchInput('Earning')?.checked).toBe(false);
    expect(moneySwitchInput('Redemption')?.checked).toBe(true);
    expect(testContainer?.textContent).not.toContain('summary refresh unavailable');
    expect(testContainer?.textContent).not.toContain('Feature switch status is UNVERIFIED.');
    expect(testContainer?.textContent).toContain('As of');
    expect(testContainer?.textContent).toContain('Outstanding liability₹10');
    expect(mockReadbackReloadCount).toBe(1);
  });

  it('MN-COIN-FEATURE-READ-FAILURE keeps switch states unverified until the config read succeeds', async () => {
    const initialConfig: CoinsConfig = {
      ...adminCoinsConfig,
      coins_earning_enabled: true,
      coins_redemption_enabled: false,
    };
    mockCoinsConfig = initialConfig;
    mockReadbackData = { config: initialConfig, summary: adminCoinSummary };
    await mountMoneyScreen(AdminCoinsScreen);

    mockCoinConfigReadError = new Error('feature config unavailable');
    await pressMoneyButton('Refresh screen');
    expect(moneySwitchInput('Earning')).toBeNull();
    expect(moneySwitchInput('Redemption')).toBeNull();
    expect(testContainer?.textContent).toContain('Feature switch status is UNVERIFIED.');
    expect(testContainer?.textContent).toContain('Feature status refresh failed; switch state is UNVERIFIED. feature config unavailable');
    expect(testContainer?.textContent).toContain('As of');

    mockCoinConfigReadError = null;
    await pressMoneyButton('Refresh feature status');
    expect(moneySwitchInput('Earning')?.checked).toBe(true);
    expect(moneySwitchInput('Redemption')?.checked).toBe(false);
    expect(testContainer?.textContent).not.toContain('Feature switch status is UNVERIFIED.');
    expect(testContainer?.textContent).not.toContain('feature config unavailable');
    expect(mockReadbackReloadCount).toBe(2);
  });

  it('MN-COIN-SWITCH-READBACK-RECOVERABLE rejects pre-write reads but accepts a later independent server change', async () => {
    const initialConfig: CoinsConfig = {
      ...adminCoinsConfig,
      coins_earning_enabled: false,
      coins_redemption_enabled: true,
    };
    const preWriteConfig = { ...initialConfig };
    const preWriteRead = deferred<CoinsConfig>();
    mockReadbackLatestOnly = true;
    mockCoinsConfig = initialConfig;
    mockReadbackData = { config: initialConfig, summary: adminCoinSummary };
    mockGetAdminCoinsConfig.mockImplementationOnce(() => preWriteRead.promise);
    mockSetCoinsFeature.mockImplementation(async (key: 'coins_earning' | 'coins_redemption', enabled: boolean) => {
      mockCoinsConfig = {
        ...mockCoinsConfig,
        ...(key === 'coins_earning'
          ? { coins_earning_enabled: enabled }
          : { coins_redemption_enabled: enabled }),
      };
    });
    await mountMoneyScreen(AdminCoinsScreen);

    await pressMoneyButton('Refresh screen');
    await toggleMoneySwitch('Earning');
    expect(mockSetCoinsFeature).toHaveBeenNthCalledWith(1, 'coins_earning', true);
    expect(moneySwitchInput('Earning')?.disabled).toBe(false);
    expect(moneySwitchInput('Redemption')?.disabled).toBe(false);
    expect(testContainer?.textContent).not.toContain('Saving earning switch…');
    expect(moneySwitchInput('Earning')?.checked).toBe(true);

    await testAct(async () => {
      preWriteRead.resolve(preWriteConfig);
      await flushMoneyScreen();
    });
    expect(moneySwitchInput('Earning')?.checked).toBe(true);

    mockCoinsConfig = { ...mockCoinsConfig, coins_earning_enabled: false };
    await pressMoneyButton('Refresh screen');
    expect(moneySwitchInput('Earning')?.checked).toBe(false);
    expect(moneySwitchInput('Earning')?.disabled).toBe(false);

    mockGetAdminCoinSummary.mockRejectedValueOnce(new Error('coin summary refresh unavailable'));
    await pressMoneyButton('Refresh screen');
    expect(moneySwitchInput('Earning')?.checked).toBe(false);
    expect(moneySwitchInput('Earning')?.disabled).toBe(false);
    expect(testContainer?.textContent).toContain('coin summary refresh unavailable');
    expect(testContainer?.textContent).not.toContain('Saving earning switch…');

    await pressMoneyButton('Retry coin summary refresh');
    expect(moneySwitchInput('Earning')?.checked).toBe(false);
    expect(moneySwitchInput('Earning')?.disabled).toBe(false);
    expect(testContainer?.textContent).not.toContain('coin summary refresh unavailable');
    expect(mockReadbackReloadCount).toBe(4);
  });

  it('MN-COIN-CONFIG-SAVE-INTERLEAVED-FEATURE-WRITE keeps an acknowledged toggle unverified until recovery', async () => {
    const initialConfig: CoinsConfig = {
      ...adminCoinsConfig,
      coins_earning_enabled: false,
      coins_redemption_enabled: false,
    };
    const staleSavedConfig: CoinsConfig = {
      ...initialConfig,
      earn_rate_bp: 150,
      coins_earning_enabled: false,
    };
    const pendingConfigWrite = deferred<CoinsConfig>();
    const pendingReadback = deferred<CoinsConfig>();
    const pendingFeatureWrite = deferred<void>();
    mockCoinsConfig = initialConfig;
    mockReadbackData = { config: initialConfig, summary: adminCoinSummary };
    mockSetAdminCoinsConfig.mockImplementationOnce(() => pendingConfigWrite.promise);
    mockSetCoinsFeature.mockImplementation(async (key: 'coins_earning' | 'coins_redemption', enabled: boolean) => {
      await pendingFeatureWrite.promise;
      mockCoinsConfig = {
        ...mockCoinsConfig,
        ...(key === 'coins_earning'
          ? { coins_earning_enabled: enabled }
          : { coins_redemption_enabled: enabled }),
      };
    });
    await mountMoneyScreen(AdminCoinsScreen);
    await changeMoneyInput('Earn rate (basis points)', '150');
    await toggleMoneySwitch('Earning');
    expect(testContainer?.textContent).toContain('Saving earning switch…');
    await pressMoneyButton('Save coins configuration');
    expect(testContainer?.querySelector<HTMLInputElement>('input[aria-label="Earn rate (basis points)"]')?.disabled).toBe(true);
    expect(moneySwitchInput('Earning')).toBeNull();
    expect(moneySwitchInput('Redemption')?.disabled).toBe(true);
    expect(testContainer?.textContent).toContain('Feature switch status is UNVERIFIED.');

    await testAct(async () => {
      pendingFeatureWrite.resolve(undefined);
      await flushMoneyScreen();
    });
    expect(mockSetCoinsFeature).toHaveBeenCalledWith('coins_earning', true);
    expect(moneySwitchInput('Earning')?.checked).toBe(true);
    expect(moneySwitchInput('Redemption')?.checked).toBe(false);
    expect(testContainer?.textContent).not.toContain('Feature switch status is UNVERIFIED.');

    mockCoinsConfig = {
      ...staleSavedConfig,
      coins_earning_enabled: true,
      coins_redemption_enabled: false,
    };
    mockGetAdminCoinsConfig.mockImplementationOnce(() => pendingReadback.promise);
    await testAct(async () => {
      pendingConfigWrite.resolve(staleSavedConfig);
      await flushMoneyScreen();
    });
    expect(moneySwitchInput('Earning')).toBeNull();
    expect(moneySwitchInput('Redemption')?.checked).toBe(false);
    expect(testContainer?.textContent).toContain('Feature switch status is UNVERIFIED.');
    expect(testContainer?.querySelector<HTMLInputElement>('input[aria-label="Earn rate (basis points)"]')?.disabled).toBe(false);
    expect(testContainer?.textContent).toContain('Coins configuration saved.');
    expect(testContainer?.textContent).not.toContain('Saving coin settings.');

    await testAct(async () => {
      pendingReadback.reject(new Error('coin summary refresh unavailable'));
      await flushMoneyScreen();
    });
    expect(moneySwitchInput('Earning')).toBeNull();
    expect(moneySwitchInput('Redemption')).toBeNull();
    expect(testContainer?.querySelector<HTMLInputElement>('input[aria-label="Earn rate (basis points)"]')?.value).toBe('150');
    expect(testContainer?.textContent).toContain('coin summary refresh unavailable');
    expect(testContainer?.textContent).toContain('Coins configuration saved.');

    await pressMoneyButton('Refresh feature status');
    expect(moneySwitchInput('Earning')?.checked).toBe(true);
    expect(moneySwitchInput('Redemption')?.checked).toBe(false);
    expect(testContainer?.querySelector<HTMLInputElement>('input[aria-label="Earn rate (basis points)"]')?.value).toBe('150');
    expect(testContainer?.textContent).not.toContain('coin summary refresh unavailable');
    expect(mockReadbackReloadCount).toBe(3);
  });

  it('MN-COIN-POLICY-SAVE-PENDING allows independent flag refresh and preserves the policy draft through late response', async () => {
    const initialConfig: CoinsConfig = {
      ...adminCoinsConfig,
      coins_earning_enabled: true,
      coins_redemption_enabled: false,
    };
    const refreshedFlags: CoinsConfig = {
      ...initialConfig,
      coins_earning_enabled: false,
      coins_redemption_enabled: true,
    };
    const latePolicyResponse: CoinsConfig = {
      ...initialConfig,
      earn_rate_bp: 150,
      coins_earning_enabled: true,
      coins_redemption_enabled: false,
    };
    const pendingPolicyWrite = deferred<CoinsConfig>();
    mockCoinsConfig = initialConfig;
    mockReadbackData = { config: initialConfig, summary: adminCoinSummary };
    mockSetAdminCoinsConfig.mockImplementationOnce(() => pendingPolicyWrite.promise);
    await mountMoneyScreen(AdminCoinsScreen);

    await changeMoneyInput('Earn rate (basis points)', '150');
    await pressMoneyButton('Save coins configuration');
    const earnRateInput = testContainer?.querySelector<HTMLInputElement>(
      'input[aria-label="Earn rate (basis points)"]',
    );
    expect(earnRateInput?.disabled).toBe(true);

    mockCoinsConfig = { ...refreshedFlags, earn_rate_bp: 100 };
    await pressMoneyButton('Refresh screen');
    expect(moneySwitchInput('Earning')?.checked).toBe(false);
    expect(moneySwitchInput('Redemption')?.checked).toBe(true);
    expect(moneySwitchInput('Earning')?.disabled).toBe(false);
    expect(moneySwitchInput('Redemption')?.disabled).toBe(false);
    expect(earnRateInput?.value).toBe('150');
    expect(testContainer?.textContent).toContain('Unsaved coin configuration edits are preserved while server settings refresh.');

    mockCoinsConfig = { ...refreshedFlags, earn_rate_bp: 150 };
    await testAct(async () => {
      pendingPolicyWrite.resolve(latePolicyResponse);
      await flushMoneyScreen();
    });
    expect(moneySwitchInput('Earning')?.checked).toBe(false);
    expect(moneySwitchInput('Redemption')?.checked).toBe(true);
    expect(earnRateInput?.disabled).toBe(false);
    expect(earnRateInput?.value).toBe('150');
    expect(testContainer?.textContent).toContain('Coins configuration saved.');
    expect(testContainer?.textContent).not.toContain('Feature switch status is UNVERIFIED.');
    expect(testContainer?.textContent).not.toContain('Unsaved coin configuration edits');
    expect(mockReadbackReloadCount).toBe(2);
  });

  it('MN-COIN-SAVE-INTERLEAVED-AUTH-OBSERVATION keeps both states unverified across same-value and out-of-order reads', async () => {
    const observedConfig: CoinsConfig = {
      ...adminCoinsConfig,
      coins_earning_enabled: true,
      coins_redemption_enabled: false,
    };
    const staleSavedConfig: CoinsConfig = {
      ...observedConfig,
      earn_rate_bp: 150,
      coins_earning_enabled: false,
      coins_redemption_enabled: true,
    };
    const olderRead = deferred<CoinsConfig>();
    const sameValueRead = deferred<CoinsConfig>();
    const pendingConfigWrite = deferred<CoinsConfig>();
    mockReadbackLatestOnly = true;
    mockCoinsConfig = observedConfig;
    mockReadbackData = { config: observedConfig, summary: adminCoinSummary };
    mockSetAdminCoinsConfig.mockImplementationOnce(() => pendingConfigWrite.promise);
    mockGetAdminCoinsConfig
      .mockImplementationOnce(() => olderRead.promise)
      .mockImplementationOnce(() => sameValueRead.promise);
    await mountMoneyScreen(AdminCoinsScreen);

    await changeMoneyInput('Earn rate (basis points)', '150');
    await pressMoneyButton('Save coins configuration');
    await pressMoneyButton('Refresh screen');
    await pressMoneyButton('Refresh screen');
    expect(mockReadbackReloadCount).toBe(2);

    await testAct(async () => {
      sameValueRead.resolve(observedConfig);
      await flushMoneyScreen();
    });
    expect(moneySwitchInput('Earning')?.checked).toBe(true);
    expect(moneySwitchInput('Redemption')?.checked).toBe(false);
    expect(testContainer?.textContent).not.toContain('Feature switch status is UNVERIFIED.');

    await testAct(async () => {
      olderRead.resolve(staleSavedConfig);
      await flushMoneyScreen();
    });
    expect(moneySwitchInput('Earning')?.checked).toBe(true);
    expect(moneySwitchInput('Redemption')?.checked).toBe(false);

    mockCoinConfigReadError = new Error('coin refresh after save unavailable');
    await testAct(async () => {
      pendingConfigWrite.resolve(staleSavedConfig);
      await flushMoneyScreen();
    });
    expect(moneySwitchInput('Earning')).toBeNull();
    expect(moneySwitchInput('Redemption')).toBeNull();
    expect(testContainer?.textContent).toContain('Coins configuration saved.');
    expect(testContainer?.querySelector<HTMLButtonElement>('button[aria-label="Refresh feature status"]')?.disabled).toBe(false);
    expect(testContainer?.textContent).toContain('coin refresh after save unavailable');

    mockCoinConfigReadError = null;
    mockCoinsConfig = observedConfig;
    await pressMoneyButton('Refresh feature status');
    expect(moneySwitchInput('Earning')?.checked).toBe(true);
    expect(moneySwitchInput('Redemption')?.checked).toBe(false);
    expect(testContainer?.textContent).not.toContain('coin refresh after save unavailable');
    expect(mockReadbackReloadCount).toBe(4);
  });

  it('MN-COIN-REFRESH-BEFORE-CONFIG-SAVE-UNVERIFIED refuses stale opposite flags until a later refresh', async () => {
    const confirmedConfig: CoinsConfig = {
      ...adminCoinsConfig,
      coins_earning_enabled: true,
      coins_redemption_enabled: false,
    };
    const staleRefreshConfig: CoinsConfig = {
      ...confirmedConfig,
      coins_earning_enabled: false,
      coins_redemption_enabled: true,
    };
    const savedConfig: CoinsConfig = { ...confirmedConfig, earn_rate_bp: 150 };
    const pendingRefresh = deferred<CoinsConfig>();
    const pendingConfigWrite = deferred<CoinsConfig>();
    mockReadbackLatestOnly = true;
    mockCoinsConfig = confirmedConfig;
    mockReadbackData = { config: confirmedConfig, summary: adminCoinSummary };
    mockGetAdminCoinsConfig.mockImplementationOnce(() => pendingRefresh.promise);
    mockSetAdminCoinsConfig.mockImplementationOnce(() => pendingConfigWrite.promise);
    await mountMoneyScreen(AdminCoinsScreen);

    await pressMoneyButton('Refresh screen');
    await changeMoneyInput('Earn rate (basis points)', '150');
    await pressMoneyButton('Save coins configuration');
    expect(testContainer?.querySelector<HTMLInputElement>('input[aria-label="Earn rate (basis points)"]')?.disabled).toBe(true);

    await testAct(async () => {
      pendingRefresh.resolve(staleRefreshConfig);
      await flushMoneyScreen();
    });
    expect(moneySwitchInput('Earning')).toBeNull();
    expect(moneySwitchInput('Redemption')).toBeNull();
    expect(testContainer?.textContent).toContain('Feature switch status is UNVERIFIED.');

    mockCoinConfigReadError = new Error('post-save coin refresh unavailable');
    await testAct(async () => {
      pendingConfigWrite.resolve(savedConfig);
      await flushMoneyScreen();
    });
    expect(moneySwitchInput('Earning')).toBeNull();
    expect(moneySwitchInput('Redemption')).toBeNull();
    expect(testContainer?.textContent).toContain('Coins configuration saved.');
    expect(testContainer?.textContent).toContain('post-save coin refresh unavailable');
    expect(testContainer?.textContent).toContain('Refresh feature status');

    mockCoinConfigReadError = null;
    mockCoinsConfig = savedConfig;
    await pressMoneyButton('Refresh feature status');
    expect(moneySwitchInput('Earning')?.checked).toBe(true);
    expect(moneySwitchInput('Redemption')?.checked).toBe(false);
    expect(testContainer?.querySelector<HTMLInputElement>('input[aria-label="Earn rate (basis points)"]')?.value).toBe('150');
    expect(testContainer?.textContent).not.toContain('Feature switch status is UNVERIFIED.');
    expect(testContainer?.textContent).not.toContain('post-save coin refresh unavailable');
    expect(mockReadbackReloadCount).toBe(3);
  });

  it('MN-COINS-GROUPED-PREVIEW shows denomination, earning, redemption and expiry/budget sections', async () => {
    mockReadbackData = { config: adminCoinsConfig, summary: adminCoinSummary };
    await mountMoneyScreen(AdminCoinsScreen);
    const adjacentPreview = (label: string) => {
      const input = testContainer?.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
      return input?.closest('label')?.nextElementSibling?.textContent;
    };

    const text = testContainer?.textContent ?? '';
    const sections = [
      'Coin denomination settings',
      'Earning settings',
      'Redemption settings',
      'Expiry and budget',
    ].map((title) => text.indexOf(title));
    expect(sections.every((position) => position >= 0)).toBe(true);
    expect(sections).toEqual([...sections].sort((a, b) => a - b));
    expect(adjacentPreview('Coin denomination (paise; 1, 10 or 100)')).toBe('10 paise = ₹0.10');
    expect(adjacentPreview('Earn rate (basis points)')).toBe('100 bp = 1.00%');
    expect(adjacentPreview('Per-booking cap (paise; blank = none)')).toBe('No cap');
    expect(adjacentPreview('First completed booking bonus (paise)')).toBe('1000 paise = ₹10');
    expect(adjacentPreview('Monthly earning cap (paise)')).toBe('100000 paise = ₹1,000');
    expect(adjacentPreview('Redemption cap (basis points)')).toBe('1000 bp = 10.00%');
    expect(adjacentPreview('Pilot budget (paise; blank = none)')).toBe('1000000 paise = ₹10,000');
    expect(text.indexOf('Current → draft · review only')).toBeLessThan(text.indexOf('Save coins configuration'));

    await changeMoneyInput('Coin denomination (paise; 1, 10 or 100)', '100');
    await changeMoneyInput('Earn rate (basis points)', '200');
    await changeMoneyInput('Per-booking cap (paise; blank = none)', '5000');
    await changeMoneyInput('First completed booking bonus (paise)', '1500');
    await changeMoneyInput('Monthly earning cap (paise)', '200000');
    await changeMoneyInput('Redemption cap (basis points)', '1250');
    await changeMoneyInput('Pilot budget (paise; blank = none)', '500000');
    expect(adjacentPreview('Coin denomination (paise; 1, 10 or 100)')).toBe('100 paise = ₹1');
    expect(adjacentPreview('Earn rate (basis points)')).toBe('200 bp = 2.00%');
    expect(adjacentPreview('Per-booking cap (paise; blank = none)')).toBe('5000 paise = ₹50');
    expect(adjacentPreview('First completed booking bonus (paise)')).toBe('1500 paise = ₹15');
    expect(adjacentPreview('Monthly earning cap (paise)')).toBe('200000 paise = ₹2,000');
    expect(adjacentPreview('Redemption cap (basis points)')).toBe('1250 bp = 12.50%');
    expect(adjacentPreview('Pilot budget (paise; blank = none)')).toBe('500000 paise = ₹5,000');
    const changedText = testContainer?.textContent ?? '';
    expect(changedText).toContain('Unsaved coin configuration edits are preserved while server settings refresh.');
    expect(changedText).toContain('Current: 10 paise · Draft: 100 paise');
    expect(changedText).toContain('Current: 100 bp · Draft: 200 bp');
    expect(changedText).toContain('Current: No cap (null) · Draft: 5000 paise');
    expect(changedText.indexOf('Current → draft · review only')).toBeLessThan(changedText.indexOf('Save coins configuration'));
  });

  it('MN-COIN-SAVE-PENDING-READBACK locks fields while saving and keeps saved feedback across a failed summary read', async () => {
    mockReadbackData = { config: adminCoinsConfig, summary: adminCoinSummary };
    const savedConfig = { ...adminCoinsConfig, coin_paise: 100 };
    const pendingWrite = deferred<CoinsConfig>();
    mockSetAdminCoinsConfig.mockImplementation(async (config: CoinsConfig) => {
      await pendingWrite.promise;
      mockCoinsConfig = config;
      return config;
    });
    await mountMoneyScreen(AdminCoinsScreen);
    await changeMoneyInput('Coin denomination (paise; 1, 10 or 100)', '100');
    await pressMoneyButton('Save coins configuration');

    const denominationInput = testContainer?.querySelector<HTMLInputElement>(
      'input[aria-label="Coin denomination (paise; 1, 10 or 100)"]',
    );
    expect(denominationInput?.disabled).toBe(true);
    expect(testContainer?.textContent).toContain('Saving coin settings. Editing is paused until the write completes.');

    mockGetAdminCoinSummary.mockRejectedValueOnce(new Error('coin summary unavailable'));
    await testAct(async () => {
      pendingWrite.resolve(savedConfig);
      await flushMoneyScreen();
    });
    expect(denominationInput?.disabled).toBe(false);
    expect(denominationInput?.value).toBe('100');
    expect(testContainer?.textContent).toContain('Coins configuration saved.');
    expect(testContainer?.textContent).toContain('coin summary unavailable');
    expect(testContainer?.textContent).not.toContain('Unsaved coin configuration edits');

    await pressMoneyButton('Retry coin summary refresh');
    expect(denominationInput?.value).toBe('100');
    expect(testContainer?.textContent).not.toContain('coin summary unavailable');
    expect(mockReadbackReloadCount).toBe(1);
  });

  it('MN-COIN-POST-WRITE-EDIT-PRESERVED keeps new edits made while config readback is pending', async () => {
    mockReadbackData = { config: adminCoinsConfig, summary: adminCoinSummary };
    const savedConfig = { ...adminCoinsConfig, coin_paise: 100 };
    const pendingReadback = deferred<CoinsConfig>();
    mockGetAdminCoinsConfig.mockImplementationOnce(() => pendingReadback.promise);
    mockSetAdminCoinsConfig.mockImplementationOnce(async (config: CoinsConfig) => {
      mockCoinsConfig = config;
      return config;
    });
    await mountMoneyScreen(AdminCoinsScreen);
    await changeMoneyInput('Coin denomination (paise; 1, 10 or 100)', '100');
    await pressMoneyButton('Save coins configuration');

    const denominationInput = testContainer?.querySelector<HTMLInputElement>(
      'input[aria-label="Coin denomination (paise; 1, 10 or 100)"]',
    );
    const earnRateInput = testContainer?.querySelector<HTMLInputElement>('input[aria-label="Earn rate (basis points)"]');
    expect(denominationInput?.value).toBe('100');
    expect(earnRateInput?.disabled).toBe(false);
    expect(mockReadbackReloadCount).toBe(1);

    await changeMoneyInput('Earn rate (basis points)', '250');
    await testAct(async () => {
      pendingReadback.resolve(savedConfig);
      await flushMoneyScreen();
    });
    expect(earnRateInput?.value).toBe('250');
    expect(testContainer?.textContent).toContain('Unsaved coin configuration edits');
    expect(testContainer?.textContent).not.toContain('Coins configuration saved.');
  });

  it('MN-COIN-SAVE-REJECTION-RECOVERABLE keeps the dirty draft and re-enables editing', async () => {
    mockReadbackData = { config: adminCoinsConfig, summary: adminCoinSummary };
    mockSetAdminCoinsConfig.mockRejectedValueOnce(new Error('coins write refused'));
    await mountMoneyScreen(AdminCoinsScreen);
    await changeMoneyInput('Coin denomination (paise; 1, 10 or 100)', '100');
    await pressMoneyButton('Save coins configuration');

    const denominationInput = testContainer?.querySelector<HTMLInputElement>(
      'input[aria-label="Coin denomination (paise; 1, 10 or 100)"]',
    );
    expect(denominationInput?.disabled).toBe(false);
    expect(denominationInput?.value).toBe('100');
    expect(testContainer?.textContent).toContain('coins write refused');
    expect(testContainer?.textContent).toContain('Unsaved coin configuration edits');
    expect(testContainer?.textContent).not.toContain('Coins configuration saved.');
    expect(mockReadbackReloadCount).toBe(0);

    await pressMoneyButton('Save coins configuration');
    expect(denominationInput?.disabled).toBe(false);
    expect(denominationInput?.value).toBe('100');
    expect(testContainer?.textContent).toContain('Coins configuration saved.');
    expect(testContainer?.textContent).not.toContain('Unsaved coin configuration edits');
  });

  it('MN-COIN-REFRESH-PRESERVES-DIRTY-DRAFT keeps local edits when the server summary is refreshed', async () => {
    mockReadbackData = { config: adminCoinsConfig, summary: adminCoinSummary };
    mockCoinsConfig = { ...adminCoinsConfig, earn_rate_bp: 200 };
    await mountMoneyScreen(AdminCoinsScreen);
    await changeMoneyInput('Earn rate (basis points)', '150');
    await pressMoneyButton('Refresh screen');

    expect(testContainer?.querySelector<HTMLInputElement>('input[aria-label="Earn rate (basis points)"]')?.value).toBe('150');
    expect(testContainer?.textContent).toContain('Unsaved coin configuration edits are preserved while server settings refresh.');
    expect(testContainer?.textContent).toContain('Current: 200 bp · Draft: 150 bp');
    expect(mockReadbackReloadCount).toBe(1);
  });

  it('MN-COINS-LEGACY-COMPOSITION keeps settings and immediate switches when the brand parent is off', async () => {
    mockFlags.oorva_brand = false;
    mockFlags.oorva_admin_money_ux = true;
    mockReadbackData = { config: adminCoinsConfig, summary: adminCoinSummary };
    await mountMoneyScreen(AdminCoinsScreen);

    const text = testContainer?.textContent ?? '';
    expect(text).toContain('Feature switches');
    expect(text).toContain('Earning, redemption and expiry');
    expect(testContainer?.querySelector('input[aria-label="Coin denomination (paise; 1, 10 or 100)"]')).not.toBeNull();
    expect(text).not.toContain('Coin denomination settings');
    expect(text).not.toContain('Current → draft · review only');
  });

  it('MN-FEES-DIFF-BEFORE-SAVE shows stored units before the save action in the grouped layout', async () => {
    mockReadbackData = adminPlatformFees;
    await mountMoneyScreen(AdminFeesScreen);
    await changeMoneyInput('Inspect booking platform fee (₹)', '29.99');
    await changeMoneyInput('Proposal fee rate (%)', '1.25');

    const text = testContainer?.textContent ?? '';
    const diffPosition = text.indexOf('Current → draft · review only');
    const savePosition = text.indexOf('Save fee settings');
    const scopeNoticePosition = text.indexOf('Changes apply to new bookings only. Existing bookings keep their saved fee.');
    const firstFieldPosition = text.indexOf('Inspect booking platform fee (₹)');
    expect(diffPosition).toBeGreaterThanOrEqual(0);
    expect(diffPosition).toBeLessThan(savePosition);
    expect(scopeNoticePosition).toBeGreaterThanOrEqual(0);
    expect(scopeNoticePosition).toBeLessThan(firstFieldPosition);
    expect(text).toContain('Current: 100 bp · Draft: 125 bp');
    expect(text).toContain('Current: 2900 paise · Draft: 2999 paise');
  });

  it('MN-FEES-ADJACENT-STORED-UNIT-PREVIEWS shows and updates paise/bp beside every grouped fee input', async () => {
    mockReadbackData = adminPlatformFees;
    await mountMoneyScreen(AdminFeesScreen);
    const adjacentPreview = (label: string) => {
      const input = testContainer?.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
      return input?.closest('label')?.nextElementSibling?.textContent;
    };

    expect(adjacentPreview('Inspect booking platform fee (₹)')).toBe('2900 paise = ₹29');
    expect(adjacentPreview('Time-based session fee (₹)')).toBe('2900 paise = ₹29');
    expect(adjacentPreview('Session pack fee (₹)')).toBe('4900 paise = ₹49');
    expect(adjacentPreview('Proposal fee rate (%)')).toBe('100 bp = 1.00%');
    expect(adjacentPreview('Proposal fee minimum (₹)')).toBe('9900 paise = ₹99');
    expect(adjacentPreview('Proposal fee maximum (₹)')).toBe('49900 paise = ₹499');

    await changeMoneyInput('Inspect booking platform fee (₹)', '29.99');
    await changeMoneyInput('Time-based session fee (₹)', '30.50');
    await changeMoneyInput('Session pack fee (₹)', '50.01');
    await changeMoneyInput('Proposal fee rate (%)', '1.25');
    await changeMoneyInput('Proposal fee minimum (₹)', '99.50');
    await changeMoneyInput('Proposal fee maximum (₹)', '500.01');

    expect(adjacentPreview('Inspect booking platform fee (₹)')).toBe('2999 paise = ₹29.99');
    expect(adjacentPreview('Time-based session fee (₹)')).toBe('3050 paise = ₹30.50');
    expect(adjacentPreview('Session pack fee (₹)')).toBe('5001 paise = ₹50.01');
    expect(adjacentPreview('Proposal fee rate (%)')).toBe('125 bp = 1.25%');
    expect(adjacentPreview('Proposal fee minimum (₹)')).toBe('9950 paise = ₹99.50');
    expect(adjacentPreview('Proposal fee maximum (₹)')).toBe('50001 paise = ₹500.01');
  });

  it('MN-FEES-SAVE-REJECTION-READBACK-RECOVERABLE locks the form while saving and distinguishes write/read failures', async () => {
    mockReadbackData = adminPlatformFees;
    mockSetPlatformFees.mockRejectedValueOnce(new Error('fee write refused'));
    await mountMoneyScreen(AdminFeesScreen);
    await changeMoneyInput('Inspect booking platform fee (₹)', '31.50');
    await pressMoneyButton('Save fee settings');

    const inspectInput = testContainer?.querySelector<HTMLInputElement>(
      'input[aria-label="Inspect booking platform fee (₹)"]',
    );
    expect(inspectInput?.disabled).toBe(false);
    expect(inspectInput?.value).toBe('31.50');
    expect(testContainer?.textContent).toContain('fee write refused');
    expect(testContainer?.textContent).toContain('Unsaved fee edits are preserved while server settings refresh.');
    expect(testContainer?.textContent).not.toContain('Platform fees saved.');
    expect(mockReadbackReloadCount).toBe(0);

    const pendingWrite = deferred<AdminPlatformFees>();
    mockSetPlatformFees.mockImplementationOnce(async (config: AdminPlatformFees) => {
      await pendingWrite.promise;
      mockFeesConfig = config;
      return config;
    });
    mockFeeReadError = new Error('fee readback unavailable');
    await pressMoneyButton('Save fee settings');
    expect(inspectInput?.disabled).toBe(true);
    expect(testContainer?.querySelector<HTMLInputElement>('input[aria-label="Proposal fee rate (%)"]')?.disabled).toBe(true);
    expect(testContainer?.textContent).toContain('Saving platform fees. Editing is paused until the write completes.');

    await testAct(async () => {
      pendingWrite.resolve({ ...adminPlatformFees, inspect_quote: 3150 });
      await flushMoneyScreen();
    });
    expect(inspectInput?.disabled).toBe(false);
    expect(inspectInput?.value).toBe('31.50');
    expect(testContainer?.textContent).toContain('Platform fees saved.');
    expect(testContainer?.textContent).toContain('fee readback unavailable');
    expect(testContainer?.textContent).not.toContain('Unsaved fee edits are preserved while server settings refresh.');

    mockFeeReadError = null;
    await pressMoneyButton('Retry fee settings refresh');
    expect(inspectInput?.value).toBe('31.50');
    expect(testContainer?.textContent).not.toContain('fee readback unavailable');
    expect(mockReadbackReloadCount).toBe(2);
  });

  it('MN-FEES-POST-WRITE-EDIT-PRESERVED keeps new edits made while fee readback is pending', async () => {
    mockReadbackData = adminPlatformFees;
    const savedFees = { ...adminPlatformFees, inspect_quote: 3150 };
    const pendingReadback = deferred<AdminPlatformFees>();
    mockGetPlatformFees.mockImplementationOnce(() => pendingReadback.promise);
    mockSetPlatformFees.mockImplementationOnce(async (config: AdminPlatformFees) => {
      mockFeesConfig = config;
      return config;
    });
    await mountMoneyScreen(AdminFeesScreen);
    await changeMoneyInput('Inspect booking platform fee (₹)', '31.50');
    await pressMoneyButton('Save fee settings');

    const inspectInput = testContainer?.querySelector<HTMLInputElement>(
      'input[aria-label="Inspect booking platform fee (₹)"]',
    );
    const rateInput = testContainer?.querySelector<HTMLInputElement>('input[aria-label="Proposal fee rate (%)"]');
    expect(inspectInput?.value).toBe('31.50');
    expect(rateInput?.disabled).toBe(false);
    expect(mockReadbackReloadCount).toBe(1);

    await changeMoneyInput('Proposal fee rate (%)', '1.25');
    await testAct(async () => {
      pendingReadback.resolve(savedFees);
      await flushMoneyScreen();
    });
    expect(rateInput?.value).toBe('1.25');
    expect(testContainer?.textContent).toContain('Unsaved fee edits are preserved while server settings refresh.');
    expect(testContainer?.textContent).not.toContain('Platform fees saved.');
  });

  it('MN-FEES-LEGACY-COMPOSITION keeps the editor without the grouped diff when branding is off', async () => {
    mockFlags.oorva_brand = false;
    mockFlags.oorva_admin_money_ux = true;
    mockReadbackData = adminPlatformFees;
    await mountMoneyScreen(AdminFeesScreen);

    const text = testContainer?.textContent ?? '';
    const scopeNoticePosition = text.indexOf('Changes apply to new bookings only. Existing bookings keep their saved fee.');
    const firstFieldPosition = text.indexOf('Inspect booking platform fee (₹)');
    expect(testContainer?.querySelector('input[aria-label="Inspect booking platform fee (₹)"]')).not.toBeNull();
    expect(text).toContain('Save fee settings');
    expect(scopeNoticePosition).toBeGreaterThanOrEqual(0);
    expect(scopeNoticePosition).toBeLessThan(firstFieldPosition);
    expect(text).not.toContain('Current → draft · review only');
    expect(text).not.toContain('2900 paise = ₹29');
    expect(text).not.toContain('100 bp = 1.00%');
  });

  it('MN-FEES-POLICY-OFF keeps current fees active and routes to Features in legacy layout', async () => {
    mockFlags.platform_fee_settings = false;
    mockFlags.oorva_admin_money_ux = false;
    mockReadbackData = adminPlatformFees;
    await mountMoneyScreen(AdminFeesScreen);

    const text = testContainer?.textContent ?? '';
    expect(text).toContain('Fee settings are off');
    expect(text).toContain('Current fees continue to apply.');
    expect(testContainer?.querySelector('input[aria-label="Inspect booking platform fee (₹)"]')).toBeNull();
    expect(text).not.toContain('Save fee settings');
    await pressMoneyButton('Features');
    expect(mockRouterPush).toHaveBeenCalledWith('/admin/features');
  });

  it('MN-FEES-POLICY-OFF-GROUPED-ROUTE keeps the same Features destination with the grouped layout enabled', async () => {
    mockFlags.platform_fee_settings = false;
    mockFlags.oorva_admin_money_ux = true;
    mockReadbackData = adminPlatformFees;
    await mountMoneyScreen(AdminFeesScreen);

    expect(testContainer?.textContent).toContain('Current fees continue to apply.');
    expect(testContainer?.querySelector('input[aria-label="Inspect booking platform fee (₹)"]')).toBeNull();
    expect(testContainer?.textContent).not.toContain('Save fee settings');
    await pressMoneyButton('Features');
    expect(mockRouterPush).toHaveBeenCalledWith('/admin/features');
  });

  it('MN-CATEGORY-OVERRIDES-INTEGRATION preserves category drafts through filtering and uses row save plus readback', async () => {
    mockReadbackData = { config: adminCommissionConfig, rows: adminCommissionCategories };
    mockServerCategories = adminCommissionCategories.map((row) => ({ ...row }));
    // Simulate a concurrent canonical value arriving between the void write and reread.
    mockCategoryReadbackOverride = { id: 'yoga', commission_bp: 1500 };
    await mountMoneyScreen(AdminCommissionScreen);

    await changeMoneyInput('Search category overrides', 'Yoga');
    expect(categoryRow('Yoga Session')).not.toBeNull();
    expect(categoryRow('Air Repair')).toBeNull();
    await changeMoneyInput('Commission (bp)', '0');
    expect(categoryRow('Yoga Session')?.textContent).toContain('Current: Inherit default · Draft: 0 bp override');

    await changeMoneyInput('Search category overrides', 'Air');
    await changeMoneyInput('Commission (bp)', '700');
    expect(categoryRow('Air Repair')?.textContent).toContain('Current: 400 bp override · Draft: 700 bp override');
    await changeMoneyInput('Search category overrides', 'Yoga');
    expect(categoryRow('Yoga Session')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]')?.value).toBe('0');

    await pressMoneyButton('Save');
    expect(mockSetCategoryCommission).toHaveBeenCalledWith('yoga', 0);
    expect(mockListCommissionCategories).toHaveBeenCalledTimes(1);
    expect(mockReadbackReloadCount).toBe(1);
    expect(categoryRow('Yoga Session')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]')?.value).toBe('1500');
    expect(categoryRow('Yoga Session')?.textContent).toContain('Current: 1500 bp override · Draft: 1500 bp override');
    expect(testContainer?.textContent).toContain('Yoga Session commission saved.');

    await changeMoneyInput('Search category overrides', 'Air');
    expect(categoryRow('Air Repair')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]')?.value).toBe('700');
  });

  it('MN-CATEGORY-PENDING-ROW-LOCK keeps other category edits while one row saves', async () => {
    mockReadbackData = { config: adminCommissionConfig, rows: adminCommissionCategories };
    mockServerCategories = adminCommissionCategories.map((row) => ({ ...row }));
    const pendingWrite = deferred<void>();
    mockSetCategoryCommission.mockImplementationOnce(async (id: string, bp: number | null) => {
      await pendingWrite.promise;
      mockServerCategories = mockServerCategories.map((row) => row.id === id ? { ...row, commission_bp: bp } : row);
    });
    await mountMoneyScreen(AdminCommissionScreen);

    await changeCategoryInput('Yoga Session', '1300');
    await changeCategoryInput('Air Repair', '700');
    await pressCategorySave('Yoga Session');

    const yogaInput = categoryRow('Yoga Session')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]');
    const airInput = categoryRow('Air Repair')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]');
    expect(yogaInput?.disabled).toBe(true);
    expect(categoryRow('Yoga Session')?.textContent).toContain('Saving this category override…');
    expect(airInput?.disabled).toBe(false);
    expect(airInput?.value).toBe('700');

    await changeCategoryInput('Air Repair', '800');
    expect(airInput?.value).toBe('800');
    expect(categoryRow('Air Repair')?.textContent).toContain('Current: 400 bp override · Draft: 800 bp override');
    await testAct(async () => {
      pendingWrite.resolve(undefined);
      await flushMoneyScreen();
    });

    expect(mockSetCategoryCommission).toHaveBeenCalledWith('yoga', 1300);
    expect(mockReadbackReloadCount).toBe(1);
    expect(yogaInput?.disabled).toBe(false);
    expect(yogaInput?.value).toBe('1300');
    expect(categoryRow('Yoga Session')?.textContent).toContain('Current: 1300 bp override · Draft: 1300 bp override');
    expect(airInput?.value).toBe('800');
  });

  it('MN-CATEGORY-DISCARD-WHILE-WRITE preserves submitted and unrelated drafts through failed readback', async () => {
    mockReadbackData = { config: adminCommissionConfig, rows: adminCommissionCategories };
    mockServerCategories = adminCommissionCategories.map((row) => ({ ...row }));
    const pendingWrite = deferred<void>();
    mockSetCategoryCommission.mockImplementationOnce(async (id: string, bp: number | null) => {
      await pendingWrite.promise;
      mockServerCategories = mockServerCategories.map((row) => row.id === id ? { ...row, commission_bp: bp } : row);
    });
    await mountMoneyScreen(AdminCommissionScreen);

    await changeMoneyInput('Founding period (days)', '45');
    await changeCategoryInput('Yoga Session', '1300');
    await changeCategoryInput('Air Repair', '700');
    mockCategoryListError = new Error('category reread unavailable');
    await pressCategorySave('Air Repair');

    const discardButton = testContainer?.querySelector<HTMLButtonElement>(
      'button[aria-label="Discard draft and reload server settings"]',
    );
    expect(discardButton?.disabled).toBe(true);
    expect(testContainer?.textContent).toContain('Discard is disabled until the active money write completes.');
    await pressMoneyButton('Discard draft and reload server settings');
    expect(testContainer?.querySelector<HTMLInputElement>('input[aria-label="Founding period (days)"]')?.value).toBe('45');
    expect(categoryRow('Yoga Session')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]')?.value).toBe('1300');
    expect(categoryRow('Air Repair')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]')?.value).toBe('700');

    await testAct(async () => {
      pendingWrite.resolve(undefined);
      await flushMoneyScreen();
    });
    expect(discardButton?.disabled).toBe(false);
    expect(categoryRow('Air Repair')?.textContent).toContain('Current: 400 bp override · Draft: 700 bp override');
    expect(categoryRow('Air Repair')?.textContent).toContain('Save acknowledged: 700 bp override; authoritative readback has not confirmed this value.');
    expect(categoryRow('Yoga Session')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]')?.value).toBe('1300');
    expect(testContainer?.querySelector<HTMLInputElement>('input[aria-label="Founding period (days)"]')?.value).toBe('45');
    expect(testContainer?.textContent).toContain('category reread unavailable');

    mockCategoryListError = null;
    await pressCategorySave('Air Repair');
    expect(mockSetCategoryCommission).toHaveBeenNthCalledWith(1, 'air', 700);
    expect(mockSetCategoryCommission).toHaveBeenNthCalledWith(2, 'air', 700);
    expect(categoryRow('Air Repair')?.textContent).toContain('Current: 700 bp override · Draft: 700 bp override');
    expect(categoryRow('Yoga Session')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]')?.value).toBe('1300');
    expect(testContainer?.querySelector<HTMLInputElement>('input[aria-label="Founding period (days)"]')?.value).toBe('45');
    expect(testContainer?.textContent).not.toContain('category reread unavailable');
    expect(mockReadbackReloadCount).toBe(2);
  });

  it('MN-CATEGORY-SAVE-FAILURE-READBACK-RECOVERABLE preserves drafts and reports write/read errors truthfully', async () => {
    mockReadbackData = { config: adminCommissionConfig, rows: adminCommissionCategories };
    mockServerCategories = adminCommissionCategories.map((row) => ({ ...row }));
    mockSetCategoryCommission.mockRejectedValueOnce(new Error('category write refused'));
    await mountMoneyScreen(AdminCommissionScreen);
    await changeCategoryInput('Yoga Session', '1300');
    await pressCategorySave('Yoga Session');

    let yogaInput = categoryRow('Yoga Session')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]');
    expect(yogaInput?.disabled).toBe(false);
    expect(yogaInput?.value).toBe('1300');
    expect(categoryRow('Yoga Session')?.textContent).toContain('Current: Inherit default · Draft: 1300 bp override');
    expect(testContainer?.textContent).toContain('Yoga Session: category write refused');
    expect(testContainer?.textContent).not.toContain('Yoga Session commission saved.');
    expect(mockReadbackReloadCount).toBe(0);

    const pendingWrite = deferred<void>();
    mockCategoryReadbackOverride = { id: 'yoga', commission_bp: 1500 };
    mockCategoryListError = new Error('category reread unavailable');
    mockSetCategoryCommission.mockImplementationOnce(async () => {
      await pendingWrite.promise;
      mockServerCategories = mockServerCategories.map((row) => row.id === 'yoga'
        ? { ...row, commission_bp: mockCategoryReadbackOverride!.commission_bp }
        : row);
    });
    await pressCategorySave('Yoga Session');
    yogaInput = categoryRow('Yoga Session')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]');
    expect(yogaInput?.disabled).toBe(true);
    expect(categoryRow('Yoga Session')?.textContent).toContain('Saving this category override…');

    await testAct(async () => {
      pendingWrite.resolve(undefined);
      await flushMoneyScreen();
    });
    yogaInput = categoryRow('Yoga Session')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]');
    expect(yogaInput?.disabled).toBe(false);
    expect(yogaInput?.value).toBe('1300');
    expect(categoryRow('Yoga Session')?.textContent).toContain('Current: Inherit default · Draft: 1300 bp override');
    expect(testContainer?.textContent).toContain('Yoga Session commission saved.');
    expect(testContainer?.textContent).toContain('category reread unavailable');
    expect(testContainer?.textContent).not.toContain('Unsaved commission edits are preserved while server settings refresh.');

    mockCategoryListError = null;
    await pressMoneyButton('Retry commission refresh');
    yogaInput = categoryRow('Yoga Session')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]');
    expect(yogaInput?.value).toBe('1500');
    expect(categoryRow('Yoga Session')?.textContent).toContain('Current: 1500 bp override · Draft: 1500 bp override');
    expect(testContainer?.textContent).not.toContain('category reread unavailable');
    expect(mockReadbackReloadCount).toBe(2);
  });

  it('MN-CATEGORY-ACKNOWLEDGED-WRITE-SURVIVES-DISCARD keeps a saved row value across failed readback', async () => {
    mockReadbackData = { config: adminCommissionConfig, rows: adminCommissionCategories };
    mockServerCategories = adminCommissionCategories.map((row) => ({ ...row }));
    mockCategoryListError = new Error('category reread unavailable');
    await mountMoneyScreen(AdminCommissionScreen);

    await changeMoneyInput('Founding period (days)', '60');
    await changeCategoryInput('Yoga Session', '1300');
    await pressCategorySave('Yoga Session');
    expect(mockSetCategoryCommission).toHaveBeenNthCalledWith(1, 'yoga', 1300);
    expect(categoryRow('Yoga Session')?.textContent).toContain('Current: Inherit default · Draft: 1300 bp override');
    expect(categoryRow('Yoga Session')?.textContent).toContain('Save acknowledged: 1300 bp override; authoritative readback has not confirmed this value.');
    expect(testContainer?.textContent).toContain('category reread unavailable');

    await pressMoneyButton('Discard draft and reload server settings');
    expect(testContainer?.querySelector<HTMLInputElement>('input[aria-label="Founding period (days)"]')?.value).toBe('30');
    expect(categoryRow('Yoga Session')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]')?.value).toBe('1300');
    expect(categoryRow('Yoga Session')?.textContent).toContain('Current: Inherit default · Draft: 1300 bp override');
    expect(categoryRow('Yoga Session')?.textContent).toContain('Save acknowledged: 1300 bp override; authoritative readback has not confirmed this value.');

    await pressCategorySave('Yoga Session');
    expect(mockSetCategoryCommission).toHaveBeenNthCalledWith(2, 'yoga', 1300);
    expect(mockSetCategoryCommission.mock.calls.every(([, bp]) => bp === 1300)).toBe(true);

    mockCategoryListError = null;
    await pressMoneyButton('Retry commission refresh');
    expect(categoryRow('Yoga Session')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]')?.value).toBe('1300');
    expect(categoryRow('Yoga Session')?.textContent).toContain('Current: 1300 bp override · Draft: 1300 bp override');
    expect(categoryRow('Yoga Session')?.textContent).not.toContain('Save acknowledged');
  });

  it('MN-COMMISSION-POLICY-POST-WRITE-EDIT-RECOVERY unlocks after write and preserves newer policy/category drafts through readback', async () => {
    mockReadbackData = { config: adminCommissionConfig, rows: adminCommissionCategories };
    mockServerCategories = adminCommissionCategories.map((row) => ({ ...row }));
    const savedConfig = { ...adminCommissionConfig, founding_days: 45 };
    const pendingWrite = deferred<AdminCommissionConfig>();
    const pendingReadback = deferred<AdminCommissionConfig>();
    mockSetCommissionConfig.mockImplementationOnce(async () => {
      await pendingWrite.promise;
      mockCommissionConfig = savedConfig;
      return savedConfig;
    });
    mockGetCommissionConfig.mockImplementationOnce(() => pendingReadback.promise);
    await mountMoneyScreen(AdminCommissionScreen);

    await changeMoneyInput('Founding period (days)', '45');
    await changeCategoryInput('Air Repair', '700');
    await pressMoneyButton('Save commission policy');

    const foundingInput = testContainer?.querySelector<HTMLInputElement>('input[aria-label="Founding period (days)"]');
    const airInput = categoryRow('Air Repair')?.querySelector<HTMLInputElement>('input[aria-label="Commission (bp)"]');
    const addTierButton = testContainer?.querySelector<HTMLButtonElement>('button[aria-label="Add tier"]');
    const discardButton = testContainer?.querySelector<HTMLButtonElement>(
      'button[aria-label="Discard draft and reload server settings"]',
    );
    expect(foundingInput?.disabled).toBe(true);
    expect(addTierButton?.disabled).toBe(true);
    expect(airInput?.disabled).toBe(false);
    expect(discardButton?.disabled).toBe(true);
    await changeCategoryInput('Air Repair', '800');

    await testAct(async () => {
      pendingWrite.resolve(savedConfig);
      await flushMoneyScreen();
    });
    expect(foundingInput?.disabled).toBe(false);
    expect(addTierButton?.disabled).toBe(false);
    expect(discardButton?.disabled).toBe(false);
    expect(testContainer?.textContent).toContain('Commission policy saved.');
    expect(mockReadbackReloadCount).toBe(1);

    await changeMoneyInput('Founding period (days)', '60');
    expect(testContainer?.textContent).toContain('Unsaved commission edits are preserved while server settings refresh.');
    expect(testContainer?.textContent).not.toContain('Commission policy saved.');
    await testAct(async () => {
      pendingReadback.reject(new Error('commission readback unavailable'));
      await flushMoneyScreen();
    });
    expect(foundingInput?.value).toBe('60');
    expect(airInput?.value).toBe('800');
    expect(testContainer?.textContent).toContain('commission readback unavailable');

    await pressMoneyButton('Retry commission refresh');
    expect(foundingInput?.value).toBe('60');
    expect(airInput?.value).toBe('800');
    expect(testContainer?.textContent).not.toContain('commission readback unavailable');
    expect(testContainer?.textContent).toContain('Unsaved commission edits are preserved while server settings refresh.');
    expect(mockReadbackReloadCount).toBe(2);
  });

  it('MN-COMMISSION-POLICY-REJECTION-RECOVERABLE restores controls without losing the policy draft', async () => {
    mockReadbackData = { config: adminCommissionConfig, rows: adminCommissionCategories };
    const failedWrite = deferred<AdminCommissionConfig>();
    mockSetCommissionConfig.mockImplementationOnce(() => failedWrite.promise);
    await mountMoneyScreen(AdminCommissionScreen);
    await changeMoneyInput('Founding period (days)', '50');
    await pressMoneyButton('Save commission policy');

    const foundingInput = testContainer?.querySelector<HTMLInputElement>('input[aria-label="Founding period (days)"]');
    expect(foundingInput?.disabled).toBe(true);
    expect(foundingInput?.value).toBe('50');

    await testAct(async () => {
      failedWrite.reject(new Error('commission write refused'));
      await flushMoneyScreen();
    });
    expect(foundingInput?.disabled).toBe(false);
    expect(foundingInput?.value).toBe('50');
    expect(testContainer?.textContent).toContain('Unsaved commission edits are preserved while server settings refresh.');
    expect(testContainer?.textContent).toContain('commission write refused');
    expect(testContainer?.textContent).not.toContain('Commission policy saved.');

    await pressMoneyButton('Save commission policy');
    expect(foundingInput?.value).toBe('50');
    expect(testContainer?.textContent).toContain('Commission policy saved.');
    expect(mockReadbackReloadCount).toBe(1);
  });

  it('MN-COMMISSION-CURRENT-POLICY-SCOPE-DIFF groups server policy and changed tiers before Save', async () => {
    mockReadbackData = { config: adminCommissionConfig, rows: adminCommissionCategories };
    mockServerCategories = adminCommissionCategories.map((row) => ({ ...row }));
    await mountMoneyScreen(AdminCommissionScreen);

    const policyCard = () => [...(testContainer?.querySelectorAll('section') ?? [])]
      .find((section) => section.textContent?.includes('Current policy · server values'));
    const initialText = testContainer?.textContent ?? '';
    const currentPolicyPosition = initialText.indexOf('Current policy · server values');
    const editorPosition = initialText.indexOf('Default policy');
    expect(currentPolicyPosition).toBeGreaterThanOrEqual(0);
    expect(currentPolicyPosition).toBeLessThan(editorPosition);
    expect(policyCard()?.querySelector('input')).toBeNull();
    expect(policyCard()?.textContent).toContain("Repeat adjustments use the server's non-time-based commission path (including standard, fixed-price and proposal bookings); time-based sessions use a separate path.");
    expect(policyCard()?.textContent).toContain('Founding period: 30 days');
    expect(policyCard()?.textContent).toContain('Minimum jobs 0: 1200 bp');
    expect(policyCard()?.textContent).toContain('One-off session: 1000 bp');
    expect(policyCard()?.textContent).toContain('Recurring session: 800 bp');
    expect(policyCard()?.textContent).toContain('Repeat discount: 400 bp · floor: 500 bp');
    expect(policyCard()?.textContent).toContain('Fixed tier minimum jobs 0: 1500 bp');
    expect(policyCard()?.textContent).toContain('Proposal commission');
    expect(policyCard()?.textContent).toContain('Rate: 800 bp · cap: 500000 paise');

    const editorCard = testContainer?.querySelector<HTMLInputElement>('input[aria-label="Founding period (days)"]')?.closest('section');
    const editorText = editorCard?.textContent ?? '';
    const sessionPosition = editorText.indexOf('Time-based session rates');
    const sessionScopePosition = editorText.indexOf('repeat-customer discounts do not apply.');
    const repeatPosition = editorText.indexOf('Repeat-customer adjustment · non-time-based commission');
    expect(sessionPosition).toBeGreaterThanOrEqual(0);
    expect(sessionPosition).toBeLessThan(sessionScopePosition);
    expect(sessionScopePosition).toBeLessThan(repeatPosition);
    expect(editorText).toContain('One-off session (bp)');
    expect(editorText).toContain('Recurring session (bp)');
    expect(editorText).toContain('Repeat customer discount (bp)');
    expect(editorText).toContain('Repeat customer floor (bp)');
    expect(editorText).toContain("Repeat adjustments use the server's non-time-based commission path (including standard, fixed-price and proposal bookings); time-based sessions use a separate path.");

    await changeMoneyInput('Rate (bp)', '1250', 0);
    await changeMoneyInput('Rate (bp)', '1600', 1);
    await changeMoneyInput('Proposal commission rate (bp)', '900');
    await changeMoneyInput('Proposal commission cap (paise)', '600000');
    const changedText = testContainer?.textContent ?? '';
    const diffPosition = changedText.indexOf('Current → draft · review only');
    const savePosition = changedText.indexOf('Save commission policy');
    expect(diffPosition).toBeGreaterThanOrEqual(0);
    expect(diffPosition).toBeLessThan(savePosition);
    expect(changedText).toContain('Current: 0 jobs: 1200 bp · Draft: 0 jobs: 1250 bp');
    expect(changedText).toContain('Current: 0 jobs: 1500 bp · Draft: 0 jobs: 1600 bp');
    expect(changedText).toContain('Current: 800 bp · Draft: 900 bp');
    expect(changedText).toContain('Current: 500000 paise · Draft: 600000 paise');
    expect(policyCard()?.textContent).toContain('Minimum jobs 0: 1200 bp');
    expect(policyCard()?.textContent).not.toContain('1250 bp');

    await pressMoneyButton('Save commission policy');
    expect(mockSetCommissionConfig).toHaveBeenCalledWith(expect.objectContaining({
      tiers: [{ min_jobs: 0, bp: 1250 }],
      fixed: { tiers: [{ min_jobs: 0, bp: 1600 }] },
      proposal: { bp: 900, cap_paise: 600000 },
    }));
    expect(policyCard()?.textContent).toContain('Minimum jobs 0: 1250 bp');
    expect(policyCard()?.textContent).toContain('Fixed tier minimum jobs 0: 1600 bp');
    expect(policyCard()?.textContent).toContain('Rate: 900 bp · cap: 600000 paise');
    expect(testContainer?.textContent).toContain('No configuration changes.');
  });

  it('MN-COMMISSION-MULTI-TIER-DIFF-USES-THRESHOLD-IDENTITY shows logical sets after deleting and inserting tiers', async () => {
    const multiTierConfig: AdminCommissionConfig = {
      ...adminCommissionConfig,
      tiers: [
        { min_jobs: 0, bp: 1500 },
        { min_jobs: 50, bp: 1300 },
        { min_jobs: 200, bp: 1200 },
      ],
    };
    mockCommissionConfig = multiTierConfig;
    mockReadbackData = { config: multiTierConfig, rows: adminCommissionCategories };
    await mountMoneyScreen(AdminCommissionScreen);
    await pressMoneyButton('Remove');
    await pressMoneyButton('Add tier');
    await changeMoneyInput('Rate (bp)', '1400', 2);
    await changeMoneyInput('Minimum jobs', '100', 2);

    const text = testContainer?.textContent ?? '';
    expect(text).toContain('Current: 0 jobs: 1500 bp, 50 jobs: 1300 bp, 200 jobs: 1200 bp · Draft: 0 jobs: 1500 bp, 50 jobs: 1300 bp, 100 jobs: 1400 bp');
    expect(text).not.toContain('Current: 0 jobs: 1500 bp · Draft: Omitted');
    expect(text.indexOf('Current → draft · review only')).toBeLessThan(text.indexOf('Save commission policy'));
  });

  it('MN-COMMISSION-LEGACY-SAVE-PRESERVES-EXTENSIONS omits fixed/proposal while server retains their stored subtrees', async () => {
    mockFlags.oorva_admin_money_ux = false;
    mockReadbackData = { config: adminCommissionConfig, rows: adminCommissionCategories };
    mockServerCategories = adminCommissionCategories.map((row) => ({ ...row }));
    mockSetCommissionConfig.mockImplementationOnce(async (config: AdminCommissionConfig) => {
      mockCommissionConfig = {
        ...config,
        fixed: adminCommissionConfig.fixed,
        proposal: adminCommissionConfig.proposal,
      };
      return mockCommissionConfig;
    });
    await mountMoneyScreen(AdminCommissionScreen);
    const initialText = testContainer?.textContent ?? '';
    expect(initialText).not.toContain('Current policy · server values');
    expect(initialText).not.toContain('Fixed-price commission tiers');
    expect(initialText).not.toContain('Proposal commission');

    await changeMoneyInput('Founding period (days)', '45');
    await pressMoneyButton('Save commission policy');

    const submitted = mockSetCommissionConfig.mock.calls[0]?.[0] as AdminCommissionConfig;
    expect(submitted).not.toHaveProperty('fixed');
    expect(submitted).not.toHaveProperty('proposal');
    expect(mockCommissionConfig.fixed).toEqual(adminCommissionConfig.fixed);
    expect(mockCommissionConfig.proposal).toEqual(adminCommissionConfig.proposal);
    expect(testContainer?.textContent).toContain('Commission policy saved.');
  });

  it('MN-EDITORS-PAISE-UNITS preserves exact paise, basis-point and null semantics', () => {
    const coins: CoinsConfig = {
      coin_paise: 10,
      earn_rate_bp: 100,
      per_txn_cap_paise: null,
      first_txn_bonus_paise: 1000,
      monthly_cap_paise: 100000,
      redeem_cap_bp: 1000,
      expiry_months: 6,
      pilot_budget_paise: null,
    };
    expect(parseCoinsDraft(coinsConfigToDraft(coins))).toEqual(coins);
    expect(parseCoinsDraft({
      ...coinsConfigToDraft(coins),
      earnRateBp: '10000',
      redeemCapBp: '10000',
    })).toMatchObject({ earn_rate_bp: 10000, redeem_cap_bp: 10000 });
    expect(() => parseCoinsDraft({ ...coinsConfigToDraft(coins), coinPaise: '2' }))
      .toThrow('Coin denomination must be 1, 10, or 100 paise.');
    expect(() => parseCoinsDraft({ ...coinsConfigToDraft(coins), earnRateBp: '10001' }))
      .toThrow('Earn rate is out of range.');

    const fees: AdminPlatformFees = {
      inspect_quote: 2999,
      time_based_session: 2900,
      pack: 4900,
      proposal: { bp: 125, min: 9900, max: 49900 },
    };
    expect(parseFeesDraft(feesConfigToDraft(fees))).toEqual(fees);
    expect(parseFeesDraft({
      inspectQuote: '29.99',
      timeBasedSession: '29.00',
      pack: '49.00',
      proposalPercent: '1.25',
      proposalMinimum: '99.00',
      proposalMaximum: '499.00',
    })).toEqual(fees);
    expect(() => parseFeesDraft({
      inspectQuote: '29.99',
      timeBasedSession: '29.00',
      pack: '49.00',
      proposalPercent: '1.25',
      proposalMinimum: '500.00',
      proposalMaximum: '499.00',
    })).toThrow('Proposal minimum cannot exceed its maximum.');

    const diff = diffAdminMoneyConfig(
      { inspect_quote: 2900, proposal: { bp: 100, min: 9900, max: 49900 } },
      { inspect_quote: 2999, proposal: { bp: 125, min: 9900, max: 49900 } },
    );
    expect(diff).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'inspect_quote', current: '2900 paise', draft: '2999 paise' }),
      expect.objectContaining({ path: 'proposal.bp', current: '100 bp', draft: '125 bp' }),
    ]));
  });

  it('MN-COMMISSION-PRESERVE-EXTENSIONS roundtrips fixed tiers and proposal terms, while legacy saves omit them', () => {
    const config: AdminCommissionConfig = {
      founding_days: 30,
      tiers: [{ min_jobs: 50, bp: 1300 }, { min_jobs: 0, bp: 1500 }],
      repeat_discount_bp: 400,
      repeat_floor_bp: 500,
      time_based: { one_off_bp: 1000, recurring_bp: 800 },
      fixed: {
        tiers: [{ min_jobs: 100, bp: 1200 }, { min_jobs: 0, bp: 1500 }],
      },
      proposal: { bp: 800, cap_paise: 500000 },
    };
    const draft = commissionConfigToDraft(config);
    expect(parseCommissionDraft(draft, { includeExtensions: true })).toEqual(config);

    const legacy = parseCommissionDraft(draft, { includeExtensions: false });
    expect(legacy).not.toHaveProperty('fixed');
    expect(legacy).not.toHaveProperty('proposal');

    expect(() => parseCommissionDraft({
      ...draft,
      fixed: { tiers: draft.fixed!.tiers.map((tier, index) => ({
        ...tier,
        minJobs: index === 0 ? '0' : '0',
      })) },
    }, { includeExtensions: true })).toThrow('Fixed tier job thresholds must be unique.');
    expect(() => parseCommissionDraft({
      ...draft,
      proposal: { bp: '3001', capPaise: '500000' },
    }, { includeExtensions: true })).toThrow('Proposal commission rate must be between 0 and 3000.');
    expect(() => parseCommissionDraft({
      ...draft,
      proposal: { bp: '800', capPaise: '0' },
    }, { includeExtensions: true })).toThrow('Proposal commission cap must be between 1 and 100000000 paise.');
    expect(() => parseCommissionDraft({
      ...draft,
      proposal: { bp: '800', capPaise: '100000001' },
    }, { includeExtensions: true })).toThrow('Proposal commission cap must be between 1 and 100000000 paise.');
    expect(() => parseCommissionDraft({
      ...draft,
      fixed: {
        tiers: Array.from({ length: 11 }, (_, minJobs) => ({
          id: `tier-${minJobs}`,
          minJobs: String(minJobs),
          bp: '1000',
        })),
      },
    }, { includeExtensions: true })).toThrow('Fixed tier requires 1 to 10 tiers.');
    expect(() => parseCommissionDraft({
      ...draft,
      fixed: { tiers: [{ ...draft.fixed!.tiers[1]!, minJobs: '1' }] },
    }, { includeExtensions: true })).toThrow('Fixed tier requires exactly one base tier starting at 0 jobs.');
    expect(() => parseCommissionDraft({
      ...draft,
      fixed: { tiers: draft.fixed!.tiers.map((tier) => ({ ...tier, minJobs: '-1' })) },
    }, { includeExtensions: true })).toThrow('Fixed tier job threshold must be a non-negative whole number.');
    expect(() => parseCommissionDraft({
      ...draft,
      fixed: { tiers: draft.fixed!.tiers.map((tier) => ({ ...tier, bp: '3001' })) },
    }, { includeExtensions: true })).toThrow('Fixed tier rate must be between 0 and 3000.');

    const changed = parseCommissionDraft({
      ...draft,
      proposal: { bp: '900', capPaise: '600000' },
    }, { includeExtensions: true });
    expect(diffAdminMoneyConfig(config, changed)).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'proposal.bp', current: '800 bp', draft: '900 bp' }),
      expect.objectContaining({ path: 'proposal.cap_paise', current: '500000 paise', draft: '600000 paise' }),
    ]));
  });

  it('MN-EDITORS-FAIL-DIRTY retains the successful readback and dirty values when refresh fails', async () => {
    const controller = new MoneyReadbackController<{ fees: number }>('admin-money', true);
    await controller.reload(async () => ({ fees: 2900 }));
    await controller.reload(async () => { throw new Error('summary refresh unavailable'); });

    const draft = { inspectQuote: '29.99' };
    const reconciled = reconcileMoneyDraft(draft, { inspectQuote: '35.00' }, true);
    expect(controller.getSnapshot().hasData).toBe(true);
    expect(controller.getSnapshot().data).toEqual({ fees: 2900 });
    expect(controller.getSnapshot().error).toBe('summary refresh unavailable');
    expect(reconciled).toEqual(draft);
  });

  it('MN-READBACK-LATEST-REQUEST-ORDER ignores an older refresh that resolves after the latest one', async () => {
    const controller = new MoneyReadbackController<{ coinsEarningEnabled: boolean }>('admin-coins', true);
    const olderRead = deferred<{ coinsEarningEnabled: boolean }>();
    const latestRead = deferred<{ coinsEarningEnabled: boolean }>();
    const olderReload = controller.reload(() => olderRead.promise);
    const latestReload = controller.reload(() => latestRead.promise);

    latestRead.resolve({ coinsEarningEnabled: true });
    await latestReload;
    olderRead.resolve({ coinsEarningEnabled: false });
    await olderReload;

    expect(controller.getSnapshot().data).toEqual({ coinsEarningEnabled: true });
  });

  it('CX10A-COMMISSION-NO-CRASH renders a category whose archetype is missing, with the cx switch OFF and ON', async () => {
    const rows = [{ id: 'x', name: 'No Type', active: true, commission_bp: null } as unknown as AdminCommissionCategory];
    mockServerCategories = rows;
    mockReadbackData = { config: adminCommissionConfig, rows };
    await mountMoneyScreen(AdminCommissionScreen);
    expect(categoryRow('No Type')?.textContent).toContain('Active');
  });

  it('CX10A-FEES-CONFIRM asks before saving only when oorva_cx_admin is on and honours Cancel', async () => {
    mockReadbackData = adminPlatformFees;
    await mountMoneyScreen(AdminFeesScreen);
    await changeMoneyInput('Inspect booking platform fee (₹)', '30');
    await pressMoneyButton('Save fee settings');
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(mockSetPlatformFees).toHaveBeenCalledTimes(1);

    mockSetPlatformFees.mockClear();
    mockFlags.oorva_cx_admin = true;
    mockConfirm.mockResolvedValue(false);
    await changeMoneyInput('Inspect booking platform fee (₹)', '31');
    await pressMoneyButton('Save fee settings');
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(mockConfirm.mock.calls[0][0].message).toContain('new bookings only');
    expect(mockSetPlatformFees).not.toHaveBeenCalled();

    mockConfirm.mockResolvedValue(true);
    await pressMoneyButton('Save fee settings');
    expect(mockSetPlatformFees).toHaveBeenCalledTimes(1);
    delete mockFlags.oorva_cx_admin;
  });

  it('CX10A-COMMISSION-CATEGORY-CONFIRM asks before a category save when oorva_cx_admin is on', async () => {
    mockReadbackData = { config: adminCommissionConfig, rows: adminCommissionCategories };
    mockFlags.oorva_cx_admin = true;
    mockConfirm.mockResolvedValue(false);
    await mountMoneyScreen(AdminCommissionScreen);
    await changeCategoryInput('Air Repair', '700');
    await pressCategorySave('Air Repair');
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(mockSetCategoryCommission).not.toHaveBeenCalled();
    mockConfirm.mockResolvedValue(true);
    await pressCategorySave('Air Repair');
    expect(mockSetCategoryCommission).toHaveBeenCalledWith('air', 700);
    delete mockFlags.oorva_cx_admin;
  });

  it('MN-CLASS-C-PARENTS requires both the brand parent and an explicitly enabled money leaf', () => {
    expect(isFeatureOn({ oorva_brand: false, oorva_admin_money_ux: true }, 'oorva_admin_money_ux')).toBe(false);
    expect(isFeatureOn({ oorva_brand: true }, 'oorva_admin_money_ux')).toBe(false);
    expect(isFeatureOn({ oorva_brand: true, oorva_admin_money_ux: true }, 'oorva_admin_money_ux')).toBe(true);
  });
});
