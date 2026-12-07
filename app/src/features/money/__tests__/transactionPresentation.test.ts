import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  canRetryPayout,
  payoutAttentionScrollTarget,
  presentMoneyTransaction,
  processingAgeLabel,
  statementTotalsOrder,
  type AdminPaymentProjection,
} from '../transactionPresentation';
import { isFeatureOn } from '../../../lib/featureFlagModel';

const providerEarningsSource = readFileSync(
  join(__dirname, '..', '..', 'moneyScreens', 'ProviderEarningsScreen.tsx'),
  'utf8',
);
const earningsStatementSource = readFileSync(
  join(__dirname, '..', '..', 'moneyScreens', 'EarningsStatementScreen.tsx'),
  'utf8',
);
const adminBookingSource = readFileSync(
  join(__dirname, '..', '..', 'moneyScreens', 'AdminBookingDetailScreen.tsx'),
  'utf8',
);
const adminPayoutsSource = readFileSync(
  join(__dirname, '..', '..', 'moneyScreens', 'AdminPayoutsScreen.tsx'),
  'utf8',
);
const adminRefundsSource = readFileSync(join(__dirname, '..', '..', 'moneyScreens', 'AdminRefundsScreen.tsx'), 'utf8');
const adminAuditSource = readFileSync(join(__dirname, '..', '..', 'moneyScreens', 'AdminAuditScreen.tsx'), 'utf8');
const receiptSource = readFileSync(join(__dirname, '..', '..', 'moneyScreens', 'ReceiptDetailScreen.tsx'), 'utf8');
const cardSource = readFileSync(join(__dirname, '..', '..', '..', 'components', 'money', 'TransactionCard.tsx'), 'utf8');
const prescribedSelector = 'src.features.money.__tests__.transactionPresentation[.]test[.]ts$';
let executedCases = 0;
afterEach(() => { executedCases += 1; });
afterAll(() => {
  console.info(`MN12 selector evidence: ${prescribedSelector}; matching file count=${new RegExp(prescribedSelector).test(__filename) ? 1 : 0}; executed cases=${executedCases}`);
});

