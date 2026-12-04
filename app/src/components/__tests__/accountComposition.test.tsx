const mockRuntime: {
  flags: Record<string, boolean>;
  stateCursor: number;
  states: unknown[];
  refCursor: number;
  refs: Array<{ current: unknown }>;
  focusCallbacks: Array<() => void | (() => void)>;
  topic: string;
  theme: Record<string, unknown>;
  confirm: jest.Mock;
  toast: jest.Mock;
  setActiveRole: jest.Mock;
  brandContexts: string[];
  linking: { openURL: jest.Mock; openSettings: jest.Mock };
} = {
  flags: {},
  stateCursor: 0,
  states: [],
  refCursor: 0,
  refs: [],
  focusCallbacks: [],
  topic: 'safety',
  theme: {
    spacing: { xs: 4, sm: 8, md: 12, lg: 20, xl: 28, section: 24 },
    radii: { sm: 8, lg: 16 },
    colors: {
      surfaceAlt: '#eee',
      subtle: '#777',
      primarySoft: '#eee',
      primaryText: '#222',
      onPrimary: '#fff',
      border: '#ddd',
      success: '#0a0',
      successText: '#070',
      outline: '#aaa',
      textSecondary: '#444',
    },
  },
  confirm: jest.fn(),
  toast: jest.fn(),
  setActiveRole: jest.fn(),
  brandContexts: [],
  linking: { openURL: jest.fn(), openSettings: jest.fn() },
};

const mockSupabase = {
  auth: { getSession: jest.fn() },
  rpc: jest.fn(),
};

jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    useCallback: (callback: unknown) => callback,
    useEffect: () => undefined,
    useMemo: (factory: () => unknown) => factory(),
    useRef: (initial: unknown) => {
      const index = mockRuntime.refCursor++;
      if (!(index in mockRuntime.refs)) mockRuntime.refs[index] = { current: initial };
      return mockRuntime.refs[index];
    },
    useState: (initial: unknown) => {
      const index = mockRuntime.stateCursor++;
      if (!(index in mockRuntime.states)) mockRuntime.states[index] = initial;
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

jest.mock('expo-constants', () => ({ default: { expoConfig: { version: 'test-version' } } }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  useFocusEffect: (callback: () => void | (() => void)) => mockRuntime.focusCallbacks.push(callback),
  useLocalSearchParams: () => ({ topic: mockRuntime.topic }),
}));
jest.mock('react-native', () => ({
  Linking: mockRuntime.linking,
  Pressable: 'Pressable',
  View: 'View',
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: jest.fn(), setItem: jest.fn() },
}));
jest.mock('../../lib/supabase', () => ({ supabase: mockSupabase }));
jest.mock('../../lib/invokeFunction', () => ({ invokeFunction: jest.fn() }));
jest.mock('../../lib/config', () => ({
  supportContact: { email: 'help@example.test', phone: null, whatsapp: null },
}));
jest.mock('../../lib/auth', () => ({
  useAuth: () => ({
    session: { phone: '+15551234567' },
    setActiveRole: mockRuntime.setActiveRole,
  }),
}));
jest.mock('../../lib/featureFlags', () => ({
  useAppFeatureFlags: () => ({
    isOn: (key: string) => key === 'oorva_account_ux'
      ? mockRuntime.flags.oorva_brand === true && mockRuntime.flags.oorva_account_ux === true
      : mockRuntime.flags[key] === true,
  }),
}));
jest.mock('../../branding/useBrandIdentity', () => ({
  useBrandIdentity: (context: string) => {
    mockRuntime.brandContexts.push(context);
    return {
      displayName: context === 'receiptChrome'
        ? 'Nearo'
        : mockRuntime.flags.oorva_brand === true ? 'Oorva' : 'QuickServe',
      tagline: null,
      source: mockRuntime.flags.oorva_brand === true ? 'published' : 'legacy',
    };
  },
}));
jest.mock('../../theme', () => ({ useTheme: () => mockRuntime.theme }));
jest.mock('../../i18n', () => ({
  useLanguage: () => ({ language: 'en', languagePickerEnabled: true, setLanguage: jest.fn().mockResolvedValue(undefined) }),
  useT: () => (key: string) => key,
}));
jest.mock('../ProviderMeSections', () => ({ ProviderMeSections: 'ProviderMeSections' }));
jest.mock('../ui', () => ({
  Avatar: 'Avatar',
  BottomSheet: 'BottomSheet',
  Button: 'Button',
  Card: 'Card',
  Divider: 'Divider',
  ErrorState: 'ErrorState',
  Header: 'Header',
  InlineAlert: 'InlineAlert',
  Input: 'Input',
  LIST_INSET: 24,
  ListItem: 'ListItem',
  Screen: 'Screen',
  Skeleton: 'Skeleton',
  Text: 'Text',
  useConfirm: () => mockRuntime.confirm,
  useToast: () => mockRuntime.toast,
}));
jest.mock('../../lib/api', () => ({
  getMyCoinBalance: jest.fn(),
  getMyProfile: jest.fn(),
  getMyProvider: jest.fn(),
  isDemoMode: false,
  listCoinHistory: jest.fn(),
  requestAccountDeletion: jest.fn(),
  signOut: jest.fn(),
  updateMyProfile: jest.fn(),
}));
jest.mock('../../lib/adminApi', () => ({ amIAdmin: jest.fn() }));
jest.mock('../../lib/coinsConfigApi', () => ({ getCoinsConfig: jest.fn() }));
jest.mock('../../lib/phone', () => ({ formatPhone: (phone: string | null) => phone }));
jest.mock('../../lib/money', () => ({ formatINR: (paise: number) => `₹${paise}` }));
jest.mock('../../lib/onboarding', () => ({ onboardingApi: { getOnboarding: jest.fn() } }));
jest.mock('../../features/merchantStaff/api', () => ({ listMyBusinessMemberships: jest.fn() }));

