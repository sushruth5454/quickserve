export type BookingDetailSection =
  | 'readback'
  | 'status'
  | 'currentDelivery'
  | 'currentCode'
  | 'revisionAction'
  | 'customerQuote'
  | 'pendingCustomerQuote'
  | 'customerReview'
  | 'earnedCoins'
  | 'actions'
  | 'paymentDefault'
  | 'providerRevision'
  | 'providerQuote'
  | 'pendingProviderQuote'
  | 'details'
  | 'savedReview'
  | 'approvedScope'
  | 'payments'
  | 'dispute'
  | 'help'
  | 'revisionSheet';

const LEGACY_BOOKING_ORDER: BookingDetailSection[] = [
  'readback',
  'status',
  'currentDelivery',
  'currentCode',
  'revisionAction',
  'customerQuote',
  'pendingCustomerQuote',
  'customerReview',
  'earnedCoins',
  'actions',
  'paymentDefault',
  'providerRevision',
  'providerQuote',
  'pendingProviderQuote',
  'details',
  'savedReview',
  'approvedScope',
  'payments',
  'dispute',
  'help',
  'revisionSheet',
];

const LEGACY_CREATOR_BOOKING_ORDER: BookingDetailSection[] = [
  ...LEGACY_BOOKING_ORDER.slice(0, LEGACY_BOOKING_ORDER.indexOf('payments')),
  'help',
  ...LEGACY_BOOKING_ORDER.slice(
    LEGACY_BOOKING_ORDER.indexOf('payments'),
    LEGACY_BOOKING_ORDER.indexOf('help'),
  ),
  ...LEGACY_BOOKING_ORDER.slice(LEGACY_BOOKING_ORDER.indexOf('help') + 1),
];

const O16C_BOOKING_ORDER: BookingDetailSection[] = [
  'readback',
  'status',
  'currentDelivery',
  'currentCode',
  'details',
  'customerQuote',
  'pendingCustomerQuote',
  'providerQuote',
  'pendingProviderQuote',
  'approvedScope',
  'actions',
  'paymentDefault',
  'providerRevision',
  'payments',
  'earnedCoins',
  'customerReview',
  'savedReview',
  'dispute',
  'help',
  'revisionSheet',
];

export function bookingDetailSectionOrder(
  bookingLayoutEnabled: boolean,
  creatorLayoutEnabled: boolean,
  reviewFirst = false,
): BookingDetailSection[] {
  const order = bookingLayoutEnabled
    ? O16C_BOOKING_ORDER
    : creatorLayoutEnabled ? LEGACY_CREATOR_BOOKING_ORDER : LEGACY_BOOKING_ORDER;
  if (!reviewFirst) return order;
  return ['readback', 'status', 'customerReview', ...order.filter((s) => s !== 'readback' && s !== 'status' && s !== 'customerReview')];
}
