import React from 'react';

const mockFlags: Record<string, boolean> = {};
const mockMotion = { reduced: false };

jest.doMock('expo-image', () => ({ Image: 'img' }));
jest.doMock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn() },
  useLocalSearchParams: () => ({ id: 'booking-1' }),
}));
jest.doMock('react-native', () => {
  const ReactModule = require('react') as typeof React;
  return {
    Linking: { openURL: jest.fn(async () => undefined) },
    ScrollView: 'div',
    Switch: 'input',
    View: ({ children }: { children: React.ReactNode }) => ReactModule.createElement('div', null, children),
    Pressable: ({ children, onPress }: { children: React.ReactNode; onPress?: () => void }) =>
      ReactModule.createElement('button', { type: 'button', onClick: onPress }, children),
  };
});
jest.doMock('react-native-reanimated', () => {
  const ReactModule = require('react') as typeof React;
  const AnimatedView = ({ children, entering }: { children: React.ReactNode; entering?: unknown }) =>
    ReactModule.createElement('div', { 'data-entering': entering ? 'animated' : 'static' }, children);
  return {
    __esModule: true,
    default: { View: AnimatedView },
    FadeIn: { duration: (duration: number) => ({ duration }) },
    FadeInDown: { duration: (duration: number) => ({ duration }) },
    useAnimatedStyle: () => ({}),
    useReducedMotion: () => mockMotion.reduced,
    useSharedValue: (value: number) => ({ value }),
    withRepeat: (value: number) => value,
    withTiming: (value: number) => value,
  };
});
jest.doMock('@expo/vector-icons', () => ({ Ionicons: 'span' }));
jest.doMock('../../../branding/useBrandIdentity', () => ({
  useBrandIdentity: (context: string) => ({
    displayName: context === 'quoteFunding' ? 'Nearo' : mockFlags.oorva_brand ? 'Oorva' : 'QuickServe',
  }),
}));
jest.doMock('../../../components/QuoteView', () => ({ QuoteView: () => null }));
jest.doMock('../../../components/status', () => ({
  statusLabel: { requested: 'Requested', accepted: 'Accepted', completed: 'Completed' },
  statusTone: { requested: 'neutral' },
  StatusPill: ({ status }: { status: string }) => React.createElement('span', null, status),
  toneColors: () => ({ bg: '#fff', fg: '#000' }),
}));
jest.doMock('../../../components/UnreadChat', () => ({ ChatButton: () => null }));
jest.doMock('../../../components/ui', () => ({
  Avatar: 'span',
  Badge: 'span',
  BottomSheet: 'div',
  Button: 'button',
  Card: 'article',
  Chip: 'button',
  Divider: 'hr',
  ErrorState: 'div',
  Header: 'header',
  IconButton: 'button',
  InlineAlert: 'div',
  LIST_INSET: 16,
  RatingStars: 'span',
  Screen: 'main',
  Section: 'section',
  Skeleton: 'div',
  Text: ({ children }: { children: React.ReactNode }) => React.createElement('span', null, children),
  TextArea: 'textarea',
  useConfirm: () => jest.fn(async () => true),
  useToast: () => jest.fn(),
}));
jest.doMock('../../../lib/api', () => ({}));
jest.doMock('../../../lib/auth', () => ({ useAuth: () => ({ userId: 'customer-1', activeRole: 'customer' }) }));
jest.doMock('../../../lib/cancellationCopy', () => ({ cancellationPreviewCopy: () => '' }));
jest.doMock('../../../lib/config', () => ({ isDemoMode: false }));
jest.doMock('../../../lib/creatorRevisions', () => ({ creatorRevisionsEnabled: jest.fn(async () => false), requestCreatorRevision: jest.fn() }));
jest.doMock('../../../lib/featureFlags', () => {
  const actual = jest.requireActual('../../../lib/featureFlagModel') as {
    isFeatureOn: (features: Record<string, unknown>, key: string) => boolean;
  };
  return { useAppFeatureFlags: () => ({ isOn: (key: string) => actual.isFeatureOn(mockFlags, key) }) };
});
jest.doMock('../../../lib/fixedBooking', () => ({
  approveFixedChangeOrder: jest.fn(),
  canPayPendingQuoteWithoutSchedule: jest.fn(),
  getQuoteApprovalMode: jest.fn(),
  getQuoteEditorMode: jest.fn(),
}));
jest.doMock('../../../lib/haptics', () => ({ haptics: { error: jest.fn(), success: jest.fn() } }));
jest.doMock('../../../lib/money', () => ({
  amountDue: jest.fn(),
  customerDueNow: jest.fn(),
  formatINR: (amount: number) => `INR ${amount}`,
  requiredTotal: jest.fn(),
}));
jest.doMock('../../../lib/coins', () => ({
  coinPaiseToCoins: jest.fn(),
  coinRedemptionPreviewState: jest.fn(),
  earnedCoinPaise: jest.fn(),
}));
jest.doMock('../../../lib/payments', () => ({ usePayment: () => jest.fn() }));
jest.doMock('../../../lib/pricing', () => ({ typicalRange: jest.fn() }));
jest.doMock('../../../lib/push', () => ({ registerForPush: jest.fn() }));
jest.doMock('../../../lib/schedule', () => ({
  bookingRef: (id: string) => id,
  dayLabel: () => 'today',
  scheduleLabel: () => 'scheduled',
}));
jest.doMock('../../../lib/unreadContext', () => ({ useUnread: () => ({ countFor: () => 0 }) }));
jest.doMock('../../../lib/useEntityRefresh', () => ({
  useEntityRefresh: () => ({ refresh: jest.fn(), refreshing: false }),
}));
jest.doMock('../../../theme', () => ({
  useTheme: () => ({
    colors: {
      border: 'border',
      muted: 'muted',
      outline: 'outline',
      primary: 'primary',
      primaryText: 'primaryText',
      surface: 'surface',
      textSecondary: 'textSecondary',
    },
    dark: false,
    radii: { md: 8 },
    spacing: { md: 12, sm: 8 },
  }),
}));
jest.doMock('../../merchantStaff/api', () => ({
  getMyProviderBusinessContext: jest.fn(),
  getServiceBookingUiState: jest.fn(),
}));
jest.doMock('../../money/moneyReadback', () => ({ formatMoneyReadAt: () => 'now' }));
jest.doMock('../ActionsRow', () => ({
  ActionsRow: () => null,
  canShowProviderOtp: () => false,
  OtpCard: () => null,
  ProviderOtpCard: () => null,
}));
jest.doMock('../CancelSection', () => ({ CancelSection: () => null }));
jest.doMock('../capabilities', () => ({
  demoBookingUiCapabilities: jest.fn(),
  reviewActionFor: jest.fn(),
  reviewReadOnlyExplanation: jest.fn(),
  selectDeliveryFooterAction: jest.fn(),
  unavailableBookingUiCapabilities: jest.fn(),
}));
jest.doMock('../DeliverySection', () => ({ DeliverySection: () => null }));
jest.doMock('../PaymentsSection', () => ({ PaymentsSection: () => null }));
jest.doMock('../StatusHeader', () => ({ StatusHeader: () => null }));
jest.doMock('../model', () => ({ fmt: () => 'now', heroCopy: () => ({ title: 'Booking' }) }));

