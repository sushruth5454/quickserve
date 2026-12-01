import type { ProposalScheduleInput, ServicePackage } from '../../lib/types';
import { formatINR, rupeesToPaise } from '../../lib/money';

export const MIN_SAFE_PROPOSAL_REVISIONS = 0;
export const MAX_SAFE_PROPOSAL_REVISIONS = 10;

export interface ProposalRevisionBounds {
  defaultRevisions: number;
  minRevisions: number;
  maxRevisions: number;
}

export interface ProposalPackagePrefill {
  title: string;
  totalPaise: number;
  deliveryDate: string | null;
  revisions: number;
  deliverables: Array<{ type: string; qty: number; spec: string }>;
}

export function isProposalRevisionCount(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

export function hasProposalDelivery(deliverables: readonly { type: string }[]): boolean {
  return deliverables.some((item) => {
    const type = item.type.trim();
    return type !== '' && type !== 'revisions';
  });
}

export function parseDeliveryDate(value: string): Date | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!parts) return null;
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  if (calendarDate.getUTCFullYear() !== year || calendarDate.getUTCMonth() !== month - 1 || calendarDate.getUTCDate() !== day) {
    return null;
  }
  return new Date(`${value}T23:59:59+05:30`);
}

export function proposalAmountError(totalRupees: number, advancePercent: number, maxAdvanceBp: number): string | null {
  if (!Number.isFinite(totalRupees) || !Number.isFinite(advancePercent)) {
    return 'Enter a valid fixed total and advance';
  }
  const amount = rupeesToPaise(totalRupees);
  const advanceAmount = Math.round(amount * advancePercent / 100);
  if (amount <= 0 || advancePercent < 0 || advancePercent > 100) {
    return 'Enter a valid fixed total and advance between 0% and 100%';
  }
  if ((advancePercent > 0 && advanceAmount <= 0)
    || (advancePercent < 100 && advanceAmount >= amount)) {
    return 'Enter a valid fixed total and advance between 0% and 100%';
  }
  if (advanceAmount * 10000 > amount * maxAdvanceBp) {
    return `Advance can be at most ${maxAdvanceBp / 100}%`;
  }
  return null;
}

export function buildProposalSchedule(
  totalPaise: number,
  advancePercent: number,
  deliverables: readonly { type: string }[],
): ProposalScheduleInput[] {
  if (!Number.isInteger(totalPaise) || totalPaise <= 0
    || !Number.isFinite(advancePercent) || advancePercent < 0 || advancePercent > 100) {
    return [];
  }
  const advanceAmount = Math.round(totalPaise * advancePercent / 100);
  if (advanceAmount < 0 || advanceAmount > totalPaise) return [];

  const hasDelivery = hasProposalDelivery(deliverables);
  const schedule: ProposalScheduleInput[] = [];
  if (advanceAmount > 0) {
    schedule.push({ label: 'Booking advance', amount: advanceAmount, due_rule: 'at_booking' });
  }
  const balance = totalPaise - advanceAmount;
  if (balance > 0) {
    schedule.push({
      label: hasDelivery ? 'Delivery balance' : 'Final payment',
      amount: balance,
      due_rule: hasDelivery ? 'on_delivery' : 'on_completion',
    });
  }
  return schedule;
}

export function proposalFeeLabel(preview: { platform_fee: number; total_today: number }): string {
  return `Platform fee ${formatINR(preview.platform_fee)} · Total today ${formatINR(preview.total_today)}`;
}

export function proposalFeeChanged(
  shown: { platform_fee: number; service_due: number; total_today: number },
  latest: { platform_fee: number; service_due: number; total_today: number },
): boolean {
  return shown.platform_fee !== latest.platform_fee
    || shown.service_due !== latest.service_due
    || shown.total_today !== latest.total_today;
}

export function packageProposalPrefill(
  servicePackage: Pick<ServicePackage, 'title' | 'price_min' | 'turnaround_days' | 'revisions_included' | 'deliverables' | 'raw_files_included' | 'usage_rights'>,
  eventStart: string,
  revisionBounds: ProposalRevisionBounds = {
    defaultRevisions: 1,
    minRevisions: MIN_SAFE_PROPOSAL_REVISIONS,
    maxRevisions: MAX_SAFE_PROPOSAL_REVISIONS,
  },
): ProposalPackagePrefill {
  const start = new Date(eventStart);
  let deliveryDate: string | null = null;
  if (Number.isFinite(start.getTime()) && servicePackage.turnaround_days != null && servicePackage.turnaround_days >= 0) {
    start.setUTCDate(start.getUTCDate() + servicePackage.turnaround_days);
    deliveryDate = start.toISOString().slice(0, 10);
  }

  const deliverables = (servicePackage.deliverables ?? [])
    .filter((item) => item.type !== 'revisions')
    .map((item) => ({ type: item.type, qty: item.qty, spec: item.spec }));
  if (servicePackage.raw_files_included) {
    deliverables.push({ type: 'raw_files', qty: 1, spec: 'Raw files included' });
  }

  const rights = servicePackage.usage_rights ?? {};
  const rightsText = [
    rights.organic_posting ? 'Organic posting' : null,
    rights.paid_ads_days && rights.paid_ads_days > 0 ? `Paid ads for ${rights.paid_ads_days} days` : null,
    rights.exclusivity_days && rights.exclusivity_days > 0 ? `Exclusivity for ${rights.exclusivity_days} days` : null,
  ].filter(Boolean).join('; ');
  if (rightsText) deliverables.push({ type: 'usage_rights', qty: 1, spec: rightsText });

  const revisions = isProposalRevisionCount(
    servicePackage.revisions_included,
    revisionBounds.minRevisions,
    revisionBounds.maxRevisions,
  )
    ? servicePackage.revisions_included
    : revisionBounds.defaultRevisions;
  deliverables.push({ type: 'revisions', qty: revisions, spec: 'Revision rounds' });

  return {
    title: servicePackage.title,
    totalPaise: servicePackage.price_min ?? 0,
    deliveryDate,
    revisions,
    deliverables,
  };
}
