import { paymentRefundPresentation, paymentRowLabel, shouldShowPaymentRow } from '../bookingDetail/model';
import { formatINR } from '../../lib/money';
import { payoutBreakdownMatches, payoutStateCopy, payoutStatusCopy, payoutTransferTimestampLabel } from '../../lib/providerInsights';
import type { AdminBookingDetail, AdminProblemPayout } from '../../lib/adminApi';
import type { Payment, PaymentSchedule, Payout, PayoutStatus, PayoutStatusRow } from '../../lib/types';

export type MoneyActor = 'customer' | 'provider_owner' | 'manager' | 'staff' | 'admin';
export type MoneyParent =
  | { kind: 'service' | 'sports' | 'pack'; id: string }
  | null;
export type MoneyOpenTarget =
  | { kind: 'service' | 'sports'; id: string }
  | { kind: 'admin-service' | 'admin-sports'; id: string };
type MoneyRow = { label: string; value: string };
type Common = { actor: MoneyActor; parent: MoneyParent; readAt?: string | null };
export type AdminPaymentProjection = Pick<AdminBookingDetail['payments'][number],
  'id' | 'purpose' | 'amount' | 'status' | 'paid_at' | 'gateway_id' | 'funding_source'>;
export type MoneyTransactionInput =
  | (Common & { kind: 'payment'; payment: Payment; schedules: Pick<PaymentSchedule, 'payment_id' | 'label'>[] })
  | (Omit<Common, 'actor'> & { kind: 'admin-payment'; actor: 'admin'; payment: AdminPaymentProjection })
  | (Common & { kind: 'refund'; id: string; paymentId: string; amount: number; status: NonNullable<Payment['refunds']>[number]['status']; at: string | null })
  | (Common & { kind: 'payout'; id: string; amount: number; status: PayoutStatus; gross: number; commission: number; gst?: number; reversal?: number; createdAt?: string; releaseAfter?: string; transferredAt?: string | null; transferRef?: string | null; utr?: string | null; serverStatus?: PayoutStatusRow | null })
  | (Common & { kind: 'transfer'; id: string; amount: number; status: 'pending' | 'processing' | 'transferred' | 'failed'; rail?: string | null; gatewayStatus?: string | null; at?: string | null; recoveredAmount?: number; reversedAmount?: number });

export interface MoneyTransactionView {
  title: string;
  amountText: string;
  statusLabel: string;
  tone: 'neutral' | 'warning' | 'danger' | 'success';
  qualifiers: string[];
  breakdownRows: MoneyRow[];
  metadataRows: MoneyRow[];
  openTarget: MoneyOpenTarget | null;
  actions: { kind: 'open'; target: MoneyOpenTarget }[];
}

export function adminPaymentFundingLabel(payment: AdminPaymentProjection): string {
  const captured = ['paid', 'refund_pending', 'refund_processing', 'refunded'].includes(payment.status);
  const gatewayId = payment.gateway_id?.trim() ?? '';
  if (payment.funding_source === 'coins') return captured ? 'Coins applied' : 'Coins payment not captured';
  if (payment.funding_source === 'customer' && captured && gatewayId.startsWith('pay_demo_')) return 'Demo captured';
  if (payment.funding_source === 'customer' && captured && gatewayId.length > 0) return 'Cash captured';
  if (payment.funding_source === 'customer') return 'Customer funding; capture not confirmed';
  return 'Funding source not recorded';
}

export function statementTotalsOrder(moneyLayoutEnabled: boolean): readonly ('current' | 'details')[] {
  return moneyLayoutEnabled ? ['current', 'details'] : ['details', 'current'];
}

export function payoutAttentionScrollTarget(
  payouts: readonly Pick<Payout, 'id' | 'status'>[],
  status: 'frozen' | 'failed',
  layout: {
    historyY: number | null;
    groups: Readonly<Record<string, number>>;
    rows: Readonly<Record<string, { group: string; y: number }>>;
  },
  inset: number,
): { id: string; y: number } | null {
  if (layout.historyY == null) return null;
  for (const payout of payouts) {
    if (payout.status !== status) continue;
    const row = layout.rows[payout.id];
    if (!row) continue;
    const groupY = layout.groups[row.group];
    if (groupY == null) continue;
    return { id: payout.id, y: Math.max(0, layout.historyY + groupY + row.y - inset) };
  }
  return null;
}

export function canRetryPayout(payout: {
  status: AdminProblemPayout['status'];
  transfers: readonly Pick<AdminProblemPayout['transfers'][number], 'status'>[];
}): boolean {
  return payout.status === 'failed' && payout.transfers.some((transfer) => transfer.status === 'failed');
}

export function processingAgeLabel(startedAt: string | null, now: number): string | null {
  if (!startedAt) return null;
  const started = Date.parse(startedAt);
  if (!Number.isFinite(started)) return null;
  if (started > now) return 'Processing start is ahead of the device clock.';
  const minutes = Math.floor((now - started) / 60000);
  return `Age at last screen update: ${minutes} min (device clock).`;
}

function openTarget(parent: MoneyParent, actor: MoneyActor): MoneyOpenTarget | null {
  if (!parent || parent.kind === 'pack') return null;
  if (actor === 'admin') return { kind: parent.kind === 'service' ? 'admin-service' : 'admin-sports', id: parent.id };
  if (actor !== 'customer' && actor !== 'provider_owner') return null;
  return { kind: parent.kind, id: parent.id };
}

function formatPayoutDeduction(value: number): string {
  const signedValue = -value;
  return signedValue < 0 ? `−${formatINR(-signedValue)}` : formatINR(signedValue);
}

