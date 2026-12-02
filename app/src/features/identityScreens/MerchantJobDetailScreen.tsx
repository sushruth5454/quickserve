import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { StatusPill, statusLabel } from '../../components/status';
import { Button, Card, Header, InlineAlert, Screen, Skeleton, Text, TextArea, useConfirm, useToast } from '../../components/ui';
import * as api from '../../lib/api';
import { isDemoMode } from '../../lib/config';
import { useAuth } from '../../lib/auth';
import { scheduleLabel } from '../../lib/schedule';
import type { Booking, BookingAddress, Message } from '../../lib/types';
import { useUnread } from '../../lib/unreadContext';
import { useTheme } from '../../theme';
import { getServiceBookingUiState } from '../merchantStaff/api';
import {
  demoBookingUiCapabilities,
  type BookingUiCapabilities,
} from '../bookingDetail/capabilities';

interface MerchantJobState {
  scope: string;
  booking: Booking | null;
  address: BookingAddress | null;
  messages: Message[];
  capabilities: BookingUiCapabilities | null;
  body: string;
  loading: boolean;
  busy: boolean;
  actionBusy: boolean;
  error: string | null;
}

function emptyState(scope: string, loading = false, error: string | null = null): MerchantJobState {
  return {
    scope,
    booking: null,
    address: null,
    messages: [],
    capabilities: null,
    body: '',
    loading,
    busy: false,
    actionBusy: false,
    error,
  };
}

function reconcileMessages(current: Message[], incoming: Message[]): Message[] {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id),
  );
}

const MAX_TIMEOUT_MS = 2_147_000_000;
// Keep terminal chat behavior aligned with send_booking_message's existing server contract.
const CHAT_CLOSED_STATUSES: Booking['status'][] = ['pending_payment', 'declined', 'expired', 'cancelled'];

