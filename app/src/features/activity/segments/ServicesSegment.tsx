import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { activeStatuses } from '../../../components/status';
import { Button, Card, Chip, EmptyState, ErrorState, InlineAlert, SegmentedControl, SkeletonBookingCard, Skeleton, Text, useToast } from '../../../components/ui';
import { getPayments, getProviderService, getReviewForBooking, listMyBookings, listMyBookingsPage } from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { isDemoMode } from '../../../lib/config';
import { useT } from '../../../i18n';
import { useAppFeatureFlags } from '../../../lib/featureFlags';
import { isPerfClientEfficiencyEnabled } from '../../../lib/perfClientEfficiency';
import type { Booking } from '../../../lib/types';
import { useUnread } from '../../../lib/unreadContext';
import { useTheme } from '../../../theme';
import { shouldShowPaymentReceipt } from '../../receipts/formatReceipt';
import { listMyRecurringPlans } from '../../recurring/api';
import { shouldShowRepeatPlansFilter } from '../../recurring/customerPresentation';
import { getServiceBookingUiState } from '../../merchantStaff/api';
import { demoBookingUiCapabilities, reviewActionFor, type BookingUiCapabilities, type ReviewAction } from '../../bookingDetail/capabilities';
import { ServiceBookingCard } from '../ServiceBookingCard';
import { nextActivityPlanOccurrence } from '../model';
import { bookAgainRoute, shouldShowBookAgain } from '../bookAgain';
import { fmtDate, parseActivityPlans, planFrequencyLabel, type ActivityPlanSummary } from '../model';
import type { MarkRead, RegisterRefresh } from './types';

function serviceBookingContextSummary(booking: Booking, capabilities: BookingUiCapabilities | undefined): string {
  if (!capabilities || capabilities.viewer_role !== 'customer') return 'Open booking for the latest update';
  if (booking.archetype === 'proposal' && (capabilities.can_accept_delivery || capabilities.can_request_revision)) {
    return 'Review submitted delivery';
  }
  if (capabilities.can_pay_pending_quote && capabilities.payable_quote_id) return 'Approved quote ready for payment';
  if (capabilities.can_pay_due) return booking.archetype === 'time_based' ? 'Session payment due' : 'Payment due';
  if (capabilities.can_respond_to_quote) return 'Review provider quote';
  if (capabilities.can_confirm_completion) return 'Confirm completed work';
  if (capabilities.can_report_no_show) return 'Review appointment status';
  if (capabilities.status === 'completed' || capabilities.status === 'closed') return 'Review booking history';
  return 'Open booking details';
}

const BOOKING_PAGE_SIZE = 20;

async function resolveBookingUi(rows: Booking[], userId: string | null) {
  const entries = await Promise.all(
    rows.map(async (booking) => {
      if (!userId || (!activeStatuses.includes(booking.status) && booking.status !== 'completed' && booking.status !== 'closed')) return [booking.id, null] as const;
      try {
        const capabilities = isDemoMode
          ? demoBookingUiCapabilities(booking, userId, null)
          : await getServiceBookingUiState(booking.id);
        const done = capabilities.status === 'completed' || capabilities.status === 'closed';
        const review = isDemoMode && done && capabilities.viewer_role === 'customer'
          ? await getReviewForBooking(booking.id).catch(() => null)
          : null;
        const reviewAction = done ? reviewActionFor({
          ...capabilities,
          review_id: review?.id ?? capabilities.review_id,
        }) : null;
        return [booking.id, { capabilities, reviewAction }] as const;
      } catch {
        return [booking.id, null] as const;
      }
    }),
  );
  const states: Record<string, BookingUiCapabilities> = {};
  const reviews: Record<string, ReviewAction> = {};
  for (const [bookingId, entry] of entries) {
    if (!entry) continue;
    states[bookingId] = entry.capabilities;
    if (entry.reviewAction) reviews[bookingId] = entry.reviewAction;
  }
  return { states, reviews };
}

