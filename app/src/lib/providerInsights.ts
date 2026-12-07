/** Pure provider-side derivations (commission tier progress, acceptance/completion rates). */
import type { CommissionTerms } from './apiTypes';
import type { BookingStatus, KycStatus, PayoutStatus, PayoutStatusRow, ProviderStatementRow } from './types';

export interface ProviderStatementTotals {
  gross: number;
  commission: number;
  gstOnCommission: number;
  reversedAmount: number;
  net: number;
  pending: number;
  frozen: number;
  failed: number;
  transferred: number;
  reversed: number;
  partiallyReversed: number;
  demo: number;
}

export function summarizeProviderStatement(rows: ProviderStatementRow[]): ProviderStatementTotals {
  return rows.reduce<ProviderStatementTotals>((totals, row) => {
    if (row.status === 'demo') {
      totals.demo += row.net;
      return totals;
    }
    totals.gross += row.gross;
    totals.commission += row.commission;
    totals.gstOnCommission += row.gst_on_commission;
    totals.reversedAmount += row.reversed_amount;
    totals.net += row.net;
    if (row.status === 'pending') totals.pending += row.net;
    else if (row.status === 'frozen') totals.frozen += row.net;
    else if (row.status === 'failed') totals.failed += row.net;
    else if (row.status === 'transferred') totals.transferred += row.net;
    else if (row.status === 'reversed') totals.reversed += row.net;
    else if (row.status === 'partially_reversed') totals.partiallyReversed += row.net;
    return totals;
  }, {
    gross: 0,
    commission: 0,
    gstOnCommission: 0,
    reversedAmount: 0,
    net: 0,
    pending: 0,
    frozen: 0,
    failed: 0,
    transferred: 0,
    reversed: 0,
    partiallyReversed: 0,
    demo: 0,
  });
}

export interface PayoutStatusCopy {
  label: string;
  detail: string;
  tone: 'warning' | 'danger' | 'success' | 'neutral';
}

export function payoutStatusCopy(status: PayoutStatus): PayoutStatusCopy {
  switch (status) {
    case 'pending':
      return { label: 'Pending', detail: 'This payout is not marked as transferred yet; its transfer may still be processing.', tone: 'warning' };
    case 'frozen':
      return { label: 'On hold · dispute', detail: 'This payout is on hold while the dispute is reviewed.', tone: 'danger' };
    case 'failed':
      return { label: 'Payment problem', detail: 'A payout transfer failed; the full payout is not confirmed as paid.', tone: 'danger' };
    case 'transferred':
      return {
        label: 'Transfer recorded',
        detail: 'A transfer or offset was recorded; bank confirmation is not available here.',
        tone: 'neutral',
      };
    case 'reversed':
      return { label: 'Reversed', detail: 'This payout was reversed.', tone: 'neutral' };
    case 'partially_reversed':
      return { label: 'Partly reversed', detail: 'Part of this payout was reversed; see the adjustment amount.', tone: 'neutral' };
    case 'demo':
      return { label: 'Demo only', detail: 'This simulated payout will not be transferred to a bank.', tone: 'neutral' };
  }
}