const ReactRuntime = require('react') as typeof import('react');
const AccountScreen = require('../AccountScreen').AccountScreen as (props: { mode: 'customer' | 'provider' }) => unknown;
const CoinsScreen = require('../../features/identityScreens/CoinsScreen').default as () => unknown;
const InfoDetailScreen = require('../../features/identityScreens/InfoDetailScreen').default as () => unknown;
const { router } = require('expo-router') as { router: { push: jest.Mock; replace: jest.Mock } };
const { Linking } = require('react-native') as { Linking: { openURL: jest.Mock; openSettings: jest.Mock } };
const accountApi = require('../../lib/api') as {
  requestAccountDeletion: jest.Mock;
};
const supabase = require('../../lib/supabase').supabase as typeof mockSupabase;

type TestElement = import('react').ReactElement<Record<string, unknown>>;

function elements(node: unknown): TestElement[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!ReactRuntime.isValidElement(node)) return [];
  const element = node as TestElement;
  return [element, ...elements(element.props.children)];
}

function elementType(node: TestElement, type: string): boolean {
  return node.type === type || (type === 'Group' && (node.type as { name?: string }).name === 'Group');
}

function textContent(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textContent).join('');
  if (!ReactRuntime.isValidElement(node)) return '';
  return textContent((node as React.ReactElement<Record<string, unknown>>).props.children);
}

function groupTitles(tree: unknown): string[] {
  return elements(tree)
    .filter((element) => elementType(element, 'Group'))
    .map((element) => String(element.props.title));
}

function listItems(tree: unknown): TestElement[] {
  return elements(tree).filter((element) => elementType(element, 'ListItem'));
}

function renderAccount(mode: 'customer' | 'provider') {
  mockRuntime.stateCursor = 0;
  mockRuntime.refCursor = 0;
  return AccountScreen({ mode });
}

function renderCoins() {
  mockRuntime.stateCursor = 0;
  mockRuntime.refCursor = 0;
  return CoinsScreen();
}

function renderInfo(topic: string) {
  mockRuntime.topic = topic;
  mockRuntime.stateCursor = 0;
  mockRuntime.refCursor = 0;
  return InfoDetailScreen();
}

function setFlags(brand: boolean, accountUx: boolean, additional: Record<string, boolean> = {}) {
  mockRuntime.flags = { oorva_brand: brand, oorva_account_ux: accountUx, ...additional };
}

