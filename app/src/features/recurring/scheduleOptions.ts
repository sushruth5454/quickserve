import type { SlotItem } from '../../components/schedule/slotSelection';
import { formatWindow, istDateKey, nextDays, WINDOW_HOURS, WINDOW_START_HOURS } from '../../lib/schedule';
import { getRecurringEndDateOptions } from './customerPresentation';
import { nextProviderDateKeys } from './providerPresentation';

/** Most dates a custom plan accepts (the server-side limit mirrored in dates.ts). */
export const MAX_CUSTOM_DATES = 120;

/** Start-date choices: the 14 days after today. */
export function recurringStartDateKeys(now: Date): string[] {
  return nextDays(now, 31).slice(1, 15).map((day) => istDateKey(day.date));
}

/** "Choose dates" choices: every day after today in the 31-day window. */
export function recurringCustomDateKeys(now: Date): string[] {
  return nextDays(now, 31).slice(1).map((day) => istDateKey(day.date));
}

/** End dates are enabled exactly when the legacy month-by-month list for the start date contains them. */
export function isRecurringEndDateEnabled(startDate: string, dateKey: string): boolean {
  const start = /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate.split('-').map(Number) : null;
  const target = /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? dateKey.split('-').map(Number) : null;
  if (!start || !target) return false;
  const offset = (target[0]! - start[0]!) * 12 + (target[1]! - start[1]!);
  return offset >= 0 && getRecurringEndDateOptions(startDate, offset).dates.includes(dateKey);
}

/** Provider reschedule dates, in the provider's timezone. */
export function providerRescheduleDateKeys(timezone: string, now: Date): string[] {
  return nextProviderDateKeys(timezone, now, 14);
}

/**
 * Visit-time windows. Hours are wall-clock in the plan's timezone; the instants only carry the hour for grouping
 * (IST is the picker's reference), so the label is set explicitly.
 */
export function recurringTimeSlots(): SlotItem[] {
  return WINDOW_START_HOURS.map((hour) => ({
    key: String(hour),
    start: new Date(`2026-01-01T${String(hour).padStart(2, '0')}:00:00+05:30`),
    label: formatWindow(hour, hour + WINDOW_HOURS),
    state: 'available' as const,
  }));
}

/** Customer plans carry `start_date`; provider payloads carry `starts_on`. */
export function recurringPlanStartDate(plan: Record<string, unknown>, view: 'customer' | 'provider' = 'customer'): string | undefined {
  const value = view === 'provider' ? plan.starts_on : plan.start_date;
  return typeof value === 'string' && value ? value : undefined;
}

/** Plan weekdays use 1 = Monday … 7 = Sunday; the schedule formatter uses 0 = Sunday. */
export function toScheduleWeekdays(weekdays: readonly number[]): number[] {
  return weekdays.map((day) => day % 7);
}
