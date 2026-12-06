import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import { useBrandIdentity } from '../../branding/useBrandIdentity';
import { Button, Card, EmptyState, ErrorState, Header, Input, PriceRow, Screen, Skeleton, Text, useConfirm, useToast } from '../../components/ui';
import { getBooking, resolveDispute, type AdminBookingDetail } from '../../lib/adminApi';
import { useAuth } from '../../lib/auth';
import { parsePartialRefundRupees, partialRefundLimitPaise } from '../../lib/adminMoney';
import { formatINR } from '../../lib/money';
import { useTheme } from '../../theme';
import { formatMoneyReadAt, MoneyActionScope } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import { TransactionCard } from '../../components/money/TransactionCard';
import { adminPaymentFundingLabel, presentMoneyTransaction } from '../money/transactionPresentation';

interface AdminBookingActionState {
  busy: string | null;
  refundRupees: string;
  refundNote: string;
  refundError: string | null;
}

function emptyActionState(): AdminBookingActionState {
  return { busy: null, refundRupees: '', refundNote: '', refundError: null };
}

function recoveryRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function recoveryId(value: unknown): string | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? String(value) : null;
  if (typeof value !== 'string' || !/^-?(?:0|[1-9]\d*)$/.test(value) || value === '-0') return null;
  const negative = value.startsWith('-');
  const digits = negative ? value.slice(1) : value;
  const limit = negative ? '9223372036854775808' : '9223372036854775807';
  return digits.length < limit.length || (digits.length === limit.length && digits <= limit) ? value : null;
}

function recoveryField(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value : 'UNVERIFIED / unavailable';
}

