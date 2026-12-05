import { formatSchedule, istDateKey, nextDays, WINDOW_START_HOURS } from '../../../lib/schedule';
import { getRecurringEndDateOptions } from '../customerPresentation';
import { nextProviderDateKeys } from '../providerPresentation';
import {
  isRecurringEndDateEnabled,
  MAX_CUSTOM_DATES,
  providerRescheduleDateKeys,
  recurringCustomDateKeys,
  recurringPlanStartDate,
  recurringStartDateKeys,
  recurringTimeSlots,
  toScheduleWeekdays,
} from '../scheduleOptions';

const NOW = new Date('2027-01-10T06:00:00.000Z');

describe('recurring schedule option parity with the legacy chip lists', () => {
  const legacyDays = nextDays(NOW, 31).map((day) => istDateKey(day.date));

  it('start dates equal the legacy 14 chips', () => {
    expect(recurringStartDateKeys(NOW)).toEqual(legacyDays.slice(1, 15));
    expect(recurringStartDateKeys(NOW)).toHaveLength(14);
  });

  it('custom dates equal the legacy chips and keep the 120 date cap', () => {
    expect(recurringCustomDateKeys(NOW)).toEqual(legacyDays.slice(1));
    expect(MAX_CUSTOM_DATES).toBe(120);
  });

  it('end dates are enabled exactly where the legacy month paging listed them', () => {
    const start = '2027-01-20';
    const legacy = new Set<string>();
    for (let offset = 0; offset < 4; offset += 1) {
      getRecurringEndDateOptions(start, offset).dates.forEach((date) => legacy.add(date));
    }
    const sample = ['2027-01-19', '2027-01-20', '2027-01-31', '2027-02-01', '2027-03-15', '2027-04-30', '2026-12-31'];
    for (const key of sample) {
      expect(isRecurringEndDateEnabled(start, key)).toBe(legacy.has(key));
    }
    expect(isRecurringEndDateEnabled('', '2027-02-01')).toBe(false);
  });

  it('reschedule dates equal the provider-timezone legacy list', () => {
    for (const timezone of ['Asia/Kolkata', 'America/Los_Angeles']) {
      expect(providerRescheduleDateKeys(timezone, NOW)).toEqual(nextProviderDateKeys(timezone, NOW, 14));
    }
  });

  it('time slots carry the legacy start hours as keys', () => {
    expect(recurringTimeSlots().map((slot) => Number(slot.key))).toEqual([...WINDOW_START_HOURS]);
  });

  it('maps plan weekdays (7 = Sunday) to schedule weekdays (0 = Sunday)', () => {
    expect(toScheduleWeekdays([1, 4, 7])).toEqual([1, 4, 0]);
  });

  it('reads the start date from start_date (customer) or starts_on (provider)', () => {
    const plan = { start_date: '2026-12-15', starts_on: '2026-12-20' };
    expect(recurringPlanStartDate(plan)).toBe('2026-12-15');
    expect(recurringPlanStartDate(plan, 'provider')).toBe('2026-12-20');
    expect(recurringPlanStartDate({ starts_on: '2026-12-20' })).toBeUndefined();
  });

  it('renders "from <date>" for a customer plan', () => {
    const text = formatSchedule({
      kind: 'recurring',
      weekdays: toScheduleWeekdays([1, 4]),
      from: recurringPlanStartDate({ start_date: '2026-12-15' }),
    });
    expect(text).toBe('Every Mon & Thu · from 15 Dec');
  });
});
