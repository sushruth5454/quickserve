import type { CommissionTier } from '../../lib/apiTypes';
import type { AdminCommissionCategory, AdminCommissionConfig, AdminPlatformFees } from '../../lib/adminApi';
import type { CoinsConfig } from '../../lib/coins';
import { formatINR } from '../../lib/money';
import { parseRupees } from '../../lib/onboarding/validation';

export interface CoinsDraft {
  coinPaise: string;
  earnRateBp: string;
  perTxnCapPaise: string;
  firstTxnBonusPaise: string;
  monthlyCapPaise: string;
  redeemCapBp: string;
  expiryMonths: string;
  pilotBudgetPaise: string;
}

export interface CommissionTierDraft {
  id: string;
  minJobs: string;
  bp: string;
}

export interface CommissionDraft {
  foundingDays: string;
  tiers: CommissionTierDraft[];
  timeBasedOneOffBp: string;
  timeBasedRecurringBp: string;
  repeatDiscountBp: string;
  repeatFloorBp: string;
  fixed: { tiers: CommissionTierDraft[] } | null;
  proposal: { bp: string; capPaise: string } | null;
}

export interface FeesDraft {
  inspectQuote: string;
  timeBasedSession: string;
  pack: string;
  proposalPercent: string;
  proposalMinimum: string;
  proposalMaximum: string;
}

export interface AdminMoneyDiffEntry {
  path: string;
  label: string;
  current: string;
  draft: string;
}

export function formatPaisePreview(value: string): string | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const paise = Number(trimmed);
  if (!Number.isSafeInteger(paise)) return null;
  return `${paise} paise = ${formatINR(paise)}`;
}

export function formatBasisPointsPreview(value: string): string | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const basisPoints = Number(trimmed);
  if (!Number.isSafeInteger(basisPoints)) return null;
  return `${basisPoints} bp = ${(basisPoints / 100).toFixed(2)}%`;
}

export function filterCommissionCategories(
  categories: readonly AdminCommissionCategory[],
  query: string,
): AdminCommissionCategory[] {
  const terms = normalizeCategorySearch(query).split(' ').filter(Boolean);
  if (terms.length === 0) return [...categories];

  return categories.filter((category) => {
    const searchableWords = normalizeCategorySearch([
      category.name,
      category.archetype,
    ].join(' ')).split(' ');
    const status = category.active ? 'active' : 'inactive';
    return terms.every((term) => status === term || searchableWords.some((word) => word.includes(term)));
  });
}

export function coinsConfigToDraft(config: CoinsConfig): CoinsDraft {
  return {
    coinPaise: String(config.coin_paise),
    earnRateBp: String(config.earn_rate_bp),
    perTxnCapPaise: config.per_txn_cap_paise == null ? '' : String(config.per_txn_cap_paise),
    firstTxnBonusPaise: String(config.first_txn_bonus_paise),
    monthlyCapPaise: String(config.monthly_cap_paise),
    redeemCapBp: String(config.redeem_cap_bp),
    expiryMonths: String(config.expiry_months),
    pilotBudgetPaise: config.pilot_budget_paise == null ? '' : String(config.pilot_budget_paise),
  };
}

export function parseCoinsDraft(draft: CoinsDraft): CoinsConfig {
  const config: CoinsConfig = {
    coin_paise: wholeNumber(draft.coinPaise, 'Coin denomination'),
    earn_rate_bp: wholeNumber(draft.earnRateBp, 'Earn rate', 10000),
    per_txn_cap_paise: optionalWholeNumber(draft.perTxnCapPaise, 'Per-booking cap'),
    first_txn_bonus_paise: wholeNumber(draft.firstTxnBonusPaise, 'First-booking bonus'),
    monthly_cap_paise: wholeNumber(draft.monthlyCapPaise, 'Monthly cap'),
    redeem_cap_bp: wholeNumber(draft.redeemCapBp, 'Redemption cap', 10000),
    expiry_months: wholeNumber(draft.expiryMonths, 'Expiry months'),
    pilot_budget_paise: optionalWholeNumber(draft.pilotBudgetPaise, 'Pilot budget'),
  };
  if (![1, 10, 100].includes(config.coin_paise)) {
    throw new Error('Coin denomination must be 1, 10, or 100 paise.');
  }
  return config;
}

