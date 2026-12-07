import { router } from 'expo-router';
import { Fragment, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  Badge,
  Button,
  Card,
  Divider,
  EmptyState,
  ErrorState,
  Header,
  InlineAlert,
  Screen,
  SkeletonCard,
  Text,
} from '../../components/ui';
import { getMyPayoutStatuses, getProviderStatement } from '../../lib/api';
import { formatINR } from '../../lib/money';
import {
  payoutStateCopy,
  payoutStatusCopy,
  payoutTransferTimestampLabel,
  summarizeProviderStatement,
} from '../../lib/providerInsights';
import { useAppFeatureFlags } from '../../lib/featureFlags';
import type { PayoutStatusRow, ProviderStatementRow } from '../../lib/types';
import { useTheme } from '../../theme';
import { useAuth } from '../../lib/auth';
import { formatMoneyReadAt } from '../money/moneyReadback';
import { useMoneyReadback } from '../money/useMoneyReadback';
import { TransactionCard } from '../../components/money/TransactionCard';
import { presentMoneyTransaction, statementTotalsOrder } from '../money/transactionPresentation';

const pad = (value: number) => String(value).padStart(2, '0');
const monthRange = (month: Date) => {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const from = `${year}-${pad(monthIndex + 1)}-01`;
  const to = `${year}-${pad(monthIndex + 1)}-${pad(new Date(year, monthIndex + 1, 0).getDate())}`;
  return { from, to };
};
const shiftMonth = (month: Date, amount: number) =>
  new Date(month.getFullYear(), month.getMonth() + amount, 1);
const fmtDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const fmtWhen = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  });