function seedAccount(
  mode: 'customer' | 'provider',
  options: { provider?: unknown; admin?: boolean; memberships?: unknown[] } = {},
) {
  mockRuntime.states = [
    { full_name: 'Current Name', avatar_url: null },
    { mode, status: 'ready', value: options.provider ?? null, isLive: true, error: null },
    { status: 'ready', value: 1000, error: null },
    {
      status: 'ready',
      value: {
        coin_paise: 10,
        earn_rate_bp: 100,
        expiry_months: 6,
        coins_earning_enabled: true,
        coins_redemption_enabled: true,
      },
      error: null,
    },
    { status: 'ready', value: options.admin ?? false, error: null },
    { status: 'ready', value: options.memberships ?? [], error: null },
    false,
    false,
    '',
    null,
    false,
  ];
}

function seedWallet() {
  mockRuntime.states = [
    {
      status: 'ready',
      balance: 1000,
      history: [
        {
          id: 'credit-1',
          kind: 'earn',
          delta: 100,
          created_at: '2026-01-02T00:00:00.000Z',
          expires_at: null,
          reason: 'Eligible booking',
        },
        {
          id: 'adjustment-1',
          kind: 'clawback',
          delta: -20,
          created_at: '2026-01-03T00:00:00.000Z',
          expires_at: null,
          reason: 'Refund adjustment',
        },
      ],
      config: {
        coin_paise: 10,
        earn_rate_bp: 100,
        per_txn_cap_paise: 2000,
        first_txn_bonus_paise: 1000,
        monthly_cap_paise: 100000,
        redeem_cap_bp: 1000,
        expiry_months: 6,
        pilot_budget_paise: 1000000,
        coins_earning_enabled: false,
        coins_redemption_enabled: false,
      },
      error: null,
    },
    { status: 'ready', visible: false, error: null },
  ];
}

async function settleMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  setFlags(false, false);
  mockRuntime.stateCursor = 0;
  mockRuntime.states = [];
  mockRuntime.refCursor = 0;
  mockRuntime.refs = [];
  mockRuntime.focusCallbacks = [];
  mockRuntime.topic = 'safety';
  mockRuntime.brandContexts = [];
  mockRuntime.theme = {
    spacing: { xs: 4, sm: 8, md: 12, lg: 20, xl: 28, section: 24 },
    radii: { sm: 8, lg: 16 },
    colors: {
      surfaceAlt: '#eee',
      subtle: '#777',
      primarySoft: '#eee',
      primaryText: '#222',
      onPrimary: '#fff',
      border: '#ddd',
      success: '#0a0',
      successText: '#070',
      outline: '#aaa',
      textSecondary: '#444',
    },
  };
  mockRuntime.confirm = jest.fn().mockResolvedValue(false);
  mockRuntime.toast = jest.fn();
  mockRuntime.setActiveRole = jest.fn();
  mockRuntime.linking.openURL.mockReset().mockResolvedValue(true);
  mockRuntime.linking.openSettings.mockReset().mockResolvedValue(undefined);
  router.push.mockReset();
  router.replace.mockReset();
  accountApi.requestAccountDeletion.mockReset().mockResolvedValue('recorded');
  supabase.auth.getSession.mockReset().mockResolvedValue({
    data: { session: { user: { id: 'user-1' } } },
    error: null,
  });
  supabase.rpc.mockReset().mockResolvedValue({ data: null, error: null });
});