const { BookingDetailSections } = require('../BookingDetailScreen') as {
  BookingDetailSections: React.ComponentType<{
    order: string[];
    sections: Record<string, React.ReactNode>;
  }>;
};
const { bookingDetailSectionOrder } = require('../sectionOrder') as {
  bookingDetailSectionOrder: (bookingLayoutEnabled: boolean, creatorLayoutEnabled: boolean) => string[];
};
const { isFeatureOn } = require('../../../lib/featureFlagModel') as {
  isFeatureOn: (features: Record<string, unknown>, key: string) => boolean;
};
const { StatusTimeline } = require('../../../components/StatusTimeline') as {
  StatusTimeline: React.ComponentType<{ status: string }>;
};
const { createRoot } = require('react-dom/client') as {
  createRoot: (container: Element) => { render: (node: React.ReactNode) => void; unmount: () => void };
};
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;
const testDom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
Object.defineProperty(globalThis, 'window', { configurable: true, value: testDom.window });
Object.defineProperty(globalThis, 'document', { configurable: true, value: testDom.window.document });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: testDom.window.navigator });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | undefined;
let root: ReturnType<typeof createRoot> | undefined;

async function mount(element: React.ReactNode) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await testAct(async () => {
    root?.render(element);
    await Promise.resolve();
  });
}