export function payoutTransferTimestampLabel(status: PayoutStatus, transferredAt: string | null): string | null {
  if (!transferredAt) return null;
  return status === 'transferred' ? 'Transfer recorded at' : 'Prior transfer recorded at';
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function istParts(iso: string): Date | null {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? new Date(t + IST_OFFSET_MS) : null;
}

/** e.g. "8 Dec 2026, 7:19 pm IST". Manual offset: Hermes Intl time-zone support is not reliable. */
export function formatIstDateTime(iso: string): string {
  const d = istParts(iso);
  if (!d) return 'an unknown time';
  const hour24 = d.getUTCHours();
  const hour12 = hour24 % 12 || 12;
  const minutes = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hour12}:${minutes} ${hour24 < 12 ? 'am' : 'pm'} IST`;
}

/** e.g. "8 Dec 2026". */
export function formatIstDate(iso: string): string {
  const d = istParts(iso);
  if (!d) return 'an unknown date';
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function payoutBreakdownMatches(p: { gross: number; commission: number; gst: number; amount: number }): boolean {
  return p.gross - p.commission - p.gst === p.amount;
}

export interface PayoutStateCopy {
  label: string;
  detail: string;
  tone: 'warning' | 'danger' | 'success' | 'neutral';
  /** True when the provider must add or verify a payout account (screen shows a button to set it up). */
  needsAccount: boolean;
}

/** Copy for a server-derived payout state (get_my_payout_statuses). Presentation only: no money state is inferred here. */
export function payoutStateCopy(row: PayoutStatusRow): PayoutStateCopy {
  const none = { needsAccount: false };
  switch (row.payout_state) {
    case 'demo':
      return { label: 'Demo only', detail: 'This simulated payout will not be transferred to a bank.', tone: 'neutral', ...none };
    case 'transferred':
      return {
        label: row.state_at ? `Transferred on ${formatIstDate(row.state_at)}` : 'Transferred',
        detail: row.utr ? `Bank reference (UTR): ${row.utr}` : 'The bank reference is not available here.',
        tone: 'success',
        ...none,
      };
    case 'partially_transferred':
      return { label: 'Partly transferred', detail: 'Part of this payout was transferred; the rest is still pending.', tone: 'warning', ...none };
    case 'reversed':
      return { label: 'Reversed', detail: 'This payout was reversed.', tone: 'neutral', ...none };
    case 'partially_reversed':
      return { label: 'Partly reversed', detail: 'Part of this payout was reversed; see the adjustment amount.', tone: 'neutral', ...none };
    case 'failed':
      return {
        label: 'Transfer failed',
        detail: 'The transfer failed after repeated attempts. This payout is not confirmed as paid.',
        tone: 'danger',
        ...none,
      };
    case 'dispute_hold':
      return { label: 'On hold · dispute', detail: 'This payout is on hold while the dispute is reviewed.', tone: 'danger', ...none };
    case 'processing':
      return {
        label: 'Processing',
        detail: row.state_at ? `A bank transfer started ${formatIstDateTime(row.state_at)}.` : 'A bank transfer is in progress.',
        tone: 'warning',
        ...none,
      };
    case 'rail_not_enabled':
      return {
        label: 'Payouts not enabled yet',
        detail: 'Bank transfers are not active on this platform yet. This payout is waiting for them to be enabled.',
        tone: 'warning',
        ...none,
      };
    case 'retrying': {
      const attempts = row.failed_attempts ?? 0;
      const next = row.state_at ? ` Next attempt ${formatIstDateTime(row.state_at)}.` : '';
      return {
        label: "Failed — we'll retry",
        detail: `${attempts === 1 ? 'The last attempt' : `The last ${attempts} attempts`} did not go through.${next}`,
        tone: 'warning',
        ...none,
      };
    }
    case 'on_hold':
      return {
        label: row.hold_until ? `On hold until ${formatIstDateTime(row.hold_until)}` : 'On hold',
        detail: 'Held for 24 h after completion for disputes and refunds.',
        tone: 'warning',
        ...none,
      };
    case 'needs_account':
      return {
        label: 'Payout account needed',
        detail: 'Add and verify your payout account so this payout can be transferred.',
        tone: 'warning',
        needsAccount: true,
      };
    case 'queued':
      return { label: 'Queued for transfer', detail: 'Waiting for the next transfer run.', tone: 'neutral', ...none };
    case 'unknown':
      return { label: 'Status unavailable', detail: 'The payout status is not available right now.', tone: 'neutral', ...none };
  }
}

export interface PayoutVerificationCopy {
  label: string;
  detail: string;
  tone: 'warning' | 'danger' | 'success' | 'neutral';
}

export function payoutVerificationCopy(status: KycStatus | null): PayoutVerificationCopy {
  switch (status) {
    case 'pending':
      return { label: 'Verification pending', detail: 'Payout verification has not completed.', tone: 'warning' };
    case 'under_review':
      return { label: 'Under review', detail: 'Payout verification is under review.', tone: 'warning' };
    case 'needs_clarification':
      return { label: 'Needs clarification', detail: 'Payout verification needs clarification.', tone: 'warning' };
    case 'verified':
      return { label: 'Verified', detail: 'Payout verification is complete.', tone: 'success' };
    case 'rejected':
      return { label: 'Rejected', detail: 'Payout verification was rejected.', tone: 'danger' };
    case 'suspended':
      return { label: 'Suspended', detail: 'Payout verification is suspended.', tone: 'danger' };
    default:
      return { label: 'Unavailable', detail: 'Payout verification status is unavailable.', tone: 'neutral' };
  }
}

export interface TierProgress {
  rateBp: number | null;
  /** Server-provided end of the 0% period, when the provider is still in it. */
  freeUntil: Date | null;
  currentTierMinJobs: number | null;
  nextRateBp: number | null;
  /** Completed in-app jobs still needed for the next tier. */
  jobsToNext: number | null;
  /** 0..1 towards the next tier (1 at the lowest tier). */
  progress: number;
}

export function tierProgress(p: { jobsCompleted: number; terms: CommissionTerms; at: Date }): TierProgress {
  const tiers = [...p.terms.tiers].sort((a, b) => a.min_jobs - b.min_jobs);
  const current = [...tiers].reverse().find((tier) => p.jobsCompleted >= tier.min_jobs) ?? null;
  const next = tiers.find((tier) => tier.min_jobs > p.jobsCompleted) ?? null;
  const parsedFreeUntil = p.terms.my_free_until ? new Date(p.terms.my_free_until) : null;
  const freeUntil = parsedFreeUntil && Number.isFinite(parsedFreeUntil.getTime()) && parsedFreeUntil > p.at ? parsedFreeUntil : null;

  if (!tiers.length) {
    return { rateBp: p.terms.my_bp, freeUntil, currentTierMinJobs: null, nextRateBp: null, jobsToNext: null, progress: 0 };
  }
  if (freeUntil) {
    return {
      rateBp: p.terms.my_bp,
      freeUntil,
      currentTierMinJobs: current?.min_jobs ?? null,
      nextRateBp: current?.bp ?? null,
      jobsToNext: null,
      progress: 0,
    };
  }
  if (!next || !current) {
    return {
      rateBp: p.terms.my_bp,
      freeUntil: null,
      currentTierMinJobs: current?.min_jobs ?? null,
      nextRateBp: null,
      jobsToNext: null,
      progress: 1,
    };
  }
  const span = next.min_jobs - current.min_jobs;
  return {
    rateBp: p.terms.my_bp,
    freeUntil: null,
    currentTierMinJobs: current.min_jobs,
    nextRateBp: next.bp,
    jobsToNext: next.min_jobs - p.jobsCompleted,
    progress: span > 0 ? Math.max(0, Math.min(1, (p.jobsCompleted - current.min_jobs) / span)) : 0,
  };
}

const NOT_ACCEPTED: BookingStatus[] = ['declined', 'expired'];
const UNDECIDED: BookingStatus[] = ['requested', 'cancelled'];

/**
 * acceptance = accepted / (accepted + declined + expired). Still-open requests and customer cancellations are excluded
 * (a cancelled booking may never have reached the provider).
 * completion = completed / (completed + disputed + refunded) — accepted jobs that ended, excluding the customer's own
 * choices (cancel, decline the quote). Null when there is nothing to measure.
 */
export function providerStats(statuses: BookingStatus[]): { acceptance: number | null; completion: number | null } {
  const decided = statuses.filter((s) => !UNDECIDED.includes(s));
  const accepted = decided.filter((s) => !NOT_ACCEPTED.includes(s)).length;
  const done = statuses.filter((s) => s === 'completed' || s === 'closed').length;
  const failed = statuses.filter((s) => s === 'disputed' || s === 'refunded').length;
  return {
    acceptance: decided.length ? accepted / decided.length : null,
    completion: done + failed ? done / (done + failed) : null,
  };
}

export const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`);