export function ServicesSegment({ registerRefresh, markRead, bookingUxEnabled = false }: { registerRefresh: RegisterRefresh; markRead: MarkRead; bookingUxEnabled?: boolean }) {
  const t = useTheme();
  const { userId } = useAuth();
  const translate = useT();
  const toast = useToast();
  const flags = useAppFeatureFlags();
  const bookAgainEnabled = flags.isOn('book_again');
  const recurringEnabled = flags.isOn('recurring_bookings');
  const receiptsEnabled = flags.isOn('payment_receipts');
  const unread = useUnread();
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [reviewActions, setReviewActions] = useState<Record<string, ReviewAction>>({});
  const [bookingUiStates, setBookingUiStates] = useState<Record<string, BookingUiCapabilities>>({});
  const [plans, setPlans] = useState<ActivityPlanSummary[] | null>(null);
  const [tab, setTab] = useState<'active' | 'past' | 'plans'>('active');
  const [error, setError] = useState<string | null>(null);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [plansLoading, setPlansLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const loadGeneration = useRef(0);

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    setPlansLoading(true);
    setPlansError(null);
    try {
      const fetchFirstPage = async (): Promise<{ rows: Booking[]; more: boolean }> => {
        if (!isPerfClientEfficiencyEnabled()) return { rows: await listMyBookings(), more: false };
        const page = await listMyBookingsPage({ limit: BOOKING_PAGE_SIZE });
        return { rows: page.bookings, more: page.hasMore };
      };
      const [bookingResult, planResult] = await Promise.allSettled([
        fetchFirstPage(),
        listMyRecurringPlans(),
      ]);
      if (bookingResult.status === 'fulfilled') {
        const { rows: bookingRows, more } = bookingResult.value;
        setBookings(bookingRows);
        setHasMore(more);
        setLoadMoreError(null);
        setReviewActions({});
        setBookingUiStates({});
        setError(null);
        const { states, reviews } = await resolveBookingUi(bookingRows, userId);
        if (generation !== loadGeneration.current) return;
        setBookingUiStates(states);
        setReviewActions(reviews);
      } else {
        setError((bookingResult.reason as Error).message);
      }
      if (planResult.status === 'fulfilled') {
        setPlans(parseActivityPlans(planResult.value));
      } else {
        setPlansError((planResult.reason as Error).message);
      }
    } finally {
      setPlansLoading(false);
    }
  }, [userId]);

  const loadMore = async () => {
    const last = bookings?.[bookings.length - 1];
    if (!last || loadingMore || !hasMore) return;
    const generation = loadGeneration.current;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const page = await listMyBookingsPage({
        limit: BOOKING_PAGE_SIZE,
        before: { createdAt: last.created_at, id: last.id },
      });
      const { states, reviews } = await resolveBookingUi(page.bookings, userId);
      if (generation !== loadGeneration.current) return;
      setBookings((prev) => [...(prev ?? []), ...page.bookings]);
      setBookingUiStates((prev) => ({ ...prev, ...states }));
      setReviewActions((prev) => ({ ...prev, ...reviews }));
      setHasMore(page.hasMore);
    } catch (err) {
      setLoadMoreError((err as Error).message);
    } finally {
      setLoadingMore(false);
    }
  };

  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => registerRefresh(load), [load, registerRefresh]);

  const statusFor = (booking: Booking) => bookingUiStates[booking.id]?.status ?? booking.status;
  const active = (bookings ?? []).filter((booking) => activeStatuses.includes(statusFor(booking)));
  const past = (bookings ?? []).filter((booking) => !activeStatuses.includes(statusFor(booking)));
  const list = tab === 'active' ? active : past;
  const showPlansFilter = shouldShowRepeatPlansFilter(
    recurringEnabled,
    plans?.length ?? 0,
    plans === null || plansLoading || !!plansError,
  );
  useEffect(() => {
    if (tab === 'plans' && !showPlansFilter) setTab('active');
  }, [tab, showPlansFilter]);
  const open = (booking: Booking, options?: { review?: boolean }) => {
    void markRead('booking', booking.id).catch(() => undefined);
    router.push({
      pathname: '/booking/[id]',
      params: options?.review ? { id: booking.id, review: '1' } : { id: booking.id },
    });
  };
  const openReceipt = async (booking: Booking) => {
    try {
      const payment = (await getPayments(booking.id))
        .filter((item) => shouldShowPaymentReceipt(true, item))
        .at(-1);
      if (payment) {
        router.push({ pathname: '/receipt/[paymentId]', params: { paymentId: payment.id } });
        return;
      }
    } catch {
      // Keep booking details available if receipt lookup is temporarily unavailable.
    }
    open(booking);
  };
  const openBookAgain = async (booking: Booking) => {
    if (!shouldShowBookAgain(booking, bookAgainEnabled)) return;
    try {
      const service = await getProviderService(booking.provider_service_id);
      const target = bookAgainRoute(booking, service.active);
      if (target) router.push(target);
    } catch (error) {
      toast({
        message: error instanceof Error ? error.message : translate('error.generic'),
        tone: 'error',
      });
    }
  };

  return (
    <>
      <SegmentedControl
        options={[
          { value: 'active', label: 'Active', badge: active.length || undefined },
          { value: 'past', label: 'Past' },
          ...(showPlansFilter ? [{ value: 'plans' as const, label: bookingUxEnabled ? 'Plans' : 'Repeat plans', badge: plans?.length || undefined }] : []),
        ]}
        value={tab}
        onChange={setTab}
        accessibilityLabel={bookingUxEnabled ? 'Service activity filter. Plans means repeat plans.' : 'Service activity filter'}
      />
      {tab !== 'plans' && error && !!bookings?.length ? (
        <InlineAlert
          tone="danger"
          title="Could not refresh bookings"
          message={error}
          actionLabel="Retry"
          onAction={() => void load()}
        />
      ) : null}
      {tab !== 'plans' && loadMoreError ? (
        <InlineAlert
          tone="danger"
          title="Could not load more bookings"
          message={loadMoreError}
          actionLabel="Retry"
          onAction={() => void loadMore()}
        />
      ) : null}
      {tab === 'plans' && plansError && !!plans?.length ? (
        <InlineAlert
          tone="danger"
          title="Could not refresh repeat plans"
          message={plansError}
          actionLabel="Retry"
          onAction={() => void load()}
        />
      ) : null}
      {tab === 'plans' ? (
        plansError && !plans?.length ? (
          <ErrorState message={plansError} onRetry={() => void load()} />
        ) : !plans ? (
          Array.from({ length: 2 }).map((_, index) => <Skeleton key={index} height={94} radius={t.radii.lg} />)
        ) : plans.length === 0 ? (
          <EmptyState icon="repeat-outline" title="No repeat plans yet" message="Repeat service requests you create will appear here." />
        ) : (
          plans.map((item) => {
            const nextVisit = nextActivityPlanOccurrence(item);
            return (
              <Card
                key={item.plan.id}
                onPress={() => router.push({ pathname: '/recurring/[id]', params: { id: item.plan.id } })}
                gap={t.spacing.sm}
                accessibilityLabel={`${planFrequencyLabel(item.plan)}, ${item.plan.status}`}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: t.spacing.sm }}>
                  <Text variant="bodyStrong" style={{ flex: 1 }}>{planFrequencyLabel(item.plan)}</Text>
                  <Chip label={item.plan.status.replace(/_/g, ' ')} />
                </View>
                <Text variant="footnote" color="muted">Provider response: {item.plan.provider_acceptance.replace(/_/g, ' ')}</Text>
                {nextVisit ? <Text variant="footnote" color="textSecondary">Next visit · {fmtDate(nextVisit.scheduled_at)}</Text> : null}
              </Card>
            );
          })
        )
      ) : error && !bookings ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : !bookings ? (
        Array.from({ length: 4 }).map((_, index) => <SkeletonBookingCard key={index} />)
      ) : list.length === 0 && !hasMore ? (
        <EmptyState
          icon={tab === 'active' ? 'calendar-outline' : 'time-outline'}
          title={tab === 'active' ? 'No active bookings' : 'No past bookings yet'}
          message={tab === 'active' ? 'Book a verified pro in under a minute.' : 'Completed and cancelled bookings will show up here.'}
          actionLabel={tab === 'active' ? 'Find a service' : undefined}
          onAction={() => router.navigate('/')}
        />
      ) : (
        <>
          {list.map((booking, index) => {
            const viewState = bookingUiStates[booking.id];
            const status = viewState?.status ?? booking.status;
            const done = status === 'completed' || status === 'closed';
            return (
              <Animated.View key={booking.id} entering={FadeInDown.delay(Math.min(index, 6) * 30).duration(240)}>
                <ServiceBookingCard
                  booking={booking}
                  viewState={{
                    actor: 'customer',
                    family: booking.archetype ?? null,
                    status,
                    contextSummary: serviceBookingContextSummary(booking, viewState),
                  }}
                  layout={bookingUxEnabled ? 'compact' : 'legacy'}
                  active={tab === 'active'}
                  unreadCount={unread.countFor(booking.id)}
                  reviewAction={reviewActions[booking.id] ?? null}
                  showBookAgain={shouldShowBookAgain(booking, bookAgainEnabled)}
                  receiptsEnabled={receiptsEnabled}
                  bookAgainLabel={translate('booking.bookAgain')}
                  onOpen={() => open(booking)}
                  onReview={() => open(booking, { review: true })}
                  onReceipt={() => done && receiptsEnabled ? void openReceipt(booking) : open(booking)}
                  onBookAgain={() => void openBookAgain(booking)}
                />
              </Animated.View>
            );
          })}
          {hasMore ? (
            <Button
              title="Load more"
              variant="secondary"
              loading={loadingMore}
              onPress={() => void loadMore()}
              fullWidth
              accessibilityLabel="Load more bookings"
            />
          ) : null}
        </>
      )}
    </>
  );
}