export function commissionConfigToDraft(config: AdminCommissionConfig): CommissionDraft {
  return {
    foundingDays: String(config.founding_days),
    tiers: toTierDrafts(config.tiers, 'standard'),
    timeBasedOneOffBp: String(config.time_based.one_off_bp),
    timeBasedRecurringBp: String(config.time_based.recurring_bp),
    repeatDiscountBp: String(config.repeat_discount_bp),
    repeatFloorBp: String(config.repeat_floor_bp),
    fixed: config.fixed
      ? { tiers: toTierDrafts(config.fixed.tiers, 'fixed') }
      : null,
    proposal: config.proposal
      ? { bp: String(config.proposal.bp), capPaise: String(config.proposal.cap_paise) }
      : null,
  };
}

export function parseCommissionDraft(
  draft: CommissionDraft,
  { includeExtensions = false }: { includeExtensions?: boolean } = {},
): AdminCommissionConfig {
  const founding_days = wholeNumber(draft.foundingDays, 'Founding days', 365, 0, 'Founding days must be between 0 and 365.');
  const tiers = parseTiers(draft.tiers, 'Commission');
  const config: AdminCommissionConfig = {
    founding_days,
    tiers,
    time_based: {
      one_off_bp: wholeNumber(draft.timeBasedOneOffBp, 'One-off session rate', 3000, 0, 'One-off session rate must be between 0 and 3000.'),
      recurring_bp: wholeNumber(draft.timeBasedRecurringBp, 'Recurring session rate', 3000, 0, 'Recurring session rate must be between 0 and 3000.'),
    },
    repeat_discount_bp: wholeNumber(draft.repeatDiscountBp, 'Repeat discount', 3000, 0, 'Repeat discount must be between 0 and 3000.'),
    repeat_floor_bp: wholeNumber(draft.repeatFloorBp, 'Repeat floor', 3000, 0, 'Repeat floor must be between 0 and 3000.'),
  };
  if (!includeExtensions) return config;
  if (draft.fixed) config.fixed = { tiers: parseTiers(draft.fixed.tiers, 'Fixed tier') };
  if (draft.proposal) {
    config.proposal = {
      bp: wholeNumber(draft.proposal.bp, 'Proposal commission rate', 3000, 0, 'Proposal commission rate must be between 0 and 3000.'),
      cap_paise: wholeNumber(draft.proposal.capPaise, 'Proposal commission cap', 100000000, 1, 'Proposal commission cap must be between 1 and 100000000 paise.'),
    };
  }
  return config;
}

export function parseCategoryCommission(value: string): number | null {
  return value.trim() ? wholeNumber(value, 'Category commission', 3000, 0, 'Category commission must be between 0 and 3000.') : null;
}

export function feesConfigToDraft(fees: AdminPlatformFees): FeesDraft {
  return {
    inspectQuote: paiseToRupees(fees.inspect_quote),
    timeBasedSession: paiseToRupees(fees.time_based_session),
    pack: paiseToRupees(fees.pack),
    proposalPercent: (fees.proposal.bp / 100).toFixed(2),
    proposalMinimum: paiseToRupees(fees.proposal.min),
    proposalMaximum: paiseToRupees(fees.proposal.max),
  };
}

export function parseFeesDraft(draft: FeesDraft): AdminPlatformFees {
  const config: AdminPlatformFees = {
    inspect_quote: amountPaise(draft.inspectQuote, 'Inspect booking fee'),
    time_based_session: amountPaise(draft.timeBasedSession, 'Session fee'),
    pack: amountPaise(draft.pack, 'Pack fee'),
    proposal: {
      bp: percentBp(draft.proposalPercent),
      min: amountPaise(draft.proposalMinimum, 'Proposal minimum'),
      max: amountPaise(draft.proposalMaximum, 'Proposal maximum'),
    },
  };
  if (config.proposal.min > config.proposal.max) {
    throw new Error('Proposal minimum cannot exceed its maximum.');
  }
  return config;
}

export function diffAdminMoneyConfig(current: unknown, draft: unknown): AdminMoneyDiffEntry[] {
  const currentValues = flattenMoneyConfig(current);
  const draftValues = flattenMoneyConfig(draft);
  const paths = [...new Set([...currentValues.keys(), ...draftValues.keys()])].sort();
  return paths.flatMap((path) => {
    const before = currentValues.get(path);
    const after = draftValues.get(path);
    if (sameValue(before, after)) return [];
    return [{
      path,
      label: humanizePath(path),
      current: formatDiffValue(path, before),
      draft: formatDiffValue(path, after),
    }];
  });
}