function useMerchantJobDetailController() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { userId } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const unread = useUnread();
  const { markRead, setActiveChat, activeChat } = unread;
  const scope = `merchant-job:${id ?? ''}:${userId ?? ''}`;
  const [storedState, setStoredState] = useState<MerchantJobState | null>(null);
  const scopeRef = useRef(scope);
  const focusedRef = useRef(false);
  const requestGeneration = useRef(0);
  const reloadRef = useRef<(() => Promise<void>) | null>(null);
  scopeRef.current = scope;

  const state = storedState?.scope === scope
    ? storedState
    : emptyState(scope, Boolean(id && userId), userId ? null : 'Sign in to view this booking.');

  const updateState = useCallback((key: string, update: (current: MerchantJobState) => MerchantJobState) => {
    setStoredState((current) => current?.scope === key ? update(current) : current);
  }, []);

  useFocusEffect(useCallback(() => {
    if (!id || !userId) {
      setStoredState(emptyState(scope, false, userId ? 'This booking is unavailable.' : 'Sign in to view this booking.'));
      return;
    }

    let active = true;
    let eligibilityTimer: ReturnType<typeof setTimeout> | null = null;
    const focusScope = scope;
    focusedRef.current = true;
    setStoredState(emptyState(focusScope, true));
    setActiveChat(id);

    const isCurrent = (request?: number) =>
      active
      && focusedRef.current
      && scopeRef.current === focusScope
      && (request === undefined || requestGeneration.current === request);

    const clearEligibilityTimer = () => {
      if (eligibilityTimer) clearTimeout(eligibilityTimer);
      eligibilityTimer = null;
    };

    const load = async () => {
      const request = ++requestGeneration.current;
      if (!isCurrent(request)) return;
      updateState(focusScope, (current) => ({
        ...current,
        loading: true,
        capabilities: null,
        error: null,
      }));

      try {
        let nextBooking: Booking | null = null;
        let nextMessages: Message[] = [];
        let nextAddress: BookingAddress | null = null;
        let capabilities: BookingUiCapabilities | null = null;

        for (let attempt = 0; attempt < 2; attempt++) {
          const serverCapabilities = isDemoMode ? null : await getServiceBookingUiState(id);
          if (!isCurrent(request)) return;
          if (serverCapabilities?.booking_id !== undefined && serverCapabilities.booking_id !== id) {
            throw new Error('The server returned booking access for a different booking.');
          }
          if (serverCapabilities?.viewer_role === 'admin') {
            throw new Error('You do not have permission to view this booking.');
          }
          const [booking, messages, address] = await Promise.all([
            api.getBooking(id),
            api.listMessages(id),
            api.getBookingAddress(id),
          ]);
          if (!isCurrent(request)) return;
          nextBooking = booking;
          nextMessages = messages.filter((message) => message.booking_id === id);
          nextAddress = address;
          capabilities = serverCapabilities ?? demoBookingUiCapabilities(booking, userId, null);
          if (booking.id !== id || capabilities.booking_id !== id) {
            throw new Error('The server returned booking access for a different booking.');
          }
          if (capabilities.status === booking.status) break;
          if (attempt === 1) {
            throw new Error('The booking changed while loading. Refresh and try again.');
          }
        }

        if (!isCurrent(request) || !nextBooking || !capabilities) return;
        clearEligibilityTimer();
        updateState(focusScope, (current) => ({
          ...current,
          booking: nextBooking,
          address: nextAddress,
          messages: reconcileMessages(current.messages, nextMessages),
          capabilities,
          loading: false,
          error: null,
        }));
        void markRead(id, true).catch(() => undefined);

        const actualParty =
          (capabilities.viewer_role === 'customer' && capabilities.actual_party === 'customer')
          || (capabilities.viewer_role === 'provider_owner' && capabilities.actual_party === 'provider');
        const homeBooking =
          nextBooking.archetype === 'inspect_quote'
          || nextBooking.archetype === 'fixed'
          || nextBooking.archetype === 'time_based';
        const noShowStatus = nextBooking.status === 'accepted' || nextBooking.status === 'en_route';
        if (
          !isDemoMode
          && actualParty
          && homeBooking
          && noShowStatus
          && !capabilities.can_report_no_show
          && capabilities.no_show_reason === 'configured_grace_not_elapsed'
          && capabilities.no_show_opens_at
        ) {
          const opensAt = Date.parse(capabilities.no_show_opens_at);
          const serverNow = Date.parse(capabilities.server_now);
          if (Number.isFinite(opensAt) && Number.isFinite(serverNow)) {
            const untilOpen = opensAt - serverNow;
            const delay = Math.min(MAX_TIMEOUT_MS, untilOpen > 0 ? untilOpen : 1_000);
            eligibilityTimer = setTimeout(() => {
              if (isCurrent()) void load();
            }, delay);
          }
        }
      } catch (error) {
        if (!isCurrent(request)) return;
        clearEligibilityTimer();
        updateState(focusScope, (current) => ({
          ...current,
          booking: null,
          address: null,
          messages: [],
          capabilities: null,
          loading: false,
          error: (error as Error).message,
        }));
      }
    };

    reloadRef.current = load;
    const unsubscribeBooking = api.subscribeToBooking(id, () => void load());
    const unsubscribeMessages = api.subscribeToMessages(id, (message) => {
      if (!isCurrent() || message.booking_id !== id) return;
      updateState(focusScope, (current) => current.booking
        ? { ...current, messages: reconcileMessages(current.messages, [message]) }
        : current);
      void markRead(id, true).catch(() => undefined);
    });
    void load();

    return () => {
      active = false;
      focusedRef.current = false;
      requestGeneration.current += 1;
      clearEligibilityTimer();
      unsubscribeBooking();
      unsubscribeMessages();
      if (reloadRef.current === load) reloadRef.current = null;
      if (activeChat() === id) setActiveChat(null);
      void markRead(id, false).catch(() => undefined);
    };
  }, [activeChat, id, markRead, scope, setActiveChat, updateState, userId]));

  const currentCapabilities = state.booking
    && state.capabilities?.booking_id === state.booking.id
    && state.capabilities.status === state.booking.status
    ? state.capabilities
    : null;
  const isHomeBooking =
    !!state.booking
    && (state.booking.archetype === 'inspect_quote' || state.booking.archetype === 'fixed' || state.booking.archetype === 'time_based');
  const canProviderCancel =
    !!state.booking
    && !!currentCapabilities
    && isHomeBooking
    && currentCapabilities.viewer_role === 'provider_owner'
    && currentCapabilities.actual_party === 'provider'
    && currentCapabilities.can_provider_cancel
    && state.booking.provider_id === userId;
  const isActualParty =
    !!state.booking
    && !!currentCapabilities
    && (
      (
        currentCapabilities.viewer_role === 'customer'
        && currentCapabilities.actual_party === 'customer'
        && state.booking.customer_id === userId
      )
      || (
        currentCapabilities.viewer_role === 'provider_owner'
        && currentCapabilities.actual_party === 'provider'
        && state.booking.provider_id === userId
      )
    );
  const canReportNoShow =
    !isDemoMode
    && !!state.booking
    && !!currentCapabilities
    && isHomeBooking
    && isActualParty
    && currentCapabilities.can_report_no_show
    && currentCapabilities.report_party !== null;
  const chatOpen =
    !!state.booking
    && !!currentCapabilities
    && !state.loading
    && !CHAT_CLOSED_STATUSES.includes(state.booking.status);

  const setBody = useCallback((body: string) => {
    updateState(scope, (current) => ({ ...current, body }));
  }, [scope, updateState]);

  const refresh = useCallback(async () => {
    await reloadRef.current?.();
  }, []);

  const send = useCallback(async () => {
    const booking = state.booking;
    const body = state.body.trim();
    if (!id || !booking || !chatOpen || !body || state.busy) return;
    const sendScope = scope;
    updateState(sendScope, (current) => ({ ...current, busy: true, error: null }));
    try {
      await api.sendMessage(id, body);
      if (scopeRef.current !== sendScope || !focusedRef.current) return;
      updateState(sendScope, (current) => ({ ...current, body: '' }));
      await reloadRef.current?.();
    } catch (error) {
      if (scopeRef.current !== sendScope || !focusedRef.current) return;
      await reloadRef.current?.();
      updateState(sendScope, (current) => ({ ...current, error: (error as Error).message }));
    } finally {
      if (scopeRef.current === sendScope) {
        updateState(sendScope, (current) => ({ ...current, busy: false }));
      }
    }
  }, [chatOpen, id, scope, state.body, state.booking, state.busy, updateState]);

  const runSafetyAction = useCallback(async (action: () => Promise<void>, successMessage: string) => {
    if (!state.booking || state.actionBusy) return;
    const actionScope = scope;
    updateState(actionScope, (current) => ({ ...current, actionBusy: true, error: null }));
    try {
      await action();
      if (scopeRef.current !== actionScope || !focusedRef.current) return;
      await reloadRef.current?.();
      toast({ message: successMessage, tone: 'success' });
    } catch (error) {
      if (scopeRef.current !== actionScope || !focusedRef.current) return;
      await reloadRef.current?.();
      updateState(actionScope, (current) => ({ ...current, error: (error as Error).message }));
    } finally {
      if (scopeRef.current === actionScope) {
        updateState(actionScope, (current) => ({ ...current, actionBusy: false }));
      }
    }
  }, [scope, state.actionBusy, state.booking, toast, updateState]);

  const cancelAsProvider = useCallback(async () => {
    const booking = state.booking;
    if (!booking || !canProviderCancel) return;
    const confirmed = await confirm({
      title: "Can't attend this booking?",
      message: 'The booking will be cancelled under the provider cancellation policy. Any refund is calculated by the server.',
      confirmLabel: 'Cancel booking',
      cancelLabel: 'Keep booking',
      destructive: true,
    });
    if (confirmed && scopeRef.current === scope && focusedRef.current) {
      await runSafetyAction(
        () => api.providerCancelBooking(booking.id, 'provider_cancellation'),
        'Booking cancelled',
      );
    }
  }, [canProviderCancel, confirm, runSafetyAction, scope, state.booking]);

  const reportNoShow = useCallback(async () => {
    const booking = state.booking;
    const reportParty = currentCapabilities?.report_party;
    if (!booking || !reportParty || !canReportNoShow) return;
    const confirmed = await confirm({
      title: 'Report a no-show?',
      message: 'A support case will be opened and any pending provider payout will be paused while it is reviewed.',
      confirmLabel: 'Report no-show',
      cancelLabel: 'Not now',
      destructive: true,
    });
    if (confirmed && scopeRef.current === scope && focusedRef.current) {
      await runSafetyAction(
        () => api.reportNoShow(booking.id, reportParty),
        'No-show report sent to support',
      );
    }
  }, [canReportNoShow, confirm, currentCapabilities?.report_party, runSafetyAction, scope, state.booking]);

  return {
    state,
    userId,
    canProviderCancel,
    canReportNoShow,
    chatOpen,
    refresh,
    setBody,
    send,
    cancelAsProvider,
    reportNoShow,
  };
}

