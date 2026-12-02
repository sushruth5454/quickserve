import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import { CategoryIcon, iconForSlug } from '../../components/CategoryIcon';
import { nextStepCopy, StatusPill, statusShort } from '../../components/status';
import { ProgressBar } from '../../components/StatusTimeline';
import { UnreadMessagesRow } from '../../components/UnreadChat';
import { Button, Card, Text } from '../../components/ui';
import { formatINR } from '../../lib/money';
import { bookingRef, scheduleLabel } from '../../lib/schedule';
import type { Booking, BookingArchetype, BookingStatus } from '../../lib/types';
import { useTheme } from '../../theme';
import { activityReceiptLabel } from '../receipts/formatReceipt';
import type { ReviewAction } from '../bookingDetail/capabilities';
import { fmtDate } from './model';

/** Authoritative customer, family, status, and action summary supplied by the segment. */
export interface ServiceBookingCardViewState {
  actor: 'customer';
  family: BookingArchetype | null;
  status: BookingStatus;
  contextSummary: string;
}

export interface ServiceBookingCardProps {
  booking: Booking;
  viewState: ServiceBookingCardViewState;
  layout: 'legacy' | 'compact';
  active: boolean;
  unreadCount: number;
  reviewAction: ReviewAction | null;
  showBookAgain: boolean;
  receiptsEnabled: boolean;
  bookAgainLabel: string;
  onOpen: () => void;
  onReview: () => void;
  onReceipt: () => void;
  onBookAgain: () => void;
}

export function ServiceBookingCard({
  booking,
  viewState,
  layout,
  active,
  unreadCount,
  reviewAction,
  showBookAgain,
  receiptsEnabled,
  bookAgainLabel,
  onOpen,
  onReview,
  onReceipt,
  onBookAgain,
}: ServiceBookingCardProps) {
  const t = useTheme();
  const done = viewState.status === 'completed' || viewState.status === 'closed';
  const categoryName = booking.categories?.name ?? 'Booking';
  const providerName = booking.providers?.profiles?.full_name ?? 'Your pro';
  const actionLabel = viewState.actor === 'customer' ? viewState.contextSummary : 'Open booking details';
  const accessibleFamily = viewState.family ? viewState.family.replace(/_/g, ' ') : 'service';
  const accessibilityLabel = `customer ${accessibleFamily} booking, ${categoryName} with ${providerName}, ${statusShort[viewState.status] ?? viewState.status.replace(/_/g, ' ')}, ${actionLabel}`;

  const historyActions = !active ? (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: t.spacing.sm,
        marginTop: 2,
      }}
    >
      {reviewAction ? (
        <Button
          title={reviewAction === 'leave' ? 'Leave review' : 'View review'}
          size="sm"
          variant="secondary"
          leftIcon={reviewAction === 'leave' ? 'star-outline' : 'eye-outline'}
          onPress={onReview}
          style={{ flexGrow: 1, flexBasis: 120, minHeight: 44 }}
        />
      ) : null}
      {showBookAgain ? (
        <Button
          title={bookAgainLabel}
          size="sm"
          variant="secondary"
          onPress={onBookAgain}
          style={{ flexGrow: 1, flexBasis: 120, minHeight: 44 }}
        />
      ) : null}
      <Button
        title={activityReceiptLabel(done, receiptsEnabled)}
        size="sm"
        variant="outline"
        leftIcon={done && receiptsEnabled ? 'receipt-outline' : 'document-text-outline'}
        onPress={onReceipt}
        style={{ flexGrow: 1, flexBasis: 120, minHeight: 44 }}
      />
    </View>
  ) : null;

  return (
    <Card onPress={onOpen} gap={layout === 'compact' ? t.spacing.sm : t.spacing.md} accessibilityLabel={accessibilityLabel}>
      {layout === 'compact' ? (
        <>
          <View style={{ flexDirection: 'row', gap: t.spacing.md, alignItems: 'flex-start' }}>
            <CategoryIcon icon={iconForSlug(booking.categories?.slug)} size={40} />
            <View style={{ flex: 1, minWidth: 0, gap: t.spacing.xs }}>
              <Text variant="bodyStrong" style={{ flexShrink: 1 }}>{categoryName}</Text>
              <Text variant="footnote" color="muted">{bookingRef(booking.id)} · {providerName}</Text>
              <View style={{ alignSelf: 'flex-start' }}><StatusPill status={viewState.status} /></View>
            </View>
          </View>
          <View
            testID="service-booking-context-summary"
            style={{
              paddingHorizontal: t.spacing.sm,
              paddingVertical: t.spacing.xs,
              borderRadius: t.radii.sm,
              backgroundColor: t.colors.surfaceAlt,
            }}
          >
            <Text variant="footnoteStrong" color="textSecondary">{actionLabel}</Text>
          </View>
          {booking.description ? <Text variant="footnote" color="textSecondary" numberOfLines={2}>{booking.description}</Text> : null}
          <UnreadMessagesRow bookingId={booking.id} count={unreadCount} />
          <AmountRow booking={booking} chevron={active} />
          {historyActions}
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: t.spacing.md, alignItems: 'center' }}>
            <CategoryIcon icon={iconForSlug(booking.categories?.slug)} size={44} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.sm }}>
                <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>{categoryName}</Text>
                <StatusPill status={viewState.status} />
              </View>
              <Text variant="footnote" color="muted" numberOfLines={1}>{bookingRef(booking.id)} · {providerName}</Text>
            </View>
          </View>
          {booking.description ? <Text variant="footnote" color="textSecondary" numberOfLines={1}>{booking.description}</Text> : null}
          <UnreadMessagesRow bookingId={booking.id} count={unreadCount} />
          {active ? (
            <View style={{ gap: 6 }}>
              <ProgressBar status={viewState.status} showLabel={false} archetype={booking.archetype} />
              {nextStepCopy[viewState.status] ? (
                <Text variant="footnoteStrong" color="textSecondary" numberOfLines={1}>{nextStepCopy[viewState.status]}</Text>
              ) : null}
            </View>
          ) : null}
          <AmountRow booking={booking} chevron={active} />
          {historyActions}
        </>
      )}
    </Card>
  );
}

function AmountRow({ booking: b, chevron }: { booking: Booking; chevron: boolean }) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: t.spacing.sm,
        paddingTop: t.spacing.sm,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: t.colors.border,
      }}
    >
      <Text variant="footnote" color="muted">
        {b.total_amount ? 'Total ' : 'Visit fee '}
        <Text variant="subheadStrong" color="text" tabular>{formatINR(b.total_amount ?? b.visit_fee)}</Text>
      </Text>
      {b.scheduled_at ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
          <Ionicons name="calendar-outline" size={14} color={t.colors.muted} />
          <Text variant="footnote" color="muted" numberOfLines={1}>{scheduleLabel(b.scheduled_at)}</Text>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
          <Text variant="footnote" color="muted" numberOfLines={1}>{fmtDate(b.created_at)}</Text>
          {chevron ? <Ionicons name="chevron-forward" size={16} color={t.colors.muted} /> : null}
        </View>
      )}
    </View>
  );
}