async function render(element: React.ReactNode) {
  await testAct(async () => {
    root?.render(element);
    await Promise.resolve();
  });
}

async function unmount() {
  if (root) await testAct(() => root?.unmount());
  container?.remove();
  root = undefined;
}

describe('O16C booking-detail composition', () => {
  beforeEach(() => {
    Object.keys(mockFlags).forEach((key) => delete mockFlags[key]);
    mockMotion.reduced = false;
  });

  afterEach(async () => {
    await unmount();
  });

  it.each(['inspect_quote', 'fixed', 'time_based', 'proposal', 'delivery'])(
    'keeps the canonical hierarchy for %s bookings',
    () => {
      const order = bookingDetailSectionOrder(true, false);
      expect(order).toContain('currentDelivery');
      expect(order).toContain('currentCode');
      expect(order.indexOf('details')).toBeLessThan(order.indexOf('customerQuote'));
      expect(order.indexOf('customerQuote')).toBeLessThan(order.indexOf('payments'));
    },
  );

  it('orders next action, current due/delivery, code, details/quote, payment history, then help', () => {
    const order = bookingDetailSectionOrder(true, false);
    const expected = ['status', 'currentDelivery', 'currentCode', 'details', 'customerQuote', 'payments', 'help'];
    const positions = expected.map((key) => order.indexOf(key));
    expect(positions.every((position, index) => index === 0 || position > positions[index - 1]!)).toBe(true);
  });

  const flagCases: Array<[Record<string, boolean>, boolean]> = [
    [{ oorva_brand: false, oorva_booking_ux: false }, false],
    [{ oorva_brand: false, oorva_booking_ux: true }, false],
    [{ oorva_brand: true, oorva_booking_ux: false }, false],
    [{ oorva_brand: true, oorva_booking_ux: true }, true],
  ];

  it.each(flagCases)('keeps booking composition gated by the brand parent: %j', (flags, enabled) => {
    const order = bookingDetailSectionOrder(isFeatureOn(flags, 'oorva_booking_ux'), false);
    expect(order.indexOf('details') < order.indexOf('customerQuote')).toBe(enabled);
  });

  it('keeps the existing creator-only ordering isolated from the booking leaf', () => {
    const creatorOnly = bookingDetailSectionOrder(false, true);
    expect(creatorOnly.indexOf('customerQuote') < creatorOnly.indexOf('details')).toBe(true);
    expect(creatorOnly.indexOf('help') < creatorOnly.indexOf('payments')).toBe(true);

    const bothLeaves = bookingDetailSectionOrder(true, true);
    expect(bothLeaves.indexOf('details') < bothLeaves.indexOf('customerQuote')).toBe(true);
    expect(bothLeaves.indexOf('payments') < bothLeaves.indexOf('help')).toBe(true);
  });

  it('preserves dirty drafts when keyed sections move between OFF and O16C order', async () => {
    function DirtyDraft() {
      const [dirty, setDirty] = React.useState(false);
      return React.createElement('button', { type: 'button', onClick: () => setDirty(true) }, dirty ? 'Draft saved locally' : 'Edit draft');
    }

    const sections = { details: React.createElement(DirtyDraft) };
    await mount(<BookingDetailSections order={bookingDetailSectionOrder(false, false)} sections={sections} />);
    await testAct(() => {
      container!.querySelector('button')?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    expect(container!.textContent).toContain('Draft saved locally');

    await render(<BookingDetailSections order={bookingDetailSectionOrder(true, false)} sections={sections} />);
    expect(container!.textContent).toContain('Draft saved locally');
  });

  it('omits entering transitions when reduced motion is enabled', async () => {
    await mount(<StatusTimeline status="requested" />);
    expect(container!.querySelector('[data-entering="animated"]')).not.toBeNull();

    mockMotion.reduced = true;
    await render(<StatusTimeline status="requested" />);
    expect(container!.querySelector('[data-entering="static"]')).not.toBeNull();
    expect(container!.querySelector('[data-entering="animated"]')).toBeNull();
  });
});
