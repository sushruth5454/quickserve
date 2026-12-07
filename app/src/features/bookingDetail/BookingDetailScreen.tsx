import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { cloneElement, isValidElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Linking, ScrollView, Switch, View } from 'react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { QuoteView } from '../../components/QuoteView';
import { statusLabel } from '../../components/status';
import { ChatButton } from '../../components/UnreadChat';
import {
  Avatar,
  Button,
  Card,
  Chip,
  Divider,
  ErrorState,
  Header,
  IconButton,
  InlineAlert,
  RatingStars,
  Screen,
  Section,
  Skeleton,
  Text,
  TextArea,
  useConfirm,
  useToast,
} from '../../components/ui';
import * as api from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { isDemoMode } from '../../lib/config';
import { cancellationPreviewCopy } from '../../lib/cancellationCopy';
import { approveFixedChangeOrder, canPayPendingQuoteWithoutSchedule, getQuoteApprovalMode, getQuoteEditorMode } from '../../lib/fixedBooking';
import { haptics } from '../../lib/haptics';
import { amountDue, customerDueNow, formatINR, isPaidInFull, requiredTotal } from '../../lib/money';
import {
  coinPaiseToCoins,
  coinRedemptionPreviewState,
  earnedCoinPaise,
  type CoinRedemptionPreview,
} from '../../lib/coins';
import { creatorRevisionsEnabled, requestCreatorRevision } from '../../lib/creatorRevisions';
import { usePayment } from '../../lib/payments';
import { useEntityRefresh } from '../../lib/useEntityRefresh';
import { typicalRange } from '../../lib/pricing';
import { registerForPush } from '../../lib/push';
import { bookingRef, dayLabel } from '../../lib/schedule';
import type { Booking, BookingAddress, BookingEvent, BookingOtps, Payment, PaymentSchedule as PaymentScheduleRow, Quote, Review, ReviewInput } from '../../lib/types';
import { useUnread } from '../../lib/unreadContext';
import { useBrandIdentity } from '../../branding/useBrandIdentity';
import { useTheme } from '../../theme';
import { getMyProviderBusinessContext, getServiceBookingUiState } from '../merchantStaff/api';
import { formatMoneyReadAt } from '../money/moneyReadback';
import { scheduleUxEnabled, bookingWhenText } from '../booking/scheduleUx';
import { ActionsRow, canShowProviderOtp, OtpCard, ProviderOtpCard } from './ActionsRow';
import { CancelSection, type HelpItem } from './CancelSection';
import {
  demoBookingUiCapabilities,
  reviewActionFor,
  reviewReadOnlyExplanation,
  selectDeliveryFooterAction,
  unavailableBookingUiCapabilities,
  type BookingUiCapabilities,
} from './capabilities';
import { DeliverySection } from './DeliverySection';
import { PaymentsSection } from './PaymentsSection';
import { StatusHeader } from './StatusHeader';
import { fmt, heroCopy } from './model';

interface Data {
  contextKey: string;
  booking: CreatorRevisionBooking;
  quotes: Quote[];
  payments: Payment[];
  events: BookingEvent[];
  otps: BookingOtps | null;
  address: BookingAddress | null;
  review: Review | null;
  counterpart: string;
  photoUrls: string[];
  coinPreview: CoinRedemptionPreview | null;
  paymentSchedule: PaymentScheduleRow[] | null;
  paymentScheduleError: string | null;
  creatorRevisionsEnabled: boolean;
  businessRole: 'owner' | 'manager' | 'staff' | null;
  capabilities: BookingUiCapabilities;
  capabilityReadAvailable: boolean;
}

type CreatorRevisionBooking = Omit<Booking, 'delivery_status'> & {
  delivery_due_at?: string | null;
  delivery_status?: 'not_applicable' | 'pending' | 'submitted' | 'revision_requested' | 'accepted';
  revisions_allowed?: number;
  revisions_used?: number;
};

export function bookingTermsPlacement(layoutEnabled: boolean): 'before-history' | 'after-history' {
  return layoutEnabled ? 'before-history' : 'after-history';
}

function useBookingLayoutFlags(): { bookingLayoutEnabled: boolean; creatorLayoutEnabled: boolean; scheduleUx: boolean; activityLayout: boolean } {
  try {
    const { useAppFeatureFlags } = require('../../lib/featureFlags') as typeof import('../../lib/featureFlags');
    const flags = useAppFeatureFlags();
    return {
      bookingLayoutEnabled: flags.isOn('oorva_booking_ux'),
      creatorLayoutEnabled: flags.isOn('oorva_creators_ux'),
      scheduleUx: scheduleUxEnabled(flags),
      activityLayout: flags.isOn('oorva_brand') && flags.isOn('oorva_cx_activity'),
    };
  } catch {
    return { bookingLayoutEnabled: false, creatorLayoutEnabled: false, scheduleUx: false, activityLayout: false };
  }
}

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

export function BookingDetailSections({
  order,
  sections,
}: {
  order: BookingDetailSection[];
  sections: Partial<Record<BookingDetailSection, ReactNode>>;
}) {
  return <>{bookingDetailSectionNodes(order, sections)}</>;
}

export function bookingDetailSectionNodes(
  order: BookingDetailSection[],
  sections: Partial<Record<BookingDetailSection, ReactNode>>,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  for (const key of order) {
    const section = sections[key];
    if (section == null || typeof section === 'boolean') continue;
    nodes.push(isValidElement(section) ? cloneElement(section, { key }) : section);
  }
  return nodes;
}

