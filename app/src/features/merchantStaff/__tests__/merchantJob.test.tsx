const mockRuntime = {
  cursor: 0,
  slots: [] as unknown[],
  initialized: new Set<number>(),
  callbacks: new Map<number, { deps: unknown[] | undefined; callback: unknown }>(),
  focusEffect: undefined as (() => void | (() => void)) | undefined,
  bookingId: 'booking-1',
  userId: 'provider-1',
};
const mockGetBooking = jest.fn();
const mockListMessages = jest.fn();
const mockGetBookingAddress = jest.fn();
const mockSubscribeToBooking = jest.fn();
const mockSubscribeToMessages = jest.fn();
const mockSendMessage = jest.fn();
const mockProviderCancelBooking = jest.fn();
const mockReportNoShow = jest.fn();
const mockGetServiceBookingUiState = jest.fn();
const mockConfirm = jest.fn();
const mockToast = jest.fn();
const mockSetActiveChat = jest.fn();
const mockMarkRead = jest.fn();
const mockActiveChat = jest.fn();

jest.mock('react', () => {
  const actual = jest.requireActual<typeof import('react')>('react');
  const sameDeps = (a: unknown[] | undefined, b: unknown[] | undefined) =>
    !!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  return {
    ...actual,
    useState: (initial: unknown) => {
      const index = mockRuntime.cursor++;
      if (!mockRuntime.initialized.has(index)) {
        mockRuntime.initialized.add(index);
        mockRuntime.slots[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      }
      return [
        mockRuntime.slots[index],
        (next: unknown) => {
          mockRuntime.slots[index] = typeof next === 'function'
              ? (next as (mockPrevious: unknown) => unknown)(mockRuntime.slots[index])
            : next;
        },
      ];
    },
    useRef: (initial: unknown) => {
      const index = mockRuntime.cursor++;
      if (!mockRuntime.initialized.has(index)) {
        mockRuntime.initialized.add(index);
        mockRuntime.slots[index] = { current: initial };
      }
      return mockRuntime.slots[index];
    },
    useCallback: (callback: unknown, deps?: unknown[]) => {
      const index = mockRuntime.cursor++;
      const previous = mockRuntime.callbacks.get(index);
      if (previous && sameDeps(previous.deps, deps)) return previous.callback;
      mockRuntime.callbacks.set(index, { deps, callback });
      return callback;
    },
  };
});

jest.mock('expo-router', () => ({
  router: { back: jest.fn() },
  useFocusEffect: (callback: () => void | (() => void)) => {
    mockRuntime.cursor++;
    mockRuntime.focusEffect = callback;
  },
  useLocalSearchParams: () => {
    mockRuntime.cursor++;
    return { id: mockRuntime.bookingId };
  },
}));
jest.mock('react-native', () => ({ View: 'View' }));
jest.mock('../../../components/status', () => ({
  StatusPill: 'StatusPill',
  statusLabel: {
    requested: 'Waiting for provider',
    accepted: 'Accepted',
    en_route: 'Provider on the way',
    cancelled: 'Cancelled',
  },
}));
jest.mock('../../../components/ui', () => ({
  Button: 'Button',
  Card: 'Card',
  Header: 'Header',
  InlineAlert: 'InlineAlert',
  Screen: 'Screen',
  Skeleton: 'Skeleton',
  Text: 'Text',
  TextArea: 'TextArea',
  useConfirm: () => mockConfirm,
  useToast: () => mockToast,
}));
jest.mock('../../../lib/api', () => ({
  getBooking: (...args: unknown[]) => mockGetBooking(...args),
  listMessages: (...args: unknown[]) => mockListMessages(...args),
  getBookingAddress: (...args: unknown[]) => mockGetBookingAddress(...args),
  subscribeToBooking: (...args: unknown[]) => mockSubscribeToBooking(...args),
  subscribeToMessages: (...args: unknown[]) => mockSubscribeToMessages(...args),
  sendMessage: (...args: unknown[]) => mockSendMessage(...args),
  providerCancelBooking: (...args: unknown[]) => mockProviderCancelBooking(...args),
  reportNoShow: (...args: unknown[]) => mockReportNoShow(...args),
}));
jest.mock('../../../lib/config', () => ({ isDemoMode: false }));
jest.mock('../../../lib/auth', () => ({
  useAuth: () => {
    mockRuntime.cursor++;
    return { userId: mockRuntime.userId };
  },
}));
jest.mock('../../../lib/unreadContext', () => ({
  useUnread: () => {
    mockRuntime.cursor++;
    return { setActiveChat: mockSetActiveChat, markRead: mockMarkRead, activeChat: mockActiveChat };
  },
}));
jest.mock('../../../theme', () => ({
  useTheme: () => ({
    spacing: { md: 12, sm: 8, xs: 4 },
    radii: { lg: 16 },
    colors: { primarySoft: '#eef', surface: '#fff' },
  }),
}));
jest.mock('../api', () => ({
  getServiceBookingUiState: (...args: unknown[]) => mockGetServiceBookingUiState(...args),
}));
jest.mock('../../bookingDetail/capabilities', () => ({
  demoBookingUiCapabilities: jest.fn(),
}));

import type { Booking, BookingAddress, Message } from '../../../lib/types';
import MerchantJobDetailScreen from '../../identityScreens/MerchantJobDetailScreen';

let bookingStatus: Booking['status'];
let currentMessages: Message[];
let bookingChange: (() => void) | undefined;
let messageChange: ((message: Message) => void) | undefined;
let currentAddress: BookingAddress | null;
let unsubscribeBooking: jest.Mock;
let unsubscribeMessages: jest.Mock;

function makeBooking(
  status: Booking['status'] = 'accepted',
  id = 'booking-1',
  customerId = 'customer-1',
  providerId = 'provider-1',
  scheduledAt: string | null = '2026-12-01T10:00:00.000Z',
): Booking {
  return {
    id,
    customer_id: customerId,
    provider_id: providerId,
    category_id: 'category-1',
    provider_service_id: 'service-1',
    description: 'Repair the heater',
    archetype: 'fixed',
    photos: [],
    scheduled_at: scheduledAt,
    status,
    visit_fee: 0,
    platform_fee: 0,
    approved_quote_id: null,
    total_amount: null,
    created_at: '2026-11-20T12:00:00.000Z',
    categories: { name: 'Repair' },
  } as unknown as Booking;
}

function capabilities(
  status: Booking['status'] = bookingStatus,
  bookingId = 'booking-1',
  viewerRole: 'customer' | 'provider_owner' | 'manager' | 'staff' = 'provider_owner',
  actualParty: 'customer' | 'provider' | null = viewerRole === 'customer' ? 'customer' : viewerRole === 'provider_owner' ? 'provider' : null,
  canReportNoShow = false,
  opensAt: string | null = null,
): Record<string, unknown> {
  return {
    booking_id: bookingId,
    status,
    viewer_role: viewerRole,
    actual_party: actualParty,
    server_now: '2026-12-01T10:00:00.000Z',
    can_report_no_show: canReportNoShow,
    report_party: canReportNoShow ? (actualParty === 'customer' ? 'provider' : 'customer') : null,
    no_show_opens_at: opensAt,
    no_show_reason: canReportNoShow ? null : opensAt ? 'configured_grace_not_elapsed' : 'booking_not_scheduled',
    can_provider_cancel: viewerRole === 'provider_owner' && status !== 'cancelled',
  };
}

function message(id: string, senderId: string, body = id): Message {
  return {
    id,
    booking_id: 'booking-1',
    sender_id: senderId,
    body,
    image_url: null,
    created_at: '2026-12-01T10:00:00.000Z',
  };
}

function findElements(node: unknown, type: unknown): Array<{ type: unknown; props: Record<string, any> }> {
  if (Array.isArray(node)) return node.flatMap((child) => findElements(child, type));
  if (!node || typeof node !== 'object') return [];
  const element = node as { type?: unknown; props?: Record<string, any> };
  if (!element.props) return [];
  return [
    ...(element.type === type ? [element as { type: unknown; props: Record<string, any> }] : []),
    ...findElements(element.props.children, type),
  ];
}

function button(tree: unknown, title: string) {
  return findElements(tree, 'Button').find(({ props }) => props.title === title);
}

function footer(tree: unknown) {
  return findElements(tree, 'Screen')[0]?.props.footer;
}

function renderScreen() {
  mockRuntime.cursor = 0;
  return MerchantJobDetailScreen();
}

async function settle() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

async function focusScreen() {
  renderScreen();
  const cleanup = mockRuntime.focusEffect?.();
  await settle();
  return cleanup;
}

function resetRuntime() {
  mockRuntime.cursor = 0;
  mockRuntime.slots = [];
  mockRuntime.initialized.clear();
  mockRuntime.callbacks.clear();
  mockRuntime.focusEffect = undefined;
  mockRuntime.bookingId = 'booking-1';
  mockRuntime.userId = 'provider-1';
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
  resetRuntime();
  bookingStatus = 'accepted';
  currentMessages = [message('history-1', 'customer-1', 'Existing history')];
  currentAddress = { area: 'North district', address_line: '12 Sample Road' } as BookingAddress;
  bookingChange = undefined;
  messageChange = undefined;
  unsubscribeBooking = jest.fn();
  unsubscribeMessages = jest.fn();
  mockGetBooking.mockReset().mockImplementation(async (id: string) => makeBooking(bookingStatus, id));
  mockListMessages.mockReset().mockImplementation(async () => currentMessages);
  mockGetBookingAddress.mockReset().mockImplementation(async () => currentAddress);
  mockSubscribeToBooking.mockReset().mockImplementation((_id: string, callback: () => void) => {
    bookingChange = callback;
    return unsubscribeBooking;
  });
  mockSubscribeToMessages.mockReset().mockImplementation((_id: string, callback: (message: Message) => void) => {
    messageChange = callback;
    return unsubscribeMessages;
  });
  mockSendMessage.mockReset().mockResolvedValue(undefined);
  mockProviderCancelBooking.mockReset().mockResolvedValue(undefined);
  mockReportNoShow.mockReset().mockResolvedValue(undefined);
  mockGetServiceBookingUiState.mockReset().mockImplementation(async (id: string) =>
    capabilities(bookingStatus, id),
  );
  mockConfirm.mockReset().mockResolvedValue(false);
  mockToast.mockReset();
  mockSetActiveChat.mockReset();
  mockMarkRead.mockReset().mockResolvedValue(undefined);
  mockActiveChat.mockReset().mockReturnValue('booking-1');
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('MerchantJobDetailScreen', () => {
  it('ID-MJOB-STATUS-PUSH: a remote cancellation updates status and disables the composer without refocus', async () => {
    const cleanup = await focusScreen();
    const initial = renderScreen();
    expect(button(initial, "Can't attend")).toBeTruthy();

    bookingStatus = 'cancelled';
    bookingChange?.();
    await settle();
    const tree = renderScreen();

    expect(mockGetBooking).toHaveBeenLastCalledWith('booking-1');
    const header = findElements(tree, 'Screen')[0]?.props.header as { props?: Record<string, unknown> } | undefined;
    expect(header?.props?.subtitle).toContain('Cancelled');
    expect(findElements(tree, 'StatusPill')[0]?.props.status).toBe('cancelled');
    expect(findElements(footer(tree), 'TextArea')[0]?.props.label).toBe('Chat closed');
    expect(button(footer(tree), 'Send message')?.props.disabled).toBe(true);
    expect(button(tree, "Can't attend")).toBeUndefined();
    expect(findElements(tree, 'Text').some(({ props }) => props.children === 'Existing history')).toBe(true);
    cleanup?.();
  });

  it('ID-MJOB-GRACE: future, unscheduled and pre-open bookings never show a no-show action', async () => {
    mockRuntime.userId = 'customer-1';
    for (const [scheduledAt, opensAt] of [
      ['2026-12-02T10:00:00.000Z', '2026-12-02T10:30:00.000Z'],
      [null, null],
      ['2026-12-01T10:00:00.000Z', '2026-12-01T10:30:00.000Z'],
    ] as const) {
      mockGetBooking.mockResolvedValueOnce(makeBooking('accepted', 'booking-1', 'customer-1', 'provider-1', scheduledAt));
      mockGetServiceBookingUiState.mockResolvedValueOnce(
        capabilities('accepted', 'booking-1', 'customer', 'customer', false, opensAt),
      );
      const cleanup = await focusScreen();
      expect(button(renderScreen(), 'Provider did not come')).toBeUndefined();
      cleanup?.();
      resetRuntime();
      mockRuntime.userId = 'customer-1';
      mockGetBooking.mockImplementation(async (id: string) => makeBooking(bookingStatus, id, 'customer-1'));
      mockGetServiceBookingUiState.mockImplementation(async (id: string) =>
        capabilities(bookingStatus, id, 'customer', 'customer'),
      );
    }
  });

  it('ID-MJOB-GRACE: rereads at the server-provided opens_at before enabling no-show reporting', async () => {
    mockRuntime.userId = 'customer-1';
    mockGetBooking.mockResolvedValue(makeBooking('accepted', 'booking-1', 'customer-1'));
    mockGetServiceBookingUiState
      .mockResolvedValueOnce(capabilities('accepted', 'booking-1', 'customer', 'customer', false, '2026-12-01T10:01:00.000Z'))
      .mockResolvedValueOnce(capabilities('accepted', 'booking-1', 'customer', 'customer', true, '2026-12-01T10:01:00.000Z'));
    const cleanup = await focusScreen();

    expect(button(renderScreen(), 'Provider did not come')).toBeUndefined();
    jest.advanceTimersByTime(59_999);
    await settle();
    expect(mockGetServiceBookingUiState).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    await settle();
    expect(mockGetServiceBookingUiState).toHaveBeenCalledTimes(2);
    expect(button(renderScreen(), 'Provider did not come')).toBeTruthy();
    cleanup?.();
  });

  it('ID-MJOB-GRACE: an actual provider follows the server capability and sees the customer target', async () => {
    mockGetServiceBookingUiState.mockResolvedValue(
      capabilities('en_route', 'booking-1', 'provider_owner', 'provider', true),
    );
    mockGetBooking.mockResolvedValue(makeBooking('en_route'));
    const cleanup = await focusScreen();

    expect(button(renderScreen(), 'Customer not home')).toBeTruthy();
    expect(button(renderScreen(), 'Provider did not come')).toBeUndefined();
    cleanup?.();
  });

  it('ID-MJOB-TEAM-LABELS: labels self, customer and every business-team sender by actor role', async () => {
    currentMessages = [
      message('self', 'provider-1', 'Own message'),
      message('customer', 'customer-1', 'Customer message'),
      message('staff-a', 'staff-a', 'First team reply'),
      message('staff-b', 'staff-b', 'Second team reply'),
    ];
    const cleanup = await focusScreen();
    const labels = findElements(renderScreen(), 'Text').map(({ props }) => props.children);

    expect(labels).toContain('You');
    expect(labels).toContain('Customer');
    expect(labels.filter((label) => label === 'Business team')).toHaveLength(2);
    cleanup?.();
  });

  it('ID-MJOB-DEDUP: realtime duplicates replace the same message ID instead of rendering twice', async () => {
    currentMessages = [message('duplicate-1', 'customer-1', 'Canonical message')];
    const cleanup = await focusScreen();
    messageChange?.(message('duplicate-1', 'customer-1', 'Realtime copy'));
    const texts = findElements(renderScreen(), 'Text').map(({ props }) => props.children);

    expect(texts.filter((text) => text === 'Realtime copy')).toHaveLength(1);
    expect(texts).not.toContain('Canonical message');
    cleanup?.();
  });

  it('ID-MJOB-UNREAD-CLEANUP: marks the focused booking active/read and clears it on blur', async () => {
    currentMessages = [message('self-message', 'provider-1', 'Own message')];
    const cleanup = await focusScreen();

    expect(mockSetActiveChat).toHaveBeenCalledWith('booking-1');
    expect(mockMarkRead).toHaveBeenCalledWith('booking-1', true);
    const labels = findElements(renderScreen(), 'Text').map(({ props }) => props.children);
    expect(labels).toContain('You');
    expect(labels).not.toContain('New messages');

    cleanup?.();
    expect(mockSetActiveChat).toHaveBeenLastCalledWith(null);
    expect(mockMarkRead).toHaveBeenLastCalledWith('booking-1', false);
    expect(unsubscribeBooking).toHaveBeenCalledTimes(1);
    expect(unsubscribeMessages).toHaveBeenCalledTimes(1);
  });

  it('ID-MJOB-ROLE-DENY: managers and staff do not receive owner-only safety actions', async () => {
    for (const role of ['manager', 'staff'] as const) {
      resetRuntime();
      mockRuntime.userId = `${role}-1`;
      mockGetBooking.mockResolvedValue(makeBooking('accepted'));
      mockGetServiceBookingUiState.mockResolvedValue(capabilities('accepted', 'booking-1', role, null, true));

      const cleanup = await focusScreen();
      const tree = renderScreen();
      expect(button(tree, "Can't attend")).toBeUndefined();
      expect(button(tree, 'Provider did not come')).toBeUndefined();
      expect(button(tree, 'Customer not home')).toBeUndefined();
      cleanup?.();
    }
  });

  it('ID-MJOB-ROLE-DENY: denied access never renders address or chat history', async () => {
    mockRuntime.userId = 'outsider-1';
    mockGetServiceBookingUiState.mockRejectedValue(new Error('booking not found'));
    const cleanup = await focusScreen();
    const tree = renderScreen();
    const visibleText = findElements(tree, 'Text').map(({ props }) => props.children);

    expect(visibleText).not.toContain('12 Sample Road');
    expect(visibleText).not.toContain('Existing history');
    expect(findElements(tree, 'TextArea')).toHaveLength(0);
    expect(findElements(tree, 'InlineAlert').some(({ props }) => props.message === 'booking not found')).toBe(true);
    expect(mockListMessages).not.toHaveBeenCalled();
    expect(mockGetBookingAddress).not.toHaveBeenCalled();
    cleanup?.();
  });

  it('ID-MJOB-GENERATION-SCOPE: drops late booking reads after the route identity changes', async () => {
    let resolveOldBooking!: (value: Booking) => void;
    mockGetBooking.mockImplementation((id: string) => id === 'booking-1'
      ? new Promise<Booking>((resolve) => { resolveOldBooking = resolve; })
      : Promise.resolve(makeBooking('accepted', id, 'customer-2')));
    mockGetServiceBookingUiState.mockImplementation(async (id: string) =>
      capabilities('accepted', id, 'customer', 'customer'),
    );

    renderScreen();
    const oldCleanup = mockRuntime.focusEffect?.();
    await settle();
    mockRuntime.bookingId = 'booking-2';
    mockRuntime.userId = 'customer-2';
    renderScreen();
    oldCleanup?.();
    expect(unsubscribeBooking).toHaveBeenCalledTimes(1);
    expect(unsubscribeMessages).toHaveBeenCalledTimes(1);
    const newCleanup = mockRuntime.focusEffect?.();
    await settle();
    resolveOldBooking(makeBooking('accepted', 'booking-1'));
    await settle();

    const tree = renderScreen();
    const texts = findElements(tree, 'Text').map(({ props }) => props.children);
    expect(texts).toContain('Your booking');
    expect(texts).not.toContain('Customer');
    expect(mockGetBooking).toHaveBeenCalledWith('booking-2');
    newCleanup?.();
  });
});