export default function MerchantJobDetailScreen() {
  const t = useTheme();
  const controller = useMerchantJobDetailController();
  const { state, userId, canProviderCancel, canReportNoShow, chatOpen } = controller;
  const booking = state.booking;
  const subtitle = booking
    ? `${booking.scheduled_at ? `Scheduled ${scheduleLabel(booking.scheduled_at)}` : 'Schedule pending'} · ${statusLabel[booking.status]}`
    : undefined;

  return (
    <Screen
      header={<Header title={booking?.categories?.name ?? 'Assigned job'} subtitle={subtitle} onBack={() => router.back()} />}
      gap={t.spacing.md}
      footer={booking ? (
        <View style={{ gap: t.spacing.sm }}>
          <InlineAlert message={state.error} />
          <TextArea
            label={chatOpen ? 'Message' : 'Chat closed'}
            value={state.body}
            onChangeText={controller.setBody}
            maxLength={2000}
            placeholder="Message the customer…"
            editable={chatOpen && !state.busy}
          />
          <Button
            title="Send message"
            onPress={() => void controller.send()}
            loading={state.busy}
            disabled={!chatOpen || !state.body.trim() || state.busy}
            fullWidth
          />
        </View>
      ) : undefined}
    >
      {!booking && !state.error ? <Skeleton height={160} radius={t.radii.lg} /> : null}
      {state.error && !booking ? <InlineAlert message={state.error} /> : null}
      {state.error ? (
        <Button
          title="Refresh booking"
          variant="outline"
          onPress={() => void controller.refresh()}
          loading={state.loading}
          disabled={state.loading}
        />
      ) : null}
      {booking ? (
        <Card gap={t.spacing.xs}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.sm }}>
            <Text variant="title3">{booking.customer_id === userId ? 'Your booking' : 'Customer'}</Text>
            <StatusPill status={booking.status} short={false} />
          </View>
          <Text variant="footnote" color="muted">{booking.description}</Text>
          <Text variant="caption" color="muted">
            {state.address?.area}{state.address?.address_line ? ` · ${state.address.address_line}` : ''}
          </Text>
        </Card>
      ) : null}
      {canProviderCancel || canReportNoShow ? (
        <Card gap={t.spacing.sm}>
          <Text variant="title3">Booking actions</Text>
          {canProviderCancel ? (
            <Button
              title="Can't attend"
              variant="outline"
              leftIcon="close-circle-outline"
              loading={state.actionBusy}
              disabled={state.actionBusy || state.loading}
              onPress={() => void controller.cancelAsProvider()}
            />
          ) : null}
          {canReportNoShow ? (
            <Button
              title={state.capabilities?.report_party === 'provider' ? 'Provider did not come' : 'Customer not home'}
              variant="destructive"
              leftIcon="flag-outline"
              loading={state.actionBusy}
              disabled={state.actionBusy || state.loading}
              onPress={() => void controller.reportNoShow()}
            />
          ) : null}
        </Card>
      ) : null}
      {state.messages.map((message) => {
        const mine = message.sender_id === userId;
        const senderLabel = mine ? 'You' : message.sender_id === booking?.customer_id ? 'Customer' : 'Business team';
        return (
          <Card key={message.id} style={{
            alignSelf: mine ? 'flex-end' : 'flex-start',
            width: '88%',
            backgroundColor: mine ? t.colors.primarySoft : t.colors.surface,
          }}>
            <Text variant="captionStrong" color={mine ? 'primaryText' : 'muted'}>{senderLabel}</Text>
            <Text>{message.body ?? ''}</Text>
            <Text variant="caption" color="muted" align="right">
              {new Date(message.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
            </Text>
          </Card>
        );
      })}
    </Screen>
  );
}