describe('MN12 screen interaction regressions', () => {
  const ui: {
    flags: Record<string, boolean>;
    userId: string;
    activeRole: string;
    data: unknown;
    readbackBySuffix: Record<string, unknown> | null;
    key: string;
    scroll: jest.Mock;
    reload: jest.Mock;
    retry: jest.Mock;
    route: jest.Mock;
    confirm: jest.Mock;
    toast: jest.Mock;
    resolveDispute: jest.Mock;
    listAudit: jest.Mock;
    listProblemPayouts: jest.Mock;
    listStuckMoney: jest.Mock;
    statementRead: jest.Mock;
    rpc: jest.Mock;
    inputs: Record<string, string>;
    params: Record<string, string>;
    read: (() => Promise<unknown>) | null;
    enabled: boolean;
    error: string | null;
    hasData: boolean;
    refreshing: boolean;
    renderActualCard: boolean;
  } = {
    flags: {}, userId: 'user-a', activeRole: 'provider', data: null, readbackBySuffix: null, key: '',
    scroll: jest.fn(), reload: jest.fn(), retry: jest.fn(),
    route: jest.fn(), confirm: jest.fn(), toast: jest.fn(), resolveDispute: jest.fn(), listAudit: jest.fn(),
    listProblemPayouts: jest.fn(), listStuckMoney: jest.fn(),
    statementRead: jest.fn(), rpc: jest.fn(),
    inputs: {}, params: {}, read: null, enabled: true, error: null, hasData: true, refreshing: false, renderActualCard: false,
  };
  let React: typeof import('react');
  let createRoot: (container: Element) => { render: (node: import('react').ReactNode) => void; unmount: () => void };
  let act: (callback: () => void | Promise<void>) => Promise<void>;
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let ProviderScreen: import('react').ComponentType;
  let BookingsScreen: import('react').ComponentType;
  let PayoutsScreen: import('react').ComponentType;
  let ReceiptScreen: import('react').ComponentType;
  let AuditScreen: import('react').ComponentType;
  let AdminBookingScreen: import('react').ComponentType;
  let RefundScreen: import('react').ComponentType;
  let StatementScreen: import('react').ComponentType;
  let CoinsScreen: import('react').ComponentType;
  let FeesScreen: import('react').ComponentType;

  beforeAll(() => {
    React = require('react') as typeof import('react');
    jest.doMock('react-native', () => {
      const View = ({ children, onLayout, style }: any) => {
        React.useLayoutEffect(() => {
          onLayout?.({ nativeEvent: { layout: { y: 20 } } });
        }, [onLayout]);
        return React.createElement('div', {
          'data-height': style && !Array.isArray(style) && typeof style.height === 'number' ? style.height : undefined,
        }, children);
      };
      return {
        View,
        ScrollView: 'div',
        Linking: { openURL: jest.fn() },
        Switch: ({ value, disabled, onValueChange }: any) => React.createElement('input', {
          type: 'checkbox', checked: Boolean(value), disabled,
          onChange: (event: { currentTarget: { checked: boolean } }) => onValueChange(event.currentTarget.checked),
        }),
        Pressable: ({ children, onPress, accessibilityLabel }: any) =>
          React.createElement('button', { type: 'button', onClick: onPress, 'aria-label': accessibilityLabel }, children),
      };
    });
    jest.doMock('expo-router', () => ({
      router: { push: (...args: unknown[]) => ui.route(...args), back: jest.fn() },
      useRouter: () => ({ push: (...args: unknown[]) => ui.route(...args) }),
      useLocalSearchParams: () => ui.params,
    }));
    jest.doMock('@expo/vector-icons', () => ({ Ionicons: 'span' }));
    jest.doMock('../../../components/ui', () => {
      const Button = ({ title, onPress, disabled }: any) =>
        React.createElement('button', { type: 'button', onClick: onPress, disabled }, title);
      return {
        Badge: ({ label }: any) => React.createElement('span', null, label),
        Button,
        Card: ({ children, onPress, accessibilityLabel, variant }: any) => onPress
          ? React.createElement('button', { type: 'button', onClick: onPress, 'aria-label': accessibilityLabel }, children)
          : React.createElement('article', { 'data-card-variant': variant }, children),
        Divider: () => React.createElement('hr'),
        EmptyState: ({ title, message, actionLabel, onAction, secondaryLabel, onSecondary }: any) =>
          React.createElement('section', null, title, message,
            actionLabel && onAction ? React.createElement(Button, { title: actionLabel, onPress: onAction }) : null,
            secondaryLabel && onSecondary ? React.createElement(Button, { title: secondaryLabel, onPress: onSecondary }) : null),
        ErrorState: ({ message, onRetry }: any) => React.createElement('section', null, message,
          onRetry ? React.createElement(Button, { title: 'Retry read', onPress: onRetry }) : null),
        Header: ({ title }: any) => React.createElement('header', null, title),
        InlineAlert: ({ message }: any) => message ? React.createElement('div', { role: 'alert' }, message) : null,
        Input: ({ label, value, onChangeText, editable }: any) =>
          React.createElement('button', {
            type: 'button', 'data-input': label, disabled: editable === false,
            onClick: () => onChangeText(ui.inputs[label] ?? (label === 'Search' ? 'needle' : 'retry reason')),
          }, `${label}:${value}`),
        Screen: ({ children, scrollRef, onRefresh, refreshing }: any) => {
          if (scrollRef) scrollRef.current = { scrollTo: ui.scroll };
          return React.createElement('main', { 'data-refreshing': Boolean(refreshing) },
            onRefresh ? React.createElement('button', { type: 'button', 'data-screen-refresh': true, onClick: onRefresh }, 'Screen refresh') : null,
            children);
        },
        SegmentedControl: ({ options, onChange }: any) =>
          React.createElement('div', null, options.map((option: any) =>
            React.createElement(Button, { key: option.value, title: option.label, onPress: () => onChange(option.value) }))),
        Skeleton: () => React.createElement('span', { 'data-loading': true }),
        SkeletonCard: () => React.createElement('span', { 'data-loading': true }),
        PriceRow: ({ label, amount }: any) => React.createElement('span', null,
          `${label}: ${(require('../../../lib/money') as { formatINR: (value: number) => string }).formatINR(amount)}`),
        Text: ({ children }: any) => React.createElement('span', null, children),
        useToast: () => ui.toast,
        useConfirm: () => ui.confirm,
      };
    });
    jest.doMock('../../../components/Money', () => ({
      HeroAmount: ({ paise }: any) => React.createElement('span', { 'data-hero-paise': paise }, String(paise)),
    }));
    jest.doMock('../../../components/money/TransactionCard', () => {
      const actual = jest.requireActual('../../../components/money/TransactionCard') as typeof import('../../../components/money/TransactionCard');
      return {
        TransactionCard: ({ transaction, onOpen }: any) => ui.renderActualCard
          ? React.createElement(actual.TransactionCard, { transaction, onOpen })
          : React.createElement('article', null,
          transaction.title, transaction.amountText, transaction.statusLabel,
          ...transaction.qualifiers,
          ...transaction.breakdownRows.map((row: any) => `${row.label}: ${row.value}`),
          ...transaction.metadataRows.map((row: any) => `${row.label}: ${row.value}`),
          transaction.openTarget && onOpen
            ? React.createElement('button', { type: 'button', onClick: () => onOpen(transaction.openTarget) }, 'Open details')
            : null),
      };
    });
    jest.doMock('../../../lib/api', () => ({
      getCommissionTerms: jest.fn(), getMyProvider: jest.fn(), listMyPayouts: jest.fn(), getReceipt: jest.fn(),
      getProviderStatement: (...args: unknown[]) => ui.statementRead(...args),
    }));
    jest.doMock('../../../lib/adminApi', () => ({
      listBookings: jest.fn(), listProblemPayouts: (...args: unknown[]) => ui.listProblemPayouts(...args),
      retryPayout: (...args: unknown[]) => ui.retry(...args),
      listAudit: (...args: unknown[]) => ui.listAudit(...args),
      getBooking: jest.fn(), resolveDispute: (...args: unknown[]) => ui.resolveDispute(...args),
      listStuckMoney: (...args: unknown[]) => ui.listStuckMoney(...args),
      getPlatformFees: jest.fn(), setPlatformFees: jest.fn(),
    }));
    jest.doMock('../../../lib/coinsConfigApi', () => ({
      getAdminCoinSummary: jest.fn(), getAdminCoinsConfig: jest.fn(),
      setAdminCoinsConfig: jest.fn(), setCoinsFeature: jest.fn(),
    }));
    jest.doMock('../../../lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => ui.rpc(...args) } }));
    jest.doMock('../../../lib/auth', () => ({
      useAuth: () => ({ userId: ui.userId, activeRole: ui.activeRole }),
    }));
    jest.doMock('../../../lib/featureFlags', () => ({
      useAppFeatureFlags: () => ({ isOn: (key: string) => isFeatureOn(ui.flags, key) }),
    }));
    jest.doMock('../../../lib/haptics', () => ({ haptics: { select: jest.fn() } }));
    jest.doMock('../../../lib/schedule', () => ({
      bookingRef: (id: string) => id, scheduleLabel: (date: string) => date,
    }));
    jest.doMock('../../../branding/useBrandIdentity', () => ({
      useBrandIdentity: () => ({ displayName: 'Oorva', source: ui.flags.oorva_brand ? 'bundled' : 'legacy' }),
    }));
    jest.doMock('../../../theme', () => ({
      useTheme: () => ({
        spacing: { xs: 4, sm: 8, md: 12, lg: 16 },
        radii: { sm: 4, lg: 12 },
        colors: { border: 'border', primary: 'primary', primarySoft: 'primarySoft', surfaceAlt: 'surfaceAlt' },
      }),
    }));
    jest.doMock('../useMoneyReadback', () => ({
      useMoneyReadback: ({ key, enabled, read }: { key: string; enabled: boolean; read: () => Promise<unknown> }) => {
        ui.key = key;
        ui.enabled = enabled;
        ui.read = read;
        const suffix = ui.readbackBySuffix && Object.keys(ui.readbackBySuffix).find((item) => key.endsWith(item));
        const data = suffix ? ui.readbackBySuffix![suffix] : ui.data;
        return {
          data, hasData: ui.hasData, error: ui.error, lastSuccessfulAt: ui.hasData ? 1 : null,
          refreshing: ui.refreshing, reload: ui.reload,
        };
      },
    }));

    const dom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
    Object.defineProperty(globalThis, 'window', { configurable: true, value: dom.window });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: dom.window.document });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    createRoot = (require('react-dom/client') as { createRoot: typeof createRoot }).createRoot;
    act = (require('react') as { act: typeof act }).act;
    ProviderScreen = require('../../moneyScreens/ProviderEarningsScreen').default;
    BookingsScreen = require('../../moneyScreens/AdminBookingsScreen').default;
    PayoutsScreen = require('../../moneyScreens/AdminPayoutsScreen').default;
    ReceiptScreen = require('../../moneyScreens/ReceiptDetailScreen').default;
    AuditScreen = require('../../moneyScreens/AdminAuditScreen').default;
    AdminBookingScreen = require('../../moneyScreens/AdminBookingDetailScreen').default;
    RefundScreen = require('../../moneyScreens/AdminRefundsScreen').default;
    StatementScreen = require('../../moneyScreens/EarningsStatementScreen').default;
    CoinsScreen = require('../../moneyScreens/AdminCoinsScreen').default;
    FeesScreen = require('../../moneyScreens/AdminFeesScreen').default;
  });

  beforeEach(() => {
    ui.flags = {};
    ui.userId = 'user-a';
    ui.activeRole = 'provider';
    ui.data = null;
    ui.readbackBySuffix = null;
    ui.key = '';
    ui.scroll.mockReset();
    ui.reload.mockReset().mockResolvedValue(undefined);
    ui.retry.mockReset();
    ui.route.mockReset();
    ui.confirm.mockReset().mockResolvedValue(true);
    ui.toast.mockReset();
    ui.resolveDispute.mockReset().mockResolvedValue(undefined);
    ui.listAudit.mockReset().mockResolvedValue([]);
    ui.listProblemPayouts.mockReset().mockResolvedValue({ payouts: [] });
    ui.listStuckMoney.mockReset().mockResolvedValue({ refunds: [], transfers: [] });
    ui.statementRead.mockReset().mockResolvedValue([]);
    ui.rpc.mockReset().mockResolvedValue({ data: null, error: null });
    ui.inputs = {};
    ui.params = { id: 'booking-1', paymentId: 'payment-1' };
    ui.read = null;
    ui.enabled = true;
    ui.error = null;
    ui.hasData = true;
    ui.refreshing = false;
    ui.renderActualCard = false;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(() => root.unmount());
    container.remove();
  });

  async function render(component: import('react').ComponentType) {
    await act(async () => { root.render(React.createElement(component)); await Promise.resolve(); });
  }

  async function click(button: Element | undefined | null) {
    expect(button).toBeTruthy();
    await act(async () => { (button as HTMLButtonElement).click(); await Promise.resolve(); });
  }

  function buttonNamed(label: string, parent: ParentNode = container): Element | undefined {
    return [...parent.querySelectorAll('button')].find((button) => button.textContent === label);
  }

  function occurrences(pattern: string): number {
    return (container.textContent ?? '').match(new RegExp(pattern, 'g'))?.length ?? 0;
  }

  it('MN12-COIN-EXPIRY-PLACEMENT retains the months field and draft review in grouped and legacy layouts', async () => {
    ui.activeRole = 'admin';
    const config = {
      coin_paise: 10, earn_rate_bp: 100, per_txn_cap_paise: null, first_txn_bonus_paise: 1000,
      monthly_cap_paise: 100000, redeem_cap_bp: 1000, expiry_months: 6, pilot_budget_paise: null,
      coins_earning_enabled: true, coins_redemption_enabled: false,
    };
    ui.readbackBySuffix = {
      ':configuration': { config },
      ':summary': { issued_paise: 1000, redeemed_paise: 0, expired_paise: 0,
        outstanding_paise: 1000, budget_paise: null, budget_left_paise: null },
    };
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    await render(CoinsScreen);
    const expiry = container.querySelector('[data-input="Expiry (months)"]');
    expect(expiry?.textContent).toBe('Expiry (months):6');
    expect(expiry?.closest('article')?.textContent).toContain('Expiry and budget');
    expect(expiry?.closest('article')?.textContent).toContain('Pilot budget (paise; blank = none)');
    ui.inputs['Expiry (months)'] = '12';
    await click(expiry);
    expect(container.querySelector('[data-input="Expiry (months)"]')?.textContent).toBe('Expiry (months):12');
    expect(container.textContent).toContain('Current: 6 months · Draft: 12 months');
    for (const flags of [
      { oorva_brand: false, oorva_admin_money_ux: true },
      { oorva_brand: true, oorva_admin_money_ux: false },
    ]) {
      ui.flags = flags;
      await render(CoinsScreen);
      expect(container.querySelector('[data-input="Expiry (months)"]')?.textContent).toBe('Expiry (months):12');
      expect(container.textContent).not.toContain('Expiry and budget');
      expect(container.textContent).not.toContain('Current → draft · review only');
    }
    expect(config.expiry_months).toBe(6);
  });

  it('MN12-FEE-GROUP-PLACEMENT separates fixed and proposal inputs only in the grouped layout', async () => {
    ui.activeRole = 'admin';
    ui.data = { inspect_quote: 2900, time_based_session: 2900, pack: 4900,
      proposal: { bp: 100, min: 9900, max: 49900 } };
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true, platform_fee_settings: true };
    await render(FeesScreen);
    const section = (label: string) => container.querySelector(`[data-input="${label}"]`)?.closest('article');
    const fixed = section('Inspect booking platform fee (₹)');
    const proposal = section('Proposal fee rate (%)');
    expect(fixed).toBeTruthy();
    expect(proposal).toBeTruthy();
    expect(fixed).not.toBe(proposal);
    expect(fixed?.textContent).toContain('Fixed platform fees');
    expect(proposal?.textContent).toContain('Proposal fee terms');
    expect(section('Time-based session fee (₹)')).toBe(fixed);
    expect(section('Session pack fee (₹)')).toBe(fixed);
    expect(section('Proposal fee minimum (₹)')).toBe(proposal);
    expect(section('Proposal fee maximum (₹)')).toBe(proposal);
    for (const flags of [
      { oorva_brand: false, oorva_admin_money_ux: true, platform_fee_settings: true },
      { oorva_brand: true, oorva_admin_money_ux: false, platform_fee_settings: true },
    ]) {
      ui.flags = flags;
      await render(FeesScreen);
      expect(section('Inspect booking platform fee (₹)')).toBe(section('Proposal fee rate (%)'));
      expect(container.textContent).not.toContain('Fixed platform fees');
      expect(container.textContent).not.toContain('Proposal fee terms');
    }
  });

  it('MN-PROVIDER-ATTENTION-SCROLL links each ON summary to an affected measured row, not a retry', async () => {
    ui.flags = { oorva_brand: true, oorva_provider_ux: true };
    const payout = (id: string, status: 'failed' | 'frozen') => ({
      id, status, booking_id: `booking-${id}`, sports_booking_id: null,
      amount: 12500, gross: 15000, commission: 2000, gst_on_commission: 500,
      release_after: '2026-03-04T05:06:07Z', created_at: '2026-03-04T05:06:07Z', transferred_at: null,
    });
    ui.data = { payouts: [payout('held', 'frozen'), payout('failed', 'failed')], provider: null };
    await render(ProviderScreen);
    const buttons = [...container.querySelectorAll('button')];
    await click(buttons.find((button) => button.getAttribute('aria-label')?.startsWith('On hold · dispute')));
    await click(buttons.find((button) => button.getAttribute('aria-label')?.startsWith('Payment problem')));
    expect(ui.scroll.mock.calls).toEqual([
      [{ y: 48, animated: true }], [{ y: 48, animated: true }],
    ]);
    expect(container.textContent).not.toContain('Retry payout');
    ui.flags.oorva_brand = false;
    await render(ProviderScreen);
    expect([...container.querySelectorAll('button')].some((button) =>
      button.getAttribute('aria-label')?.includes('View affected payouts'))).toBe(false);
  });

  it('MN-PAYOUT-SHARED-MODEL renders the same current payout truth in ON and legacy layouts', async () => {
    const payout = {
      id: 'payout-full-id', status: 'partially_reversed', booking_id: 'booking-full-id', sports_booking_id: null,
      amount: 12550, gross: 20000, commission: 3000, gst_on_commission: 450, reversed_amount: 2000,
      release_after: '2026-03-04T05:06:07Z', created_at: '2026-03-04T05:06:07Z',
      transferred_at: '2026-03-05T05:06:07Z', razorpay_transfer_id: 'transfer-full-id', utr: 'utr-full-id',
    };
    ui.flags = { oorva_brand: true, oorva_provider_ux: true };
    ui.data = { payouts: [payout], provider: null };
    await render(ProviderScreen);
    const onText = container.textContent ?? '';
    expect(onText).toContain('₹125.50');
    expect(onText).toContain('Partly reversed');
    expect(onText).toContain('Provider bill: ₹200');
    expect(onText).toContain('Commission: −₹30');
    expect(onText).toContain('GST on commission: −₹4.50');
    expect(onText).toContain('Recorded transfer reversals (not deducted again): ₹20');
    expect(onText).toContain('Prior transfer recorded at');
    expect(onText).toContain('transfer-full-id');
    expect(onText).toContain('utr-full-id');

    for (const flags of [
      { oorva_brand: false, oorva_provider_ux: true },
      { oorva_brand: true, oorva_provider_ux: false },
    ]) {
      ui.flags = flags;
      await render(ProviderScreen);
      const legacyRow = [...container.querySelectorAll('button')].find((button) =>
        button.getAttribute('aria-label')?.includes('booking-full-id'));
      expect(legacyRow).toBeTruthy();
      expect(legacyRow?.getAttribute('aria-label')).toContain('₹125.50');
      expect(legacyRow?.textContent).toContain('Partly reversed');
      expect(legacyRow?.textContent).toContain('Billed ₹200 · Commission −₹30 · GST −₹4.50');
      expect(legacyRow?.textContent).toContain('Net payout ₹125.50');
      expect(legacyRow?.textContent).toContain('Recorded transfer reversals (not deducted again): ₹20');
      expect(legacyRow?.textContent).toContain('Prior transfer recorded at');
      expect(legacyRow?.textContent).toContain('transfer-full-id');
      expect(legacyRow?.textContent).toContain('utr-full-id');
    }
    expect(providerEarningsSource.match(/const transaction = presentProviderPayout\(p, serverStatus\)/g)).toHaveLength(2);
  });

  it('MN12-DEDUCTION-CARD renders payout and statement deductions with unchanged legacy amounts', async () => {
    ui.renderActualCard = true;
    const payout = {
      id: 'payout-complete-id', status: 'partially_reversed', booking_id: 'booking-complete-id', sports_booking_id: null,
      amount: 12550, gross: 20000, commission: 3000, gst_on_commission: 450, reversed_amount: 2000,
      release_after: '2026-03-04T05:06:07Z', created_at: '2026-03-04T05:06:07Z',
      transferred_at: '2026-03-05T05:06:07Z', razorpay_transfer_id: 'transfer-complete-id', utr: 'utr-complete-id',
    };
    const statement = {
      payout_id: payout.id, booking_id: payout.booking_id, sports_booking_id: null, booking_ref: 'QS-complete',
      date: '2026-03-04', gross: payout.gross, commission: payout.commission, gst_on_commission: payout.gst_on_commission,
      reversed_amount: payout.reversed_amount, net: payout.amount, status: payout.status,
      release_after: payout.release_after, transferred_at: payout.transferred_at,
      razorpay_transfer_id: payout.razorpay_transfer_id, utr: payout.utr,
    };
    const snapshot = JSON.stringify({ payout, statement });
    for (const context of [
      { screen: ProviderScreen, data: { payouts: [payout], provider: null } },
      { screen: StatementScreen, data: { rows: [statement], payoutStatuses: [] } },
    ]) {
      ui.data = context.data;
      ui.flags = { oorva_brand: true, oorva_provider_ux: true, provider_earnings_statement: true };
      await render(context.screen);
      const card = [...container.querySelectorAll('article')].find((node) => buttonNamed('Show references', node));
      expect(card).toBeTruthy();
      if (!card) throw new Error('Expected the actual transaction card to expose references');
      expect(card?.textContent).toContain('Provider bill₹200');
      expect(card?.textContent).toContain('Commission−₹30');
      expect(card?.textContent).toContain('GST on commission−₹4.50');
      expect(card?.textContent).toContain('Current payout amount recorded₹125.50');
      expect(card?.textContent).toContain('Partly reversed');
      expect(card?.textContent).toContain('Recorded transfer reversals (not deducted again)₹20');
      expect(card?.textContent).not.toContain('transfer-complete-id');
      await click(buttonNamed('Show references', card));
      expect(card?.textContent).toContain('payout-complete-id');
      expect(card?.textContent).toContain('booking-complete-id');
      expect(card?.textContent).toContain('transfer-complete-id');
      expect(card?.textContent).toContain('utr-complete-id');
      await click(buttonNamed('Open details', card));
      expect(ui.route).toHaveBeenLastCalledWith({ pathname: '/booking/[id]', params: { id: 'booking-complete-id' } });

      for (const flags of [
        { oorva_brand: false, oorva_provider_ux: true, provider_earnings_statement: true },
        { oorva_brand: true, oorva_provider_ux: false, provider_earnings_statement: true },
      ]) {
        ui.flags = flags;
        await render(context.screen);
        const row = [...container.querySelectorAll('button')].find((node) =>
          node.getAttribute('aria-label')?.includes(context.screen === ProviderScreen ? 'booking-complete-id' : 'QS-complete'));
        expect(row).toBeTruthy();
        expect(row?.textContent).toContain('₹125.50');
        expect(row?.textContent).toContain('Partly reversed');
        expect(row?.textContent).toContain('transfer-complete-id');
        expect(row?.textContent).toContain('utr-complete-id');
        if (context.screen === ProviderScreen) {
          expect(row?.textContent).toContain('Billed ₹200 · Commission −₹30 · GST −₹4.50');
        } else {
          expect(row?.textContent).toContain('Commission−₹30');
          expect(row?.textContent).toContain('GST on commission−₹4.50');
        }
      }
    }
    expect(JSON.stringify({ payout, statement })).toBe(snapshot);
  });

  it('MN-PROVIDER-PLACEMENT keeps period, all-time problems and readiness ahead of terms', async () => {
    ui.flags = { oorva_brand: true, oorva_provider_ux: true, provider_earnings_statement: true };
    const payout = (id: string, status: 'pending' | 'transferred' | 'frozen' | 'failed', amount: number) => ({
      id, status, booking_id: `booking-${id}`, sports_booking_id: null, amount,
      gross: amount + 100, commission: 80, gst_on_commission: 20,
      release_after: '2099-06-15T12:00:00Z', created_at: '2026-03-04T05:06:07Z', transferred_at: null,
    });
    ui.data = {
      payouts: [payout('pending', 'pending', 12550), payout('transferred', 'transferred', 6400),
        payout('held', 'frozen', 3000), payout('failed', 'failed', 2000)],
      provider: { kyc_status: 'verified', jobs_completed: 10 },
      commissionTerms: {
        founding_days: 30, tiers: [{ min_jobs: 0, bp: 1500 }], repeat_discount_bp: 0, repeat_floor_bp: 0,
        time_based: { one_off_bp: 1000, recurring_bp: 800 }, my_bp: 1500, my_free_until: null,
      },
      commissionError: null,
    };
    await render(ProviderScreen);
    const text = container.textContent ?? '';
    expect(container.querySelector('[data-height="56"]')).toBeTruthy();
    expect(container.querySelector('[data-card-variant="outlined"]')).toBeTruthy();
    expect(text).toContain('Recorded earnings this week');
    expect(text).toContain('All-time payout summaries');
    expect(text).toContain('Transfer recorded / offset');
    expect(text).toContain('₹64');
    expect(text).toContain('₹125.50');
    expect(text).toContain('Manage payout details');
    expect(text).toContain('Verified');
    expect(text).toContain('This does not confirm eligibility for every pending transfer.');
    expect(text).toContain('bank confirmation is not available here.');
    expect(text).toContain('2099');
    expect(text.indexOf('Payment problem')).toBeLessThan(text.indexOf('Payout verification'));
    expect(text.indexOf('Payout verification')).toBeLessThan(text.indexOf('Standard jobs'));
    expect(text.indexOf('Monthly statement')).toBeLessThan(text.indexOf('Standard jobs'));
    expect(text.indexOf('Jobs & payouts')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('Jobs & payouts')).toBeLessThan(text.indexOf('Standard jobs'));
    expect(text).toContain('Standard-job terms are defaults, not a quotation for every booking.');
    expect(text).toContain('Monthly statement');
    const nextPayout = [...container.querySelectorAll('button')].find((button) =>
      button.getAttribute('aria-label')?.startsWith('Next payout:'));
    expect(nextPayout?.textContent?.indexOf('Next payout')).toBeLessThan(nextPayout?.textContent?.indexOf('₹125.50') ?? -1);
    const manage = [...container.querySelectorAll('button')].find((button) =>
      button.getAttribute('aria-label')?.includes('Manage payout details'));
    await click(manage);
    expect(ui.route).toHaveBeenCalledWith('/onboarding');
    await click([...container.querySelectorAll('button')].find((button) =>
      button.getAttribute('aria-label')?.includes('Monthly statement')));
    expect(ui.route).toHaveBeenCalledWith('/earnings-statement');
    await click(buttonNamed('Last 4 weeks'));
    expect(container.textContent).toContain('Recorded earnings in the last 4 weeks');
    expect(ui.key).toContain(':month');
    ui.flags.provider_earnings_statement = false;
    await render(ProviderScreen);
    expect(container.textContent).not.toContain('Monthly statement');
    expect(container.textContent).toContain('₹125.50');
    ui.flags.oorva_brand = false;
    await render(ProviderScreen);
    expect(container.querySelector('[data-height="96"]')).toBeTruthy();
    expect(container.querySelector('[data-card-variant="elevated"]')).toBeTruthy();
    expect(container.textContent).toContain('Earned in the last 4 weeks');
    expect(container.textContent).not.toContain('Manage payout details');
    ui.error = 'earnings read failed';
    await render(ProviderScreen);
    expect(container.textContent).toContain('Refresh failed; showing the last successful earnings data.');
    expect(container.textContent).toContain('earnings read failed');
    await click(buttonNamed('Retry earnings refresh'));
    expect(ui.reload).toHaveBeenCalled();
  });

  it('MN12-PERIOD-BOUNDS excludes future weeks and describes the scheduled transfer in both layouts', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-03-04T12:00:00Z'));
    try {
      const payout = (id: string, createdAt: string, amount: number) => ({
        id, status: 'pending', booking_id: `booking-${id}`, sports_booking_id: null,
        amount, gross: amount, commission: 0, gst_on_commission: 0,
        release_after: '2099-06-15T12:00:00Z', created_at: createdAt, transferred_at: null,
      });
      const now = new Date();
      const nextWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      nextWeek.setDate(nextWeek.getDate() - ((nextWeek.getDay() + 6) % 7) + 7);
      ui.data = { payouts: [
        payout('current', '2026-03-04T10:00:00Z', 1250),
        payout('last-millisecond', new Date(nextWeek.getTime() - 1).toISOString(), 300),
        payout('next-week', nextWeek.toISOString(), 8800),
        payout('future', '2099-03-04T10:00:00Z', 9900),
      ], provider: null };
      for (const flags of [
        { oorva_brand: true, oorva_provider_ux: true },
        { oorva_brand: false, oorva_provider_ux: true },
        { oorva_brand: true, oorva_provider_ux: false },
      ]) {
        ui.flags = flags;
        await render(ProviderScreen);
        await click(buttonNamed('This week'));
        expect(container.querySelector('[data-hero-paise]')?.getAttribute('data-hero-paise')).toBe('1550');
        expect(container.textContent).toContain('scheduled');
        expect(container.textContent).toContain('awaiting transfer');
        await click(buttonNamed('Last 4 weeks'));
        expect(container.querySelector('[data-hero-paise]')?.getAttribute('data-hero-paise')).toBe('1550');
      }
      ui.data = { payouts: [{ ...payout('overdue', '2026-03-04T10:00:00Z', 1250),
        release_after: '2026-03-01T10:00:00Z' }], provider: null };
      await render(ProviderScreen);
      expect(container.textContent).toContain('awaiting transfer since');
    } finally {
      jest.useRealTimers();
    }
  });

  it('MN-AUDIT-PLACEMENT scopes the target, exposes immutable evidence and distinguishes read errors', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    const target = '01234567-89ab-4cde-8123-456789abcdef';
    ui.params.target = target;
    ui.data = [{
      id: 'audit-1', action: 'admin_retry_refund', admin_name: 'Support',
      admin_id: 'admin-full-id', target_id: target, created_at: '2026-03-04T05:06:07Z',
      details: { refund_id: 'refund-full-id', amount: 1250, note: '<img src=x onerror=alert(1)>' },
    }];
    await render(AuditScreen);
    expect(container.textContent).toContain(`Active target: ${target}`);
    expect(container.textContent).toContain('admin retry refund');
    expect(container.textContent).toContain('Support');
    expect(container.textContent).toContain(new Date('2026-03-04T05:06:07Z').toLocaleString('en-IN'));
    expect(container.textContent).not.toContain('admin-full-id');
    expect(container.textContent).not.toContain('refund-full-id');
    expect(ui.key).toBe(`admin-audit:user-a:admin:provider:${target}`);
    expect((container.textContent ?? '').indexOf('Active target:')).toBeLessThan((container.textContent ?? '').indexOf('admin retry refund'));
    const auditCard = [...container.querySelectorAll('article')].find((node) =>
      node.textContent?.includes('admin retry refund'));
    expect(auditCard?.children[0]?.textContent).toBe('admin retry refund');
    expect(auditCard?.children[1]?.textContent).toContain('By Support');
    expect(auditCard?.children[2]?.textContent).toContain(`Target: ${target}`);
    await click(buttonNamed('Show evidence'));
    expect(container.textContent).toContain('admin-full-id');
    expect(container.textContent).toContain('refund-full-id');
    expect(container.textContent).toContain('Action key: admin_retry_refund');
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('2026');
    expect(container.textContent).not.toContain('Delete');
    expect(container.textContent).not.toContain('Save');
    expect(ui.read).not.toBeNull();
    await ui.read!();
    expect(ui.listAudit).toHaveBeenCalledWith(target, 100);
    ui.inputs['Target ID (optional)'] = '';
    await click(container.querySelector('[data-input="Target ID (optional)"]'));
    await click(buttonNamed('Apply filter'));
    expect(container.textContent).toContain('Active target: All targets');
    await ui.read!();
    expect(ui.listAudit).toHaveBeenLastCalledWith(null, 100);
    ui.inputs['Target ID (optional)'] = 'not-a-uuid';
    await click(container.querySelector('[data-input="Target ID (optional)"]'));
    await click(buttonNamed('Apply filter'));
    expect(container.textContent).toContain('Enter a full target UUID or leave the filter blank.');
    expect(container.textContent).toContain('Active target: All targets');
    ui.hasData = false;
    ui.error = 'audit network error';
    ui.data = null;
    await render(AuditScreen);
    expect(container.textContent).toContain('audit network error');
    expect(container.textContent).not.toContain('No audit entries');
    await click(buttonNamed('Retry read'));
    expect(ui.reload).toHaveBeenCalled();
    ui.error = null;
    ui.data = [];
    ui.hasData = true;
    await render(AuditScreen);
    expect(container.textContent).toContain('No audit entries');
  });

  it('MN-ADMIN-BOOKING-PLACEMENT retains contextual money, guarded dispute and chronological history', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    ui.data = {
      booking: { id: 'booking-1', status: 'disputed', total_amount: 40000, visit_fee: 0, refund_amount: 0 },
      category: 'Service', customer: { id: 'customer-1', name: 'Customer', phone: null },
      provider: { id: 'provider-1', name: 'Provider', phone: null }, address: null,
      events: [
        { at: '2026-01-01T10:00:00Z', actor_role: 'customer', actor_id: 'customer-1', to: 'requested', note: null },
        { at: '2026-01-02T10:00:00Z', actor_role: 'admin', actor_id: 'admin-1', to: 'disputed', note: 'review' },
      ],
      payments: [{ id: 'payment-1', purpose: 'advance', amount: 40000, status: 'paid',
        paid_at: '2026-01-01T10:00:00Z', gateway_id: 'pay-real-1', funding_source: 'customer' }],
      refunds: [
        { id: 'refund-queued', payment_id: 'payment-1', amount: 1000, status: 'pending', attempts: 0, last_error: null },
        { id: 'refund-processing', payment_id: 'payment-1', amount: 1000, status: 'processing', attempts: 1, last_error: null },
        { id: 'refund-done', payment_id: 'payment-1', amount: 1000, status: 'refunded', attempts: 1, last_error: null },
        { id: 'refund-failed', payment_id: 'payment-1', amount: 1000, status: 'failed', attempts: 1, last_error: 'failed' },
      ],
      payouts: [{ id: 'payout-1', gross: 20000, commission: 2000, amount: 12000, status: 'failed',
        release_after: '2026-01-03T10:00:00Z', transferred_at: '2026-01-04T10:00:00Z' }],
      transfers: [{ id: 'transfer-1', payout_id: 'payout-1', status: 'failed', last_error: 'gateway issue',
        attempts: 1, amount: 12000, rail: 'route', gateway_status: 'failed', transferred_at: '2026-01-04T10:00:00Z' }],
      reversals: [{ id: 'reversal-1', payout_transfer_id: 'transfer-1', amount: 1000, rail: 'route',
        status: 'reversed', attempts: 1, last_error: null, created_at: '2026-01-05T10:00:00Z', completed_at: null }],
      receivables: [{ id: 'receivable-1', provider_id: 'provider-1', amount: 2000,
        recovered: 500, reason: 'adjustment', status: 'open', created_at: '2026-01-06T10:00:00Z' }],
    };
    await render(AdminBookingScreen);
    const text = container.textContent ?? '';
    expect(text).toContain('Booking booking-1');
    expect(text).toContain('Customer → Provider');
    const bookingSummary = [...container.querySelectorAll('article')].find((node) =>
      node.textContent?.includes('Booking booking-1'));
    expect(bookingSummary?.textContent).toContain('disputed');
    expect(bookingSummary?.textContent).toContain('Customer → Provider');
    expect(buttonNamed('Audit log', bookingSummary)).toBeTruthy();
    expect(text).toContain('Booking total: ₹400');
    expect(text).toContain('Cash available for partial refund: ₹120');
    expect(text.indexOf('Resolve dispute')).toBeLessThan(text.indexOf('Timeline'));
    expect(text.indexOf('Resolve dispute')).toBeLessThan(text.indexOf('Payout problems'));
    await click(buttonNamed('Go to dispute resolution'));
    expect(ui.scroll).toHaveBeenCalledWith({ y: 20, animated: true });
    expect(text).toContain('Cash captured');
    const paymentCard = [...container.querySelectorAll('article')].reverse().find((node) =>
      node.textContent?.includes('Payment · advance'));
    expect(paymentCard?.textContent).toContain('Payment · advance₹400paidCash captured');
    expect(paymentCard?.textContent).toContain('Payment: payment-1');
    expect(text.indexOf('Payments')).toBeLessThan(text.indexOf('Refunds'));
    expect(text.indexOf('Refunds')).toBeLessThan(text.indexOf('Payouts'));
    expect(text).toContain('refund-queued · Payment payment-1');
    expect(text).toContain('₹10 · queued');
    expect(text).toContain('₹10 · processing');
    expect(text).toContain('₹10 · processed');
    expect(text).toContain('₹10 · failed attempt');
    expect(text).toContain('Transfer transfer-1 · Payout payout-1');
    expect(text).toContain('Transfer amount recorded ₹120');
    expect(text).toContain('Rail route · Gateway failed');
    expect(text).toContain('Prior transfer recorded at');
    expect(text).toContain('Reversal reversal-1 · Transfer transfer-1');
    expect(text).toContain('Receivable receivable-1 · ₹15 outstanding');
    expect(text.indexOf('Payout payout-1')).toBeLessThan(text.indexOf('Transfer transfer-1'));
    expect(text.indexOf('Transfer transfer-1')).toBeLessThan(text.indexOf('Reversal reversal-1'));
    expect(text.indexOf('Reversal reversal-1')).toBeLessThan(text.indexOf('Receivable receivable-1'));
    expect(text.indexOf('Receivable receivable-1')).toBeLessThan(text.indexOf('Timeline'));
    expect(text.indexOf('customer-1')).toBeLessThan(text.indexOf('admin-1'));
    expect(text).not.toContain('Retry payout');
    await click(buttonNamed('Audit log'));
    expect(ui.route).toHaveBeenCalledWith({ pathname: '/admin/audit', params: { target: 'booking-1' } });
    ui.inputs['Refund amount (rupees)'] = '121';
    await click(container.querySelector('[data-input="Refund amount (rupees)"]'));
    await click(buttonNamed('Partial refund & close'));
    expect(container.textContent).toContain('no greater than ₹120');
    expect(ui.confirm).not.toHaveBeenCalled();
    ui.inputs['Refund amount (rupees)'] = '50';
    await click(container.querySelector('[data-input="Refund amount (rupees)"]'));
    await click(buttonNamed('Partial refund & close'));
    expect(container.textContent).toContain('Enter an admin note between 1 and 500 characters.');
    expect(ui.confirm).not.toHaveBeenCalled();
    ui.inputs['Admin note (required)'] = '  support note  ';
    await click(container.querySelector('[data-input="Admin note (required)"]'));
    ui.confirm.mockResolvedValueOnce(false);
    await click(buttonNamed('Partial refund & close'));
    expect(ui.resolveDispute).not.toHaveBeenCalled();
    let finishConfirmation: ((value: boolean) => void) | undefined;
    ui.confirm.mockImplementationOnce(() => new Promise<boolean>((resolve) => { finishConfirmation = resolve; }));
    await click(buttonNamed('Partial refund & close'));
    expect((buttonNamed('No refund — release provider') as HTMLButtonElement).disabled).toBe(true);
    expect((buttonNamed('Full refund — reverse payout') as HTMLButtonElement).disabled).toBe(true);
    expect((buttonNamed('Partial refund & close') as HTMLButtonElement).disabled).toBe(true);
    expect((container.querySelector('[data-input="Refund amount (rupees)"]') as HTMLButtonElement).disabled).toBe(true);
    expect((container.querySelector('[data-input="Admin note (required)"]') as HTMLButtonElement).disabled).toBe(true);
    expect(ui.resolveDispute).not.toHaveBeenCalled();
    expect(finishConfirmation).toBeDefined();
    await act(async () => { finishConfirmation!(true); await Promise.resolve(); });
    expect(ui.resolveDispute).toHaveBeenCalledWith('booking-1', 'partial_refund', 5000, 'support note');
    await click(buttonNamed('No refund — release provider'));
    expect(ui.resolveDispute).toHaveBeenCalledWith('booking-1', 'denied', null, 'Dispute denied by admin support');
    await click(buttonNamed('Full refund — reverse payout'));
    expect(ui.resolveDispute).toHaveBeenCalledWith('booking-1', 'full_refund', null, 'Full refund by admin support');
    ui.flags.oorva_brand = false;
    await render(AdminBookingScreen);
    const legacy = container.textContent ?? '';
    expect(legacy.indexOf('Timeline')).toBeLessThan(legacy.indexOf('Refunds'));
    expect(legacy.indexOf('Refunds')).toBeLessThan(legacy.indexOf('Resolve dispute'));
    expect(legacy).toContain('Receivable receivable-1');
    expect(buttonNamed('Go to dispute resolution')).toBeUndefined();
  });

  it('MN12-BOOKING-PAYOUT-CONTEXT groups only proven relationships and retains unmatched evidence', async () => {
    const payout = (id: string) => ({
      id, gross: 10000, commission: 1000, amount: 9000, status: 'failed',
      release_after: '2026-01-03T10:00:00Z', transferred_at: null,
    });
    const transfer = (id: string, payoutId: string) => ({
      id, payout_id: payoutId, status: 'failed', last_error: null, attempts: 1,
      amount: 9000, rail: 'route', gateway_status: 'failed', transferred_at: null,
    });
    const reversal = (id: string, transferId: string) => ({
      id, payout_transfer_id: transferId, amount: 500, rail: 'route', status: 'pending',
      attempts: 1, last_error: null, created_at: '2026-01-01T00:00:00Z', completed_at: null,
    });
    ui.data = {
      booking: { id: 'booking-1', status: 'completed', total_amount: 20000, visit_fee: 0, refund_amount: 0 },
      category: 'Service', customer: { id: 'customer', name: 'Customer', phone: null },
      provider: { id: 'provider', name: 'Provider', phone: null }, address: null,
      events: [], payments: [], refunds: [],
      payouts: [payout('one'), payout('two')],
      transfers: [transfer('one', 'one'), transfer('two', 'two'), transfer('orphan', 'missing')],
      reversals: [reversal('one', 'one'), reversal('two', 'two'), reversal('orphan', 'missing')],
      receivables: [{ id: 'receivable', provider_id: 'provider', amount: 1000, recovered: 200,
        reason: 'adjustment', status: 'open', created_at: '2026-01-01T00:00:00Z' }],
    };
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    await render(AdminBookingScreen);
    let text = container.textContent ?? '';
    expect(buttonNamed('Go to dispute resolution')).toBeUndefined();
    expect(text.indexOf('Payout one')).toBeLessThan(text.indexOf('Transfer one · Payout one'));
    expect(text.indexOf('Transfer one · Payout one')).toBeLessThan(text.indexOf('Reversal one · Transfer one'));
    expect(text.indexOf('Reversal one · Transfer one')).toBeLessThan(text.indexOf('Payout two'));
    expect(text.indexOf('Payout two')).toBeLessThan(text.indexOf('Transfer two · Payout two'));
    expect(text).toContain('Transfers without a matching payout');
    expect(text).toContain('Transfer orphan · Payout missing');
    expect(text).toContain('Reversals without a matching transfer');
    expect(text).toContain('Reversal orphan · Transfer missing');
    expect(text).toContain('Receivables shown here are for this booking. Payout recovery context is unavailable for this read.');
    expect(text).toContain('Receivable receivable · ₹8 outstanding');
    for (const id of ['one', 'two', 'orphan']) {
      expect(text.split(`Reversal ${id} · Transfer`).length - 1).toBe(1);
    }

    ui.flags.oorva_brand = false;
    await render(AdminBookingScreen);
    text = container.textContent ?? '';
    expect(text.indexOf('Payout two')).toBeLessThan(text.indexOf('Transfer one · Payout one'));
    expect(text).toContain('Transfer orphan · Payout missing');
    expect(text).toContain('Reversal orphan · Transfer missing');
    expect(text).toContain('Receivable receivable · ₹8 outstanding');
  });

  it('MN12-RECOVERY-LINKAGE keeps exact IDs, source statuses and amounts beside the matching transfer', async () => {
    ui.activeRole = 'admin';
    const payout = (id: string, amount: number) => ({
      id, gross: amount + 1000, commission: 1000, amount, status: 'failed',
      release_after: '2026-01-03T10:00:00Z', transferred_at: null,
    });
    const transfer = (id: string, payoutId: string, amount: number) => ({
      id, payout_id: payoutId, status: 'failed', last_error: null, attempts: 1,
      amount, rail: 'route', gateway_status: 'pending', transferred_at: null,
    });
    const crossBookingReceivable = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const unassignedReceivable = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const fixture = {
      booking: { id: 'booking-1', status: 'completed', total_amount: 20000, visit_fee: 0, refund_amount: 0 },
      category: 'Service', customer: { id: 'customer', name: 'Customer', phone: null },
      provider: { id: 'provider', name: 'Provider', phone: null }, address: null,
      events: [], payments: [], refunds: [],
      payouts: [payout('payout-a', 9000), payout('payout-b', 8000)],
      transfers: [transfer('transfer-a', 'payout-a', 9000), transfer('transfer-b', 'payout-b', 8000)],
      reversals: [{ id: 'reversal-a', payout_transfer_id: 'transfer-a', amount: 500, rail: 'route',
        status: 'reversed', attempts: 1, last_error: null, created_at: '2026-01-01T00:00:00Z', completed_at: null }],
      receivables: [{ id: 'booking-receivable', provider_id: 'provider', amount: 1000, recovered: 200,
        reason: 'adjustment', status: 'open', created_at: '2026-01-01T00:00:00Z' }],
      payout_recoveries: [
        { id: '9007199254740993', receivable_id: crossBookingReceivable, payout_transfer_id: 'transfer-a',
          payout_id: 'payout-a', amount: 1250, at: '2026-10-01T10:00:00.123456Z',
          receivable_status: 'open', payout_status: 'transferred', transfer_status: 'processing' },
        { id: 42, receivable_id: unassignedReceivable, payout_transfer_id: 'transfer-a',
          payout_id: 'payout-a', amount: 300, at: '2026-10-02T10:00:00Z',
          receivable_status: 'recovered', payout_status: 'pending', transfer_status: 'failed' },
        { id: 9007199254740992, receivable_id: 'unsafe-receivable', payout_transfer_id: 'transfer-b',
          payout_id: 'payout-b', amount: 0, at: null,
          receivable_status: null, payout_status: '', transfer_status: 123 },
        { id: 'unrelated-secret-id', receivable_id: 'unrelated-receivable', payout_transfer_id: 'other-transfer',
          payout_id: 'other-payout', amount: 9999, at: '2026-10-03T10:00:00Z',
          receivable_status: 'open', payout_status: 'pending', transfer_status: 'failed' },
      ],
    };
    const snapshot = JSON.stringify(fixture);
    ui.data = fixture;
    for (const flags of [
      { oorva_brand: true, oorva_admin_money_ux: true },
      { oorva_brand: false, oorva_admin_money_ux: true },
      { oorva_brand: true, oorva_admin_money_ux: false },
    ]) {
      ui.flags = flags;
      await render(AdminBookingScreen);
      const transferView = (id: string, payoutId: string) => [...container.querySelectorAll('div')].find((node) =>
        [...node.children].some((child) => child.textContent === `Transfer ${id} · Payout ${payoutId}`));
      const a = transferView('transfer-a', 'payout-a');
      const b = transferView('transfer-b', 'payout-b');
      expect(a).toBeTruthy();
      expect(b).toBeTruthy();
      expect(a?.textContent).toContain('Recovery ID 9007199254740993');
      expect(a?.textContent).toContain(`Receivable ${crossBookingReceivable} · Payout payout-a · Transfer transfer-a`);
      expect(a?.textContent).toContain('Recorded recovery amount ₹12.50 · Recorded at 2026-10-01T10:00:00.123456Z');
      expect(a?.textContent).toContain('Receivable status open · Payout status transferred · Transfer status processing');
      expect(a?.textContent).toContain('Recovery ID 42');
      expect(a?.textContent).toContain(unassignedReceivable);
      expect(a?.textContent).toContain('Recorded recovery amount ₹3');
      expect(a?.textContent).toContain('Receivable status recovered · Payout status pending · Transfer status failed');
      expect(a?.textContent).not.toContain('unsafe-receivable');
      expect(b?.textContent).toContain('Recovery ID UNVERIFIED / unavailable');
      expect(b?.textContent).toContain('unsafe-receivable');
      expect(b?.textContent).toContain('Recorded recovery amount UNVERIFIED / unavailable · Recorded at UNVERIFIED / unavailable');
      expect(b?.textContent).toContain('Receivable status UNVERIFIED / unavailable · Payout status UNVERIFIED / unavailable · Transfer status UNVERIFIED / unavailable');
      expect(b?.textContent).not.toContain('9007199254740992');
      const text = container.textContent ?? '';
      if (flags.oorva_brand && flags.oorva_admin_money_ux) {
        expect(text).toContain('Matched recovery records are shown with their payout transfer.');
      }
      expect(text).toContain('Some recovery rows could not be matched');
      expect(text).toContain('Unmatched recovery ID UNVERIFIED / unavailable.');
      expect(text).not.toContain('unrelated-secret-id');
      expect(text).not.toContain('unrelated-receivable');
      expect(text).toContain('Current payout amount recorded ₹90');
      expect(text).toContain('Current payout amount recorded ₹80');
      expect(text).toContain('Reversal reversal-a · Transfer transfer-a');
      expect(text).toContain('Receivable booking-receivable · ₹8 outstanding');
      expect(text.split('Recovery ID 9007199254740993').length - 1).toBe(1);
      expect(text.split('Recovery ID 42').length - 1).toBe(1);
      expect(text).not.toMatch(/paid to bank/i);
    }
    expect(JSON.stringify(fixture)).toBe(snapshot);
  });

  it('MN12-RECOVERY-UNAVAILABLE distinguishes missing, invalid and empty projections without inventing IDs', async () => {
    const fixture = {
      booking: { id: 'booking-1', status: 'completed', total_amount: 10000, visit_fee: 0, refund_amount: 0 },
      category: 'Service', customer: { id: 'customer', name: 'Customer', phone: null },
      provider: { id: 'provider', name: 'Provider', phone: null }, address: null,
      events: [], payments: [], refunds: [], reversals: [], receivables: [],
      payouts: [{ id: 'payout-a', gross: 10000, commission: 1000, amount: 9000,
        status: 'failed', release_after: '2026-01-03T10:00:00Z', transferred_at: null }],
      transfers: [{ id: 'transfer-a', payout_id: 'payout-a', status: 'failed', last_error: null,
        attempts: 1, amount: 9000, rail: null, gateway_status: null, transferred_at: null }],
    };
    for (const flags of [
      { oorva_brand: true, oorva_admin_money_ux: true },
      { oorva_brand: false, oorva_admin_money_ux: true },
      { oorva_brand: true, oorva_admin_money_ux: false },
    ]) {
      ui.flags = flags;
      ui.data = fixture;
      await render(AdminBookingScreen);
      expect(container.textContent).toContain('Recovery context UNVERIFIED / unavailable for this read.');
      expect(container.textContent).not.toContain('No recovery records returned for this booking.');
      for (const projection of [undefined, null, { unexpected: true }]) {
        ui.data = { ...fixture, payout_recoveries: projection };
        await render(AdminBookingScreen);
        expect(container.textContent).toContain('Recovery context UNVERIFIED / unavailable for this read.');
        expect(container.textContent).not.toContain('No recovery records returned for this booking.');
      }
      ui.data = { ...fixture, payout_recoveries: [] };
      await render(AdminBookingScreen);
      expect(container.textContent).toContain('No recovery records returned for this booking.');
      expect(container.textContent).not.toContain('Recovery context UNVERIFIED / unavailable');
      expect(container.textContent).not.toContain('Recovery ID');
    }

    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    const invalidIds = [null, 1.5, '001', '9223372036854775808', { unexpected: true }];
    ui.data = { ...fixture, payout_recoveries: invalidIds.map((id) => ({
      id, receivable_id: null, payout_transfer_id: 'transfer-a', payout_id: 'payout-a',
      amount: null, at: 'invalid-date', receivable_status: null, payout_status: null, transfer_status: null,
    })) };
    await render(AdminBookingScreen);
    const text = container.textContent ?? '';
    expect(text.split('Recovery ID UNVERIFIED / unavailable').length - 1).toBe(invalidIds.length);
    expect(text).toContain('Recorded recovery amount UNVERIFIED / unavailable · Recorded at UNVERIFIED / unavailable');
    expect(text).toContain('Receivable UNVERIFIED / unavailable');
    expect(text).not.toContain('9223372036854775808');
  });

  it('MN12-RECOVERY-AMOUNT-VALIDITY shows only positive database-range integer paise', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    const values: unknown[] = [1, 2147483647, 0, -1, 1.5, 2147483648, null, '1250', NaN, Infinity];
    ui.data = {
      booking: { id: 'booking-1', status: 'completed', total_amount: 10000, visit_fee: 0, refund_amount: 0 },
      category: 'Service', customer: { id: 'customer', name: 'Customer', phone: null },
      provider: { id: 'provider', name: 'Provider', phone: null }, address: null,
      events: [], payments: [], refunds: [], reversals: [], receivables: [],
      payouts: [{ id: 'payout-a', gross: 10000, commission: 1000, amount: 9000,
        status: 'failed', release_after: '2026-01-03T10:00:00Z', transferred_at: null }],
      transfers: [{ id: 'transfer-a', payout_id: 'payout-a', status: 'failed', last_error: null,
        attempts: 1, amount: 9000, rail: null, gateway_status: null, transferred_at: null }],
      payout_recoveries: values.map((amount, index) => ({
        id: String(index + 1), receivable_id: `receivable-${index}`, payout_transfer_id: 'transfer-a',
        payout_id: 'payout-a', amount, at: '2026-10-01T10:00:00Z',
        receivable_status: 'open', payout_status: 'failed', transfer_status: 'failed',
      })),
    };
    await render(AdminBookingScreen);
    for (let index = 0; index < values.length; index += 1) {
      const row = [...container.querySelectorAll('div')].find((node) =>
        [...node.children].some((child) => child.textContent === `Recovery ID ${index + 1}`));
      expect(row).toBeTruthy();
      const expected = index === 0 ? '₹0.01' : index === 1 ? '₹2,14,74,836.47' : 'UNVERIFIED / unavailable';
      expect(row?.textContent).toContain(`Recorded recovery amount ${expected} ·`);
      expect(row?.textContent).toContain(`Receivable receivable-${index} · Payout payout-a · Transfer transfer-a`);
    }
    expect(container.textContent).toContain('Current payout amount recorded ₹90');
    expect(container.textContent).not.toContain('Recorded recovery amount ₹0 ·');
  });

  it('MN-BOOKING-CLEAR-FILTER resets search and status and offers a same-key retry', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    ui.data = [];
    await render(BookingsScreen);
    expect(container.textContent).toContain('No matching bookings');
    await click(container.querySelector('[data-input="Search"]'));
    await click(buttonNamed('Disputes'));
    expect(ui.key).toContain(':disputed:needle');
    await click(buttonNamed('Clear filters'));
    expect(ui.key).toContain(':all:');
    expect(ui.key).not.toContain('needle');
    await click(buttonNamed('Retry search'));
    expect(ui.reload).toHaveBeenCalledTimes(1);
    ui.refreshing = true;
    await render(BookingsScreen);
    expect(container.querySelector('main')?.getAttribute('data-refreshing')).toBe('true');
    expect(container.textContent).toContain('Last updated');
    ui.hasData = false;
    ui.data = null;
    await render(BookingsScreen);
    expect(container.querySelector('[data-loading]')).toBeTruthy();
    ui.hasData = true;
    ui.data = [];
    ui.refreshing = false;
    ui.flags.oorva_brand = false;
    await render(BookingsScreen);
    expect(buttonNamed('Clear filters')).toBeUndefined();
  });

  it('MN-BOOKING-LIST-PLACEMENT preserves current money, full identity and detail navigation', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    ui.data = Array.from({ length: 200 }, (_, index) => ({
      id: `booking-${index}`, category: `Service ${index}`, status: index === 0 ? 'disputed' : 'completed',
      customer: 'Customer', provider: 'Provider', city: 'Pune', scheduled_at: null,
      created_at: '2026-03-04T05:06:07Z', total_amount: 20000, paid_paise: 15000,
      cash_captured_paise: 10000, coins_applied_paise: 5000, demo_captured_paise: 0,
      refund_pending_paise: 1000, refund_processing_paise: 2000, refund_completed_paise: 3000,
      refund_failed_paise: 4000, net_held_paise: 6000,
    }));
    await render(BookingsScreen);
    const text = container.textContent ?? '';
    expect(text).toContain('Active filter: active');
    expect(text.indexOf('Search:')).toBeLessThan(text.indexOf('ActiveDisputesAll'));
    expect(text.indexOf('ActiveDisputesAll')).toBeLessThan(text.indexOf('Active filter: active'));
    expect(text).toContain('Booking booking-0');
    expect(text).toContain('Customer → Provider');
    expect(text).toContain('Pune');
    expect(text).toContain('View booking details');
    expect(text).toContain('disputed');
    expect(text).toContain('Cash captured ₹100');
    expect(text).toContain('Coins applied ₹50');
    expect(text).toContain('Booking total ₹200');
    expect(text).toContain('Legacy paid total ₹150');
    expect(text).toContain('Demo captured ₹0');
    expect(text).toContain('Refund pending ₹10');
    expect(text).toContain('Processing ₹20');
    expect(text).toContain('Completed ₹30');
    expect(text).toContain('Failed attempts ₹40');
    expect(text).toContain('Net held ₹60');
    expect(text).toContain('latest 200 bookings');
    const first = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Service 0'));
    await click(first);
    expect(ui.route).toHaveBeenCalledWith({ pathname: '/admin/booking/[id]', params: { id: 'booking-0' } });
    for (const flags of [
      { oorva_brand: false, oorva_admin_money_ux: true },
      { oorva_brand: true, oorva_admin_money_ux: false },
    ]) {
      ui.flags = flags;
      await render(BookingsScreen);
      expect(container.textContent).toContain('Cash captured ₹100');
      expect(container.textContent).toContain('Coins applied ₹50');
      expect(container.textContent).toContain('Failed attempts ₹40');
      expect(container.textContent).toContain('Net held ₹60');
      expect(container.textContent).not.toContain('Active filter: active');
      expect(container.textContent).not.toContain('View booking details');
    }
  });

  it('MN-PAYOUT-ROW-ERROR keeps validation and server errors on the affected eligible card', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    const payout = (id: string, transferStatus: string) => ({
      id, status: 'failed', provider_name: id, booking_id: `booking-${id}`, sports_booking_id: null,
      amount: 9000, gross: 10000, commission: 1000,
      transfers: [{ id: `transfer-${id}`, status: transferStatus, amount: 9000, attempts: 1,
        booking_id: `booking-${id}`, sports_booking_id: null, pack_purchase_id: null,
        rail: null, gateway_status: null, processing_started_at: null,
        last_error: id === 'first' ? 'gateway failure' : null }],
    });
    ui.data = [payout('first', 'failed'), payout('second', 'failed'), payout('processing', 'processing')];
    ui.retry.mockRejectedValue(new Error('server capacity changed'));
    await render(PayoutsScreen);
    const card = (id: string) => [...container.querySelectorAll('article')].find((node) =>
      node.textContent?.includes(`Payout ${id} ·`));
    expect(card('first')).toBeTruthy();
    expect(card('second')).toBeTruthy();
    expect(card('processing')).toBeTruthy();
    expect(card('first')?.textContent).toContain('Problem: Failed payout · Failed transfer · Recorded transfer error');
    expect(card('first')?.textContent).toContain('gateway failure');
    expect(card('second')?.textContent).toContain('Problem: Failed payout · Failed transfer');
    await click(buttonNamed('Retry payout', card('first')));
    expect(card('first')?.textContent).toContain('A note is required');
    expect(card('second')?.textContent).not.toContain('A note is required');
    expect(ui.retry).not.toHaveBeenCalled();
    await click(card('first')?.querySelector('[data-input="Retry note (required)"]'));
    await click(buttonNamed('Retry payout', card('first')));
    expect(ui.retry).toHaveBeenCalledWith('first', 'retry reason');
    expect(card('first')?.textContent).toContain('server capacity changed');
    expect(card('second')?.textContent).not.toContain('server capacity changed');
    expect(buttonNamed('Retry payout', card('processing'))).toBeUndefined();
    ui.userId = 'user-b';
    await render(PayoutsScreen);
    expect(container.textContent).not.toContain('server capacity changed');
  });

  it('MN-ADMIN-BANK-UNCERTAINTY keeps transfer diagnostics without implying bank confirmation', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    ui.data = [{
      id: 'payout-full-id', status: 'failed', provider_name: 'Provider', booking_id: 'booking-full-id',
      sports_booking_id: null, amount: 9000, gross: 10000, commission: 1000,
      transfers: [
        { id: 'transfer-recorded-full-id', status: 'transferred', amount: 5000, attempts: 1,
          booking_id: 'booking-full-id', sports_booking_id: null, pack_purchase_id: null,
          rail: 'route', gateway_status: 'processed', processing_started_at: null, last_error: null },
        { id: 'transfer-processing-full-id', status: 'processing', amount: 4000, attempts: 1,
          booking_id: 'booking-full-id', sports_booking_id: null, pack_purchase_id: null,
          rail: 'route', gateway_status: 'pending', processing_started_at: null, last_error: null },
      ],
    }];
    for (const flags of [
      { oorva_brand: true, oorva_admin_money_ux: true },
      { oorva_brand: false, oorva_admin_money_ux: true },
    ]) {
      ui.flags = flags;
      await render(PayoutsScreen);
      const text = container.textContent ?? '';
      expect(text).toContain('Transfer recorded / offset');
      expect(text).toContain('transfer-recorded-full-id');
      expect(text).toContain('transfer-processing-full-id');
      expect(text).toContain('Payout payout-full-id');
      expect(text).toContain('Service booking booking-full-id');
      expect(text).toContain('Current payout amount recorded ₹90');
      expect(text).toContain('Transfer amount recorded ₹50');
      expect(text).toContain('Rail route');
      expect(text).toContain('Gateway processed');
      expect(text).toContain('Bank confirmation is not available here.');
      expect(text).not.toMatch(/paid to bank/i);
      expect(buttonNamed('Retry payout')).toBeUndefined();
    }
    expect(ui.retry).not.toHaveBeenCalled();
  });

  it('MN-PAYOUT-QUEUE-PLACEMENT exposes stale processing without retry or optimistic settlement', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    const payout = {
      id: 'queue-1', status: 'failed', provider_name: 'Provider', booking_id: 'booking-1', sports_booking_id: null,
      amount: 9000, gross: 10000, commission: 1000,
      transfers: [{ id: 'transfer-1', status: 'processing', amount: 9000, attempts: 1,
        booking_id: 'booking-1', sports_booking_id: null, pack_purchase_id: null,
        rail: 'route', gateway_status: 'pending', processing_started_at: '2000-01-01T00:00:00Z', last_error: null }],
    };
    ui.data = [payout];
    await render(PayoutsScreen);
    let text = container.textContent ?? '';
    expect(text).toContain('Payout queue-1');
    expect(text).toContain('Problem: Failed payout · Stale processing transfer');
    expect(text.indexOf('Problem: Failed payout')).toBeLessThan(text.indexOf('Payout queue-1'));
    expect(text).toContain('Transfer transfer-1');
    expect(text).toContain('Stale processing (30+ minutes)');
    expect(text).toContain('Age at last screen update:');
    expect(text).toContain('Gateway pending');
    expect(text.indexOf('Payout queue-1')).toBeLessThan(text.indexOf('Audit log'));
    expect(buttonNamed('Retry payout')).toBeUndefined();
    await click(buttonNamed('Audit log'));
    expect(ui.route).toHaveBeenCalledWith('/admin/audit');
    ui.data = [{ ...payout, transfers: [{ ...payout.transfers[0]!, status: 'failed' }] }];
    ui.retry.mockResolvedValue(undefined);
    let finishReadback: (() => void) | undefined;
    ui.reload.mockImplementationOnce(() => new Promise<void>((resolve) => { finishReadback = resolve; }));
    await render(PayoutsScreen);
    await click(container.querySelector('[data-input="Retry note (required)"]'));
    await click(buttonNamed('Retry payout'));
    expect(ui.retry).toHaveBeenCalledWith('queue-1', 'retry reason');
    expect(ui.toast).toHaveBeenCalledWith({ message: 'Payout retry queued', tone: 'success' });
    expect(ui.reload).toHaveBeenCalled();
    expect((buttonNamed('Retry payout') as HTMLButtonElement).disabled).toBe(true);
    text = container.textContent ?? '';
    expect(text).toContain('failed');
    expect(text).toContain('Prior processing started');
    expect(text).not.toContain('paid to bank');
    expect(finishReadback).toBeDefined();
    await act(async () => { finishReadback!(); await Promise.resolve(); });
    ui.hasData = false;
    ui.data = null;
    ui.error = 'payout read failed';
    await render(PayoutsScreen);
    expect(container.textContent).toContain('payout read failed');
    expect(container.textContent).not.toContain('No payout problems');
    ui.error = null;
    await render(PayoutsScreen);
    expect(container.querySelector('[data-loading]')).toBeTruthy();
    ui.hasData = true;
    ui.data = [];
    await render(PayoutsScreen);
    expect(container.textContent).toContain('Last updated');
    expect(container.textContent).toContain('No payout problems');
  });

  it('CX10B-AUDIT-PAGE bounds the audit read, announces the cap and keeps the legacy 100 read when off', async () => {
    const entries = (count: number) => Array.from({ length: count }, (_value, index) => ({
      id: `audit-${index}`, action: 'admin_note', admin_name: 'Support', admin_id: 'admin-1',
      target_id: null, created_at: '2026-03-04T05:06:07Z', details: {},
    }));
    ui.flags = { oorva_brand: true, oorva_cx_admin: true };
    ui.data = entries(26);
    await render(AuditScreen);
    await ui.read!();
    expect(ui.listAudit).toHaveBeenLastCalledWith(null, 26);
    expect(occurrences('admin note')).toBe(25);
    expect(container.textContent).toContain('Showing latest 25 entries');
    expect(container.textContent).not.toContain('end of the log');
    await click(buttonNamed('Load more'));
    expect(ui.reload).toHaveBeenCalledTimes(1);
    ui.data = entries(5);
    await render(AuditScreen);
    expect(container.textContent).toContain('Showing latest 5 entries · end of the log');
    expect(buttonNamed('Load more')).toBeUndefined();
    for (const flags of [{ oorva_brand: true, oorva_cx_admin: false }, { oorva_brand: false, oorva_cx_admin: true }]) {
      ui.flags = flags;
      ui.data = entries(26);
      ui.listAudit.mockClear();
      await render(AuditScreen);
      await ui.read!();
      expect(ui.listAudit).toHaveBeenCalledWith(null, 100);
      expect(occurrences('admin note')).toBe(26);
      expect(container.textContent).not.toContain('Showing latest');
      expect(buttonNamed('Load more')).toBeUndefined();
    }
  });

  it('CX10B-PAYOUTS-PAGE requests a bounded page with Load more and calls without a page when off', async () => {
    const payout = (id: string) => ({
      id, status: 'failed', provider_name: id, booking_id: `booking-${id}`, sports_booking_id: null,
      amount: 9000, gross: 10000, commission: 1000, transfers: [],
    });
    const payouts = (count: number) => Array.from({ length: count }, (_value, index) => payout(`p${index}`));
    ui.flags = { oorva_brand: true, oorva_cx_admin: true };
    ui.data = payouts(26);
    await render(PayoutsScreen);
    await ui.read!();
    expect(ui.listProblemPayouts).toHaveBeenLastCalledWith({ limit: 26, offset: 0 });
    expect(occurrences('Payout p\\d+ ·')).toBe(25);
    expect(buttonNamed('Load more')).toBeTruthy();
    for (const flags of [{ oorva_brand: true, oorva_cx_admin: false }, { oorva_brand: false, oorva_cx_admin: true }]) {
      ui.flags = flags;
      ui.data = payouts(26);
      ui.listProblemPayouts.mockClear();
      await render(PayoutsScreen);
      await ui.read!();
      expect(ui.listProblemPayouts.mock.calls).toEqual([[]]);
      expect(occurrences('Payout p\\d+ ·')).toBe(26);
      expect(buttonNamed('Load more')).toBeUndefined();
    }
  });

  it('CX10B-REFUNDS-PAGE pages refunds and transfers separately and calls without a page when off', async () => {
    const refunds = (count: number) => Array.from({ length: count }, (_value, index) => ({
      refund_id: `r${index}`, payment_id: `pay-r${index}`, booking_id: 'booking-1', sports_booking_id: null,
      pack_purchase_id: null, amount: 1250, status: 'failed', attempts: 1, last_error: null,
      created_at: '2026-01-01T00:00:00Z', processing_started_at: null,
    }));
    const transfers = (count: number) => Array.from({ length: count }, (_value, index) => ({
      transfer_id: `t${index}`, payout_id: `payout-${index}`, booking_id: 'booking-1', sports_booking_id: null,
      pack_purchase_id: null, amount: 500, status: 'failed', attempts: 1, last_error: null,
      created_at: '2026-01-01T00:00:00Z', processing_started_at: null, rail: 'route', gateway_status: 'failed',
    }));
    ui.flags = { oorva_brand: true, oorva_cx_admin: true };
    ui.data = { money: { refunds: refunds(26), transfers: transfers(3) }, rules: { max_days_after_close: 30 } };
    await render(RefundScreen);
    await ui.read!();
    expect(ui.listStuckMoney).toHaveBeenLastCalledWith({ limit: 26, offset: 0 });
    expect(container.textContent).toContain('Refund r24 ·');
    expect(container.textContent).not.toContain('Refund r25 ·');
    expect(buttonNamed('Load more refunds')).toBeTruthy();
    expect(buttonNamed('Load more transfers')).toBeUndefined();
    for (const flags of [{ oorva_brand: true, oorva_cx_admin: false }, { oorva_brand: false, oorva_cx_admin: true }]) {
      ui.flags = flags;
      ui.data = { money: { refunds: refunds(26), transfers: transfers(3) }, rules: { max_days_after_close: 30 } };
      ui.listStuckMoney.mockClear();
      await render(RefundScreen);
      await ui.read!();
      expect(ui.listStuckMoney.mock.calls).toEqual([[]]);
      expect(container.textContent).toContain('Refund r25 ·');
      expect(buttonNamed('Load more refunds')).toBeUndefined();
    }
  });

  it('MN-REFUND-QUEUE-PLACEMENT keeps problems first, processing refresh-only and supported parents', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    const refund = (id: string, status: 'failed' | 'processing', parent: 'service' | 'sports' | 'pack') => ({
      refund_id: id, payment_id: `payment-${id}`, booking_id: parent === 'service' ? 'booking-1' : null,
      sports_booking_id: parent === 'sports' ? 'sports-1' : null,
      pack_purchase_id: parent === 'pack' ? 'pack-1' : null,
      amount: 1250, status, attempts: 1, last_error: null, created_at: '2026-01-01T00:00:00Z',
      processing_started_at: status === 'processing' ? '2026-01-02T00:00:00Z' : null,
    });
    ui.data = {
      money: {
        refunds: [refund('failed-service', 'failed', 'service'),
          refund('processing-sports', 'processing', 'sports'), refund('failed-pack', 'failed', 'pack')],
        transfers: [{ transfer_id: 'transfer-1', payout_id: 'payout-1', booking_id: 'booking-1',
          sports_booking_id: null, pack_purchase_id: null, amount: 1000, status: 'processing',
          attempts: 1, last_error: null, created_at: '2026-01-01T00:00:00Z',
          processing_started_at: '2000-01-01T00:00:00Z', rail: 'route', gateway_status: 'pending' },
        { transfer_id: 'failed-transfer', payout_id: 'payout-2', booking_id: null,
          sports_booking_id: null, pack_purchase_id: 'pack-2', amount: 500, status: 'failed',
          attempts: 1, last_error: 'gateway refused', created_at: '2026-01-01T00:00:00Z',
          processing_started_at: '2026-01-02T00:00:00Z', rail: 'route', gateway_status: 'failed' }],
      },
      rules: { max_days_after_close: 30 },
    };
    ui.rpc.mockResolvedValue({ data: null, error: { message: 'capacity changed' } });
    await render(RefundScreen);
    let text = container.textContent ?? '';
    expect(text.indexOf('Refunds needing attention')).toBeLessThan(text.indexOf('Closed-booking dispute window'));
    expect(text).toContain('Payment payment-processing-sports');
    expect(text).toContain('Pack purchase pack-1');
    expect(text).toContain('no service-booking route');
    expect(text).toContain('Stale processing (30+ minutes)');
    expect(text).toContain('Age at last screen update:');
    expect(text).toContain('Transfer failed-transfer');
    const transferSection = [...container.querySelectorAll('article')].find((node) =>
      node.textContent?.includes('Transfers needing attention'));
    expect(transferSection?.textContent).toContain('₹10 · processing');
    expect(transferSection?.textContent).toContain('₹5 · failed');
    expect(transferSection?.textContent).toContain('Stale processing (30+ minutes)');
    expect(transferSection?.textContent).toContain('Prior processing started');
    expect(text).toContain('Prior processing started');
    expect(text).toContain('gateway refused');
    const processingCard = [...container.querySelectorAll('article')].reverse().find((node) =>
      node.textContent?.includes('Refund processing-sports · Payment'));
    expect(processingCard).toBeTruthy();
    expect(buttonNamed('Retry refund', processingCard)).toBeUndefined();
    await click(buttonNamed('Refresh refund status', processingCard));
    expect(ui.reload).toHaveBeenCalledTimes(1);
    const failedCard = [...container.querySelectorAll('article')].reverse().find((node) =>
      node.textContent?.includes('Refund failed-service · Payment'));
    expect(failedCard).toBeTruthy();
    await click(buttonNamed('Open details', failedCard));
    expect(ui.route).toHaveBeenCalledWith({ pathname: '/admin/booking/[id]', params: { id: 'booking-1' } });
    await click(buttonNamed('Open details', processingCard));
    expect(ui.route).toHaveBeenCalledWith('/admin/sports');
    const packCard = [...container.querySelectorAll('article')].reverse().find((node) =>
      node.textContent?.includes('Refund failed-pack · Payment'));
    expect(packCard).toBeTruthy();
    expect(buttonNamed('Open details', packCard)).toBeUndefined();
    ui.inputs['Maximum days after close'] = 'invalid';
    await click(container.querySelector('[data-input="Maximum days after close"]'));
    await click(buttonNamed('Save dispute window'));
    expect(container.textContent).toContain('Enter a whole number of days.');
    await click(buttonNamed('Retry refund', failedCard));
    expect(ui.rpc).toHaveBeenCalledWith('admin_retry_refund', { p_refund_id: 'failed-service' });
    expect(failedCard?.textContent).toContain('capacity changed');
    expect(container.textContent).toContain('Enter a whole number of days.');
    await click(buttonNamed('Open payout problems'));
    expect(ui.route).toHaveBeenCalledWith('/admin/payouts');
    ui.flags.oorva_brand = false;
    await render(RefundScreen);
    text = container.textContent ?? '';
    expect(text.indexOf('Closed-booking dispute window')).toBeLessThan(text.indexOf('Refunds needing attention'));
    expect(text).toContain('Refresh refund status');
  });

  it('MN12-REFUND-FULL-PARENT-REFERENCES keeps each supported parent and route scoped in ON and OFF', async () => {
    ui.activeRole = 'admin';
    ui.renderActualCard = true;
    const parents = [
      { kind: 'service', label: 'Service booking', parentId: '11111111-1111-4111-8111-111111111111',
        refundId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', paymentId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' },
      { kind: 'sports', label: 'Sports booking', parentId: '22222222-2222-4222-8222-222222222222',
        refundId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', paymentId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' },
      { kind: 'pack', label: 'Pack purchase', parentId: '33333333-3333-4333-8333-333333333333',
        refundId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', paymentId: 'ffffffff-ffff-4fff-8fff-ffffffffffff' },
    ] as const;
    ui.data = {
      money: {
        refunds: parents.map((parent) => ({
          refund_id: parent.refundId, payment_id: parent.paymentId,
          booking_id: parent.kind === 'service' ? parent.parentId : null,
          sports_booking_id: parent.kind === 'sports' ? parent.parentId : null,
          pack_purchase_id: parent.kind === 'pack' ? parent.parentId : null,
          amount: 1250, status: parent.kind === 'sports' ? 'processing' : 'failed',
          attempts: 1, last_error: null, created_at: '2026-01-01T00:00:00Z',
          processing_started_at: parent.kind === 'sports' ? '2026-01-02T00:00:00Z' : null,
        })),
        transfers: [],
      },
      rules: { max_days_after_close: 30 },
    };
    for (const flags of [
      { oorva_brand: true, oorva_admin_money_ux: true },
      { oorva_brand: false, oorva_admin_money_ux: true },
      { oorva_brand: true, oorva_admin_money_ux: false },
    ]) {
      ui.flags = flags;
      const on = flags.oorva_brand && flags.oorva_admin_money_ux;
      await render(RefundScreen);
      for (const parent of parents) {
        const row = [...container.querySelectorAll('article')].reverse().find((node) =>
          node.textContent?.includes(`Refund ${parent.refundId} · Payment ${parent.paymentId}`));
        expect(row).toBeTruthy();
        if (!row) throw new Error(`Missing refund row for ${JSON.stringify(parent)}`);
        expect(row.textContent).toContain(`${parent.label} ${parent.parentId}`);
        if (on) {
          const transaction = [...row.querySelectorAll('article')].find((node) => buttonNamed('Show references', node));
          expect(transaction).toBeTruthy();
          if (!transaction) throw new Error(`Missing transaction card for ${JSON.stringify(parent)}`);
          await click(buttonNamed('Show references', transaction));
          expect(transaction.textContent).toContain(parent.refundId);
          expect(transaction.textContent).toContain(parent.paymentId);
          expect(transaction.textContent).toContain(parent.parentId);
        }
        ui.route.mockClear();
        if (parent.kind === 'service') {
          await click(buttonNamed(on ? 'Open details' : 'Open booking', row));
          expect(ui.route.mock.calls).toEqual([[{
            pathname: '/admin/booking/[id]', params: { id: parent.parentId },
          }]]);
        } else if (parent.kind === 'sports') {
          await click(buttonNamed(on ? 'Open details' : 'Open sports administration', row));
          expect(ui.route.mock.calls).toEqual([['/admin/sports']]);
        } else {
          expect(buttonNamed('Open details', row)).toBeUndefined();
          expect(buttonNamed('Open booking', row)).toBeUndefined();
          expect(buttonNamed('Open sports administration', row)).toBeUndefined();
          expect(ui.route).not.toHaveBeenCalled();
        }
      }
    }
    expect(ui.rpc).not.toHaveBeenCalled();
  });

  it('MN12-REFUND-ACTOR-SCOPE ignores a late retry failure after the actor changes', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    ui.data = {
      money: { refunds: [{
        refund_id: 'refund-1', payment_id: 'payment-1', booking_id: 'booking-1',
        sports_booking_id: null, pack_purchase_id: null, amount: 1250, status: 'failed',
        attempts: 1, last_error: null, created_at: '2026-01-01T00:00:00Z', processing_started_at: null,
      }], transfers: [] },
      rules: { max_days_after_close: 30 },
    };
    let rejectRetry: ((error: Error) => void) | undefined;
    ui.rpc.mockImplementation(() => new Promise((_, reject) => { rejectRetry = reject; }));
    await render(RefundScreen);
    await click(buttonNamed('Retry refund'));
    expect(ui.rpc).toHaveBeenCalledWith('admin_retry_refund', { p_refund_id: 'refund-1' });
    ui.userId = 'user-b';
    await render(RefundScreen);
    expect((buttonNamed('Retry refund') as HTMLButtonElement).disabled).toBe(false);
    expect(rejectRetry).toBeDefined();
    await act(async () => { rejectRetry!(new Error('old actor retry error')); await Promise.resolve(); });
    expect(container.textContent).not.toContain('old actor retry error');
    expect(ui.reload).not.toHaveBeenCalled();
  });

  describe('CX10A retry confirmations', () => {
    const failedPayout = {
      id: 'p-1', status: 'failed', provider_name: 'Ravi Plumbing', booking_id: 'booking-1', sports_booking_id: null,
      amount: 9000, gross: 10000, commission: 1000,
      transfers: [{ id: 'transfer-1', status: 'failed', amount: 9000, attempts: 1,
        booking_id: 'booking-1', sports_booking_id: null, pack_purchase_id: null,
        rail: null, gateway_status: null, processing_started_at: null, last_error: null }],
    };
    const failedRefundData = () => ({
      money: { refunds: [{
        refund_id: 'refund-1', payment_id: 'payment-1', booking_id: 'booking-1',
        sports_booking_id: null, pack_purchase_id: null, amount: 1250, status: 'failed',
        attempts: 2, last_error: null, created_at: '2026-01-01T00:00:00Z', processing_started_at: null,
      }], transfers: [] },
      rules: { max_days_after_close: 30 },
    });
    const gates: Array<[string, Record<string, boolean>, boolean]> = [
      ['brand and cx_admin ON', { oorva_brand: true, oorva_cx_admin: true }, true],
      ['cx_admin OFF', { oorva_brand: true, oorva_cx_admin: false }, false],
      ['brand OFF', { oorva_brand: false, oorva_cx_admin: true }, false],
    ];

    it.each(gates)('payout retry with %s', async (_name, flags, confirms) => {
      ui.flags = flags;
      ui.data = [failedPayout];
      let finish: (() => void) | undefined;
      ui.retry.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
      await render(PayoutsScreen);

      await click(buttonNamed('Retry payout'));
      expect(ui.confirm).not.toHaveBeenCalled();
      expect(ui.retry).not.toHaveBeenCalled();
      expect(container.textContent).toContain('A note is required');

      await click(container.querySelector('[data-input="Retry note (required)"]'));
      if (confirms) {
        ui.confirm.mockResolvedValueOnce(false);
        await click(buttonNamed('Retry payout'));
        expect(ui.retry).not.toHaveBeenCalled();
        expect(ui.confirm).toHaveBeenCalledTimes(1);
        ui.confirm.mockClear();
      }
      await click(buttonNamed('Retry payout'));
      if (confirms) {
        expect(ui.confirm).toHaveBeenCalledTimes(1);
        const dialog = ui.confirm.mock.calls[0][0] as { message: string; destructive: boolean };
        expect(dialog.message).toContain('₹90 to Ravi');
        expect(dialog.message).toContain('Ravi Plumbing');
        expect(dialog.message).toContain('moves real money');
        expect(dialog.destructive).toBe(true);
      } else {
        expect(ui.confirm).not.toHaveBeenCalled();
      }
      expect(ui.retry).toHaveBeenCalledTimes(1);
      expect(ui.retry).toHaveBeenCalledWith('p-1', 'retry reason');
      expect((buttonNamed('Retry payout') as HTMLButtonElement).disabled).toBe(true);
      await act(async () => { finish?.(); await Promise.resolve(); });
    });

    it.each(gates)('refund retry with %s', async (_name, flags, confirms) => {
      ui.flags = flags;
      ui.data = failedRefundData();
      await render(RefundScreen);

      if (confirms) {
        ui.confirm.mockResolvedValueOnce(false);
        await click(buttonNamed('Retry refund'));
        expect(ui.confirm).toHaveBeenCalledTimes(1);
        expect(ui.rpc).not.toHaveBeenCalledWith('admin_retry_refund', expect.anything());
        ui.confirm.mockClear();
      }
      await click(buttonNamed('Retry refund'));
      if (confirms) {
        expect(ui.confirm).toHaveBeenCalledTimes(1);
        const dialog = ui.confirm.mock.calls[0][0] as { message: string; destructive: boolean };
        expect(dialog.message).toContain('₹12.50');
        expect(dialog.message).toContain('payment-1');
        expect(dialog.message).toContain('2 failed attempts');
        expect(dialog.message).toContain('returns real money');
        expect(dialog.destructive).toBe(true);
      } else {
        expect(ui.confirm).not.toHaveBeenCalled();
      }
      const retries = ui.rpc.mock.calls.filter(([name]) => name === 'admin_retry_refund');
      expect(retries).toEqual([['admin_retry_refund', { p_refund_id: 'refund-1' }]]);
    });
  });

  it('MN12-DISPUTE-SETTINGS-ACTOR-SCOPE ignores late save feedback after the actor changes', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    ui.data = { money: { refunds: [], transfers: [] }, rules: { max_days_after_close: 30 } };
    let finishSave: ((value: unknown) => void) | undefined;
    ui.rpc.mockImplementation(() => new Promise((resolve) => { finishSave = resolve; }));
    await render(RefundScreen);
    ui.inputs['Maximum days after close'] = '40';
    await click(container.querySelector('[data-input="Maximum days after close"]'));
    await click(buttonNamed('Save dispute window'));
    expect(ui.rpc).toHaveBeenCalledWith('admin_set_dispute_rules', { p_max_days_after_close: 40 });
    ui.userId = 'user-b';
    await render(RefundScreen);
    expect((buttonNamed('Save dispute window') as HTMLButtonElement).disabled).toBe(false);
    expect(finishSave).toBeDefined();
    await act(async () => { finishSave!({ data: { max_days_after_close: 40 }, error: null }); await Promise.resolve(); });
    expect(ui.reload).not.toHaveBeenCalled();
    expect(container.querySelector('[data-input="Maximum days after close"]')?.textContent).not.toContain(':40');
  });

  it('MN12-DISPUTE-SETTINGS-VALIDATION retains draft on failure and reads back after save', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    ui.data = { money: { refunds: [], transfers: [] }, rules: { max_days_after_close: 30 } };
    await render(RefundScreen);
    ui.inputs['Maximum days after close'] = 'zero';
    await click(container.querySelector('[data-input="Maximum days after close"]'));
    await click(buttonNamed('Save dispute window'));
    expect(container.textContent).toContain('Enter a whole number of days.');
    expect(ui.rpc).not.toHaveBeenCalled();
    ui.inputs['Maximum days after close'] = '3651';
    await click(container.querySelector('[data-input="Maximum days after close"]'));
    await click(buttonNamed('Save dispute window'));
    expect(container.textContent).toContain('Dispute window must be between 1 and 3650 days.');
    expect(ui.rpc).not.toHaveBeenCalled();
    ui.inputs['Maximum days after close'] = '45';
    await click(container.querySelector('[data-input="Maximum days after close"]'));
    ui.rpc.mockResolvedValueOnce({ data: null, error: { message: 'write rejected' } });
    await click(buttonNamed('Save dispute window'));
    expect(container.textContent).toContain('write rejected');
    expect(container.querySelector('[data-input="Maximum days after close"]')?.textContent).toContain(':45');
    expect(container.textContent).toContain('Unsaved dispute-window edits');
    expect(ui.reload).not.toHaveBeenCalled();
    ui.rpc.mockResolvedValueOnce({ data: { max_days_after_close: 45 }, error: null });
    await click(buttonNamed('Save dispute window'));
    expect(ui.rpc).toHaveBeenLastCalledWith('admin_set_dispute_rules', { p_max_days_after_close: 45 });
    expect(ui.toast).toHaveBeenCalledWith({ message: 'Dispute window saved', tone: 'success' });
    expect(ui.reload).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain('Unsaved dispute-window edits');
  });

  it('MN-STATEMENT-PLACEMENT preserves totals, reversal history and capability under ON/OFF layouts', async () => {
    const statementData = (rows: unknown[]) => ({ rows, payoutStatuses: [] });
    ui.flags = { oorva_brand: true, oorva_provider_ux: true, provider_earnings_statement: true };
    const row = {
      payout_id: 'payout-1', booking_id: 'booking-1', sports_booking_id: null, booking_ref: 'QS-1',
      date: '2026-03-04', gross: 20000, commission: 3000, gst_on_commission: 450,
      reversed_amount: 2000, net: 12550, status: 'partially_reversed',
      release_after: '2026-03-04T05:06:07Z', transferred_at: '2026-03-05T05:06:07Z',
      razorpay_transfer_id: 'transfer-full-id', utr: 'utr-full-id',
    };
    ui.data = statementData([row, { ...row, payout_id: 'payout-2', net: 3000, gross: 4000, commission: 800,
      gst_on_commission: 200, reversed_amount: 0, status: 'pending', transferred_at: null },
    { ...row, payout_id: 'payout-demo', net: 2000, status: 'demo' }]);
    await render(StatementScreen);
    let text = container.textContent ?? '';
    expect(text).toContain('UTC');
    expect(text).toContain('Last updated');
    expect(text).toContain('Current payout amount recorded');
    expect(text).toContain('₹155.50');
    expect(text).toContain('Recorded transfer reversals');
    expect(text).toContain('not deducted again');
    expect(text).toContain('Demo-only rows (excluded)');
    expect(text).toContain('read-only');
    expect(text.indexOf('Current payout amount recorded')).toBeLessThan(text.indexOf('Provider bill'));
    expect(text).toContain('transfer-full-id');
    expect(text).toContain('utr-full-id');
    expect(text).toContain('Prior transfer recorded at');
    expect(text).toContain('Pending transfer₹30');
    await click(container.querySelector('[data-screen-refresh]'));
    expect(ui.reload).toHaveBeenCalled();
    const originalStatementRows = ui.data;
    ui.data = statementData([...(originalStatementRows as { rows: unknown[] }).rows,
      { ...row, payout_id: 'held', status: 'frozen', net: 4000 },
      { ...row, payout_id: 'failed', status: 'failed', net: 5000 },
      { ...row, payout_id: 'recorded', status: 'transferred', net: 700 }]);
    await render(StatementScreen);
    expect(container.textContent).toContain('On hold · dispute₹40');
    expect(container.textContent).toContain('Payment problem₹50');
    expect(container.textContent).toContain('Transfer recorded');
    expect(container.textContent).toContain('bank confirmation is not available here.');
    expect(container.textContent).not.toMatch(/paid to bank/i);
    ui.data = originalStatementRows;
    await render(StatementScreen);
    await click(buttonNamed('Open details'));
    expect(ui.route).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'booking-1' } });
    const originalRows = ui.data;
    ui.data = statementData([{ ...row, booking_id: null, sports_booking_id: 'sports-full-id' }]);
    await render(StatementScreen);
    await click(buttonNamed('Open details'));
    expect(ui.route).toHaveBeenCalledWith({ pathname: '/sports-booking/[id]', params: { id: 'sports-full-id' } });
    ui.data = statementData([{ ...row, booking_id: null, sports_booking_id: null }]);
    await render(StatementScreen);
    expect(buttonNamed('Open details')).toBeUndefined();
    ui.data = originalRows;
    await render(StatementScreen);
    const priorKey = ui.key;
    const previousMonth = [...container.querySelectorAll('button')].find((button) =>
      button.getAttribute('aria-label') === 'Previous month');
    await click(previousMonth);
    expect(ui.key).not.toBe(priorKey);
    await ui.read!();
    expect(ui.statementRead).toHaveBeenCalledTimes(1);
    const keyParts = ui.key.split(':');
    const [from, to] = [keyParts[keyParts.length - 3], keyParts[keyParts.length - 2]];
    expect(from).toMatch(/^\d{4}-\d{2}-01$/);
    expect(to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(ui.statementRead).toHaveBeenCalledWith(from, to);
    ui.flags.oorva_brand = false;
    await render(StatementScreen);
    text = container.textContent ?? '';
    expect(text.indexOf('Provider bill')).toBeLessThan(text.indexOf('Current payout amount recorded'));
    expect(text).toContain('₹155.50');
    expect(text).toContain('Prior transfer recorded at');
    expect(text).toContain('transfer-full-id');
    expect(text).toContain('utr-full-id');
    await click([...container.querySelectorAll('button')].find((button) =>
      button.getAttribute('aria-label')?.includes('QS-1')));
    expect(ui.route).toHaveBeenLastCalledWith({ pathname: '/booking/[id]', params: { id: 'booking-1' } });
    ui.hasData = false;
    ui.data = null;
    ui.error = 'statement read failed';
    await render(StatementScreen);
    expect(container.textContent).toContain('statement read failed');
    expect(container.textContent).not.toContain('No payouts this month');
    expect([...container.querySelectorAll('button')].some((button) => button.getAttribute('aria-label') === 'Previous month')).toBe(true);
    await click(buttonNamed('Retry read'));
    expect(ui.reload).toHaveBeenCalled();
    ui.error = null;
    await render(StatementScreen);
    expect(container.querySelector('[data-loading]')).toBeTruthy();
    ui.hasData = true;
    ui.data = statementData([]);
    await render(StatementScreen);
    expect(container.textContent).toContain('No payouts this month');
    ui.flags.provider_earnings_statement = false;
    await render(StatementScreen);
    expect(container.textContent).toContain('Statements unavailable');
    expect(container.textContent).not.toContain('Payout rows');
    expect(ui.enabled).toBe(false);
  });

  it('MN-PAYOUT-ROW-ERROR discards a late retry failure after the actor changes', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    ui.data = [{
      id: 'first', status: 'failed', provider_name: 'first', booking_id: 'booking-first', sports_booking_id: null,
      amount: 9000, gross: 10000, commission: 1000,
      transfers: [{ id: 'transfer-first', status: 'failed', amount: 9000, attempts: 1,
        booking_id: 'booking-first', sports_booking_id: null, pack_purchase_id: null,
        rail: null, gateway_status: null, processing_started_at: null, last_error: null }],
    }];
    let rejectRetry: ((error: Error) => void) | undefined;
    ui.retry.mockImplementation(() => new Promise((_, reject) => { rejectRetry = reject; }));
    await render(PayoutsScreen);
    await click(container.querySelector('[data-input="Retry note (required)"]'));
    await click(buttonNamed('Retry payout'));
    expect(ui.retry).toHaveBeenCalledWith('first', 'retry reason');
    ui.userId = 'user-b';
    await render(PayoutsScreen);
    expect(rejectRetry).toBeDefined();
    await act(async () => { rejectRetry!(new Error('stale actor error')); await Promise.resolve(); });
    expect(container.textContent).not.toContain('stale actor error');
    expect(ui.reload).not.toHaveBeenCalled();
  });

  it('MN-RECEIPT-DISCLOSURE-ORDER keeps current status before disclosures and preserves receipt data', async () => {
    ui.flags = { oorva_brand: true, oorva_booking_ux: true, payment_receipts: true };
    const receipt = {
      id: 'receipt-id', receipt_no: 'NR-original-123', payment_id: 'payment-1', booking_id: 'booking-1',
      issued_at: '2026-03-04T05:06:07Z', current_payment_status: 'refund_pending',
      current_refunds: [{ id: 'refund-current', payment_id: 'payment-1', amount: 2500,
        status: 'pending', created_at: '2026-03-05T05:06:07Z', processed_at: null }],
      current_payment_is_demo: true, read_at: '2026-03-05T05:06:07Z',
      snapshot: {
        receipt_no: 'NR-original-123', issued_at: '2026-03-04T05:06:07Z', status: 'Paid',
        booking_ref: 'QS-original', category: 'Service', provider_display_name: 'Provider',
        customer_name: 'Customer', customer_locality: null,
        items: [{ description: 'Original service', kind: 'labour', qty: 1, unit_price: 10000, amount: 10000 }],
        subtotal: 10000, platform_fee: 500, tax_lines: [], coins_discount: 100, total: 10400,
        prior_payments: [{ amount: 1000, purpose: 'visit_fee', method: 'Online',
          gateway_ref: 'pay-prior', paid_at: '2026-03-03T05:06:07Z' }],
        this_payment: { amount: 10000, method: 'Online', gateway_ref: 'pay_demo_original', paid_at: '2026-03-04T05:06:07Z' },
        balance_due: 0, refunds: [{ amount: 500, status: 'refunded', processed_at: '2026-03-04T06:06:07Z' }],
        dispute_link: '/booking/booking-1', tax_invoice_url: null,
      },
    };
    const before = JSON.stringify(receipt.snapshot);
    ui.data = receipt;
    await render(ReceiptScreen);
    const text = container.textContent ?? '';
    expect(text.indexOf('Current payment status')).toBeGreaterThan(-1);
    expect(text.indexOf('Current payment status')).toBeLessThan(text.indexOf('not a tax invoice'));
    expect(text).toContain('NR-original-123');
    expect(text).toContain('Original receipt: NR-original-123');
    expect(text).toContain('pay_demo_original');
    expect(text).toContain('Original service');
    expect(text).toContain('Platform fee');
    expect(text).toContain('₹5');
    expect(text).toContain('Seva Coins');
    expect(text).toContain('₹104');
    expect(text).toContain('Simulated demo payment');
    expect(text).toContain('Paid earlier');
    expect(text).toContain('Balance at issue time');
    expect(text).toContain('Refunds recorded on original receipt');
    expect(text).toContain('Refund refund-current · Payment payment-1 · pending');
    expect(text).toContain('₹25');
    expect(text).toContain('Not issued');
    expect(text).toContain('Provider: Provider');
    expect(text).toContain('Billed to: Customer');
    expect(text).toContain('QS-original · Service');
    expect(text.indexOf('QS-original · Service')).toBeLessThan(text.indexOf('Items'));
    expect(text.indexOf('Refunds recorded on original receipt')).toBeLessThan(text.indexOf('Current payment status'));
    expect(text).toContain('Issued at:');
    expect(text).toContain('Release timing follows the terms stored for this booking.');
    const receiptRow = (label: string) => [...container.querySelectorAll('div')].find((node) =>
      node.children.length === 2 && node.children[0]?.textContent === label)?.textContent;
    expect(receiptRow('Platform fee')).toBe('Platform fee₹5');
    expect(receiptRow('Original service')).toBe('Original service₹100');
    expect(receiptRow('Service subtotal')).toBe('Service subtotal₹100');
    expect(receiptRow('Seva Coins (funded by Oorva)')).toBe('Seva Coins (funded by Oorva)−₹1');
    expect(receiptRow('Total')).toBe('Total₹104');
    expect(receiptRow('Balance at issue time')).toBe('Balance at issue time₹0');
    expect(receiptRow('Original payment on receipt (Online)')).toBe('Original payment on receipt (Online)₹100');
    expect(receiptRow('Visit fee')).toBe('Visit fee−₹10');
    expect(JSON.stringify(receipt.snapshot)).toBe(before);
    expect(ui.key).toBe('receipt:user-a:provider:payment-1');
    await click(container.querySelector('[data-screen-refresh]'));
    expect(ui.reload).toHaveBeenCalledTimes(1);
    await click(buttonNamed('Open booking'));
    expect(ui.route).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: 'booking-1' } });
    ui.flags.oorva_brand = false;
    await render(ReceiptScreen);
    expect(container.textContent).toContain('Receipt no: NR-original-123');
    ui.hasData = false;
    ui.data = null;
    ui.error = 'receipt read failed';
    await render(ReceiptScreen);
    expect(container.textContent).toContain('receipt read failed');
    expect(container.textContent).not.toContain('Receipt unavailable');
    await click(buttonNamed('Retry read'));
    expect(ui.reload).toHaveBeenCalledTimes(2);
    ui.error = null;
    ui.hasData = true;
    await render(ReceiptScreen);
    expect(container.textContent).toContain('Receipt unavailable');
    expect(container.textContent).not.toContain('Receipt access is off');
    ui.flags.payment_receipts = false;
    await render(ReceiptScreen);
    expect(container.textContent).toContain('Receipt access is off');
    expect(container.textContent).not.toContain('Receipt unavailable');
    expect(container.textContent).not.toContain('Current payment status');
    expect(ui.enabled).toBe(false);
  });
});

