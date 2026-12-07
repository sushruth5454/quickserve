import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, EmptyState, ErrorState, Header, InlineAlert, Input, Screen, Skeleton, Text, useConfirm, useToast } from '../../components/ui';
import { listProblemPayouts, retryPayout, type AdminProblemPayout } from '../../lib/adminApi';
import { ADMIN_PAGE_SIZE, adminAtCap, adminPeekPage, adminSlicePage } from '../../lib/adminPaging';
import { useAuth } from '../../lib/auth';
import { formatINR } from '../../lib/money';
import { useTheme } from '../../theme';
import { formatMoneyReadAt } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import { canRetryPayout, processingAgeLabel } from '../money/transactionPresentation';

const STALE_TRANSFER_MS = 30 * 60 * 1000;

interface PayoutActions {
  notes: Record<string, string>;
  error: { payoutId: string; message: string } | null;
  retrying: string | null;
}

function emptyPayoutActions(): PayoutActions {
  return { notes: {}, error: null, retrying: null };
}

function getPayoutParent(payout: AdminProblemPayout) {
  const packPurchaseId = payout.transfers.find((transfer) => transfer.pack_purchase_id)?.pack_purchase_id;
  if (packPurchaseId) return { kind: 'pack' as const, id: packPurchaseId };
  if (payout.sports_booking_id) return { kind: 'sports' as const, id: payout.sports_booking_id };
  if (payout.booking_id) return { kind: 'service' as const, id: payout.booking_id };
  return null;
}

function openPayoutParent(router: ReturnType<typeof useRouter>, parent: NonNullable<ReturnType<typeof getPayoutParent>>) {
  if (parent.kind === 'service') {
    router.push({ pathname: '/admin/booking/[id]', params: { id: parent.id } });
  } else if (parent.kind === 'sports') {
    router.push('/admin/sports');
  }
}

function useAdminPayoutsController() {
  const t = useTheme();
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const flags = useAppFeatureFlags();
  const cx = flags.isOn('oorva_brand') && flags.isOn('oorva_cx_admin');
  const { userId, activeRole } = useAuth();
  const scopeKey = `admin-payouts:${userId ?? 'signed-out'}:admin:${activeRole}:problem-payouts`;
  const actionRef = useRef({ key: scopeKey, generation: 0, state: emptyPayoutActions() });
  if (actionRef.current.key !== scopeKey) {
    actionRef.current = { key: scopeKey, generation: actionRef.current.generation + 1, state: emptyPayoutActions() };
  }
  const [, forceActionRender] = useState(0);
  const actions = actionRef.current.state;
  const generation = actionRef.current.generation;
  const updateActions = (expected: number, update: (state: PayoutActions) => PayoutActions) => {
    if (actionRef.current.generation !== expected) return false;
    actionRef.current.state = update(actionRef.current.state);
    forceActionRender((current) => current + 1);
    return true;
  };
  const shownRef = useRef(ADMIN_PAGE_SIZE);
  const [shown, setShown] = useState(ADMIN_PAGE_SIZE);
  const [loadingMore, setLoadingMore] = useState(false);
  const readback = useMoneyReadback<AdminProblemPayout[]>({
    key: scopeKey,
    enabled: Boolean(userId),
    read: async () => (cx
      ? (await listProblemPayouts(adminPeekPage(shownRef.current))).payouts
      : (await listProblemPayouts()).payouts),
  });
  const page = cx && readback.data ? adminSlicePage(readback.data, shown) : null;
  const payouts = page ? page.rows : readback.data ?? null;
  const hasMore = page?.hasMore ?? false;
  const load = readback.reload;
  const loadMore = async () => {
    shownRef.current += ADMIN_PAGE_SIZE;
    setShown(shownRef.current);
    setLoadingMore(true);
    try {
      await load();
    } finally {
      setLoadingMore(false);
    }
  };

  const setNote = (payoutId: string, value: string) => {
    updateActions(generation, (state) => ({ ...state, notes: { ...state.notes, [payoutId]: value } }));
  };
  const retry = async (payout: AdminProblemPayout) => {
    if (actionRef.current.generation !== generation || actionRef.current.state.retrying || !canRetryPayout(payout)) return;
    const note = (actionRef.current.state.notes[payout.id] ?? '').trim();
    if (!note) {
      updateActions(generation, (state) => ({
        ...state, error: { payoutId: payout.id, message: 'A note is required for every payout retry.' },
      }));
      return;
    }
    if (cx) {
      const approved = await confirm({
        title: 'Retry this payout?',
        message: `${formatINR(payout.amount)} to ${payout.provider_name || 'the provider'} (payout ${payout.id}) will be sent again. This moves real money and is recorded with your note: "${note}".`,
        confirmLabel: 'Retry payout',
        cancelLabel: 'Cancel',
        destructive: true,
      });
      if (!approved || actionRef.current.generation !== generation || actionRef.current.state.retrying) return;
    }
    updateActions(generation, (state) => ({ ...state, retrying: payout.id, error: null }));
    try {
      await retryPayout(payout.id, note);
      if (actionRef.current.generation !== generation) return;
      updateActions(generation, (state) => ({ ...state, notes: { ...state.notes, [payout.id]: '' } }));
      toast({ message: 'Payout retry queued', tone: 'success' });
      await load();
    } catch (cause) {
      updateActions(generation, (state) => ({
        ...state, error: { payoutId: payout.id, message: (cause as Error).message },
      }));
    } finally {
      updateActions(generation, (state) => ({ ...state, retrying: null }));
    }
  };

  return { t, router, cx, payouts, hasMore, shown, loadingMore, loadMore, actions, setNote, readback, load, retry };
}