export function presentMoneyTransaction(input: MoneyTransactionInput): MoneyTransactionView | null {
  const metadataRows: MoneyRow[] = [];
  if (input.parent) metadataRows.push({ label: `${input.parent.kind} reference`, value: input.parent.id });
  if (input.readAt) metadataRows.push({ label: 'Read at', value: input.readAt });
  const target = openTarget(input.parent, input.actor);
  const base = {
    qualifiers: [] as string[],
    breakdownRows: [] as MoneyRow[],
    metadataRows,
    openTarget: target,
    actions: target ? [{ kind: 'open' as const, target }] : [],
  };
  if (input.kind === 'admin-payment') {
    const { payment } = input;
    metadataRows.push({ label: 'Payment', value: payment.id });
    if (payment.paid_at) metadataRows.push({ label: 'Paid at', value: payment.paid_at });
    if (payment.gateway_id) metadataRows.push({ label: 'Gateway reference', value: payment.gateway_id });
    return {
      ...base,
      title: `Payment · ${payment.purpose.replaceAll('_', ' ')}`,
      amountText: formatINR(payment.amount),
      statusLabel: payment.status.replaceAll('_', ' '),
      tone: payment.status === 'failed' ? 'danger' : 'neutral',
      qualifiers: [adminPaymentFundingLabel(payment)],
    };
  }
  if (input.kind === 'payment') {
    const { payment } = input;
    if (!shouldShowPaymentRow(payment)) return null;
    metadataRows.push({ label: 'Payment', value: payment.id });
    if (payment.paid_at) metadataRows.push({ label: 'Paid at', value: payment.paid_at });
    else metadataRows.push({ label: 'Created at', value: payment.created_at });
    return {
      ...base, title: paymentRowLabel(payment, input.schedules), amountText: formatINR(payment.amount),
      statusLabel: payment.status.replaceAll('_', ' '), tone: payment.status === 'failed' ? 'danger' : 'neutral',
      qualifiers: paymentRefundPresentation(payment).map((r) => `Refund ${formatINR(r.amountPaise)} · ${r.status}${r.at ? ` · ${r.at}` : ''}`),
    };
  }
  if (input.kind === 'refund') {
    metadataRows.push({ label: 'Refund', value: input.id }, { label: 'Payment', value: input.paymentId });
    if (input.at) metadataRows.push({ label: 'Recorded at', value: input.at });
    return {
      ...base, title: 'Refund', amountText: formatINR(input.amount),
      statusLabel: input.status === 'pending' ? 'Queued' : input.status === 'refunded' ? 'Processed' : input.status,
      tone: input.status === 'failed' ? 'danger' : input.status === 'refunded' ? 'neutral' : 'warning',
      qualifiers: input.status === 'failed' ? ['Failed attempt, not returned cash.'] : [],
    };
  }
  if (input.kind === 'payout') {
    const status = input.serverStatus ? payoutStateCopy(input.serverStatus) : payoutStatusCopy(input.status);
    metadataRows.push({ label: 'Payout', value: input.id });
    if (input.transferredAt) metadataRows.push({ label: payoutTransferTimestampLabel(input.status, input.transferredAt) ?? 'Transfer recorded at', value: input.transferredAt });
    else if (input.status === 'pending' && input.releaseAfter) metadataRows.push({ label: 'Release after', value: input.releaseAfter });
    else if (input.createdAt) metadataRows.push({ label: 'Created at', value: input.createdAt });
    if (input.actor !== 'staff' && input.actor !== 'manager') {
      if (input.transferRef) metadataRows.push({ label: 'Transfer', value: input.transferRef });
      if (input.utr) metadataRows.push({ label: 'UTR', value: input.utr });
    }
    const breakdownRows = [
      { label: 'Provider bill', value: formatINR(input.gross) },
      { label: 'Commission', value: formatPayoutDeduction(input.commission) },
    ];
    if (input.gst != null) breakdownRows.push({ label: 'GST on commission', value: formatPayoutDeduction(input.gst) });
    if (input.reversal != null && input.reversal > 0) breakdownRows.push({ label: 'Recorded transfer reversals (not deducted again)', value: formatINR(input.reversal) });
    const qualifiers = [status.detail];
    if (input.serverStatus && input.gst != null && !payoutBreakdownMatches({ gross: input.gross, commission: input.commission, gst: input.gst, amount: input.amount })) {
      qualifiers.push('The recorded amount differs from billed − commission − GST. Contact support before relying on this figure.');
    }
    return { ...base, title: 'Current payout amount recorded', amountText: formatINR(input.amount), statusLabel: status.label, tone: status.tone, qualifiers, breakdownRows };
  }
  metadataRows.push({ label: 'Transfer', value: input.id });
  if (input.at) metadataRows.push({ label: 'Recorded at', value: input.at });
  if (input.actor !== 'staff' && input.actor !== 'manager') {
    if (input.rail) metadataRows.push({ label: 'Rail', value: input.rail });
    if (input.gatewayStatus) metadataRows.push({ label: 'Gateway', value: input.gatewayStatus });
  }
  const breakdownRows: MoneyRow[] = [];
  if (input.recoveredAmount != null) breakdownRows.push({ label: 'Recovered', value: formatINR(input.recoveredAmount) });
  if (input.reversedAmount != null) breakdownRows.push({ label: 'Reversed', value: formatINR(input.reversedAmount) });
  return {
    ...base, title: 'Transfer amount recorded', amountText: formatINR(input.amount),
    statusLabel: input.status === 'transferred' ? 'Transfer recorded / offset' : input.status,
    tone: input.status === 'failed' ? 'danger' : input.status === 'processing' || input.status === 'pending' ? 'warning' : 'neutral',
    qualifiers: input.status === 'transferred' ? ['Bank confirmation is not available here.'] : [], breakdownRows,
  };
}
