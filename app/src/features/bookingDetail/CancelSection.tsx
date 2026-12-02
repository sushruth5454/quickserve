import { Ionicons } from '@expo/vector-icons';
import { Fragment, useState } from 'react';
import { View } from 'react-native';
import { Card, Button, Divider, InlineAlert, LIST_INSET, ListItem, Section, Text, TextArea, useConfirm, useToast } from '../../components/ui';
import { cancellationPreviewCopy } from '../../lib/cancellationCopy';
import * as api from '../../lib/api';
import type { Booking } from '../../lib/types';
import type { BookingUiCapabilities } from './capabilities';

export interface HelpItem {
  key: string;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  destructive?: boolean;
  subtitle?: string;
  onPress: () => void;
}

type CreatorDeadlineBooking = Omit<Booking, 'delivery_status'> & {
  delivery_due_at?: string | null;
  delivery_status?: 'not_applicable' | 'pending' | 'submitted' | 'revision_requested' | 'accepted';
  revisions_allowed?: number;
  revisions_used?: number;
};

export function CancelSection({
  items,
  busy,
  booking,
  capabilities,
  onRefresh,
  showDeliverySummary = true,
}: {
  items: HelpItem[];
  busy: boolean;
  booking: CreatorDeadlineBooking;
  capabilities: BookingUiCapabilities;
  onRefresh: () => void | Promise<void>;
  showDeliverySummary?: boolean;
}) {
  const confirm = useConfirm();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [reason, setReason] = useState('');
  const customerOwnsBooking = capabilities.viewer_role === 'customer';
  const canSeeDelivery = customerOwnsBooking || capabilities.viewer_role === 'provider_owner';
  const deliveryDueAt = canSeeDelivery && booking.archetype === 'proposal' ? booking.delivery_due_at ?? null : null;
  const canCancelOverdueDelivery = customerOwnsBooking && capabilities.can_cancel_delivery;
  const canDisputeDelivery = customerOwnsBooking
    && capabilities.can_dispute
    && booking.archetype === 'proposal'
    && booking.status === 'delivery_pending';

  const cancelOverdueDelivery = async () => {
    if (!canCancelOverdueDelivery) return;
    let message = cancellationPreviewCopy(null);
    try {
      message = cancellationPreviewCopy(await api.previewCancellation(booking.id));
    } catch {
      message = cancellationPreviewCopy(null);
    }
    const confirmed = await confirm({
      title: 'Cancel this booking?',
      message: `The delivery deadline has passed. ${message}`,
      confirmLabel: 'Cancel booking',
      cancelLabel: 'Keep booking',
      destructive: true,
    });
    if (!confirmed) return;
    setActionBusy(true);
    setError(null);
    try {
      await api.cancelBooking(booking.id, 'delivery deadline missed');
      toast({ message: 'Booking cancelled. Check Payments for the refund status.', tone: 'success' });
      await onRefresh();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setActionBusy(false);
    }
  };

  const submitDeliveryDispute = async () => {
    if (!reason.trim() || !canDisputeDelivery) return;
    setActionBusy(true);
    setError(null);
    try {
      await api.disputeBooking(booking.id, reason.trim());
      toast({ message: 'Dispute raised', tone: 'success' });
      setDisputeOpen(false);
      setReason('');
      await onRefresh();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setActionBusy(false);
    }
  };

  const c2Items = [...items];
  if (canDisputeDelivery && !disputeOpen) {
    c2Items.push({
      key: 'creator-delivery-dispute',
      title: 'Report a delivery problem',
      subtitle: 'Pauses payment to the creator while support reviews',
      icon: 'flag-outline',
      onPress: () => setDisputeOpen(true),
    });
  }
  if (canCancelOverdueDelivery) {
    c2Items.push({
      key: 'creator-delivery-overdue-cancel',
      title: 'Delivery is overdue — cancellation is available',
      icon: 'close-circle-outline',
      destructive: true,
      onPress: () => void cancelOverdueDelivery(),
    });
  }

  return (
    <>
      {error ? <InlineAlert message={error} /> : null}
      {showDeliverySummary && deliveryDueAt ? (
        <Card>
          <Text variant="bodyStrong">Delivery by {new Date(deliveryDueAt).toLocaleDateString('en-IN')}</Text>
        </Card>
      ) : null}
      {showDeliverySummary && canSeeDelivery && booking.archetype === 'proposal' ? (
        <Card>
          <Text variant="bodyStrong">Revisions included: {booking.revisions_allowed ?? 1}</Text>
          <Text variant="footnote" color="muted">Revisions used: {booking.revisions_used ?? 0}</Text>
        </Card>
      ) : null}
      {canDisputeDelivery && disputeOpen ? (
        <Card>
          <Text variant="subheadStrong">Report a delivery problem</Text>
          <Text variant="footnote" color="muted">Payment to the creator is paused while support reviews it.</Text>
          <TextArea label="What went wrong?" value={reason} onChangeText={setReason} maxLength={500} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Back" variant="outline" onPress={() => setDisputeOpen(false)} style={{ flex: 1 }} />
            <Button
              title="Raise dispute"
              variant="destructive"
              disabled={!reason.trim()}
              loading={actionBusy}
              onPress={() => void submitDeliveryDispute()}
              style={{ flex: 2 }}
            />
          </View>
        </Card>
      ) : null}
      <Section title="Help">
        <Card padding={0} gap={0}>
          {c2Items.map((h, i) => (
            <Fragment key={h.key}>
              {i > 0 ? <Divider inset={LIST_INSET} /> : null}
              <ListItem
                title={h.title}
                subtitle={h.subtitle}
                icon={h.icon}
                destructive={h.destructive}
                chevron={!h.destructive}
                onPress={busy || actionBusy ? undefined : h.onPress}
              />
            </Fragment>
          ))}
        </Card>
      </Section>
    </>
  );
}