export default function EarningsStatement() {
  const t = useTheme();
  const flags = useAppFeatureFlags();
  const { userId, activeRole } = useAuth();
  const enabled = flags.isOn('provider_earnings_statement');
  const moneyLayoutEnabled = flags.isOn('oorva_provider_ux');
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const range = useMemo(() => monthRange(month), [month]);
  const statusClarityEnabled = flags.isOn('payout_status_clarity');
  const readback = useMoneyReadback({
    key: `provider-statement:${userId ?? 'signed-out'}:${activeRole}:${range.from}:${range.to}:${statusClarityEnabled}`,
    enabled: enabled && Boolean(userId),
    read: async () => {
      const statementRows = await getProviderStatement(range.from, range.to);
      const payoutStatuses = statusClarityEnabled && statementRows.length > 0
        ? await getMyPayoutStatuses(statementRows.map((r) => r.payout_id))
        : [];
      return { rows: statementRows, payoutStatuses };
    },
  });
  const rows = readback.data?.rows ?? [];
  const load = readback.reload;
  const serverStatusById = useMemo(() => {
    const map = new Map<string, PayoutStatusRow>();
    for (const row of readback.data?.payoutStatuses ?? []) map.set(row.payout_id, row);
    return map;
  }, [readback.data?.payoutStatuses]);

  const totals = useMemo(() => summarizeProviderStatement(rows ?? []), [rows]);

  return (
    <Screen
      header={<Header title="Monthly statement" />}
      refreshing={readback.refreshing}
      onRefresh={load}
    >
      {!enabled ? (
        <EmptyState
          icon="document-text-outline"
          title="Statements unavailable"
          message="Monthly earnings statements and venue payout rows are currently unavailable."
        />
      ) : (
        <>
          <Card gap={t.spacing.md}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                onPress={() => setMonth((current) => shiftMonth(current, -1))}
                hitSlop={8}
                style={{ padding: t.spacing.sm }}
              >
                <Ionicons name="chevron-back" size={20} color={t.colors.text} />
              </Pressable>
              <Text variant="title3" accessibilityRole="header">
                {month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next month"
                onPress={() => setMonth((current) => shiftMonth(current, 1))}
                hitSlop={8}
                style={{ padding: t.spacing.sm }}
              >
                <Ionicons name="chevron-forward" size={20} color={t.colors.text} />
              </Pressable>
            </View>
            <Text variant="footnote" color="muted" align="center">
              {fmtDate(range.from)} – {fmtDate(range.to)} · UTC
            </Text>
          </Card>

          {readback.hasData && readback.lastSuccessfulAt != null ? (
            <View style={{ gap: t.spacing.xs }}>
              {readback.error ? <InlineAlert message={`Refresh failed; showing the last successful statement. ${readback.error}`} /> : null}
              <Text variant="caption" color="muted">Last updated {formatMoneyReadAt(readback.lastSuccessfulAt)}</Text>
              {readback.error ? <Button title="Retry statement refresh" size="sm" variant="outline" onPress={() => void load()} /> : null}
            </View>
          ) : null}
          {readback.error && !readback.hasData ? (
            <ErrorState message={readback.error} onRetry={() => void load()} />
          ) : !readback.hasData ? (
            <SkeletonCard avatar={false} lines={4} />
          ) : (
            <>
              <Card gap={t.spacing.sm}>
                <Text variant="title3">Statement totals</Text>
                {statementTotalsOrder(moneyLayoutEnabled).map((section, index) => (
                  <Fragment key={section}>
                    {index > 0 ? <Divider /> : null}
                    {section === 'current' ? (
                      <>
                        <AmountLine label="Current payout amount recorded" value={totals.net} strong />
                        <Divider />
                        <AmountLine label="Pending transfer" value={totals.pending} />
                        <AmountLine label="On hold · dispute" value={totals.frozen} />
                        <AmountLine label="Payment problem" value={totals.failed} />
                      </>
                    ) : (
                      <>
                        <AmountLine label="Provider bill" value={totals.gross} />
                        <AmountLine label="Commission" value={-totals.commission} />
                        <AmountLine label="GST on commission" value={-totals.gstOnCommission} />
                        {totals.reversedAmount > 0 ? (
                          <>
                            <AmountLine label="Recorded transfer reversals" value={totals.reversedAmount} />
                            <Text variant="caption" color="muted" critical>
                              Reversal history is a separate, non-additive measure; it is not deducted again from the current payout amount.
                            </Text>
                          </>
                        ) : null}
                        {totals.demo > 0 ? (
                          <>
                            <AmountLine label="Demo-only rows (excluded)" value={totals.demo} />
                            <Text variant="caption" color="muted">
                              Demo-only amounts are simulated and are not bank transfers; they are excluded from statement totals.
                            </Text>
                          </>
                        ) : null}
                      </>
                    )}
                  </Fragment>
                ))}
                <Text variant="caption" color="muted">
                  Statutory deductions, if any, will be shown here. Customer platform fees are not part of your provider bill.
                </Text>
              </Card>

              <View style={{ gap: t.spacing.sm }}>
                <Text variant="title3" accessibilityRole="header">Payout rows</Text>
                <Text variant="caption" color="muted">Payout records are read-only; opening a booking does not change them.</Text>
                {rows.length === 0 ? (
                  <EmptyState title="No payouts this month" message="Payout records for this month will appear here." />
                ) : rows.map((row) => moneyLayoutEnabled
                  ? <StatementTransaction key={row.payout_id} row={row} serverStatus={serverStatusById.get(row.payout_id)} />
                  : <StatementRow key={row.payout_id} row={row} serverStatus={serverStatusById.get(row.payout_id)} />)}
              </View>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

function openPayoutAccount() {
  router.push({ pathname: '/provider-profile/[section]', params: { section: 'payouts', returnTo: 'hub' } });
}

function StatementTransaction({ row, serverStatus }: { row: ProviderStatementRow; serverStatus?: PayoutStatusRow }) {
  const t = useTheme();
  const parent = row.sports_booking_id
    ? { kind: 'sports' as const, id: row.sports_booking_id }
    : row.booking_id ? { kind: 'service' as const, id: row.booking_id } : null;
  const transaction = presentMoneyTransaction({
    kind: 'payout', actor: 'provider_owner', parent, id: row.payout_id, amount: row.net,
    status: row.status, gross: row.gross, commission: row.commission, gst: row.gst_on_commission,
    reversal: row.reversed_amount, createdAt: row.date, releaseAfter: row.release_after,
    transferredAt: row.transferred_at, transferRef: row.razorpay_transfer_id, utr: row.utr,
    serverStatus,
  });
  if (!transaction) return null;
  return (
    <View style={{ gap: t.spacing.xs }}>
      <TransactionCard transaction={transaction} onOpen={(target) => {
        if (target.kind === 'sports') router.push({ pathname: '/sports-booking/[id]', params: { id: target.id } });
        else if (target.kind === 'service') router.push({ pathname: '/booking/[id]', params: { id: target.id } });
      }} />
      {serverStatus?.payout_state === 'needs_account' ? (
        <Button title="Set up payout account" size="sm" variant="outline" onPress={openPayoutAccount} />
      ) : null}
    </View>
  );
}

function StatementRow({ row, serverStatus }: { row: ProviderStatementRow; serverStatus?: PayoutStatusRow }) {
  const t = useTheme();
  const status = serverStatus ? payoutStateCopy(serverStatus) : payoutStatusCopy(row.status);
  const openTarget = () => {
    if (row.sports_booking_id) {
      router.push({ pathname: '/sports-booking/[id]', params: { id: row.sports_booking_id } });
    } else if (row.booking_id) {
      router.push({ pathname: '/booking/[id]', params: { id: row.booking_id } });
    }
  };
  const releaseDate = new Date(row.release_after);
  const pendingDetail = row.status === 'pending' && !serverStatus
    ? releaseDate.getTime() > Date.now()
      ? `Scheduled for ${fmtWhen(row.release_after)}`
      : 'Awaiting transfer; the scheduled release time has passed.'
    : null;

  return (
    <Card gap={t.spacing.sm} padding={t.spacing.md}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${row.booking_ref}, ${status.label}, ${formatINR(row.net)}`}
        onPress={openTarget}
        style={{ gap: t.spacing.sm }}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: t.spacing.sm }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text variant="bodyStrong" critical>{row.booking_ref}</Text>
            <Text variant="caption" color="muted">{fmtDate(row.date)}</Text>
          </View>
          <Badge label={status.label} tone={status.tone} dot />
        </View>
        <AmountLine label="Provider bill" value={row.gross} />
        <AmountLine label="Commission" value={-row.commission} />
        <AmountLine label="GST on commission" value={-row.gst_on_commission} />
        {row.reversed_amount > 0 ? (
          <>
            <AmountLine label="Recorded transfer reversals" value={row.reversed_amount} />
            <Text variant="caption" color="muted" critical>
              Reversal history is a separate, non-additive measure; it is not deducted again from the current payout amount.
            </Text>
          </>
        ) : null}
        <Divider />
        <AmountLine label="Current payout amount recorded" value={row.net} strong />
        <Text variant="caption" color={row.status === 'failed' ? 'dangerText' : 'muted'} critical>
          {pendingDetail ?? status.detail}
        </Text>
        {row.transferred_at ? (
          <Text variant="caption" color="muted" critical>
            {payoutTransferTimestampLabel(row.status, row.transferred_at)} {fmtWhen(row.transferred_at)}
            {row.utr ? ` · UTR ${row.utr}` : ''}
            {row.razorpay_transfer_id ? ` · Transfer ${row.razorpay_transfer_id}` : ''}
          </Text>
        ) : row.razorpay_transfer_id || row.utr ? (
          <Text variant="caption" color="muted" critical>
            {row.razorpay_transfer_id ? `Transfer ${row.razorpay_transfer_id}` : ''}
            {row.utr ? ` · UTR ${row.utr}` : ''}
          </Text>
        ) : null}
        <Text variant="caption" color="muted" critical>Payout {row.payout_id}</Text>
      </Pressable>
      {serverStatus?.payout_state === 'needs_account' ? (
        <Button title="Set up payout account" size="sm" variant="outline" onPress={openPayoutAccount} />
      ) : null}
    </Card>
  );
}

function AmountLine({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <View style={{ gap: 2 }}>
      <Text variant={strong ? 'bodyStrong' : 'footnote'} color={strong ? 'text' : 'textSecondary'} critical>
        {label}
      </Text>
      <Text variant={strong ? 'bodyStrong' : 'footnote'} tabular critical>
        {value < 0 ? `−${formatINR(Math.abs(value))}` : formatINR(value)}
      </Text>
    </View>
  );
}