export default function BookingDetailScreen() {
  const t = useTheme();
  const brandIdentity = useBrandIdentity('account');
  const toast = useToast();
  const confirm = useConfirm();
  const { bookingLayoutEnabled, creatorLayoutEnabled, scheduleUx, activityLayout } = useBookingLayoutFlags();
  const startPayment = usePayment();
  const { id, review: reviewParam } = useLocalSearchParams<{ id: string; review?: string }>();
  const sectionOrder = bookingDetailSectionOrder(bookingLayoutEnabled, creatorLayoutEnabled, reviewParam === '1');
  const { userId, activeRole } = useAuth();
  const unread = useUnread();
  const [data, setData] = useState<Data | null>(null);
  const [adminCapabilities, setAdminCapabilities] = useState<{ contextKey: string; value: BookingUiCapabilities } | null>(null);
  const [loadError, setLoadError] = useState<{ contextKey: string; message: string } | null>(null);
  const [lastSuccessfulAt, setLastSuccessfulAt] = useState<{ contextKey: string; at: number } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Provider code entry (start / completion), submitted from the sticky footer.
  const [otp, setOtp] = useState('');
  const [otpMsg, setOtpMsg] = useState<string | null>(null);
  const [otpBusy, setOtpBusy] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [useCoins, setUseCoins] = useState(true);
  const [revisionSheetOpen, setRevisionSheetOpen] = useState(false);
  const [revisionNote, setRevisionNote] = useState('');

  const contextKey = `booking:${id ?? ''}:${userId ?? ''}:${activeRole}`;
  const contextKeyRef = useRef(contextKey);
  contextKeyRef.current = contextKey;

  const load = useCallback(async (guard: { isCurrent: () => boolean }) => {
    if (!id || !userId || !guard.isCurrent()) return;
    try {
      const capabilityRead: Promise<{ value: BookingUiCapabilities | null; available: boolean }> = isDemoMode
        ? Promise.resolve({ value: null, available: true })
        : getServiceBookingUiState(id).then(
            (value) => ({ value, available: true }),
            () => ({ value: null, available: false }),
          );
      const bookingRead = api.getBooking(id);
      bookingRead.catch(() => undefined);
      const { value: serverCapabilities, available: capabilityReadAvailable } = await capabilityRead;
      if (!guard.isCurrent()) return;
      if (serverCapabilities?.viewer_role === 'admin') {
        setData(null);
        setLoadError(null);
        setAdminCapabilities({ contextKey, value: serverCapabilities });
        setLastSuccessfulAt({ contextKey, at: Date.now() });
        return;
      }
      setAdminCapabilities(null);
      const booking = await bookingRead;
      if (!guard.isCurrent()) return;
      if (serverCapabilities && serverCapabilities.booking_id !== id) {
        throw new Error('The server returned capability data for a different booking.');
      }
      if (!serverCapabilities && booking.customer_id !== userId && booking.provider_id !== userId) {
        setData(null);
        setLoadError({ contextKey, message: 'You do not have permission to view this booking.' });
        return;
      }
      const isCustomer = booking.customer_id === userId;
      const readOnlyStaff = serverCapabilities?.viewer_role === 'staff';
      const effectiveBooking: Booking = isDemoMode
        ? { ...booking, booking_origin: booking.booking_origin ?? 'marketplace' }
        : booking;
      const quotesRead: Promise<Quote[]> = readOnlyStaff ? Promise.resolve([] as Quote[]) : api.getQuotes(id);
      const coinPreviewRead: Promise<CoinRedemptionPreview | null> = isCustomer
        ? quotesRead.then((rawQuotes) => {
            const mapped = isDemoMode
              ? rawQuotes.map((quote) => ({
                  ...quote,
                  quote_type: quote.quote_type ?? (effectiveBooking.archetype === 'fixed' ? 'package' : 'itemized'),
                }))
              : rawQuotes;
            const sent = mapped.find((q) => q.status === 'sent') ?? null;
            return sent && getQuoteApprovalMode(effectiveBooking, sent) === 'itemized'
              ? api.getCoinRedemptionPreview(id, sent.id).catch(() => null)
              : null;
          })
        : Promise.resolve(null);
      const [quotes, payments, events, otps, address, review, counterpart, photoUrls, scheduleResult, revisionsEnabled, businessContext, coinPreview] = await Promise.all([
        quotesRead,
        readOnlyStaff ? Promise.resolve([] as Payment[]) : api.getPayments(id),
        api.getEvents(id).catch(() => [] as BookingEvent[]),
        isCustomer ? api.getBookingOtps(id) : Promise.resolve(null),
        api.getBookingAddress(id),
        api.getReviewForBooking(id).catch(() => null),
        api.getProfileName(isCustomer ? booking.provider_id : booking.customer_id),
        api.signedPhotoUrls(booking.photos).catch(() => []),
        api.listPaymentSchedule(id).then(
          (paymentSchedule) => ({ paymentSchedule, error: null }),
          (caught: Error) => ({ paymentSchedule: null, error: caught.message }),
        ),
        creatorRevisionsEnabled().catch(() => false),
        isCustomer || !isDemoMode
          ? Promise.resolve(null)
          : getMyProviderBusinessContext(booking.provider_id).catch(() => null),
        coinPreviewRead,
      ]);
      if (!guard.isCurrent()) return;
      const businessRole = isCustomer
        ? null
        : isDemoMode
          ? (businessContext?.business_role ?? null)
          : serverCapabilities?.viewer_role === 'provider_owner'
            ? 'owner'
            : serverCapabilities?.viewer_role === 'manager' || serverCapabilities?.viewer_role === 'staff'
              ? serverCapabilities.viewer_role
              : null;
      const effectiveQuotes = isDemoMode
        ? quotes.map((quote) => ({
            ...quote,
            quote_type: quote.quote_type ?? (effectiveBooking.archetype === 'fixed' ? 'package' : 'itemized'),
          }))
        : quotes;
      const sentQuote = effectiveQuotes.find((q) => q.status === 'sent') ?? null;
      const capabilities = serverCapabilities
        ?? (isDemoMode
          ? demoBookingUiCapabilities(effectiveBooking, userId, businessRole)
          : unavailableBookingUiCapabilities(
              effectiveBooking,
              userId,
              !!sentQuote && getQuoteApprovalMode(effectiveBooking, sentQuote) !== null,
            ));
      if (!guard.isCurrent()) return;
      setData({
        contextKey,
        booking: effectiveBooking as CreatorRevisionBooking,
        quotes: effectiveQuotes,
        payments,
        events,
        otps,
        address,
        review,
        counterpart,
        photoUrls,
        coinPreview,
        paymentSchedule: scheduleResult.paymentSchedule,
        paymentScheduleError: scheduleResult.error,
        creatorRevisionsEnabled: revisionsEnabled,
        businessRole,
        capabilities,
        capabilityReadAvailable,
      });
      setLoadError(null);
      setLastSuccessfulAt({ contextKey, at: Date.now() });
    } catch (e) {
      if (!guard.isCurrent()) return;
      setLoadError({ contextKey, message: (e as Error).message });
    }
  }, [contextKey, id, userId]);

  const { refresh, refreshing, backgroundLoading } = useEntityRefresh(load, {
    contextKey,
    enabled: Boolean(id && userId),
    intervalMs: null,
  });
  const visibleData = data?.contextKey === contextKey ? data : null;
  const currentAdminCapabilities = adminCapabilities?.contextKey === contextKey
    ? adminCapabilities.value
    : null;
  const currentError = loadError?.contextKey === contextKey ? loadError.message : null;
  const currentLastRead = lastSuccessfulAt?.contextKey === contextKey ? lastSuccessfulAt.at : null;

  useEffect(() => {
    setData(null);
    setAdminCapabilities(null);
    setLoadError(null);
    setLastSuccessfulAt(null);
    setActionError(null);
    setBusy(false);
    setOtp('');
    setOtpMsg(null);
    setDisputeOpen(false);
    setReason('');
    setUseCoins(true);
    setRevisionSheetOpen(false);
    setRevisionNote('');
  }, [contextKey]);

  const paymentIdsKey = visibleData?.payments.map((payment) => payment.id).sort().join(',') ?? '';
  const paymentIds = useMemo(() => paymentIdsKey ? paymentIdsKey.split(',') : [], [paymentIdsKey]);
  useEffect(() => {
    if (!id || !userId || currentAdminCapabilities) return;
    const subscribeWithPaymentIds = api.subscribeToBooking as (
      bookingId: string,
      onChange: () => void,
      paymentIds?: string[],
    ) => () => void;
    return subscribeWithPaymentIds(id, () => void refresh(), paymentIds);
  }, [currentAdminCapabilities, id, paymentIds, paymentIdsKey, refresh, userId]);

  // A live booking is the moment updates matter (acceptance, quotes, chat): ask for notification permission once.
  const liveBooking = !!visibleData && !['pending_payment', 'declined', 'expired', 'cancelled', 'closed', 'refunded'].includes(visibleData.booking.status);
  useEffect(() => {
    if (liveBooking && userId) void registerForPush(userId, { prompt: true });
  }, [liveBooking, userId]);

  const run = useCallback(
    async (fn: () => Promise<unknown>, success?: string) => {
      setBusy(true);
      setActionError(null);
      const actionContextKey = contextKey;
      try {
        await fn();
        if (contextKeyRef.current !== actionContextKey) return;
        await refresh();
        if (contextKeyRef.current !== actionContextKey) return;
        if (success) toast({ message: success, tone: 'success' });
      } catch (e) {
        if (contextKeyRef.current !== actionContextKey) return;
        haptics.error();
        setActionError((e as Error).message);
      } finally {
        if (contextKeyRef.current === actionContextKey) setBusy(false);
      }
    },
    [contextKey, refresh, toast],
  );

  const pay = useCallback(
    () =>
      run(async () => {
        if (!id) return;
        const res = await startPayment(id);
        if (res === 'paid') toast({ message: 'Payment received', tone: 'success' });
      }),
    [id, run, startPayment, toast],
  );

  if (currentAdminCapabilities) {
    const state = currentAdminCapabilities;
    return (
      <Screen
        header={<Header title="Booking · read-only" />}
        refreshing={refreshing}
        onRefresh={refresh}
      >
        {currentLastRead != null ? (
          <Card gap={t.spacing.xs}>
            {currentError ? <InlineAlert message={`Refresh failed; showing the last successful booking read. ${currentError}`} /> : null}
            <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(currentLastRead)}</Text>
            {currentError ? <Button title="Retry booking refresh" size="sm" variant="outline" onPress={() => void refresh()} /> : null}
          </Card>
        ) : null}
        <StatusHeader
          status={state.status}
          copy={heroCopy({
            status: state.status,
            archetype: 'inspect_quote',
            isCustomer: false,
            viewerRole: state.viewer_role,
            first: 'the booking owner',
            visitFee: 0,
            startCode: null,
            endCode: null,
            changeOrderOpen: false,
            cancelledReason: null,
            defaultStatusLabel: statusLabel[state.status],
            closureReason: state.closure_reason,
          })}
          events={[]}
          archetype="inspect_quote"
          actionError={null}
          bookingId={state.booking_id}
          isCustomer={false}
          paymentSchedule={[]}
          scheduleLoading={false}
          scheduleError={null}
          onRetry={() => void refresh()}
          onPayDue={() => undefined}
          paying={false}
        />
        <Text variant="footnote" color="muted">
          This view contains only the authorized booking status and safe action eligibility. No action is available to administrators here.
        </Text>
      </Screen>
    );
  }

  if (!visibleData || !userId) {
    return (
      <Screen header={<Header title="Booking" />}>
        {currentError ? (
          <ErrorState message={currentError} onRetry={() => void refresh()} />
        ) : (
          <>
            <Skeleton height={150} radius={t.radii.lg} />
            <Skeleton height={110} radius={t.radii.lg} />
            <Skeleton height={200} radius={t.radii.lg} />
          </>
        )}
      </Screen>
    );
  }

  const { booking, quotes, payments, otps, review } = visibleData;
  const capabilities = visibleData.capabilities;
  const s = booking.status;
  const reviewAction = reviewActionFor(capabilities);
  const isCustomer = capabilities.viewer_role === 'customer' && booking.customer_id === userId;
  const isProviderOwner = capabilities.viewer_role === 'provider_owner';
  const canManageQuotes = capabilities.can_manage_quotes;
  const quoteEditorMode = getQuoteEditorMode(booking, quotes);
  const revisionsAllowed = booking.revisions_allowed ?? 2;
  const revisionsUsed = booking.revisions_used ?? 0;
  const revisionsLeft = Math.max(0, revisionsAllowed - revisionsUsed);
  const deliveryReview = booking.archetype === 'proposal' && booking.delivery_status === 'submitted';
  const canRequestRevision =
    capabilities.can_request_revision
    && isCustomer
    && visibleData.creatorRevisionsEnabled
    && s === 'completion_requested'
    && booking.archetype === 'proposal'
    && booking.delivery_status === 'submitted'
    && revisionsLeft > 0;
  const canReportPaymentDefault = capabilities.can_report_payment_default;
  const revisionRequestEvent = visibleData.events.slice().reverse().find(
    (event) => event.to_status === 'delivery_pending' && event.note?.startsWith('revision requested: '),
  );
  const providerRevisionNote = revisionRequestEvent?.note?.replace(/^revision requested:\s*/, '') ?? '';
  const isTimeBased = booking.archetype === 'time_based';
  // Proposal, fixed and pay-per-session bookings pay every obligation due now (e.g. advance + platform fee) in one payment.
  const requiresSchedule = booking.archetype === 'proposal' || booking.archetype === 'fixed' || isTimeBased;
  const scheduleUnavailable = requiresSchedule && visibleData.paymentSchedule === null;
  const scheduled = requiresSchedule && (visibleData.paymentSchedule?.length ?? 0) > 0;
  const dueNow = (visibleData.paymentSchedule ?? []).filter((row) => row.status === 'due').reduce((sum, row) => sum + row.amount, 0);
  const first = visibleData.counterpart.split(' ')[0] ?? visibleData.counterpart;
  // Net of partial refunds (e.g. a change order that lowered the total), matching the server's amount owed.
  const paid = payments
    .filter((p) => p.status === 'paid')
    .reduce((acc, p) => acc + p.amount - (p.refunds ?? []).filter((r) => r.status !== 'failed').reduce((sum, r) => sum + r.amount, 0), 0);
  const coinPaid = payments
    .filter((p) => p.status === 'paid' && p.funding_source === 'coins')
    .reduce((acc, p) => acc + p.amount, 0);
  const openQuote = quotes.find((q) => q.status === 'sent') ?? null;
  const pendingPaymentQuote = quotes.find((q) => q.status === 'approved_pending_payment') ?? null;
  const approvedQuote = quotes.find((q) => q.id === booking.approved_quote_id) ?? null;
  const openQuoteMode = openQuote ? getQuoteApprovalMode(booking, openQuote) : null;
  const coinPreviewState = visibleData.coinPreview ? coinRedemptionPreviewState(visibleData.coinPreview) : null;
  const coinCanRedeem = openQuoteMode === 'itemized' && (coinPreviewState?.canRedeem ?? false);
  const coinDiscountPreview = coinCanRedeem
    ? (useCoins ? visibleData.coinPreview?.maximum_paise ?? 0 : 0)
    : coinPreviewState?.appliedPaise ?? 0;
  const shownQuoteIds = new Set([openQuote?.id, pendingPaymentQuote?.id].filter(Boolean));
  const typical = typicalRange(booking.categories?.slug);
  const customerRespondsToQuote = isCustomer
    && capabilities.can_respond_to_quote
    && !!openQuote
    && openQuoteMode !== null;
  const dueForPending = pendingPaymentQuote
    ? amountDue({ quoteTotal: pendingPaymentQuote.total, visitFee: booking.visit_fee, platformFee: booking.platform_fee, alreadyPaid: paid })
    : 0;
  const pendingQuotePayable = !!pendingPaymentQuote
    && capabilities.payable_quote_id === pendingPaymentQuote.id;
  const canRetryPendingQuotePayment = pendingPaymentQuote
    ? capabilities.can_pay_pending_quote
      && pendingQuotePayable
      && canPayPendingQuoteWithoutSchedule(booking, pendingPaymentQuote.id, visibleData.paymentSchedule ?? [])
    : false;
  const deliveryFooterAction = deliveryReview
    ? selectDeliveryFooterAction(capabilities, dueNow, scheduleUnavailable)
    : 'none';

  // ---------- actions ----------
  const submitRevisionRequest = () => {
    const note = revisionNote.trim();
    if (!canRequestRevision || note.length < 5 || note.length > 1000) return;
    void run(async () => {
      await requestCreatorRevision(booking.id, note);
      setRevisionSheetOpen(false);
      setRevisionNote('');
    }, 'Changes requested');
  };

  const cancel = async () => {
    let message = cancellationPreviewCopy(null);
    try {
      message = cancellationPreviewCopy(await api.previewCancellation(booking.id));
    } catch {
      message = cancellationPreviewCopy(null);
    }
    const ok = await confirm({
      title: 'Cancel this booking?',
      message,
      confirmLabel: 'Cancel booking',
      cancelLabel: 'Keep booking',
      destructive: true,
    });
    if (ok) void run(() => api.cancelBooking(booking.id), 'Booking cancelled');
  };

  const approve = (quote: Quote) =>
    run(async () => {
      const mode = getQuoteApprovalMode(booking, quote);
      if (!mode) throw new Error('This quote is not supported for this booking.');
      const res = mode === 'fixed_addons'
        ? await approveFixedChangeOrder(booking.id, quote.id)
        : await api.approveQuote(
            booking.id,
            quote.id,
            useCoins && (visibleData.coinPreview?.maximum_paise ?? 0) > 0,
          );
      if (res.amount_due > 0) await startPayment(booking.id);
    }, 'Quote approved');

  const reject = async (quote: Quote) => {
    if (getQuoteApprovalMode(booking, quote) !== 'itemized') return;
    const initial = s === 'quote_sent';
    const ok = await confirm({
      title: initial ? 'Decline the quote?' : 'Decline the change order?',
      message: initial
        ? `The job will close and your visit fee is paid to ${first} for the inspection.`
        : 'Work continues on the already-approved scope.',
      confirmLabel: 'Decline',
      destructive: true,
    });
    if (ok) void run(() => api.rejectQuote(booking.id, quote.id), 'Quote declined');
  };

  const submitOtp = async (value = otp) => {
    if (value.length !== 4) return;
    const arriving = s === 'en_route' || (isTimeBased && s === 'accepted');
    const proposalStart = s === 'confirmed' && booking.archetype === 'proposal';
    setOtpBusy(true);
    setOtpMsg(null);
    try {
      const res = proposalStart
        ? await api.startProposalBooking(booking.id, value)
        : arriving ? await api.arrive(booking.id, value) : await api.completeBooking(booking.id, value);
      if (res.ok) {
        haptics.success();
        setOtp('');
        void run(async () => undefined, arriving ? 'Arrival confirmed' : 'Job completed');
      } else {
        haptics.error();
        setOtpMsg(
          res.error === 'locked'
            ? 'Locked after 5 wrong attempts. Ask the customer to generate a new code.'
            : `Wrong code. ${res.attempts_left ?? 0} attempts left.`,
        );
      }
    } catch (e) {
      setOtpMsg((e as Error).message);
    } finally {
      setOtpBusy(false);
    }
  };

  const openEditor = (changeOrder: boolean) =>
    router.push({ pathname: '/quote/[bookingId]', params: { bookingId: booking.id, changeOrder: changeOrder ? '1' : '0' } });
  const navigate =
    !isCustomer && visibleData.address?.lat != null && visibleData.address?.lng != null
      ? () =>
          Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${visibleData.address!.lat},${visibleData.address!.lng}`).catch(() =>
            toast({ message: 'Could not open maps.', tone: 'error' }),
          )
      : null;

  // ---------- sticky footer ----------
  let footer: ReactNode;
  if (isCustomer) {
    if (customerRespondsToQuote && capabilities.can_respond_to_quote && openQuote) {
      const previewDiscount = openQuoteMode === 'itemized' && useCoins && coinCanRedeem
        ? visibleData.coinPreview?.maximum_paise ?? 0
        : 0;
      const appliedCoinDiscount = openQuoteMode === 'itemized' && !coinCanRedeem
        ? coinPreviewState?.appliedPaise ?? 0
        : 0;
      const due = openQuoteMode === 'fixed_addons'
        ? Math.max(0, requiredTotal(openQuote.total, booking.visit_fee, booking.platform_fee) - paid)
        : customerDueNow(
            requiredTotal(openQuote.total, booking.visit_fee, booking.platform_fee),
            Math.max(0, paid - coinPaid),
            previewDiscount + appliedCoinDiscount,
          );
      footer = (
        <AmountFooter label={openQuote.is_change_order ? 'Extra to pay' : 'To pay now'} amount={due}>
          <Button title={due > 0 ? 'Approve & pay' : 'Approve'} onPress={() => void approve(openQuote)} loading={busy} size="lg" style={{ flex: 1 }} />
        </AmountFooter>
      );
    } else if (pendingPaymentQuote && dueForPending > 0 && canRetryPendingQuotePayment && !scheduleUnavailable) {
      footer = (
        <AmountFooter label="Balance due" amount={dueForPending}>
          <Button
            title={pendingPaymentQuote.is_change_order ? 'Pay extra' : 'Pay to start work'}
            leftIcon="lock-closed"
            onPress={() => void pay()}
            loading={busy}
            size="lg"
            style={{ flex: 1 }}
          />
        </AmountFooter>
      );
    } else if (s === 'pending_payment' && capabilities.can_pay_due && !scheduleUnavailable) {
      footer = (
        <AmountFooter label={scheduled ? 'Due now' : isTimeBased ? 'Session payment' : 'Visit fee'} amount={scheduled ? dueNow : isTimeBased ? booking.total_amount ?? 0 : booking.visit_fee}>
          <Button title={isTimeBased ? 'Pay session' : scheduled ? 'Pay & confirm' : 'Pay & send request'} leftIcon="lock-closed" onPress={() => void pay()} loading={busy} size="lg" style={{ flex: 1 }} />
        </AmountFooter>
      );
    } else if (s === 'completion_requested') {
      if (booking.archetype === 'proposal' && booking.delivery_status === 'submitted' && deliveryFooterAction === 'accept') {
        footer = (
          <Button title="Accept delivery" leftIcon="checkmark-done" size="lg" fullWidth loading={busy}
            onPress={() => void run(() => api.acceptDelivery(booking.id), 'Delivery accepted')} />
        );
      } else if (booking.archetype === 'proposal' && booking.delivery_status === 'submitted' && deliveryFooterAction === 'pay') {
        footer = (
          <AmountFooter label="Final milestone due" amount={dueNow}>
            <Button title="Pay final milestone" leftIcon="lock-closed" onPress={() => void pay()} loading={busy} size="lg" style={{ flex: 1 }} />
          </AmountFooter>
        );
      } else if (booking.archetype !== 'proposal' && capabilities.can_confirm_completion) {
        footer = (
          <Button
            title="Confirm job done"
            leftIcon="checkmark-done"
            size="lg"
            fullWidth
            loading={busy}
            onPress={() => void run(() => api.confirmCompletion(booking.id), 'Job marked complete')}
          />
        );
      }
    }
  } else if (isProviderOwner && s === 'accepted' && capabilities.can_start_trip) {
    footer = (
      <Button
        title={isTimeBased ? 'Verify session start code' : 'Start trip'}
        leftIcon={isTimeBased ? 'key-outline' : 'navigate'}
        size="lg"
        fullWidth
        disabled={isTimeBased && otp.length !== 4}
        loading={otpBusy || busy}
        onPress={() => isTimeBased ? void submitOtp() : void run(() => api.startTrip(booking.id), 'Customer notified you are on the way')}
      />
    );
  } else if (isProviderOwner && s === 'confirmed' && booking.archetype === 'proposal' && capabilities.can_verify_start) {
    footer = (
      <Button
        title="Enter start code"
        leftIcon="keypad-outline"
        size="lg"
        fullWidth
        disabled={otp.length !== 4}
        loading={otpBusy || busy}
        onPress={() => void submitOtp()}
      />
    );
  } else if (isProviderOwner && capabilities.can_begin_delivery && s === 'in_progress' && booking.archetype === 'proposal' && booking.delivery_status === 'pending') {
    footer = (
      <Button title="Begin deliverables" size="lg" fullWidth loading={busy}
        onPress={() => void run(() => api.beginDelivery(booking.id), 'Deliverables opened')} />
    );
  } else if (isProviderOwner && capabilities.can_submit_delivery && s === 'delivery_pending' && booking.archetype === 'proposal') {
    footer = <Button title="Submit delivery" size="lg" fullWidth onPress={() => router.push({ pathname: '/proposal-delivery/[id]', params: { id: booking.id } })} />;
  } else if (isProviderOwner && (
    (s === 'en_route' && capabilities.can_verify_start)
    || (s === 'completion_requested' && !deliveryReview && capabilities.can_verify_completion)
  )) {
    footer = (
      <Button
        title={s === 'en_route' ? 'Verify start code' : 'Verify completion code'}
        size="lg"
        fullWidth
        disabled={otp.length !== 4}
        loading={otpBusy || busy}
        onPress={() => void submitOtp()}
      />
    );
  } else if (canManageQuotes && s === 'inspecting' && quoteEditorMode === 'itemized') {
    footer = <Button title="Create quote" leftIcon="receipt-outline" size="lg" fullWidth onPress={() => openEditor(false)} />;
  } else if (isProviderOwner && s === 'in_progress' && capabilities.can_request_completion) {
    footer = (
      <Button
        title="Request completion"
        leftIcon="checkmark-done"
        size="lg"
        fullWidth
        disabled={!!openQuote || !!pendingPaymentQuote}
        loading={busy}
        onPress={() => void run(() => api.requestCompletion(booking.id), 'Customer asked to confirm')}
      />
    );
  }

  // ---------- secondary actions at the bottom (cancel / report) ----------
  const cancelAction = isCustomer && capabilities.can_cancel && !capabilities.can_cancel_delivery
    ? s === 'awaiting_payment' ? 'Cancel job' : 'Cancel booking'
    : null;
  const canReport = isCustomer
    && capabilities.can_dispute
    && !(booking.archetype === 'proposal' && s === 'delivery_pending');

  const startCode = otps?.start_otp ?? null;
  const endCode = otps?.end_otp ?? null;
  const hero = heroCopy({
    status: s,
    archetype: booking.archetype ?? 'inspect_quote',
    isCustomer,
    first,
    visitFee: booking.visit_fee,
    startCode,
    endCode,
    changeOrderOpen: s === 'in_progress' && openQuoteMode !== null,
    cancelledReason: booking.cancelled_reason,
    defaultStatusLabel: statusLabel[s],
    deliveryReview,
    viewerRole: capabilities.viewer_role,
    deliveryReviewDeadlineAt: capabilities.delivery_review_deadline_at,
    closureReason: capabilities.closure_reason,
    startWindowOpen: capabilities.start_window_open,
    startWindowReason: capabilities.start_window_reason,
    startOpensAt: capabilities.start_opens_at,
    serverNow: capabilities.server_now,
    brandName: brandIdentity.displayName,
  });
  const pro = booking.providers;
  const helpItems: HelpItem[] = [
    {
      key: 'help',
      title: 'Get help with this booking',
      subtitle: 'Ask support a question',
      icon: 'help-buoy-outline',
      onPress: () => router.push({ pathname: '/support/new', params: { bookingId: booking.id } }),
    },
    { key: 'safety', title: 'Safety & guarantee', icon: 'shield-checkmark-outline', onPress: () => router.push({ pathname: '/info/[topic]', params: { topic: 'safety' } }) },
  ];
  if (canReport && !disputeOpen) {
    helpItems.push({
      key: 'report',
      title: 'Report a problem',
      subtitle: 'Pauses payment to the pro while support reviews',
      icon: 'flag-outline',
      onPress: () => setDisputeOpen(true),
    });
  }
  if (cancelAction) helpItems.push({ key: 'cancel', title: cancelAction, icon: 'close-circle-outline', destructive: true, onPress: () => void cancel() });
  const cancelSection = (
    <CancelSection
      items={helpItems}
      busy={busy}
      booking={booking}
      capabilities={capabilities}
      onRefresh={refresh}
      showDeliverySummary={!bookingLayoutEnabled}
    />
  );

  const revisionAction = canRequestRevision ? (
    <DeliverySection
      placement="request"
      theme={t}
      revisionsLeft={revisionsLeft}
      busy={busy}
      onOpen={() => {
        setRevisionNote('');
        setRevisionSheetOpen(true);
      }}
    />
  ) : null;
  const currentDelivery = (
    <>
      {bookingLayoutEnabled && booking.archetype === 'proposal' && (isCustomer || isProviderOwner) ? (
        <DeliverySection
          placement="current"
          theme={t}
          deliveryDueAt={booking.delivery_due_at ?? null}
          revisionsAllowed={booking.revisions_allowed ?? 1}
          revisionsUsed={booking.revisions_used ?? 0}
        />
      ) : null}
      {booking.archetype === 'proposal'
        && (isCustomer || isProviderOwner)
        && (booking.delivery_links?.length ?? 0) > 0 ? (
        <DeliverySection
          placement="delivered"
          links={booking.delivery_links ?? []}
          submittedAt={booking.delivery_submitted_at ?? null}
          onOpenLink={(url) => {
            void Linking.openURL(url).catch(() =>
              toast({ message: 'Could not open delivered work.', tone: 'error' }),
            );
          }}
        />
      ) : null}
      {bookingLayoutEnabled ? revisionAction : null}
    </>
  );
  const currentCode = (
    <>
      {isCustomer && (s === 'accepted' || s === 'en_route' || (s === 'confirmed' && booking.archetype === 'proposal')) ? (
        <OtpCard
          title="Start code"
          hint={
            booking.archetype === 'proposal'
              ? `Share only when ${first} starts the work (at the shoot or event, or on call for remote work).`
              : `Share only when ${first} is at your door.`
          }
          code={startCode}
          locked={!!otps?.start_locked}
          onRegenerate={() => void run(() => api.regenerateOtp(booking.id, 'start'), 'New code generated')}
        />
      ) : null}
      {isCustomer && s === 'completion_requested' && !deliveryReview ? (
        <OtpCard
          title="Completion code"
          hint="Share only if you are happy with the work. The recorded payment and completion status are shown below."
          code={endCode}
          locked={!!otps?.end_locked}
          onRegenerate={() => void run(() => api.regenerateOtp(booking.id, 'end'), 'New code generated')}
        />
      ) : null}
      {bookingLayoutEnabled && canShowProviderOtp(s, booking.archetype, isTimeBased, capabilities) ? (
        <ProviderOtpCard
          status={s}
          archetype={booking.archetype}
          isTimeBased={isTimeBased}
          theme={t}
          first={first}
          otp={otp}
          otpMsg={otpMsg}
          onSetOtp={setOtp}
          onSetOtpMsg={setOtpMsg}
          onSubmitOtp={submitOtp}
        />
      ) : null}
    </>
  );
  const customerQuote = customerRespondsToQuote && openQuote ? (
    <View style={{ gap: t.spacing.xs }}>
      {openQuoteMode === 'itemized' && coinCanRedeem && visibleData.coinPreview && visibleData.coinPreview.maximum_paise > 0 ? (
        <Card
          gap={t.spacing.sm}
          style={{ flexDirection: 'row', alignItems: 'center' }}
          accessibilityLabel={`Use ${coinPaiseToCoins(visibleData.coinPreview.maximum_paise, { coin_paise: visibleData.coinPreview.coin_paise })} Seva Coins (${formatINR(visibleData.coinPreview.maximum_paise)})`}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="calloutStrong">
              Use {coinPaiseToCoins(visibleData.coinPreview.maximum_paise, { coin_paise: visibleData.coinPreview.coin_paise })} coins · {formatINR(visibleData.coinPreview.maximum_paise)}
            </Text>
            <Text variant="footnote" color="muted">
              Wallet: {coinPaiseToCoins(visibleData.coinPreview.balance_paise, { coin_paise: visibleData.coinPreview.coin_paise })} coins · {formatINR(visibleData.coinPreview.balance_paise)}
            </Text>
          </View>
          <Switch
            accessibilityLabel="Use Seva Coins"
            value={useCoins}
            onValueChange={setUseCoins}
            trackColor={{ false: t.colors.outline, true: t.colors.primary }}
            thumbColor={t.colors.onPrimary}
          />
        </Card>
      ) : null}
      <QuoteView
        quote={openQuote}
        visitFee={booking.visit_fee}
        platformFee={booking.platform_fee}
        alreadyPaid={paid}
        counterpartName={visibleData.counterpart}
        coinDiscountPreview={coinDiscountPreview}
        coinPaid={openQuoteMode === 'fixed_addons' ? 0 : coinPaid}
        typical={openQuote.is_change_order ? null : typical}
      />
      {openQuoteMode === 'itemized' ? (
        <Button
          title={openQuote.is_change_order ? 'Decline change order' : 'Decline quote'}
          variant="destructiveGhost"
          onPress={() => void reject(openQuote)}
          disabled={busy}
        />
      ) : (
        <InlineAlert tone="info" message="The package remains unchanged unless you approve these add-ons." />
      )}
    </View>
  ) : null;
  const pendingCustomerQuote = isCustomer && pendingPaymentQuote ? (
    <QuoteView
      quote={pendingPaymentQuote}
      visitFee={booking.visit_fee}
      platformFee={booking.platform_fee}
      alreadyPaid={paid}
      counterpartName={visibleData.counterpart}
      coinPaid={coinPaid}
      paymentState={pendingQuotePayable ? 'payable' : 'historical'}
      serverTotal={booking.total_amount}
    />
  ) : null;
  const customerReview = (
    <>
      {reviewAction === 'leave' && isCustomer && !review ? (
        <ReviewForm
          name={first}
          busy={busy}
          reviewTags={booking.categories?.review_tags ?? []}
          onSubmit={(r) => void run(() => api.submitReview(booking.id, r), 'Thanks for your review!')}
        />
      ) : null}
      {isCustomer && !review && reviewAction === null && (s === 'completed' || s === 'closed') ? (
        <Section title="Review">
          <Card>
            <Text variant="callout" color="muted">
              {reviewReadOnlyExplanation(capabilities.review_reason)}
            </Text>
          </Card>
        </Section>
      ) : null}
    </>
  );
  const earnedCoins = isCustomer && (s === 'completed' || s === 'closed') && approvedQuote ? (
    <InlineAlert
      tone="success"
      icon="sparkles-outline"
      message={`${formatINR(
        earnedCoinPaise({
          serviceValuePaise: Math.max(approvedQuote.total, booking.visit_fee),
          coinDiscountPaise: booking.coin_discount ?? 0,
          refundPaise: booking.refund_amount,
        }),
      )} Seva Coins ${s === 'closed' ? 'added to your wallet' : 'subject to the final payment and refund outcome'}.`}
    />
  ) : null;
  const actions = !deliveryReview ? (
    <ActionsRow
      status={s}
      archetype={booking.archetype}
      quoteEditorMode={canManageQuotes ? quoteEditorMode : null}
      isCustomer={isCustomer}
      isTimeBased={isTimeBased}
      capabilities={capabilities}
      theme={t}
      otp={otp}
      otpMsg={otpMsg}
      first={first}
      onSetOtp={setOtp}
      onSetOtpMsg={setOtpMsg}
      onSubmitOtp={submitOtp}
      onOpenEditor={openEditor}
      showProviderOtp={!bookingLayoutEnabled}
    />
  ) : null;
  const paymentDefault = canReportPaymentDefault ? (
    <DeliverySection
      placement="payment-default"
      busy={busy}
      onPress={() => {
        void run(
          () => api.cancelProposalPaymentDefault(booking.id),
          'Customer payment default recorded',
        );
      }}
    />
  ) : null;
  const providerRevision = isProviderOwner && s === 'delivery_pending' && booking.archetype === 'proposal' && booking.delivery_status === 'revision_requested' ? (
    <DeliverySection placement="revision" theme={t} revisionsUsed={revisionsUsed} revisionsAllowed={revisionsAllowed} note={providerRevisionNote} />
  ) : null;
  const providerQuote = openQuote && !customerRespondsToQuote ? (
    <QuoteView quote={openQuote} visitFee={booking.visit_fee} platformFee={booking.platform_fee} alreadyPaid={paid} counterpartName={visibleData.counterpart} coinPaid={coinPaid} />
  ) : null;
  const pendingProviderQuote = pendingPaymentQuote && !isCustomer ? (
    <QuoteView
      quote={pendingPaymentQuote}
      visitFee={booking.visit_fee}
      platformFee={booking.platform_fee}
      alreadyPaid={paid}
      counterpartName={visibleData.counterpart}
      coinPaid={coinPaid}
      paymentState={pendingQuotePayable ? 'payable' : 'historical'}
      serverTotal={booking.total_amount}
    />
  ) : null;
  const details = (
    <Section title="Booking details">
      <Card gap={t.spacing.md}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <Avatar name={visibleData.counterpart} size={44} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="calloutStrong" numberOfLines={1}>
              {visibleData.counterpart}
            </Text>
            {isCustomer && pro && pro.rating_count > 0 ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Ionicons name="star" size={13} color={t.colors.star} />
                <Text variant="footnoteStrong" tabular>
                  {Number(pro.rating_avg).toFixed(1)}
                </Text>
                <Text variant="footnote" color="muted">
                  ({pro.rating_count}) · Your pro
                </Text>
              </View>
            ) : (
              <Text variant="footnote" color="muted">
                {isCustomer ? 'Your pro' : 'Customer'}
              </Text>
            )}
          </View>
          <ChatButton bookingId={booking.id} count={unread.countFor(booking.id)} accessibilityLabel={`Chat with ${first}`} />
          {navigate ? <IconButton icon="navigate-outline" variant="neutral" accessibilityLabel="Open in Maps" onPress={() => void navigate()} /> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="lock-closed-outline" size={13} color={t.colors.muted} />
          <Text variant="caption" color="muted" style={{ flex: 1 }}>
            Phone numbers stay private · use chat (masked calling coming soon)
          </Text>
        </View>
        <Divider />
        <InfoRow
          icon="location-outline"
          label="Address"
          text={
            visibleData.address?.address_line
              ? `${visibleData.address.address_line}, ${visibleData.address.area}`
              : `${visibleData.address?.area ?? '—'} · full address after you accept`
          }
        />
        <InfoRow
          icon="calendar-outline"
          label="When"
          text={bookingWhenText(booking.scheduled_at, scheduleUx, `requested ${fmt(booking.created_at)}`)}
        />
        {booking.description ? <InfoRow icon="construct-outline" label="Issue" text={booking.description} /> : null}
        {visibleData.photoUrls.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: t.spacing.sm, paddingLeft: 30 }}>
            {visibleData.photoUrls.map((u) => (
              <Image key={u} source={{ uri: u }} style={{ width: 64, height: 64, borderRadius: t.radii.md }} contentFit="cover" accessibilityLabel="Problem photo" />
            ))}
          </ScrollView>
        ) : null}
      </Card>
    </Section>
  );
  const savedReview = isCustomer && (review || reviewAction === 'view') ? (
    <Section title="Your review">
      <Card gap={t.spacing.sm}>
        {review ? <RatingStars value={review.rating} size={18} /> : null}
        {review?.comment ? (
          <Text variant="callout" color="textSecondary">
            {review.comment}
          </Text>
        ) : review ? null : (
          <Text variant="callout" color="muted">
            {reviewReadOnlyExplanation(capabilities.review_reason)}
          </Text>
        )}
      </Card>
    </Section>
  ) : null;
  const approvedScope = approvedQuote && !shownQuoteIds.has(approvedQuote.id) ? (
    <Section title="Approved scope">
      <QuoteView quote={approvedQuote} visitFee={booking.visit_fee} platformFee={booking.platform_fee} alreadyPaid={paid} counterpartName={visibleData.counterpart} coinPaid={coinPaid} title="Quote" serverTotal={booking.total_amount} />
    </Section>
  ) : null;
  const dispute = canReport && disputeOpen ? (
    <DisputePanel
      reason={reason}
      busy={busy}
      onChangeReason={setReason}
      onBack={() => setDisputeOpen(false)}
      onSubmit={() => void run(() => api.disputeBooking(booking.id, reason.trim()), 'Dispute raised')}
    />
  ) : null;
  const readback = (
    <>
      {currentError ? <ErrorState message={currentError} onRetry={() => void refresh()} /> : null}
      {currentLastRead != null && !activityLayout ? (
        <Card gap={t.spacing.xs}>
          <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(currentLastRead)}</Text>
        </Card>
      ) : null}
      {!visibleData.capabilityReadAvailable ? (
        <InlineAlert
          tone="warning"
          message="Some booking actions are temporarily unavailable. Refresh to reload current eligibility."
        />
      ) : null}
      {!visibleData.capabilityReadAvailable ? (
        <InlineAlert
          tone="warning"
          message="Action eligibility is temporarily unavailable. This view may be read-only; refresh to retry."
        />
      ) : null}
    </>
  );
  const status = (
    <StatusHeader
      status={s}
      copy={hero}
      events={visibleData.events}
      archetype={booking.archetype}
      actionError={actionError}
      bookingId={booking.id}
      isCustomer={isCustomer && capabilities.can_pay_due}
      paymentSchedule={visibleData.paymentSchedule}
      scheduleLoading={refreshing || !!backgroundLoading}
      scheduleError={visibleData.paymentScheduleError}
      onRetry={() => void refresh()}
      onPayDue={() => void run(async () => {
        if (id) await startPayment(id);
      })}
      paying={busy}
    />
  );
  const statusWithFreshness = activityLayout && currentLastRead != null ? (
    <>
      {status}
      <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(currentLastRead)}</Text>
    </>
  ) : status;
  const sectionContent: Partial<Record<BookingDetailSection, ReactNode>> = {
    readback,
    status: statusWithFreshness,
    currentDelivery,
    currentCode,
    revisionAction,
    customerQuote,
    pendingCustomerQuote,
    customerReview,
    earnedCoins,
    actions,
    paymentDefault,
    providerRevision,
    providerQuote,
    pendingProviderQuote,
    details,
    savedReview,
    approvedScope,
    payments: <PaymentsSection payments={payments} schedules={visibleData.paymentSchedule ?? []} theme={t} viewerIsCustomer={isCustomer} paidInFull={isPaidInFull(paid, booking.total_amount)} />,
    dispute,
    help: cancelSection,
    revisionSheet: (
      <DeliverySection
        placement="sheet"
        theme={t}
        visible={revisionSheetOpen}
        onClose={() => setRevisionSheetOpen(false)}
        revisionsLeft={revisionsLeft}
        revisionNote={revisionNote}
        busy={busy}
        onChangeNote={setRevisionNote}
        onSubmit={submitRevisionRequest}
      />
    ),
  };

  return (
    <Screen
      header={<Header title={booking.categories?.name ?? 'Booking'} subtitle={`${bookingRef(booking.id)} · ${dayLabel(new Date(booking.created_at))}`} />}
      footer={footer}
      refreshing={refreshing}
      onRefresh={refresh}
    >
      {bookingDetailSectionNodes(sectionOrder, sectionContent)}
    </Screen>
  );
}

function AmountFooter({ label, amount, children }: { label: string; amount: number; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.lg }}>
      <View>
        <Text variant="caption" color="muted">
          {label}
        </Text>
        <Text variant="title2" tabular>
          {formatINR(amount)}
        </Text>
      </View>
      {children}
    </View>
  );
}

function InfoRow({ icon, label, text }: { icon: keyof typeof Ionicons.glyphMap; label: string; text: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: t.spacing.md, alignItems: 'flex-start' }}>
      <Ionicons name={icon} size={18} color={t.colors.muted} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="caption" color="muted">
          {label}
        </Text>
        <Text variant="callout" color="text">
          {text}
        </Text>
      </View>
    </View>
  );
}

const SUB_LABELS = [
  ['punctuality', 'Punctuality'],
  ['quality', 'Quality'],
  ['behaviour', 'Behaviour'],
  ['pricing', 'Fair price'],
] as const;

const RATING_WORDS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];

function DisputePanel({
  reason,
  busy,
  onChangeReason,
  onBack,
  onSubmit,
}: {
  reason: string;
  busy: boolean;
  onChangeReason: (value: string) => void;
  onBack: () => void;
  onSubmit: () => void;
}) {
  const t = useTheme();
  const reduceMotion = useReducedMotion();
  return (
    <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(200)}>
      <Card gap={t.spacing.md}>
        <View style={{ gap: 2 }}>
          <Text variant="title3">Report a problem</Text>
          <Text variant="footnote" color="muted">
            Payment to the pro is paused while our support team reviews it.
          </Text>
        </View>
        <TextArea label="What went wrong?" value={reason} onChangeText={onChangeReason} maxLength={500} />
        <View style={{ flexDirection: 'row', gap: t.spacing.md }}>
          <Button title="Back" variant="outline" onPress={onBack} style={{ flex: 1 }} />
          <Button
            title="Raise dispute"
            variant="destructive"
            disabled={!reason.trim()}
            loading={busy}
            onPress={onSubmit}
            style={{ flex: 2 }}
          />
        </View>
      </Card>
    </Animated.View>
  );
}

function ReviewForm({
  name,
  busy,
  reviewTags,
  onSubmit,
}: {
  name: string;
  busy: boolean;
  reviewTags: string[];
  onSubmit: (r: ReviewInput) => void;
}) {
  const t = useTheme();
  const reduceMotion = useReducedMotion();
  const [rating, setRating] = useState(0);
  const [sub, setSub] = useState({ punctuality: 0, quality: 0, behaviour: 0, pricing: 0 });
  const [comment, setComment] = useState('');
  const [tags, setTags] = useState<string[]>([]);

  return (
    <Card variant="elevated" gap={t.spacing.lg}>
      <View style={{ alignItems: 'center', gap: t.spacing.xs }}>
        <Text variant="title2" align="center">
          How was {name}?
        </Text>
        <RatingStars value={rating} size={36} onChange={setRating} label="Overall rating" />
        <Text variant="subheadStrong" color={rating ? 'textSecondary' : 'muted'}>
          {rating ? RATING_WORDS[rating] : 'Tap a star to rate'}
        </Text>
      </View>
      {rating > 0 ? (
        <Animated.View entering={reduceMotion ? undefined : FadeInDown.duration(220)} style={{ gap: t.spacing.lg }}>
          <View style={{ borderTopWidth: 1, borderTopColor: t.colors.border, paddingTop: t.spacing.sm }}>
            {SUB_LABELS.map(([key, label]) => (
              <View key={key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.sm }}>
                <Text variant="callout" color="textSecondary">
                  {label}
                </Text>
                <RatingStars value={sub[key]} size={22} compact onChange={(v) => setSub((x) => ({ ...x, [key]: v }))} label={label} />
              </View>
            ))}
          </View>
          {reviewTags.length ? (
            <View style={{ gap: t.spacing.sm }}>
              <Text variant="calloutStrong">What stood out? Pick up to 5</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.xs }}>
                {reviewTags.map((tag) => (
                  <Chip
                    key={tag}
                    label={tag.replaceAll('_', ' ')}
                    selected={tags.includes(tag)}
                    check
                    disabled={!tags.includes(tag) && tags.length >= 5}
                    onPress={() => setTags((current) => (current.includes(tag) ? current.filter((x) => x !== tag) : [...current, tag]))}
                  />
                ))}
              </View>
            </View>
          ) : null}
          <TextArea
            placeholder="Tell others about your experience (optional)"
            value={comment}
            onChangeText={setComment}
            maxLength={1000}
            accessibilityLabel="Review comment (optional)"
          />
        </Animated.View>
      ) : null}
      <Button
        title="Submit review"
        disabled={rating === 0}
        loading={busy}
        size="lg"
        fullWidth
        onPress={() =>
          onSubmit({
            rating,
            punctuality: sub.punctuality || undefined,
            quality: sub.quality || undefined,
            behaviour: sub.behaviour || undefined,
            pricing: sub.pricing || undefined,
            comment: comment.trim() || undefined,
            tags,
          })
        }
      />
    </Card>
  );
}
