import React from 'react';
import { ServiceBookingCard, type ServiceBookingCardProps } from '../ServiceBookingCard';
import type { Booking } from '../../../lib/types';

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native', () => ({ StyleSheet: { hairlineWidth: 1 }, View: 'View' }));
jest.mock('../../../components/CategoryIcon', () => ({ CategoryIcon: 'CategoryIcon', iconForSlug: jest.fn() }));
jest.mock('../../../components/status', () => ({
  activeStatuses: ['pending_payment', 'confirmed', 'requested', 'accepted', 'en_route', 'inspecting', 'quote_sent', 'awaiting_payment', 'in_progress', 'delivery_pending', 'completion_requested'],
  nextStepCopy: { delivery_pending: 'Waiting for customer review' },
  StatusPill: 'StatusPill',
  statusShort: { delivery_pending: 'Delivery submitted', closed: 'Closed' },
}));
jest.mock('../../../components/StatusTimeline', () => ({ ProgressBar: 'ProgressBar' }));
jest.mock('../../../components/UnreadChat', () => ({ UnreadMessagesRow: 'UnreadMessagesRow' }));
jest.mock('../../../components/ui', () => ({ Button: 'Button', Card: 'Card', Text: 'Text' }));
jest.mock('../../../lib/money', () => ({ formatINR: (amount: number) => `₹${amount}` }));
jest.mock('../../../lib/schedule', () => ({ bookingRef: () => 'BK-1234', scheduleLabel: () => 'Thu, Dec 3' }));
jest.mock('../model', () => ({ fmtDate: () => 'Dec 1' }));
jest.mock('../../../theme', () => ({
  useTheme: () => ({
    colors: { border: '#border', muted: '#muted', text: '#text', textSecondary: '#secondary', surfaceAlt: '#surface-alt' },
    spacing: { xs: 4, sm: 8, md: 12 },
    radii: { sm: 8 },
  }),
}));

type TestElement = React.ReactElement<{
  accessibilityLabel?: string;
  children?: React.ReactNode;
  count?: number;
  numberOfLines?: number;
  status?: string;
  testID?: string;
  title?: string;
}>;

function elements(node: React.ReactNode): TestElement[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  return [node as TestElement, ...elements((node.props as { children?: React.ReactNode }).children)];
}

function textContent(node: React.ReactNode): string[] {
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(textContent);
  if (!React.isValidElement(node)) return [];
  return textContent((node.props as { children?: React.ReactNode }).children);
}

const booking = {
  id: 'booking-123',
  customer_id: 'customer-1',
  provider_id: 'provider-1',
  category_id: 'category-1',
  provider_service_id: 'service-1',
  description: 'Repair the kitchen tap',
  photos: [],
  scheduled_at: '2026-12-03T10:00:00Z',
  status: 'delivery_pending',
  visit_fee: 500,
  platform_fee: 0,
  approved_quote_id: null,
  total_amount: 2500,
  commission: null,
  gst_on_commission: null,
  refund_amount: 0,
  cancelled_reason: null,
  created_at: '2026-12-01T10:00:00Z',
  accepted_at: null,
  completion_requested_at: null,
  completed_at: null,
  archetype: 'proposal',
  categories: { name: 'Plumbing', slug: 'plumbing', review_tags: [] },
  providers: { rating_avg: 5, rating_count: 1, profiles: { full_name: 'Ari Provider' } },
} as Booking;

function props(overrides: Partial<ServiceBookingCardProps> = {}): ServiceBookingCardProps {
  return {
    booking,
    viewState: {
      actor: 'customer',
      family: 'proposal',
      status: 'delivery_pending',
      contextSummary: 'Review submitted delivery',
    },
    layout: 'compact',
    active: true,
    unreadCount: 2,
    reviewAction: null,
    showBookAgain: false,
    receiptsEnabled: true,
    bookAgainLabel: 'Book again',
    onOpen: jest.fn(),
    onReview: jest.fn(),
    onReceipt: jest.fn(),
    onBookAgain: jest.fn(),
    ...overrides,
  };
}

describe('ServiceBookingCard contract', () => {
  it('SV-CARD-BOOKING-01 uses caller-provided actor, family, state, and action summary', () => {
    const tree = ServiceBookingCard(props());
    const card = elements(tree).find((element) => element.type === 'Card');

    expect(card?.props.accessibilityLabel).toContain('proposal');
    expect(card?.props.accessibilityLabel).toContain('customer');
    expect(card?.props.accessibilityLabel).toContain('Review submitted delivery');
    expect(textContent(tree)).toContain('Review submitted delivery');
    const summaryText = elements(tree).find((element) => element.type === 'Text' && element.props.children === 'Review submitted delivery');
    expect(summaryText?.props.numberOfLines).toBeUndefined();
    expect(elements(tree).find((element) => element.type === 'StatusPill')?.props.status).toBe('delivery_pending');
  });

  it('SV-CARD-BOOKING-02 exposes only the server-selected review action', () => {
    const leave = ServiceBookingCard(props({ active: false, reviewAction: 'leave' }));
    const view = ServiceBookingCard(props({ active: false, reviewAction: 'view' }));
    const none = ServiceBookingCard(props({ active: false, reviewAction: null }));

    const leaveTitles = elements(leave).filter((element) => element.type === 'Button').map((element) => element.props.title);
    expect(leaveTitles.filter((title) => title === 'Leave review')).toHaveLength(1);
    expect(elements(view).filter((element) => element.type === 'Button').map((element) => element.props.title)).toContain('View review');
    expect(elements(none).filter((element) => element.type === 'Button').map((element) => element.props.title)).not.toContain('Leave review');
  });

  it('SV-CARD-BOOKING-03 never presents Pay for an ended booking', () => {
    const tree = ServiceBookingCard(props({
      active: false,
      viewState: { actor: 'customer', family: 'proposal', status: 'closed', contextSummary: 'Review booking history' },
      reviewAction: 'view',
    }));
    const buttonTitles = elements(tree).filter((element) => element.type === 'Button').map((element) => String(element.props.title));

    expect(buttonTitles.some((title) => /pay/i.test(title))).toBe(false);
  });

  it('SV-CARD-BOOKING-04 keeps unread context and book-again eligibility input, with legacy OFF hierarchy', () => {
    const compact = ServiceBookingCard(props({ active: false, showBookAgain: false }));
    const allowed = ServiceBookingCard(props({ active: false, showBookAgain: true }));
    const legacy = ServiceBookingCard(props({ layout: 'legacy', active: true }));

    expect(elements(compact).find((element) => element.type === 'UnreadMessagesRow')?.props.count).toBe(2);
    expect(elements(compact).filter((element) => element.type === 'Button').map((element) => element.props.title)).not.toContain('Book again');
    expect(elements(allowed).filter((element) => element.type === 'Button').map((element) => element.props.title)).toContain('Book again');
    expect(elements(legacy).some((element) => element.type === 'ProgressBar')).toBe(true);
    expect(textContent(legacy)).toContain('Waiting for customer review');
  });
});