function toTierDrafts(tiers: CommissionTier[], prefix: string): CommissionTierDraft[] {
  return [...tiers]
    .sort((a, b) => b.min_jobs - a.min_jobs)
    .map((tier, index) => ({ id: `${prefix}-saved-${index}`, minJobs: String(tier.min_jobs), bp: String(tier.bp) }));
}

function parseTiers(draft: CommissionTierDraft[], label: string): CommissionTier[] {
  const tiers = draft.map((tier) => ({
    min_jobs: wholeNumber(tier.minJobs, `${label} job threshold`, 2147483647),
    bp: wholeNumber(tier.bp, `${label} rate`, 3000, 0, `${label} rate must be between 0 and 3000.`),
  }));
  if (tiers.length < 1 || tiers.length > 10) {
    throw new Error(`${label} requires 1 to 10 tiers.`);
  }
  if (new Set(tiers.map((tier) => tier.min_jobs)).size !== tiers.length) {
    throw new Error(`${label} job thresholds must be unique.`);
  }
  if (tiers.filter((tier) => tier.min_jobs === 0).length !== 1) {
    throw new Error(`${label} requires exactly one base tier starting at 0 jobs.`);
  }
  return tiers.sort((a, b) => b.min_jobs - a.min_jobs);
}

function wholeNumber(
  value: string,
  label: string,
  max = 2147483647,
  min = 0,
  rangeError?: string,
): number {
  if (!/^\d+$/.test(value.trim())) throw new Error(`${label} must be a non-negative whole number.`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`${label} is out of range.`);
  if (parsed < min || parsed > max) {
    throw new Error(rangeError ?? `${label} is out of range.`);
  }
  return parsed;
}

function optionalWholeNumber(value: string, label: string): number | null {
  return value.trim() ? wholeNumber(value, label) : null;
}

function amountPaise(value: string, label: string): number {
  const parsed = parseRupees(value);
  if (parsed == null || !Number.isSafeInteger(parsed) || parsed < 0 || parsed > 100000000) {
    throw new Error(`${label} must be a non-negative rupee amount within the supported range.`);
  }
  return parsed;
}

function percentBp(value: string): number {
  if (!/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(value.trim())) {
    throw new Error('Proposal percentage must be a number from 0 to 100 with at most two decimals.');
  }
  const bp = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(bp) || bp > 10000) {
    throw new Error('Proposal percentage must be between 0 and 100.');
  }
  return bp;
}

function paiseToRupees(paise: number): string {
  return (paise / 100).toFixed(2);
}

function normalizeCategorySearch(value: string): string {
  return value.trim().toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ');
}

function flattenMoneyConfig(value: unknown, path = ''): Map<string, unknown> {
  const values = new Map<string, unknown>();
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      for (const [childPath, childValue] of flattenMoneyConfig(item, `${path}[${index}]`)) {
        values.set(childPath, childValue);
      }
    });
  } else if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (child === undefined) continue;
      const childPath = path ? `${path}.${key}` : key;
      for (const [childKey, childValue] of flattenMoneyConfig(child, childPath)) {
        values.set(childKey, childValue);
      }
    }
  } else if (path) {
    values.set(path, value);
  }
  return values;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sameValue(left: unknown, right: unknown): boolean {
  return left === right;
}

function humanizePath(path: string): string {
  return path
    .replace(/\[(\d+)\]/g, ' tier $1')
    .replace(/[._]/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDiffValue(path: string, value: unknown): string {
  if (value === undefined) return 'Omitted';
  if (value === null) {
    if (/(cap|budget|per_txn)/i.test(path)) return 'No cap (null)';
    if (/commission_bp$/.test(path)) return 'Default schedule (null)';
    return 'null';
  }
  if (typeof value !== 'number') return String(value);
  if (/(?:_paise|\.min|\.max|\.cap_paise)$|^(?:inspect_quote|time_based_session|pack)$/.test(path)) {
    return `${value} paise`;
  }
  if (/(?:_bp|\.bp)$/.test(path)) return `${value} bp`;
  if (/min_jobs$/.test(path)) return `${value} jobs`;
  if (/founding_days$/.test(path)) return `${value} days`;
  if (/expiry_months$/.test(path)) return `${value} months`;
  return String(value);
}