export default function AdminBookingDetailScreen() {
  const brandName = useBrandIdentity('account').displayName;
  const { id } = useLocalSearchParams<{ id: string }>();
  const { userId, activeRole } = useAuth();
  const flags = useAppFeatureFlags();
  const moneyLayoutEnabled = flags.isOn('oorva_admin_money_ux');
  const cx = flags.isOn('oorva_brand') && flags.isOn('oorva_cx_admin');
  const [showAllHistory, setShowAllHistory] = useState(false);
  const t = useTheme();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const toast = useToast();
  const confirm = useConfirm();
  const scopeKey = `admin-booking:${userId ?? 'signed-out'}:admin:${activeRole}:${id ?? ''}`;
  const disputeY = useRef<{ key: string; y: number | null }>({ key: scopeKey, y: null });
  if (disputeY.current.key !== scopeKey) disputeY.current = { key: scopeKey, y: null };
  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;
  const actionScopeRef = useRef<MoneyActionScope<AdminBookingActionState> | null>(null);
  if (!actionScopeRef.current) actionScopeRef.current = new MoneyActionScope(scopeKey, emptyActionState());
  const scopedActions = actionScopeRef.current!;
  scopedActions.configure(scopeKey, emptyActionState());
  const [, forceActionRender] = useState(0);
  const actionState = scopedActions.get(scopeKey) ?? emptyActionState();
  const { busy, refundRupees, refundNote, refundError } = actionState;
  const resolveLock = useRef({ scopeKey, locked: false });
  if (resolveLock.current.scopeKey !== scopeKey) resolveLock.current = { scopeKey, locked: false };
  const isCurrentScope = (expectedScope: string) =>
    scopeKeyRef.current === expectedScope && scopedActions.isCurrent(expectedScope);
  const updateActionState = (
    expectedScope: string,
    update: (state: AdminBookingActionState) => AdminBookingActionState,
  ) => {
    if (!isCurrentScope(expectedScope) || !scopedActions.update(expectedScope, update)) return false;
    forceActionRender((current) => current + 1);
    return true;
  };
  const readback = useMoneyReadback<AdminBookingDetail>({
    key: scopeKey,
    enabled: Boolean(id && userId),
    read: () => getBooking(id!),
  });
  const data = readback.data;
  const load = readback.reload;
  if (readback.error && !readback.hasData) return <Screen header={<Header title="Booking" />}><ErrorState title="Booking unavailable" message={readback.error} onRetry={load} /></Screen>;
  if (!data) return <Screen header={<Header title="Booking" />}><Skeleton height={450} radius={t.radii.lg} /></Screen>;
  const b = data.booking;
  const disputed = b.status === 'disputed';
  const partialRefundLimit = partialRefundLimitPaise(data);
  const HISTORY_LIMIT = 3;
  const historyRows = <T,>(rows: T[], needsAttention?: (row: T) => boolean): T[] => {
    if (!cx) return rows;
    const ordered = needsAttention
      ? [...rows].sort((a, c) => Number(needsAttention(c)) - Number(needsAttention(a)))
      : rows;
    return showAllHistory ? ordered : ordered.slice(0, HISTORY_LIMIT);
  };
  const showAllButton = (total: number) => cx && !showAllHistory && total > HISTORY_LIMIT ? (
    <Button title={`Show all (${total})`} variant="outline" size="sm" onPress={() => setShowAllHistory(true)} />
  ) : null;
  const beginResolve = (action: string, expectedScope: string) => {
    if (!isCurrentScope(expectedScope) || resolveLock.current.scopeKey !== expectedScope) return false;
    if (resolveLock.current.locked || scopedActions.get(expectedScope)?.busy != null) return false;
    resolveLock.current.locked = true;
    if (!updateActionState(expectedScope, (state) => ({ ...state, busy: action }))) {
      resolveLock.current.locked = false;
      return false;
    }
    return true;
  };
  const finishResolve = (expectedScope: string) => {
    if (!isCurrentScope(expectedScope)) return;
    if (resolveLock.current.scopeKey === expectedScope) resolveLock.current.locked = false;
    updateActionState(expectedScope, (state) => ({ ...state, busy: null }));
  };
  const solve = async (outcome: 'denied' | 'full_refund') => {
    const actionScopeKey = scopeKey;
    if (!id || !beginResolve(outcome, actionScopeKey)) return;
    try {
      const ok = await confirm({
        title: outcome === 'full_refund' ? 'Refund the customer in full?' : 'Close the dispute without a refund?',
        message: outcome === 'full_refund' ? `${brandName} will refund all eligible payments and close the dispute.` : 'The provider payout will continue.',
        confirmLabel: outcome === 'full_refund' ? 'Refund & close' : 'Close dispute',
        destructive: outcome === 'full_refund',
      });
      if (!isCurrentScope(actionScopeKey)) return;
      if (!ok) return;
      await resolveDispute(id, outcome, null, outcome === 'full_refund' ? 'Full refund by admin support' : 'Dispute denied by admin support');
      if (!isCurrentScope(actionScopeKey)) return;
      toast({ message: 'Dispute resolved', tone: 'success' });
      void load();
    } catch (error) {
      if (!isCurrentScope(actionScopeKey)) return;
      toast({ message: (error as Error).message, tone: 'error' });
    } finally {
      finishResolve(actionScopeKey);
    }
  };
  const solvePartial = async () => {
    const actionScopeKey = scopeKey;
    if (!id || !isCurrentScope(actionScopeKey) || resolveLock.current.locked || busy != null) return;
    updateActionState(actionScopeKey, (state) => ({ ...state, refundError: null }));
    const amountPaise = parsePartialRefundRupees(refundRupees, partialRefundLimit);
    const note = refundNote.trim();
    if (amountPaise == null) {
      updateActionState(actionScopeKey, (state) => ({
        ...state,
        refundError: `Enter a whole-rupee amount no greater than ${formatINR(partialRefundLimit)}.`,
      }));
      return;
    }
    if (note.length < 1 || note.length > 500) {
      updateActionState(actionScopeKey, (state) => ({ ...state, refundError: 'Enter an admin note between 1 and 500 characters.' }));
      return;
    }
    if (!beginResolve('partial_refund', actionScopeKey)) return;
    try {
      const ok = await confirm({
        title: 'Issue a partial refund?',
        message: `Refund ${formatINR(amountPaise)} to the customer. This action will be recorded in the audit log.`,
        confirmLabel: 'Refund & close',
        destructive: true,
      });
      if (!isCurrentScope(actionScopeKey)) return;
      if (!ok) return;
      await resolveDispute(id, 'partial_refund', amountPaise, note);
      if (!isCurrentScope(actionScopeKey)) return;
      updateActionState(actionScopeKey, (state) => ({ ...state, refundRupees: '', refundNote: '' }));
      toast({ message: 'Partial refund submitted', tone: 'success' });
      void load();
    } catch (error) {
      if (!isCurrentScope(actionScopeKey)) return;
      updateActionState(actionScopeKey, (state) => ({ ...state, refundError: (error as Error).message }));
    } finally {
      finishResolve(actionScopeKey);
    }
  };
  const disputePanel = disputed ? (
    <Card gap={t.spacing.sm}>
      <Text variant="title3">Resolve dispute</Text>
      <Button title="No refund — release provider" loading={busy === 'denied'} disabled={busy != null} onPress={() => void solve('denied')} />
      <Button title="Full refund — reverse payout" variant="destructiveGhost" loading={busy === 'full_refund'} disabled={busy != null} onPress={() => void solve('full_refund')} />
      <Text variant="calloutStrong">Partial refund</Text>
      <Text variant="caption" color="muted">Cash available for partial refund: {formatINR(partialRefundLimit)}. Enter whole rupees.</Text>
      <Input label="Refund amount (rupees)" value={refundRupees}
        onChangeText={(value) => updateActionState(scopeKey, (state) => ({ ...state, refundRupees: value, refundError: null }))}
        keyboardType="number-pad" editable={busy == null} />
      <Input label="Admin note (required)" value={refundNote}
        onChangeText={(value) => updateActionState(scopeKey, (state) => ({ ...state, refundNote: value, refundError: null }))}
        multiline maxLength={500} editable={busy == null} />
      {refundError ? <Text variant="footnote" color="dangerText">{refundError}</Text> : null}
      <Button title="Partial refund & close" variant="destructiveGhost" loading={busy === 'partial_refund'}
        disabled={busy != null} onPress={() => void solvePartial()} />
    </Card>
  ) : null;
  const timeline = (
    <Card gap={t.spacing.sm}>
      <Text variant="title3">Timeline</Text>
      {historyRows(data.events).map((e, i) => (
        <Text key={`${e.at}-${i}`} variant="caption" color="muted">
          {new Date(e.at).toLocaleString('en-IN')} · {e.actor_role} · {e.actor_id ?? 'system'} · {e.to} · {e.note}
        </Text>
      ))}
      {showAllButton(data.events.length)}
    </Card>
  );
  const navigation = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm }}>
      <Button title="Payout problems" variant="outline" onPress={() => router.push('/admin/payouts')} />
      {!moneyLayoutEnabled ? (
        <Button title="Audit log" variant="outline"
          onPress={() => router.push({ pathname: '/admin/audit', params: { target: id } })} />
      ) : null}
    </View>
  );
  const recoveries: unknown[] | null = Array.isArray(data.payout_recoveries) ? data.payout_recoveries : null;
  const matchesTransfer = (row: unknown, transfer: AdminBookingDetail['transfers'][number]) =>
    recoveryRecord(row)
    && typeof row.payout_id === 'string'
    && typeof row.payout_transfer_id === 'string'
    && row.payout_id === transfer.payout_id
    && row.payout_transfer_id === transfer.id
    && data.payouts.some((payout) => payout.id === transfer.payout_id);
  const isMatchedRecovery = (row: unknown) =>
    data.transfers.some((transfer) => matchesTransfer(row, transfer));
  const hasUnmatchedRecoveries = recoveries?.some((row) => !isMatchedRecovery(row)) ?? false;
  const hasUnverifiedUnmatchedId = recoveries?.some((row) =>
    !isMatchedRecovery(row) && (!recoveryRecord(row) || recoveryId(row.id) === null)) ?? false;
  const recoveryDetails = (row: Record<string, unknown>, index: number) => {
    const id = recoveryId(row.id);
    const amount = typeof row.amount === 'number' && Number.isSafeInteger(row.amount)
      && row.amount > 0 && row.amount <= 2147483647
      ? formatINR(row.amount)
      : 'UNVERIFIED / unavailable';
    const at = typeof row.at === 'string' && row.at.trim() && Number.isFinite(Date.parse(row.at))
      ? row.at
      : 'UNVERIFIED / unavailable';
    return (
      <View key={index} style={{ gap: 2 }}>
        <Text variant="caption" color="muted" critical>Recovery ID {id ?? 'UNVERIFIED / unavailable'}</Text>
        <Text variant="caption" color="muted" critical>
          Receivable {recoveryField(row.receivable_id)} · Payout {recoveryField(row.payout_id)} · Transfer {recoveryField(row.payout_transfer_id)}
        </Text>
        <Text variant="footnote" critical>Recorded recovery amount {amount} · Recorded at {at}</Text>
        <Text variant="caption" color="muted" critical>
          Receivable status {recoveryField(row.receivable_status)} · Payout status {recoveryField(row.payout_status)} · Transfer status {recoveryField(row.transfer_status)}
        </Text>
      </View>
    );
  };
  const reversalDetails = (reversal: AdminBookingDetail['reversals'][number]) => (
    <Text key={reversal.id} variant="footnote" critical>
      Reversal {reversal.id} · Transfer {reversal.payout_transfer_id} ·
      {formatINR(reversal.amount)} · {reversal.status} · {reversal.attempts} attempts
      {reversal.last_error ? ` · ${reversal.last_error}` : ''}
    </Text>
  );
  const transferDetails = (transfer: AdminBookingDetail['transfers'][number]) => (
    <View key={transfer.id} style={{ gap: 2 }}>
      <Text variant="caption" color="muted" critical>Transfer {transfer.id} · Payout {transfer.payout_id}</Text>
      <Text variant="footnoteStrong" critical>
        Transfer amount recorded {formatINR(transfer.amount)} · {transfer.status === 'transferred' ? 'Transfer recorded / offset' : transfer.status} · {transfer.attempts} attempts
      </Text>
      <Text variant="caption" color="muted" critical>
        Rail {transfer.rail || 'unknown'} · Gateway {transfer.gateway_status || 'unknown'}
      </Text>
      {transfer.transferred_at ? (
        <Text variant="caption" color="muted" critical>
          {transfer.status === 'transferred' ? 'Transfer recorded at' : 'Prior transfer recorded at'} {new Date(transfer.transferred_at).toLocaleString('en-IN')}
        </Text>
      ) : null}
      {transfer.last_error ? <Text variant="caption" color="dangerText">{transfer.last_error}</Text> : null}
      {moneyLayoutEnabled ? data.reversals.filter((reversal) => reversal.payout_transfer_id === transfer.id).map(reversalDetails) : null}
      {recoveries?.map((row, index) => matchesTransfer(row, transfer) && recoveryRecord(row)
        ? recoveryDetails(row, index)
        : null)}
    </View>
  );
  return (
    <Screen
      header={<Header title={data.category} subtitle={id?.replaceAll('-', '').slice(0, 8).toUpperCase()} />}
      refreshing={readback.refreshing}
      onRefresh={load}
      scrollRef={scrollRef}
    >
      {readback.hasData && readback.lastSuccessfulAt != null ? (
        <Card gap={t.spacing.xs}>
          {readback.error ? <Text variant="footnote" color="dangerText">Refresh failed; showing the last successful booking read. {readback.error}</Text> : null}
          <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(readback.lastSuccessfulAt)}</Text>
          {readback.error ? <Button title="Retry booking refresh" size="sm" variant="outline" onPress={() => void load()} /> : null}
        </Card>
      ) : null}
      {!moneyLayoutEnabled ? navigation : null}
      <Card gap={t.spacing.md}>
        <Text variant="title2">{b.status?.replaceAll('_', ' ')}</Text>
        {moneyLayoutEnabled ? <Text variant="caption" color="muted" critical>Booking {b.id}</Text> : null}
        <Text>{data.customer.name} → {data.provider.name}</Text>
        <Text variant="footnote" color="muted">
          {data.customer.phone ?? 'No customer phone'} · {data.address?.line1}, {data.address?.city}
        </Text>
        <PriceRow label="Booking total" amount={b.total_amount ?? b.visit_fee ?? 0} emphasis="total" />
        {moneyLayoutEnabled ? (
          <>
            <Button title="Audit log" variant="outline"
              onPress={() => router.push({ pathname: '/admin/audit', params: { target: id } })} />
            {disputed ? (
              <Button title="Go to dispute resolution" variant="outline" onPress={() => {
                if (disputeY.current.key === scopeKey && disputeY.current.y != null) {
                  scrollRef.current?.scrollTo({ y: disputeY.current.y, animated: true });
                }
              }} />
            ) : null}
          </>
        ) : null}
      </Card>
      {moneyLayoutEnabled && disputePanel ? (
        <View onLayout={(event) => {
          if (disputeY.current.key === scopeKey) disputeY.current.y = event.nativeEvent.layout.y;
        }}>{disputePanel}</View>
      ) : null}
      {moneyLayoutEnabled ? navigation : null}
      <Card gap={t.spacing.sm}>
        <Text variant="title3">Payments</Text>
        {data.payments.length ? historyRows(data.payments, (p) => !['paid', 'refunded'].includes(p.status)).map((p) => moneyLayoutEnabled ? (() => {
          const transaction = presentMoneyTransaction({
            kind: 'admin-payment', actor: 'admin', parent: { kind: 'service', id: b.id },
            payment: {
              id: p.id, purpose: p.purpose, amount: p.amount, status: p.status,
              paid_at: p.paid_at, gateway_id: p.gateway_id, funding_source: p.funding_source,
            },
          });
          return transaction ? <TransactionCard key={p.id} transaction={transaction} /> : null;
        })() : (
          <View key={p.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text variant="footnote">{p.purpose} · {p.status}</Text>
              <Text variant="caption" color="muted">{adminPaymentFundingLabel(p)}</Text>
              <Text variant="caption" color="muted" critical>Payment {p.id}{p.gateway_id ? ` · Gateway ${p.gateway_id}` : ''}</Text>
            </View>
            <Text variant="footnoteStrong">{formatINR(p.amount)}</Text>
          </View>
        )) : <EmptyState compact title="No payments" icon="card-outline" />}
        {showAllButton(data.payments.length)}
      </Card>
      {!moneyLayoutEnabled ? timeline : null}
      <Card gap={t.spacing.sm}>
        <Text variant="title3">Refunds</Text>
        <Text variant="caption" color="muted">
          Failed refund amounts are failed attempts, not returned cash.
        </Text>
        {data.refunds.length ? historyRows(data.refunds, (refund) => refund.status !== 'refunded').map((refund) => (
          <View key={refund.id} style={{ gap: 2 }}>
            <Text variant="caption" color="muted" critical>Refund {refund.id} · Payment {refund.payment_id}</Text>
            <Text variant="footnoteStrong">
              {formatINR(refund.amount)} · {refund.status === 'failed' ? 'failed attempt' : refund.status === 'pending' ? 'queued' : refund.status === 'refunded' ? 'processed' : refund.status}
            </Text>
            <Text variant="caption" color="muted">
              {refund.attempts} attempts · {refund.last_error || 'No recorded error'}
            </Text>
          </View>
        )) : <EmptyState compact title="No refunds" icon="card-outline" />}
        {showAllButton(data.refunds.length)}
      </Card>
      <Card gap={t.spacing.sm}>
        <Text variant="title3">Payouts</Text>
        {recoveries === null ? (
          <Text variant="caption" color="muted">Recovery context UNVERIFIED / unavailable for this read.</Text>
        ) : recoveries.length === 0 ? (
          <Text variant="caption" color="muted">No recovery records returned for this booking.</Text>
        ) : null}
        {hasUnmatchedRecoveries ? (
          <Text variant="caption" color="dangerText">Some recovery rows could not be matched to this booking's payout and transfer; details are UNVERIFIED and not shown.</Text>
        ) : null}
        {hasUnverifiedUnmatchedId ? (
          <Text variant="caption" color="dangerText">Unmatched recovery ID UNVERIFIED / unavailable.</Text>
        ) : null}
        {data.payouts.length ? historyRows(data.payouts, (payout) => payout.status !== 'transferred').map((payout) => (
          <View key={payout.id} style={{ gap: 2 }}>
            <Text variant="caption" color="muted" critical>Payout {payout.id}</Text>
            <Text variant="footnoteStrong" critical>
              Current payout amount recorded {formatINR(payout.amount)} · {payout.status === 'transferred' ? 'Transfer recorded / offset' : payout.status}
            </Text>
            <Text variant="caption" color="muted" critical>
              Gross {formatINR(payout.gross)} · Commission {formatINR(payout.commission)}
            </Text>
            <Text variant="caption" color="muted" critical>
              Release after {new Date(payout.release_after).toLocaleString('en-IN')}
            </Text>
            {payout.transferred_at ? (
              <Text variant="caption" color="muted" critical>
                {payout.status === 'transferred' ? 'Transfer recorded at' : 'Prior transfer recorded at'} {new Date(payout.transferred_at).toLocaleString('en-IN')}
              </Text>
            ) : null}
            {moneyLayoutEnabled ? data.transfers.filter((transfer) => transfer.payout_id === payout.id).map(transferDetails) : null}
          </View>
        )) : <EmptyState compact title="No payouts" icon="cash-outline" />}
        {showAllButton(data.payouts.length)}
      </Card>
      <Card gap={t.spacing.sm}>
        <Text variant="title3">{moneyLayoutEnabled ? 'Transfers without a matching payout' : 'Transfers'}</Text>
        {(() => {
          const transfers = moneyLayoutEnabled
            ? data.transfers.filter((transfer) => !data.payouts.some((payout) => payout.id === transfer.payout_id))
            : data.transfers;
          return transfers.length ? transfers.map(transferDetails) : <EmptyState compact title={moneyLayoutEnabled ? 'No unmatched transfers' : 'No transfers'} icon="swap-horizontal-outline" />;
        })()}
      </Card>
      <Card gap={t.spacing.sm}>
        <Text variant="title3">{moneyLayoutEnabled ? 'Reversals without a matching transfer' : 'Reversals'}</Text>
        {(() => {
          const reversals = moneyLayoutEnabled
            ? data.reversals.filter((reversal) => !data.transfers.some((transfer) => transfer.id === reversal.payout_transfer_id))
            : data.reversals;
          return reversals.length ? reversals.map(reversalDetails) : <EmptyState compact title={moneyLayoutEnabled ? 'No unmatched reversals' : 'No reversals'} icon="return-down-back-outline" />;
        })()}
      </Card>
      <Card gap={t.spacing.sm}>
        <Text variant="title3">Provider receivables</Text>
        {moneyLayoutEnabled ? (
          <Text variant="caption" color="muted">
            Receivables shown here are for this booking. {recoveries === null
              ? 'Payout recovery context is unavailable for this read.'
              : 'Matched recovery records are shown with their payout transfer.'}
          </Text>
        ) : null}
        {data.receivables.length ? data.receivables.map((receivable) => (
          <Text key={receivable.id} variant="footnote" critical>
            Receivable {receivable.id} · {formatINR(receivable.amount - receivable.recovered)} outstanding · {receivable.status} · {receivable.reason}
          </Text>
        )) : <EmptyState compact title="No receivables" icon="wallet-outline" />}
      </Card>
      {moneyLayoutEnabled ? timeline : disputePanel}
    </Screen>
  );
}
