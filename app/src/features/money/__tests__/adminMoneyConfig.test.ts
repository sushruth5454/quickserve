import {
  commissionConfigToDraft,
  diffAdminMoneyConfig,
  filterCommissionCategories,
  feesConfigToDraft,
  parseCommissionDraft,
  parseFeesDraft,
  parseCoinsDraft,
  coinsConfigToDraft,
} from '../adminMoneyConfig';
import type { AdminCommissionConfig, AdminPlatformFees } from '../../../lib/adminApi';
import type { CoinsConfig } from '../../../lib/coins';
import { isFeatureOn } from '../../../lib/featureFlagModel';
import { MoneyReadbackController, reconcileMoneyDraft } from '../moneyReadback';

describe('admin money configuration editors', () => {
  it('MN-CATEGORY-OVERRIDES-SEARCH filters names, service types and status without changing row identity', () => {
    const categories = [
      { id: 'air', name: 'Air-Conditioner Repair', archetype: 'inspect_quote', active: true, commission_bp: null },
      { id: 'yoga', name: 'Yoga Session', archetype: 'time_based', active: true, commission_bp: 0 },
      { id: 'plumbing', name: 'Plumbing', archetype: 'fixed', active: false, commission_bp: null },
    ];

    const nameMatches = filterCommissionCategories(categories, '  air conditioner  ');
    expect(nameMatches).toEqual([categories[0]]);
    expect(nameMatches[0]).toBe(categories[0]);
    expect(filterCommissionCategories(categories, 'TIME BASED')).toEqual([categories[1]]);
    expect(filterCommissionCategories(categories, 'active')).toEqual([categories[0], categories[1]]);
    expect(filterCommissionCategories(categories, 'inactive')).toEqual([categories[2]]);
    expect(filterCommissionCategories(categories, '   ')).toEqual(categories);
    expect(filterCommissionCategories(categories, 'no such category')).toEqual([]);
    expect(categories.map((category) => category.id)).toEqual(['air', 'yoga', 'plumbing']);
  });

  it('MN-EDITORS-PAISE-UNITS preserves exact paise, basis-point and null semantics', () => {
    const coins: CoinsConfig = {
      coin_paise: 10,
      earn_rate_bp: 100,
      per_txn_cap_paise: null,
      first_txn_bonus_paise: 1000,
      monthly_cap_paise: 100000,
      redeem_cap_bp: 1000,
      expiry_months: 6,
      pilot_budget_paise: null,
    };
    expect(parseCoinsDraft(coinsConfigToDraft(coins))).toEqual(coins);
    expect(parseCoinsDraft({
      ...coinsConfigToDraft(coins),
      earnRateBp: '10000',
      redeemCapBp: '10000',
    })).toMatchObject({ earn_rate_bp: 10000, redeem_cap_bp: 10000 });
    expect(() => parseCoinsDraft({ ...coinsConfigToDraft(coins), coinPaise: '2' }))
      .toThrow('Coin denomination must be 1, 10, or 100 paise.');
    expect(() => parseCoinsDraft({ ...coinsConfigToDraft(coins), earnRateBp: '10001' }))
      .toThrow('Earn rate is out of range.');

    const fees: AdminPlatformFees = {
      inspect_quote: 2999,
      time_based_session: 2900,
      pack: 4900,
      proposal: { bp: 125, min: 9900, max: 49900 },
    };
    expect(parseFeesDraft(feesConfigToDraft(fees))).toEqual(fees);
    expect(parseFeesDraft({
      inspectQuote: '29.99',
      timeBasedSession: '29.00',
      pack: '49.00',
      proposalPercent: '1.25',
      proposalMinimum: '99.00',
      proposalMaximum: '499.00',
    })).toEqual(fees);
    expect(() => parseFeesDraft({
      inspectQuote: '29.99',
      timeBasedSession: '29.00',
      pack: '49.00',
      proposalPercent: '1.25',
      proposalMinimum: '500.00',
      proposalMaximum: '499.00',
    })).toThrow('Proposal minimum cannot exceed its maximum.');

    const diff = diffAdminMoneyConfig(
      { inspect_quote: 2900, proposal: { bp: 100, min: 9900, max: 49900 } },
      { inspect_quote: 2999, proposal: { bp: 125, min: 9900, max: 49900 } },
    );
    expect(diff).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'inspect_quote', current: '2900 paise', draft: '2999 paise' }),
      expect.objectContaining({ path: 'proposal.bp', current: '100 bp', draft: '125 bp' }),
    ]));
  });

  it('MN-COMMISSION-PRESERVE-EXTENSIONS roundtrips fixed tiers and proposal terms, while legacy saves omit them', () => {
    const config: AdminCommissionConfig = {
      founding_days: 30,
      tiers: [{ min_jobs: 50, bp: 1300 }, { min_jobs: 0, bp: 1500 }],
      repeat_discount_bp: 400,
      repeat_floor_bp: 500,
      time_based: { one_off_bp: 1000, recurring_bp: 800 },
      fixed: {
        tiers: [{ min_jobs: 100, bp: 1200 }, { min_jobs: 0, bp: 1500 }],
      },
      proposal: { bp: 800, cap_paise: 500000 },
    };
    const draft = commissionConfigToDraft(config);
    expect(parseCommissionDraft(draft, { includeExtensions: true })).toEqual(config);

    const legacy = parseCommissionDraft(draft, { includeExtensions: false });
    expect(legacy).not.toHaveProperty('fixed');
    expect(legacy).not.toHaveProperty('proposal');

    expect(() => parseCommissionDraft({
      ...draft,
      fixed: { tiers: draft.fixed!.tiers.map((tier, index) => ({
        ...tier,
        minJobs: index === 0 ? '0' : '0',
      })) },
    }, { includeExtensions: true })).toThrow('Fixed tier job thresholds must be unique.');
    expect(() => parseCommissionDraft({
      ...draft,
      proposal: { bp: '3001', capPaise: '500000' },
    }, { includeExtensions: true })).toThrow('Proposal commission rate must be between 0 and 3000.');
    expect(() => parseCommissionDraft({
      ...draft,
      proposal: { bp: '800', capPaise: '0' },
    }, { includeExtensions: true })).toThrow('Proposal commission cap must be between 1 and 100000000 paise.');
    expect(() => parseCommissionDraft({
      ...draft,
      proposal: { bp: '800', capPaise: '100000001' },
    }, { includeExtensions: true })).toThrow('Proposal commission cap must be between 1 and 100000000 paise.');
    expect(() => parseCommissionDraft({
      ...draft,
      fixed: {
        tiers: Array.from({ length: 11 }, (_, minJobs) => ({
          id: `tier-${minJobs}`,
          minJobs: String(minJobs),
          bp: '1000',
        })),
      },
    }, { includeExtensions: true })).toThrow('Fixed tier requires 1 to 10 tiers.');
    expect(() => parseCommissionDraft({
      ...draft,
      fixed: { tiers: [{ ...draft.fixed!.tiers[1]!, minJobs: '1' }] },
    }, { includeExtensions: true })).toThrow('Fixed tier requires exactly one base tier starting at 0 jobs.');
    expect(() => parseCommissionDraft({
      ...draft,
      fixed: { tiers: draft.fixed!.tiers.map((tier) => ({ ...tier, minJobs: '-1' })) },
    }, { includeExtensions: true })).toThrow('Fixed tier job threshold must be a non-negative whole number.');
    expect(() => parseCommissionDraft({
      ...draft,
      fixed: { tiers: draft.fixed!.tiers.map((tier) => ({ ...tier, bp: '3001' })) },
    }, { includeExtensions: true })).toThrow('Fixed tier rate must be between 0 and 3000.');

    const changed = parseCommissionDraft({
      ...draft,
      proposal: { bp: '900', capPaise: '600000' },
    }, { includeExtensions: true });
    expect(diffAdminMoneyConfig(config, changed)).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'proposal.bp', current: '800 bp', draft: '900 bp' }),
      expect.objectContaining({ path: 'proposal.cap_paise', current: '500000 paise', draft: '600000 paise' }),
    ]));
  });

  it('MN-EDITORS-FAIL-DIRTY retains the successful readback and dirty values when refresh fails', async () => {
    const controller = new MoneyReadbackController<{ fees: number }>('admin-money', true);
    await controller.reload(async () => ({ fees: 2900 }));
    await controller.reload(async () => { throw new Error('summary refresh unavailable'); });

    const draft = { inspectQuote: '29.99' };
    const reconciled = reconcileMoneyDraft(draft, { inspectQuote: '35.00' }, true);
    expect(controller.getSnapshot().hasData).toBe(true);
    expect(controller.getSnapshot().data).toEqual({ fees: 2900 });
    expect(controller.getSnapshot().error).toBe('summary refresh unavailable');
    expect(reconciled).toEqual(draft);
  });

  it('MN-CLASS-C-PARENTS requires both the brand parent and an explicitly enabled money leaf', () => {
    expect(isFeatureOn({ oorva_brand: false, oorva_admin_money_ux: true }, 'oorva_admin_money_ux')).toBe(false);
    expect(isFeatureOn({ oorva_brand: true }, 'oorva_admin_money_ux')).toBe(false);
    expect(isFeatureOn({ oorva_brand: true, oorva_admin_money_ux: true }, 'oorva_admin_money_ux')).toBe(true);
  });
});
