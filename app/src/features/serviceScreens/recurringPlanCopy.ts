import type { ProviderPlanStatus } from '../recurring/providerTypes';

const PLAN_STATUS_LABELS: Record<ProviderPlanStatus, string> = {
  active: 'Active',
  paused: 'Paused',
  cancelled: 'Cancelled',
  completed: 'Completed',
};

const PROVIDER_DECISION_LABELS: Record<'pending' | 'accepted' | 'declined', string> = {
  pending: 'Awaiting your response',
  accepted: 'Accepted',
  declined: 'Declined',
};

export function recurringPlanStatusLabel(status: string): string {
  return PLAN_STATUS_LABELS[status as ProviderPlanStatus] ?? status.replaceAll('_', ' ');
}

export function recurringProviderDecisionLabel(decision: string): string {
  return PROVIDER_DECISION_LABELS[decision as keyof typeof PROVIDER_DECISION_LABELS] ?? decision.replaceAll('_', ' ');
}

export function canRespondToRecurringPlan(plan: {
  acceptance_mode: string;
  provider_acceptance: string;
  status: string;
}): boolean {
  return plan.acceptance_mode === 'plan'
    && plan.provider_acceptance === 'pending'
    && plan.status !== 'cancelled';
}

export function recurringDeclineReasonValid(reason: string): boolean {
  return reason.trim().length > 0;
}
