import { useRouter } from 'expo-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, EmptyState, ErrorState, Header, InlineAlert, Input, Screen, Skeleton, Text, useConfirm, useToast } from '../../components/ui';
import { listStuckMoney, type AdminStuckMoney } from '../../lib/adminApi';
import { ADMIN_PAGE_SIZE, adminAtCap, adminPeekPage, adminSlicePage } from '../../lib/adminPaging';
import { useAuth } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import { formatINR } from '../../lib/money';
import { useTheme } from '../../theme';
import { formatMoneyReadAt, reconcileMoneyDraft } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import { TransactionCard } from '../../components/money/TransactionCard';
import { presentMoneyTransaction, processingAgeLabel } from '../money/transactionPresentation';

const STALE_TRANSFER_MS = 30 * 60 * 1000;

interface DisputeRules {
  max_days_after_close: number | null;
}

type AdminMoneyParent =
  | { kind: 'pack'; id: string; label: 'Pack purchase' }
  | { kind: 'sports'; id: string; label: 'Sports booking' }
  | { kind: 'service'; id: string; label: 'Service booking' };

function getAdminMoneyParent(value: {
  booking_id: string | null;
  sports_booking_id: string | null;
  pack_purchase_id: string | null;
}): AdminMoneyParent | null {
  if (value.pack_purchase_id) return { kind: 'pack', id: value.pack_purchase_id, label: 'Pack purchase' };
  if (value.sports_booking_id) return { kind: 'sports', id: value.sports_booking_id, label: 'Sports booking' };
  if (value.booking_id) return { kind: 'service', id: value.booking_id, label: 'Service booking' };
  return null;
}