describe('O23-ID14 account composition', () => {
  it('ID-ACCOUNT-ORDER orders personal-first customer and readiness/work-first provider groups', () => {
    setFlags(true, true);
    seedAccount('customer');
    const customer = renderAccount('customer');
    const customerGroups = groupTitles(customer);
    expect(customerGroups).toEqual([
      'account.group.account',
      'account.group.work',
      'account.group.support',
    ]);

    seedAccount('provider', { provider: { id: 'provider-1' } });
    const provider = renderAccount('provider');
    const providerGroups = groupTitles(provider);
    const workGroup = providerGroups.indexOf('account.group.work');
    const personalGroup = providerGroups.indexOf('account.group.account');
    expect(providerGroups).toEqual([
      'Marketplace readiness',
      'account.group.work',
      'account.group.account',
      'account.group.support',
    ]);
    const providerSectionsIndex = elements(provider).findIndex((element) => element.type === 'ProviderMeSections');
    const allElements = elements(provider);
    expect(workGroup).toBeLessThan(personalGroup);
    expect(allElements.findIndex((element) => element.type === 'ProviderMeSections')).toBeGreaterThan(
      allElements.findIndex((element) => elementType(element, 'Group') && element.props.title === 'account.group.work'),
    );
    expect(providerSectionsIndex).toBeLessThan(allElements.findIndex(
      (element) => elementType(element, 'Group') && element.props.title === 'account.group.account',
    ));
  });

  it('ID-ACCOUNT-ROLES preserves existing customer, member, provider, and admin destinations', () => {
    setFlags(true, true, { merchant_staff: true });
    seedAccount('customer', {
      provider: { id: 'provider-1' },
      admin: true,
      memberships: [{ business_id: 'business-1' }],
    });
    const customer = renderAccount('customer');
    const customerRows = listItems(customer);
    const providerRow = customerRows.find((row) => row.props.title === 'account.switchToProvider.title');
    const businessRow = customerRows.find((row) => row.props.title === 'Business work');
    const adminRow = customerRows.find((row) => row.props.title === 'account.adminPortal.title');

    expect(providerRow?.props.subtitle).toBe('account.switchToProvider.manageJobs');
    expect(businessRow?.props.subtitle).toBe('1 business');
    expect(adminRow).toBeDefined();
    (providerRow?.props.onPress as () => void)();
    expect(mockRuntime.setActiveRole).toHaveBeenCalledWith('provider');
    expect(router.replace).toHaveBeenCalledWith('/dashboard');

    seedAccount('provider', { provider: { id: 'provider-1' }, admin: false });
    const provider = renderAccount('provider');
    const providerRows = listItems(provider);
    expect(providerRows.some((row) => row.props.title === 'account.providerProfile.title')).toBe(true);
    expect(providerRows.some((row) => row.props.title === 'account.businessTools.title')).toBe(true);
    expect(providerRows.some((row) => row.props.title === 'account.adminPortal.title')).toBe(false);
    expect(elements(provider).some((element) => element.type === 'ProviderMeSections')).toBe(true);
  });

  it('ID-ACCOUNT-FLAG-PARENTS uses the new composition only with both effective flags on', () => {
    const cases = [
      { brand: true, accountUx: true, expectedCustomerOrder: ['account.group.account', 'account.group.work'] },
      { brand: true, accountUx: false, expectedCustomerOrder: ['account.group.mode', 'account.group.account'] },
      { brand: false, accountUx: true, expectedCustomerOrder: ['account.group.mode', 'account.group.account'] },
    ];

    for (const testCase of cases) {
      setFlags(testCase.brand, testCase.accountUx);
      seedAccount('customer');
      const tree = renderAccount('customer');
      const titles = groupTitles(tree);
      expect(titles.slice(0, 2)).toEqual(testCase.expectedCustomerOrder);

      seedAccount('provider', { provider: { id: 'provider-1' } });
      const providerTree = renderAccount('provider');
      const providerSections = elements(providerTree).find((element) => element.type === 'ProviderMeSections');
      expect(providerSections?.props.compositionEnabled).toBe(testCase.brand && testCase.accountUx);
      expect(groupTitles(providerTree).includes('Marketplace readiness')).toBe(testCase.brand && testCase.accountUx);
    }
  });

  it('retains the unsaved account name through theme and brand refreshes', () => {
    seedAccount('customer');
    const initial = renderAccount('customer');
    const profileButton = elements(initial).find((element) => element.type === 'Pressable' && element.props.accessibilityHint === 'Edit your name');
    (profileButton?.props.onPress as () => void)();

    const edit = renderAccount('customer');
    const input = elements(edit).find((element) => element.type === 'Input');
    (input?.props.onChangeText as (value: string) => void)('Unsaved account name');
    setFlags(true, true);
    mockRuntime.theme = {
      ...mockRuntime.theme,
      colors: { ...(mockRuntime.theme.colors as object), surfaceAlt: '#ccc' },
    };

    const refreshed = renderAccount('customer');
    const sheet = elements(refreshed).find((element) => element.type === 'BottomSheet');
    const refreshedInput = elements(refreshed).find((element) => element.type === 'Input');
    expect(sheet?.props.visible).toBe(true);
    expect(refreshedInput?.props.value).toBe('Unsaved account name');
    expect(mockRuntime.brandContexts).toContain('account');
    expect(textContent(elements(refreshed).find((element) => element.type === 'Text' && textContent(element.props.children).includes('Oorva'))?.props.children))
      .toContain('Oorva');
  });
});

