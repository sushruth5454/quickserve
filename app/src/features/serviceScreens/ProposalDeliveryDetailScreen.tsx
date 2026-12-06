import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Button, Header, InlineAlert, Input, Screen, Section, Text, useToast } from '../../components/ui';
import * as api from '../../lib/api';
import { useFeature } from '../../lib/featureFlags';

type DeliveryLinkDraft = { title: string; url: string };

function useWorkflowLayoutEnabled(): boolean {
  try {
    const { useAppFeatureFlags } = require('../../lib/featureFlags') as typeof import('../../lib/featureFlags');
    return useAppFeatureFlags().isOn('oorva_creators_ux');
  } catch {
    return false;
  }
}

export function proposalDeliveryReadOnlyContext(status: string | null, deadline: string | null) {
  const parsedDeadline = deadline ? new Date(deadline) : null;
  return {
    status: status?.replaceAll('_', ' ') ?? 'unavailable',
    reviewDeadline: parsedDeadline && !Number.isNaN(parsedDeadline.getTime())
      ? `Customer review deadline: ${parsedDeadline.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`
      : 'Customer review deadline unavailable; check the booking for current details.',
  };
}

function useProposalDeliveryDetailController() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const toast = useToast();
  const legacyWorkflowLayoutEnabled = useWorkflowLayoutEnabled();
  const cx = useFeature('oorva_brand') && useFeature('oorva_cx_creator');
  const workflowLayoutEnabled = legacyWorkflowLayoutEnabled || cx;
  const [links, setLinks] = useState<DeliveryLinkDraft[]>([{ title: '', url: '' }]);
  const [bookingContext, setBookingContext] = useState<{ status: string | null; deadline: string | null } | null>(null);
  const [contextFailed, setContextFailed] = useState(false);
  const [contextRetry, setContextRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setBookingContext(null);
    setContextFailed(false);
    if (!workflowLayoutEnabled || !id) return () => { active = false; };

    void (async () => {
      try {
        const { getServiceBookingUiState } = await import('../merchantStaff/api');
        const capabilities = await getServiceBookingUiState(id);
        if (!active) return;
        if (!capabilities || capabilities.booking_id !== id || !capabilities.can_submit_delivery) {
          setBookingContext({ status: null, deadline: null });
          return;
        }
        const booking = await api.getBooking(id);
        if (!active) return;
        setBookingContext({
          status: booking.status,
          deadline: capabilities.delivery_review_deadline_at,
        });
      } catch {
        if (!active) return;
        if (cx) {
          setContextFailed(true);
        } else {
          setBookingContext({ status: null, deadline: null });
        }
      }
    })();

    return () => { active = false; };
  }, [id, workflowLayoutEnabled, cx, contextRetry]);

  const updateLink = (index: number, patch: Partial<DeliveryLinkDraft>) => {
    setLinks((current) => current.map((link, i) => i === index ? { ...link, ...patch } : link));
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (!id) throw new Error('Booking not found');
      if (links.length < 1 || links.length > 20) throw new Error('Submit between 1 and 20 delivery links');
      const payload = links.map((link) => ({
        title: link.title.trim() || 'Final delivery',
        url: link.url.trim(),
      }));
      if (payload.some((link) => !/^https:\/\/\S+$/.test(link.url))) {
        throw new Error('Enter a full HTTPS URL for every delivery link');
      }
      await api.submitDelivery(id, payload);
      toast({ message: 'Delivery sent to the customer', tone: 'success' });
      router.back();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return {
    links,
    busy,
    error,
    updateLink,
    submit,
    setLinks,
    bookingContext,
    workflowLayoutEnabled,
    cx,
    contextFailed,
    retryContext: () => {
      setContextFailed(false);
      setContextRetry((value) => value + 1);
    },
  };
}

export default function ProposalDeliveryDetailScreen() {
  const {
    links, busy, error, updateLink, submit, setLinks, bookingContext, workflowLayoutEnabled,
    cx, contextFailed, retryContext,
  } = useProposalDeliveryDetailController();
  const readOnlyContext = bookingContext
    ? proposalDeliveryReadOnlyContext(bookingContext.status, bookingContext.deadline)
    : null;
  const sendDisabled = busy || (cx && !bookingContext?.status);
  return (
    <Screen
      header={<Header title="Submit deliverables" />}
      footer={(
        <Button
          title="Send to customer"
          size="lg"
          fullWidth
          loading={busy}
          disabled={sendDisabled}
          onPress={() => void submit()}
        />
      )}
    >
      {error ? <InlineAlert message={error} /> : null}
      {cx && contextFailed ? (
        <InlineAlert
          tone="warning"
          title="Booking context could not load"
          message="Check your connection, then retry. Sending stays disabled until the booking loads."
          actionLabel="Retry"
          onAction={retryContext}
        />
      ) : null}
      {workflowLayoutEnabled ? (
        <Section title="Booking context">
          <Text variant="bodyStrong">Booking status: {readOnlyContext?.status ?? 'Loading'}</Text>
          <Text variant="footnote" color="muted">
            {readOnlyContext?.reviewDeadline ?? 'Review deadline loading from the booking.'}
          </Text>
        </Section>
      ) : null}
      <Section title="Delivery links">
        {links.map((link, index) => (
          <Section key={`delivery-link-${index}`} title={`Link ${index + 1}`}>
            <Input
              label="Title"
              value={link.title}
              onChangeText={(value) => updateLink(index, { title: value })}
              placeholder="Edited photos"
            />
            <Input
              label="HTTPS link"
              value={link.url}
              onChangeText={(value) => updateLink(index, { url: value })}
              autoCapitalize="none"
              keyboardType="url"
              placeholder="https://"
            />
            {links.length > 1 ? (
              <Button
                title="Remove link"
                variant="outline"
                disabled={busy}
                onPress={() => setLinks((current) => current.filter((_, i) => i !== index))}
              />
            ) : null}
          </Section>
        ))}
        <Button
          title="Add link"
          variant="outline"
          disabled={busy || links.length >= 20}
          onPress={() => setLinks((current) => current.length < 20 ? [...current, { title: '', url: '' }] : current)}
        />
        <InlineAlert
          tone="info"
          title="Use durable customer-accessible links"
          message="Do not use expiring private chat links. The booking details show the configured review deadline."
        />
      </Section>
    </Screen>
  );
}