function openAdminMoneyParent(router: ReturnType<typeof useRouter>, parent: AdminMoneyParent) {
  if (parent.kind === 'service') {
    router.push({ pathname: '/admin/booking/[id]', params: { id: parent.id } });
  } else if (parent.kind === 'sports') {
    router.push('/admin/sports');
  }
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

function useAdminRefundsController() {
  const t = useTheme();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const flags = useAppFeatureFlags();
  const cx = flags.isOn('oorva_brand') && flags.isOn('oorva_cx_admin');
  const { userId, activeRole } = useAuth();
  const [days, setDays] = useState('');
  const [serverRules, setServerRules] = useState<DisputeRules | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refundActionErrors, setRefundActionErrors] = useState<Record<string, string>>({});
  const [savingRules, setSavingRules] = useState(false);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [daysDirty, setDaysDirty] = useState(false);
  const daysDirtyRef = useRef(false);
  const scopeKey = `admin-refunds:${userId ?? 'signed-out'}:admin:${activeRole}:stuck-money-dispute-rules`;
  const editorScopeRef = useRef(scopeKey);
  const actionScopeRef = useRef({ key: scopeKey, generation: 0 });
  if (actionScopeRef.current.key !== scopeKey) {
    actionScopeRef.current = { key: scopeKey, generation: actionScopeRef.current.generation + 1 };
  }

  const shownRef = useRef(ADMIN_PAGE_SIZE);
  const [shown, setShown] = useState(ADMIN_PAGE_SIZE);
  const [loadingMore, setLoadingMore] = useState(false);

  const readback = useMoneyReadback({
    key: scopeKey,
    enabled: Boolean(userId),
    read: async () => {
      const [money, rules] = await Promise.all([
        cx ? listStuckMoney(adminPeekPage(shownRef.current)) : listStuckMoney(),
        rpc<DisputeRules>('admin_get_dispute_rules'),
      ]);
      return { money, rules };
    },
  });
  const rawMoney: AdminStuckMoney | null = readback.data?.money ?? null;
  const refundPage = cx && rawMoney ? adminSlicePage(rawMoney.refunds, shown) : null;
  const transferPage = cx && rawMoney ? adminSlicePage(rawMoney.transfers, shown) : null;
  const money: AdminStuckMoney | null = rawMoney && refundPage && transferPage
    ? { ...rawMoney, refunds: refundPage.rows, transfers: transferPage.rows }
    : rawMoney;
  const refundsMore = refundPage?.hasMore ?? false;
  const transfersMore = transferPage?.hasMore ?? false;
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

  useLayoutEffect(() => {
    if (editorScopeRef.current === scopeKey) return;
    editorScopeRef.current = scopeKey;
    daysDirtyRef.current = false;
    setDays('');
    setServerRules(null);
    setDaysDirty(false);
    setActionError(null);
    setRefundActionErrors({});
    setSavingRules(false);
    setRetrying(null);
  }, [scopeKey]);

  useEffect(() => {
    const data = readback.data;
    if (!data) return;
    setServerRules(data.rules);
    setDays((current) => reconcileMoneyDraft(
      current,
      data.rules.max_days_after_close == null ? '' : String(data.rules.max_days_after_close),
      daysDirtyRef.current,
    ));
  }, [readback.data]);

  const discardDaysDraft = () => {
    if (!serverRules) return;
    daysDirtyRef.current = false;
    setDaysDirty(false);
    setDays(serverRules.max_days_after_close == null ? '' : String(serverRules.max_days_after_close));
    setActionError(null);
    void load();
  };

  const updateDays = (value: string) => {
    daysDirtyRef.current = true;
    setDaysDirty(true);
    setDays(value);
  };

  const saveRules = async () => {
    const generation = actionScopeRef.current.generation;
    setActionError(null);
    if (!/^\d+$/.test(days.trim())) {
      setActionError('Enter a whole number of days.');
      return;
    }
    const value = Number(days);
    if (!Number.isSafeInteger(value) || value < 1 || value > 3650) {
      setActionError('Dispute window must be between 1 and 3650 days.');
      return;
    }
    setSavingRules(true);
    try {
      const saved = await rpc<DisputeRules>(
        'admin_set_dispute_rules',
        { p_max_days_after_close: value },
      );
      if (actionScopeRef.current.generation !== generation) return;
      setServerRules(saved);
      setDays(String(saved.max_days_after_close));
      daysDirtyRef.current = false;
      setDaysDirty(false);
      toast({ message: 'Dispute window saved', tone: 'success' });
      await load();
    } catch (error) {
      if (actionScopeRef.current.generation === generation) setActionError((error as Error).message);
    } finally {
      if (actionScopeRef.current.generation === generation) setSavingRules(false);
    }
  };

  const retry = async (refund: AdminStuckMoney['refunds'][number]) => {
    const refundId = refund.refund_id;
    const generation = actionScopeRef.current.generation;
    if (cx) {
      const parent = getAdminMoneyParent(refund);
      const approved = await confirm({
        title: 'Retry this refund?',
        message: `${formatINR(refund.amount)} for payment ${refund.payment_id}${parent ? ` (${parent.label} ${parent.id})` : ''} will be refunded again after ${refund.attempts} failed ${refund.attempts === 1 ? 'attempt' : 'attempts'}. This returns real money to the customer.`,
        confirmLabel: 'Retry refund',
        cancelLabel: 'Cancel',
        destructive: true,
      });
      if (!approved || actionScopeRef.current.generation !== generation) return;
    }
    setRetrying(refundId);
    setRefundActionErrors((current) => {
      const next = { ...current };
      delete next[refundId];
      return next;
    });
    try {
      await rpc('admin_retry_refund', { p_refund_id: refundId });
      if (actionScopeRef.current.generation !== generation) return;
      toast({ message: 'Refund queued for retry', tone: 'success' });
      await load();
    } catch (error) {
      if (actionScopeRef.current.generation !== generation) return;
      setRefundActionErrors((current) => ({
        ...current,
        [refundId]: (error as Error).message,
      }));
      await load();
    } finally {
      if (actionScopeRef.current.generation === generation) setRetrying(null);
    }
  };

  return {
    t,
    router,
    cx,
    money,
    refundsMore,
    transfersMore,
    shown,
    loadingMore,
    loadMore,
    days,
    actionError,
    refundActionErrors,
    savingRules,
    retrying,
    daysDirty,
    updateDays,
    discardDaysDraft,
    readback,
    load,
    saveRules,
    retry,
  };
}