export default function AdminPayoutsScreen() {
  const { t, router, cx, payouts, hasMore, shown, loadingMore, loadMore, actions, setNote, readback, load, retry } = useAdminPayoutsController();
  const moneyLayoutEnabled = useAppFeatureFlags().isOn('oorva_admin_money_ux');

  return (
    <Screen
      header={<Header title="Payout problems" subtitle="Failed payouts, transfer errors and stale transfers" />}
      refreshing={readback.refreshing}
      onRefresh={load}
    >
      {moneyLayoutEnabled ? <Text variant="calloutStrong">Current payout problems: {payouts ? `${payouts.length}${hasMore ? '+' : ''}` : 'loading'}</Text> : null}
      {!moneyLayoutEnabled ? <Button title="Audit log" variant="outline" onPress={() => router.push('/admin/audit')} /> : null}
      {actions.error && !payouts?.some((payout) => payout.id === actions.error?.payoutId) ? (
        <Card gap={t.spacing.sm}>
          <Text variant="caption" color="muted" critical>Payout {actions.error.payoutId} retry result</Text>
          <InlineAlert message={actions.error.message} />
        </Card>
      ) : null}
      {readback.error && !readback.hasData ? <ErrorState message={readback.error} onRetry={load} /> : null}
      {!readback.hasData && !readback.error ? <Skeleton height={420} radius={t.radii.lg} /> : null}
      {readback.hasData && readback.lastSuccessfulAt != null ? (
        <Card gap={t.spacing.xs}>
          {readback.error ? <InlineAlert message={`Refresh failed; showing the last successful payout list. ${readback.error}`} /> : null}
          <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(readback.lastSuccessfulAt)}</Text>
          {readback.error ? <Button title="Retry payout refresh" size="sm" variant="outline" onPress={() => void load()} /> : null}
        </Card>
      ) : null}
      {payouts?.length === 0 ? (
        <EmptyState compact title="No payout problems" message="Failed payouts, transfer errors and stale processing transfers will appear here." />
      ) : null}
      {payouts?.map((payout) => {
        const canRetry = canRetryPayout(payout);
        const parent = getPayoutParent(payout);
        const problemTypes: string[] = [];
        if (payout.status === 'failed') problemTypes.push('Failed payout');
        if (payout.transfers.some((transfer) => transfer.status === 'failed')) problemTypes.push('Failed transfer');
        if (payout.transfers.some((transfer) => transfer.last_error != null)) problemTypes.push('Recorded transfer error');
        if (payout.transfers.some((transfer) => {
          const started = transfer.processing_started_at ? Date.parse(transfer.processing_started_at) : NaN;
          return transfer.status === 'processing' && Number.isFinite(started) && Date.now() - started >= STALE_TRANSFER_MS;
        })) problemTypes.push('Stale processing transfer');
        const parentLabel = parent
          ? `${parent.kind === 'pack' ? 'Pack purchase' : parent.kind === 'sports' ? 'Sports booking' : 'Service booking'} ${parent.id}`
          : 'Parent unavailable';
        return (
          <Card key={payout.id} gap={t.spacing.md}>
            {moneyLayoutEnabled ? (
              <Text variant="calloutStrong" critical>Problem: {problemTypes.length ? problemTypes.join(' · ') : 'Not specified in this read'}</Text>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: t.spacing.sm }}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text variant="calloutStrong" critical>
                  {payout.provider_name || 'Provider'}
                </Text>
                <Text variant="footnote" critical>
                  Current payout amount recorded {formatINR(payout.amount)}
                </Text>
              </View>
              <Text variant="footnoteStrong" critical style={{ flexShrink: 1 }}>
                {payout.status === 'transferred' ? 'Transfer recorded / offset' : payout.status.replaceAll('_', ' ')}
              </Text>
            </View>
            <Text variant="caption" color="muted" critical>
              Payout {payout.id} · {parentLabel}
            </Text>
            {parent && parent.kind !== 'pack' ? (
              <Button
                title={parent.kind === 'service' ? 'Open booking' : 'Open sports administration'}
                variant="outline"
                onPress={() => openPayoutParent(router, parent)}
              />
            ) : null}
            <Text variant="footnote" color="muted">
              Gross {formatINR(payout.gross)} · Commission {formatINR(payout.commission)}
            </Text>
            {payout.transfers.map((transfer) => {
              const startedMs = transfer.processing_started_at ? Date.parse(transfer.processing_started_at) : NaN;
              const staleProcessing = transfer.status === 'processing'
                && Number.isFinite(startedMs)
                && Date.now() - startedMs >= STALE_TRANSFER_MS;
              const transferParent = transfer.pack_purchase_id
                ? `Pack purchase ${transfer.pack_purchase_id}`
                : transfer.sports_booking_id
                  ? `Sports booking ${transfer.sports_booking_id}`
                  : transfer.booking_id
                    ? `Service booking ${transfer.booking_id}`
                    : 'Parent unavailable';
              return (
                <View key={transfer.id} style={{ gap: t.spacing.xs }}>
                  <Text variant="footnote" critical>
                    Transfer amount recorded {formatINR(transfer.amount)} · Transfer {transfer.id} · {transfer.status === 'transferred' ? 'Transfer recorded / offset' : transfer.status} · {transfer.attempts} attempts
                  </Text>
                  <Text variant="caption" color="muted" critical>
                    {transferParent} · Rail {transfer.rail || 'unknown'} · Gateway {transfer.gateway_status || 'unknown'}
                  </Text>
                  <Text variant="caption" color="muted" critical>Bank confirmation is not available here.</Text>
                  {transfer.processing_started_at ? (
                    <Text variant="caption" color={staleProcessing ? 'dangerText' : 'muted'} critical>
                      {staleProcessing ? 'Stale processing (30+ minutes)' : transfer.status === 'processing' ? 'Processing since' : 'Prior processing started'} · {new Date(transfer.processing_started_at).toLocaleString('en-IN')}
                    </Text>
                  ) : null}
                  {transfer.status === 'processing' && processingAgeLabel(transfer.processing_started_at, Date.now()) ? (
                    <Text variant="caption" color="muted" critical>{processingAgeLabel(transfer.processing_started_at, Date.now())}</Text>
                  ) : null}
                  {transfer.last_error ? <Text variant="caption" color="dangerText">{transfer.last_error}</Text> : null}
                </View>
              );
            })}
            {actions.error?.payoutId === payout.id ? <InlineAlert message={actions.error.message} /> : null}
            {canRetry ? (
              <>
                <Input
                  label="Retry note (required)"
                  value={actions.notes[payout.id] ?? ''}
                  onChangeText={(value) => setNote(payout.id, value)}
                  maxLength={500}
                />
                <Button
                  title="Retry payout"
                  variant="outline"
                  loading={actions.retrying === payout.id}
                  disabled={actions.retrying != null}
                  onPress={() => void retry(payout)}
                />
              </>
            ) : (
              <Text variant="caption" color="muted">
                Retry is available only when the payout and a transfer are both failed.
              </Text>
            )}
          </Card>
        );
      })}
      {cx && payouts?.length && hasMore ? (
        adminAtCap(shown, hasMore) ? (
          <Text variant="caption" color="muted">Showing the first {payouts.length} payout problems, failed first. Resolve some to see the rest.</Text>
        ) : (
          <Button title="Load more" variant="outline" loading={loadingMore} disabled={loadingMore} onPress={() => void loadMore()} />
        )
      ) : null}
      {moneyLayoutEnabled ? <Button title="Audit log" variant="outline" onPress={() => router.push('/admin/audit')} /> : null}
    </Screen>
  );
}
