import {
  canRespondToRecurringPlan,
  recurringDeclineReasonValid,
  recurringPlanStatusLabel,
  recurringProviderDecisionLabel,
} from '../recurringPlanCopy';

describe('recurringPlanCopy', () => {
  it('maps raw plan enums to human labels', () => {
    expect(recurringPlanStatusLabel('active')).toBe('Active');
    expect(recurringPlanStatusLabel('paused')).toBe('Paused');
    expect(recurringProviderDecisionLabel('pending')).toBe('Awaiting your response');
    expect(recurringProviderDecisionLabel('declined')).toBe('Declined');
  });

  it('falls back to readable text for unknown values', () => {
    expect(recurringPlanStatusLabel('on_hold')).toBe('on hold');
    expect(recurringProviderDecisionLabel('needs_review')).toBe('needs review');
  });

  it('offers a plan-level response only for pending plan acceptance on a live plan', () => {
    expect(canRespondToRecurringPlan({ acceptance_mode: 'plan', provider_acceptance: 'pending', status: 'active' })).toBe(true);
    expect(canRespondToRecurringPlan({ acceptance_mode: 'occurrence', provider_acceptance: 'pending', status: 'active' })).toBe(false);
    expect(canRespondToRecurringPlan({ acceptance_mode: 'plan', provider_acceptance: 'accepted', status: 'active' })).toBe(false);
    expect(canRespondToRecurringPlan({ acceptance_mode: 'plan', provider_acceptance: 'pending', status: 'cancelled' })).toBe(false);
  });

  it('requires a non-blank decline reason', () => {
    expect(recurringDeclineReasonValid('   ')).toBe(false);
    expect(recurringDeclineReasonValid('Dates clash')).toBe(true);
  });
});