describe('money screen text presentation', () => {
  it('MN-CARD-REFERENCE-WRAP: keeps payout references and financial breakdowns untruncated', () => {
    const rowsStart = providerEarningsSource.indexOf('{g.items.map((p, i) => {');
    const rowsEnd = providerEarningsSource.indexOf('</Card>', rowsStart);
    const rows = providerEarningsSource.slice(rowsStart, rowsEnd);

    expect(rowsStart).toBeGreaterThanOrEqual(0);
    expect(rowsEnd).toBeGreaterThan(rowsStart);
    expect(rows).toContain('bookingRef(');
    expect(rows).toContain('formatINR(p.gross)');
    expect(rows).toContain('payoutTransferTimestampLabel');
    expect(rows).not.toContain('numberOfLines={1}');
    expect(rows).toContain('critical');
  });

  describe('contextual money transaction contract', () => {
    const parent = { kind: 'service' as const, id: '01234567-89ab-cdef-0123-456789abcdef' };
    const input = {
      kind: 'payout' as const, actor: 'provider_owner' as const, parent,
      id: 'payout-full-reference-0123456789', amount: 2999, status: 'transferred' as const,
      gross: 4500, commission: 1200, gst: 301, reversal: 500,
      transferredAt: '2026-01-02T03:04:05Z', transferRef: 'transfer-complete-reference-0123456789',
      utr: 'UTR-complete-reference-0123456789',
    };

    it('matches the prescribed exact selector', () => {
      expect(new RegExp(prescribedSelector).test(__filename)).toBe(true);
    });

    it('MN-CARD-REFERENCE-WRAP preserves full money and reference fields without claiming bank arrival', () => {
      const view = presentMoneyTransaction(input)!;
      expect(view.amountText).toContain('29.99');
      expect(view.metadataRows).toEqual(expect.arrayContaining([
        { label: 'Payout', value: input.id },
        { label: 'service reference', value: parent.id },
        { label: 'Transfer', value: input.transferRef },
        { label: 'UTR', value: input.utr },
      ]));
      expect(view.qualifiers.join(' ')).toMatch(/bank confirmation is not available/i);
      expect(view.breakdownRows).toEqual(expect.arrayContaining([
        expect.objectContaining({ label: expect.stringContaining('not deducted again') }),
      ]));
      expect(cardSource).not.toContain('numberOfLines');
      expect(cardSource).toContain('critical');
      expect(cardSource).toContain('accessibilityState={{ expanded }}');
    });

    it('MN12-DEDUCTION-ZERO preserves zero values without fabricating a deduction', () => {
      const view = presentMoneyTransaction({ ...input, commission: 0, gst: 0 })!;
      expect(view.breakdownRows).toEqual(expect.arrayContaining([
        { label: 'Commission', value: '₹0' },
        { label: 'GST on commission', value: '₹0' },
      ]));
      expect(view.amountText).toBe('₹29.99');
    });

    it('MN-ADMIN-URGENCY-ORDER puts disputes and refund problems before history and settings on the new layout', () => {
      expect(adminBookingSource.indexOf('{moneyLayoutEnabled && disputePanel ? (')).toBeLessThan(adminBookingSource.indexOf('<Text variant="title3">Payments</Text>'));
      expect(adminBookingSource).toContain('{moneyLayoutEnabled ? timeline : disputePanel}');
      expect(adminRefundsSource.indexOf('<Text variant="title3">Refunds needing attention</Text>')).toBeLessThan(adminRefundsSource.indexOf('{moneyLayoutEnabled ? settings : null}'));
      expect(adminRefundsSource).toContain("refund.status === 'failed' ? (");
    });

    it('MN-CLASS-C-PARENTS keeps each leaf independent and requires the brand parent', () => {
      for (const leaf of ['oorva_provider_ux', 'oorva_admin_money_ux', 'oorva_booking_ux']) {
        expect(isFeatureOn({ oorva_brand: false, [leaf]: true }, leaf)).toBe(false);
        expect(isFeatureOn({ oorva_brand: true }, leaf)).toBe(false);
        expect(isFeatureOn({ oorva_brand: true, [leaf]: true }, leaf)).toBe(true);
      }
      expect(isFeatureOn({ oorva_brand: true, oorva_provider_ux: true }, 'oorva_booking_ux')).toBe(false);
      expect(receiptSource).toContain("flags.isOn('payment_receipts')");
      expect(receiptSource).toContain("flags.isOn('oorva_booking_ux')");
      expect(receiptSource).toContain('!moneyLayoutEnabled ? <CurrentReceiptStatus');
    });

    it('MN-ROLES-SAME-PK retains identity while restricting contextual routes to each actor', () => {
      const owner = presentMoneyTransaction(input)!;
      const admin = presentMoneyTransaction({ ...input, actor: 'admin' })!;
      const staff = presentMoneyTransaction({ ...input, actor: 'staff' })!;
      expect(owner.metadataRows).toEqual(admin.metadataRows);
      expect(staff.metadataRows).toContainEqual({ label: 'Payout', value: input.id });
      expect(staff.metadataRows).not.toContainEqual({ label: 'UTR', value: input.utr });
      expect(staff.metadataRows).not.toContainEqual({ label: 'Transfer', value: input.transferRef });
      expect(owner.openTarget).toEqual({ kind: 'service', id: parent.id });
      expect(admin.openTarget).toEqual({ kind: 'admin-service', id: parent.id });
      expect(staff.openTarget).toBeNull();
      expect(staff.actions).toEqual([]);
      expect(presentMoneyTransaction({ ...input, parent: { kind: 'pack', id: 'pack-full-id' } })!.openTarget).toBeNull();
    });

    it('separates refund and transfer states without offering a processing retry', () => {
      const refund = presentMoneyTransaction({
        kind: 'refund', actor: 'admin', parent, id: 'refund-id', paymentId: 'payment-id',
        amount: 1250, status: 'processing', at: '2026-01-01',
      })!;
      const transfer = presentMoneyTransaction({
        kind: 'transfer', actor: 'admin', parent, id: 'transfer-id', amount: 1250,
        status: 'transferred', rail: 'gateway', gatewayStatus: 'queued',
      })!;
      expect(refund.statusLabel).toBe('processing');
      expect(refund.actions.map((action) => action.kind)).toEqual(['open']);
      expect(transfer.statusLabel).toBe('Transfer recorded / offset');
      expect(transfer.metadataRows).toContainEqual({ label: 'Gateway', value: 'queued' });
      expect(transfer.qualifiers.join(' ')).toMatch(/bank confirmation is not available/i);
    });

    it('MN-REFUND-STALE-STATUS keeps processing read-only and distinguishes it from a failed attempt', () => {
      const base = {
        kind: 'refund' as const, actor: 'admin' as const, parent,
        id: 'refund-id', paymentId: 'payment-id', amount: 1250, at: '2026-01-01',
      };
      const processing = presentMoneyTransaction({ ...base, status: 'processing' })!;
      const failed = presentMoneyTransaction({ ...base, status: 'failed' })!;
      expect(processing.statusLabel).toBe('processing');
      expect(processing.actions.map((action) => action.kind)).toEqual(['open']);
      expect(failed.qualifiers).toEqual(['Failed attempt, not returned cash.']);
      expect(adminRefundsSource).toContain("refund.status === 'failed' ? (");
      expect(adminRefundsSource).toContain('The scheduled worker will reconcile this processing refund.');
    });

    it('MN-AUDIT-IMMUTABLE keeps the scoped read and evidence disclosure free of mutation controls', () => {
      expect(adminAuditSource).toContain('listAudit(normalized || null, 100)');
      expect(adminAuditSource).toContain('admin-audit:${userId');
      expect(adminAuditSource).toContain("const [expanded, setExpanded] = useState(false)");
      expect(adminAuditSource).toContain('JSON.stringify(row.details)');
      expect(adminAuditSource).not.toMatch(/supabase\.(?:rpc|from)|\b(?:deleteAudit|updateAudit|insertAudit)\b/);
    });

    it('uses the existing payment label and refund status helpers without changing captured amounts', () => {
      const payment = {
        id: 'payment-full-id', booking_id: parent.id, quote_id: null, purpose: 'advance' as const,
        amount: 12500, status: 'refund_processing' as const, funding_source: 'customer' as const,
        created_at: '2026-01-01', paid_at: '2026-01-02',
        refunds: [{ amount: 2500, status: 'processing' as const }],
      };
      const view = presentMoneyTransaction({ kind: 'payment', actor: 'customer', parent, payment, schedules: [] })!;
      expect(view.title).toBe('Advance');
      expect(view.amountText).toBe('₹125');
      expect(view.statusLabel).toBe('refund processing');
      expect(view.qualifiers).toEqual(['Refund ₹25 · processing']);
      expect(presentMoneyTransaction({
        kind: 'payment', actor: 'customer', parent,
        payment: { ...payment, status: 'failed', cancel_link_pending: true }, schedules: [],
      })).toBeNull();
    });

    it('MN-ADMIN-PAYMENT-PROJECTION preserves real fields without inventing timestamps or capture', () => {
      const payment: AdminPaymentProjection = {
        id: 'payment-full-id', purpose: 'advance', amount: 12550, status: 'refund_processing',
        paid_at: '2026-03-04T05:06:07Z', gateway_id: 'pay_real_full_reference', funding_source: 'customer',
      };
      const view = presentMoneyTransaction({ kind: 'admin-payment', actor: 'admin', parent, payment })!;
      expect(view).toMatchObject({
        title: 'Payment · advance', amountText: '₹125.50', statusLabel: 'refund processing',
        qualifiers: ['Cash captured'],
      });
      expect(view.metadataRows).toEqual(expect.arrayContaining([
        { label: 'Payment', value: payment.id },
        { label: 'Paid at', value: payment.paid_at },
        { label: 'Gateway reference', value: payment.gateway_id },
      ]));
      expect(view.metadataRows.some((row) => row.label === 'Created at')).toBe(false);
      const unknown = presentMoneyTransaction({
        kind: 'admin-payment', actor: 'admin', parent,
        payment: { ...payment, status: 'new_gateway_state', paid_at: null },
      })!;
      expect(unknown.statusLabel).toBe('new gateway state');
      expect(unknown.qualifiers).toEqual(['Customer funding; capture not confirmed']);
      expect(unknown.metadataRows.some((row) => / at$/.test(row.label))).toBe(false);
      const demo = presentMoneyTransaction({
        kind: 'admin-payment', actor: 'admin', parent,
        payment: { ...payment, status: 'paid', gateway_id: 'pay_demo_123' },
      })!;
      expect(demo.qualifiers).toEqual(['Demo captured']);
      const coins = presentMoneyTransaction({
        kind: 'admin-payment', actor: 'admin', parent,
        payment: { ...payment, status: 'paid', funding_source: 'coins' },
      })!;
      expect(coins.qualifiers).toEqual(['Coins applied']);
      expect(adminBookingSource).toContain("kind: 'admin-payment'");
      expect(adminBookingSource).toContain('moneyLayoutEnabled ? (() =>');
      expect(adminBookingSource).toContain('adminPaymentFundingLabel(p)');
    });

    it('MN-STATEMENT-HIERARCHY places current totals before details only under the effective provider leaf', () => {
      const on = isFeatureOn({ oorva_brand: true, oorva_provider_ux: true }, 'oorva_provider_ux');
      const parentOff = isFeatureOn({ oorva_brand: false, oorva_provider_ux: true }, 'oorva_provider_ux');
      const off = isFeatureOn({ oorva_brand: true, oorva_provider_ux: false }, 'oorva_provider_ux');
      expect(statementTotalsOrder(on)).toEqual(['current', 'details']);
      expect(statementTotalsOrder(parentOff)).toEqual(['details', 'current']);
      expect(statementTotalsOrder(off)).toEqual(['details', 'current']);
      expect(earningsStatementSource).toContain('statementTotalsOrder(moneyLayoutEnabled).map');
      expect(earningsStatementSource).toContain("flags.isOn('provider_earnings_statement')");
      expect(earningsStatementSource).toContain('summarizeProviderStatement(rows');
    });

    it('MN-STATEMENT-PERIOD-ACCESS retains the capability gate and caller-period read key', () => {
      expect(earningsStatementSource).toContain("flags.isOn('provider_earnings_statement')");
      expect(earningsStatementSource).toContain('enabled: enabled && Boolean(userId)');
      expect(earningsStatementSource).toContain('${activeRole}:${range.from}:${range.to}');
      expect(earningsStatementSource).toContain('getProviderStatement(range.from, range.to)');
    });

    it('MN-PROVIDER-ATTENTION-SCROLL selects the affected row and measured content position', () => {
      const payouts = [
        { id: 'pending', status: 'pending' as const },
        { id: 'held', status: 'frozen' as const },
        { id: 'failed', status: 'failed' as const },
      ];
      const layout = {
        historyY: 500,
        groups: { first: 80, second: 220 },
        rows: { held: { group: 'first', y: 30 }, failed: { group: 'second', y: 70 } },
      };
      expect(payoutAttentionScrollTarget(payouts, 'frozen', layout, 10)).toEqual({ id: 'held', y: 600 });
      expect(payoutAttentionScrollTarget(payouts, 'failed', layout, 10)).toEqual({ id: 'failed', y: 780 });
      expect(payoutAttentionScrollTarget(payouts, 'failed', { ...layout, rows: {} }, 10)).toBeNull();
      expect(payoutAttentionScrollTarget([], 'frozen', layout, 10)).toBeNull();
      expect(providerEarningsSource).toContain("scrollToAttention('frozen')");
      expect(providerEarningsSource).toContain("scrollToAttention('failed')");
      expect(providerEarningsSource).toContain('moneyLayoutEnabled && payouts?.some');
    });

    it('MN-PAYOUT-RETRY-GUARDS requires a failed parent and failed transfer, never processing alone', () => {
      expect(canRetryPayout({ status: 'failed', transfers: [{ status: 'failed' }] })).toBe(true);
      expect(canRetryPayout({ status: 'failed', transfers: [{ status: 'processing' }] })).toBe(false);
      expect(canRetryPayout({ status: 'processing', transfers: [{ status: 'failed' }] })).toBe(false);
      expect(canRetryPayout({ status: 'failed', transfers: [] })).toBe(false);
      expect(adminPayoutsSource).toContain('!canRetryPayout(payout)');
      expect(adminPayoutsSource).toContain('actions.error?.payoutId === payout.id');
    });

    it('MN12-PROCESSING-AGE handles valid, future and missing starts without inventing timing', () => {
      const now = Date.parse('2026-03-04T12:31:00Z');
      expect(processingAgeLabel('2026-03-04T12:00:00Z', now)).toBe('Age at last screen update: 31 min (device clock).');
      expect(processingAgeLabel('2026-03-04T12:32:00Z', now)).toBe('Processing start is ahead of the device clock.');
      expect(processingAgeLabel('invalid', now)).toBeNull();
      expect(processingAgeLabel(null, now)).toBeNull();
    });
  });

  it('allows the next-release InfoLine and money values to wrap at large text sizes', () => {
    const infoLineStart = providerEarningsSource.indexOf('function InfoLine(');
    const infoLine = providerEarningsSource.slice(infoLineStart);

    expect(infoLineStart).toBeGreaterThanOrEqual(0);
    expect(infoLine).not.toContain('numberOfLines={1}');
    expect(infoLine).toContain('critical');
    expect(infoLine).toContain('props.detail');
  });

  it('labels current payout amounts and reversal history without a second deduction', () => {
    expect(earningsStatementSource).toContain('Current payout amount recorded');
    expect(earningsStatementSource).toContain('Recorded transfer reversals');
    expect(earningsStatementSource).toContain('not deducted again');
    expect(earningsStatementSource).not.toContain('Net payout before reversals');

    const amountLineStart = earningsStatementSource.indexOf('function AmountLine(');
    const amountLine = earningsStatementSource.slice(amountLineStart);
    expect(amountLineStart).toBeGreaterThanOrEqual(0);
    expect(amountLine).not.toContain('numberOfLines={1}');
    expect(amountLine).toContain('critical');
  });

  it('keeps admin payout amounts, rail and gateway context, and full references visible', () => {
    expect(adminBookingSource).toContain('Current payout amount recorded');
    expect(adminBookingSource).toContain('Transfer amount recorded');
    expect(adminBookingSource).toContain('Rail {transfer.rail ||');
    expect(adminBookingSource).toContain('Gateway {transfer.gateway_status ||');
    expect(adminPayoutsSource).toContain('Current payout amount recorded');
    expect(adminPayoutsSource).toContain('Rail {transfer.rail ||');
    expect(adminPayoutsSource).toContain('Gateway {transfer.gateway_status ||');
    expect(adminPayoutsSource).toContain('Payout {payout.id}');
    expect(adminPayoutsSource).toContain('Transfer {transfer.id}');
    expect(adminPayoutsSource).not.toContain('.slice(0, 8)');
  });
});