export default function AdminRefundsScreen() {
  const {
    t,
    router,
    cx,
    money,
    refundsMore,
    transfersMore,
    shown,
    loadingMore,
    loadMore,
    days,
    actionError,
    refundActionErrors,
    savingRules,
    retrying,
    daysDirty,
    updateDays,
    discardDaysDraft,
    readback,
    load,
    saveRules,
    retry,
  } = useAdminRefundsController();
  const moneyLayoutEnabled = useAppFeatureFlags().isOn('oorva_admin_money_ux');
  const settings = (
    <Card gap={t.spacing.md}>
      <Text variant="title3">Closed-booking dispute window</Text>
      <Text variant="footnote" color="muted">
        Applies after a booking is closed. Until configured, disputes on closed bookings are rejected.
      </Text>
      <Input label="Maximum days after close" keyboardType="number-pad" value={days}
        onChangeText={updateDays} helper="Enter 1–3650 days." />
      {daysDirty ? (
        <>
          <InlineAlert message="Unsaved dispute-window edits are preserved while server settings refresh." />
          <Button title="Discard draft and reload server setting" size="sm" variant="outline" onPress={discardDaysDraft} />
        </>
      ) : null}
      <InlineAlert message={actionError} />
      <Button title="Save dispute window" loading={savingRules} disabled={savingRules} onPress={() => void saveRules()} />
    </Card>
  );

  return (
    <Screen
      header={<Header title="Refunds" subtitle="Stuck refunds and dispute window" />}
      refreshing={readback.refreshing}
      onRefresh={load}
    >
      {readback.error && !readback.hasData ? (
        <>
          <ErrorState title="Refund operations unavailable" message={readback.error} onRetry={load} />
          {Object.entries(refundActionErrors).map(([refundId, message]) => (
            <Card key={refundId} gap={t.spacing.sm}>
              <Text variant="caption" color="muted" critical>Refund {refundId} retry result</Text>
              <InlineAlert message={message} />
            </Card>
          ))}
        </>
      ) : !readback.hasData || !money ? (
        <Skeleton height={420} radius={t.radii.lg} />
      ) : (
        <>
          {readback.lastSuccessfulAt != null ? (
            <Card gap={t.spacing.xs}>
              {readback.error ? <InlineAlert message={`Refresh failed; showing the last successful refund and transfer reads. ${readback.error}`} /> : null}
              <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(readback.lastSuccessfulAt)}</Text>
              {readback.error ? <Button title="Retry refund refresh" size="sm" variant="outline" onPress={() => void load()} /> : null}
            </Card>
          ) : null}
          {!moneyLayoutEnabled ? settings : null}

          <Card gap={t.spacing.md}>
            <Text variant="title3">Refunds needing attention</Text>
            <Text variant="caption" color="muted">
              Failed refund amounts are failed attempts, not returned cash.
            </Text>
            {money.refunds.length === 0 ? (
              <EmptyState compact title="No stuck refunds" message="Failed and stale processing refunds appear here." />
            ) : money.refunds.map((refund) => (
              <Card key={refund.refund_id} gap={t.spacing.sm}>
                {moneyLayoutEnabled ? (() => {
                  const parent = getAdminMoneyParent(refund);
                  const transaction = presentMoneyTransaction({
                    kind: 'refund', actor: 'admin',
                    parent: parent ? { kind: parent.kind, id: parent.id } : null,
                    id: refund.refund_id, paymentId: refund.payment_id, amount: refund.amount,
                    status: refund.status, at: refund.processing_started_at ?? refund.created_at,
                  });
                  return transaction ? <TransactionCard transaction={transaction} onOpen={(target) => {
                    if (target.kind === 'admin-service') router.push({ pathname: '/admin/booking/[id]', params: { id: target.id } });
                    else if (target.kind === 'admin-sports') router.push('/admin/sports');
                  }} /> : null;
                })() : <Text variant="calloutStrong">
                  {formatINR(refund.amount)} · {refund.status === 'failed' ? 'failed attempt' : refund.status}
                </Text>}
                <Text variant="caption" color="muted">
                  Refund {refund.refund_id} · Payment {refund.payment_id} · {refund.attempts} attempts
                </Text>
                {(() => {
                  const parent = getAdminMoneyParent(refund);
                  return parent ? (
                    <>
                      <Text variant="caption" color="muted">
                        {parent.label} {parent.id}
                        {parent.kind === 'pack' ? ' · no service-booking route' : ''}
                      </Text>
                      {!moneyLayoutEnabled && parent.kind !== 'pack' ? (
                        <Button
                          title={parent.kind === 'service' ? 'Open booking' : 'Open sports administration'}
                          variant="outline"
                          onPress={() => openAdminMoneyParent(router, parent)}
                        />
                      ) : null}
                    </>
                  ) : (
                    <Text variant="caption" color="muted">Parent unavailable</Text>
                  );
                })()}
                {refund.processing_started_at ? (
                  <Text variant="caption" color="muted">
                    {refund.status === 'processing' ? 'Processing since' : 'Prior processing started'} {new Date(refund.processing_started_at).toLocaleString('en-IN')}
                  </Text>
                ) : null}
                {refund.status === 'processing' && processingAgeLabel(refund.processing_started_at, Date.now()) ? (
                  <Text variant="caption" color="muted" critical>{processingAgeLabel(refund.processing_started_at, Date.now())}</Text>
                ) : null}
                {refund.last_error ? <Text variant="caption" color="muted">{refund.last_error}</Text> : null}
                <InlineAlert message={refundActionErrors[refund.refund_id] ?? null} />
                {refund.status === 'failed' ? (
                  <Button
                    title="Retry refund"
                    variant="outline"
                    loading={retrying === refund.refund_id}
                    disabled={retrying != null}
                    onPress={() => void retry(refund)}
                  />
                ) : (
                  <>
                    <Text variant="caption" color="muted">The scheduled worker will reconcile this processing refund.</Text>
                    <Button title="Refresh refund status" size="sm" variant="outline" onPress={() => void load()} />
                  </>
                )}
              </Card>
            ))}
            {cx && refundsMore ? (
              adminAtCap(shown, refundsMore) ? (
                <Text variant="caption" color="muted">Showing the first {money.refunds.length} refunds, failed first. Resolve some to see the rest.</Text>
              ) : (
                <Button title="Load more refunds" variant="outline" loading={loadingMore} disabled={loadingMore} onPress={() => void loadMore()} />
              )
            ) : null}
            {Object.entries(refundActionErrors)
              .filter(([refundId]) => !money.refunds.some((refund) => refund.refund_id === refundId))
              .map(([refundId, message]) => (
                <Card key={refundId} gap={t.spacing.sm}>
                  <Text variant="caption" color="muted">
                    Refund {refundId} is no longer in the refreshed retry list.
                  </Text>
                  <InlineAlert message={message} />
                </Card>
              ))}
          </Card>

          <Card gap={t.spacing.md}>
            <Text variant="title3">Transfers needing attention</Text>
            <Text variant="footnote" color="muted">
              This list is read-only here; transfer reconciliation and retry remain owned by the transfer work package.
            </Text>
            {moneyLayoutEnabled ? <Button title="Open payout problems" variant="outline" onPress={() => router.push('/admin/payouts')} /> : null}
            {money.transfers.length === 0 ? (
              <Text variant="callout" color="muted">No failed or processing transfers.</Text>
            ) : money.transfers.map((transfer) => {
              const parent = getAdminMoneyParent(transfer);
              const startedMs = transfer.processing_started_at ? Date.parse(transfer.processing_started_at) : NaN;
              const staleProcessing = transfer.status === 'processing'
                && Number.isFinite(startedMs)
                && Date.now() - startedMs >= STALE_TRANSFER_MS;
              return (
                <View key={transfer.transfer_id} style={{ gap: t.spacing.xs }}>
                  <Text variant="calloutStrong">{formatINR(transfer.amount)} · {transfer.status}</Text>
                  <Text variant="caption" color="muted">
                    Transfer {transfer.transfer_id} · {transfer.attempts} attempts
                    {parent ? ` · ${parent.label} ${parent.id}` : ' · Parent unavailable'}
                    {parent?.kind === 'pack' ? ' · no service-booking route' : ''}
                  </Text>
                  {parent && parent.kind !== 'pack' ? (
                    <Button
                      title={parent.kind === 'service' ? 'Open booking' : 'Open sports administration'}
                      variant="outline"
                      onPress={() => openAdminMoneyParent(router, parent)}
                    />
                  ) : null}
                  <Text variant="caption" color={staleProcessing ? 'dangerText' : 'muted'}>
                    Rail {transfer.rail || 'unknown'} · Gateway {transfer.gateway_status || 'unknown'}
                    {transfer.processing_started_at
                      ? ` · ${staleProcessing ? 'Stale processing (30+ minutes)' : transfer.status === 'processing' ? 'Processing since' : 'Prior processing started'} ${new Date(transfer.processing_started_at).toLocaleString('en-IN')}`
                      : ''}
                  </Text>
                  {transfer.last_error ? <Text variant="caption" color="muted">{transfer.last_error}</Text> : null}
                </View>
              );
            })}
            {cx && transfersMore ? (
              adminAtCap(shown, transfersMore) ? (
                <Text variant="caption" color="muted">Showing the first {money.transfers.length} transfers, failed first. Resolve some to see the rest.</Text>
              ) : (
                <Button title="Load more transfers" variant="outline" loading={loadingMore} disabled={loadingMore} onPress={() => void loadMore()} />
              )
            ) : null}
          </Card>
          {moneyLayoutEnabled ? settings : null}
        </>
      )}
    </Screen>
  );
}