describe('O23-ID14 rewards and help composition', () => {
  it('ID-COINS-QUALIFIER-ORDER keeps the non-cash qualifier adjacent to the unchanged reward summary and retains both-OFF history', () => {
    setFlags(true, true);
    seedWallet();
    const tree = renderCoins();
    const texts = elements(tree)
      .filter((element) => element.type === 'Text')
      .map((element) => textContent(element.props.children));
    const summaryIndex = texts.findIndex((value) => value.includes(' coins · '));

    expect(texts[summaryIndex]).toContain('100 coins');
    expect(texts[summaryIndex + 1]).toBe('Not cash · non-transferable');
    expect(texts[summaryIndex + 2]).toBe('Rewards and eligibility');
    expect(texts).toContain('Earning is paused. Redemption is paused. Valid for 6 months.');
    expect(texts).toContain('Booking reward');
    expect(texts).toContain('Refund adjustment');
    expect(texts.some((value) => value.includes('₹-20'))).toBe(true);
    expect(texts[texts.length - 1]).toContain('only be used inside QuickServe');
    expect(mockRuntime.brandContexts).toContain('receiptChrome');
  });

  it('ID-INFO-CONTEXT keeps help contextual and uses the approved email subject only with both brand flags', async () => {
    setFlags(true, true, { oorva_external_brand: true });
    const safety = renderInfo('safety');
    const emailButton = elements(safety).find((element) => element.type === 'Button' && element.props.title === 'Email help@example.test');
    expect(emailButton).toBeDefined();
    (emailButton?.props.onPress as () => void)();
    await settleMicrotasks();
    expect(Linking.openURL).toHaveBeenCalledWith(
      expect.stringContaining('mailto:help@example.test?subject=Support%3A%20Safety'),
    );

    setFlags(true, false, { oorva_external_brand: true });
    const privacy = renderInfo('privacy');
    const deletionButton = elements(privacy).find((element) => element.type === 'Button' && element.props.title === 'Request account deletion');
    mockRuntime.confirm.mockResolvedValue(true);
    (deletionButton?.props.onPress as () => void)();
    await settleMicrotasks();
    expect(accountApi.requestAccountDeletion).toHaveBeenCalledWith({
      emailSubject: 'Delete my Oorva account — Your world, closer.',
    });
    expect(elements(privacy).some((element) => element.type === 'Button' && element.props.title === 'Email help@example.test')).toBe(false);

    setFlags(true, false);
    const legacyPrivacy = renderInfo('privacy');
    const legacyDeletionButton = elements(legacyPrivacy).find((element) => element.type === 'Button' && element.props.title === 'Request account deletion');
    (legacyDeletionButton?.props.onPress as () => void)();
    await settleMicrotasks();
    expect(accountApi.requestAccountDeletion.mock.calls[1]).toEqual([]);
  });

  it('preserves the deletion-confirmation cancel path without submitting a request', async () => {
    setFlags(true, true);
    mockRuntime.confirm.mockResolvedValue(false);
    const privacy = renderInfo('privacy');
    const deletionButton = elements(privacy).find((element) => element.type === 'Button' && element.props.title === 'Request account deletion');

    (deletionButton?.props.onPress as () => void)();
    await settleMicrotasks();
    expect(mockRuntime.confirm).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Request account deletion?',
      destructive: true,
    }));
    expect(accountApi.requestAccountDeletion).not.toHaveBeenCalled();
  });

  it('keeps the approved subject, request RPC, user ID, body, and configured support address on the real fallback', async () => {
    supabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: 'user-1' } } },
      error: null,
    });
    supabase.rpc.mockResolvedValue({ data: null, error: { message: 'RPC unavailable' } });
    const { requestAccountDeletion } = require('../../lib/supabaseApi') as typeof import('../../lib/supabaseApi');

    await expect(requestAccountDeletion({
      emailSubject: 'Delete my Oorva account — Your world, closer.',
    })).resolves.toBe('email');
    expect(supabase.rpc).toHaveBeenCalledWith('request_account_deletion');
    expect(Linking.openURL).toHaveBeenCalledWith(
      'mailto:help@example.test?subject=Delete%20my%20Oorva%20account%20%E2%80%94%20Your%20world%2C%20closer.&body=Please%20delete%20my%20account%20and%20personal%20data.%0A%0AUser%20ID%3A%20user-1',
    );
  });
});
