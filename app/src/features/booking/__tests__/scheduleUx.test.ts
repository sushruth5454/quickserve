import { formatSchedule, formatWindow, istDateKey, nextDays, windowAvailable, windowStart, WINDOW_START_HOURS } from '../../../lib/schedule';
import { windowFits } from '../../../lib/onboarding/availability';
import type { ProviderSchedule } from '../../../lib/onboarding';
import { dayIndexForKey, enabledDayKeys, scheduleUxEnabled, totalLabel, windowSlotItems } from '../scheduleUx';

const NOWS = [
  new Date('2026-12-02T03:00:00.000Z'),
  new Date('2026-12-02T11:45:00.000Z'),
  new Date('2026-12-02T14:30:00.000Z'),
  new Date('2026-12-05T20:10:00.000Z'),
];

const SCHEDULES: (ProviderSchedule | null)[] = [
  null,
  {
    timezone: 'Asia/Kolkata',
    paused: false,
    max_jobs_per_day: null,
    slots: [
      { weekday: 1, start: '09:00', end: '13:00' },
      { weekday: 3, start: '10:00', end: '18:00' },
      { weekday: 5, start: '14:00', end: '20:00' },
    ],
    time_off: [],
    full_days: [],
  } as unknown as ProviderSchedule,
];

describe('schedule UX adapters match the legacy availability computation', () => {
  for (const now of NOWS) {
    for (const [index, sched] of SCHEDULES.entries()) {
      for (const duration of [120, 240]) {
        it(`enabled days and slot states at ${now.toISOString()} schedule#${index} ${duration}min`, () => {
          const days = nextDays(now, 7);
          const slotOk = (date: Date, h: number) => windowAvailable(date, h, now) && windowFits(sched, windowStart(date, h), duration);
          const dayOk = (date: Date) => WINDOW_START_HOURS.some((h) => slotOk(date, h));

          const legacyDays = days.filter((d) => dayOk(d.date)).map((d) => d.key);
          expect(enabledDayKeys(days, dayOk)).toEqual(legacyDays);

          for (const d of days) {
            const items = windowSlotItems(d.date, (h) => slotOk(d.date, h), formatWindow);
            expect(items.map((s) => s.key)).toEqual(WINDOW_START_HOURS.map(String));
            expect(items.filter((s) => s.state === 'available').map((s) => Number(s.key)))
              .toEqual(WINDOW_START_HOURS.filter((h) => slotOk(d.date, h)));
            expect(items.map((s) => new Date(s.start).getTime()))
              .toEqual(WINDOW_START_HOURS.map((h) => windowStart(d.date, h).getTime()));
          }
        });
      }
    }
  }
});

describe('prefill mapping', () => {
  it('maps a date key back to the same day index', () => {
    const days = nextDays(NOWS[0]!, 14);
    for (const [i, d] of days.entries()) {
      expect(dayIndexForKey(days, istDateKey(d.date))).toBe(i);
    }
    expect(dayIndexForKey(days, '1999-01-01')).toBe(-1);
    expect(dayIndexForKey(days, undefined)).toBe(-1);
  });

  it('summarises the selection with the one schedule formatter', () => {
    const day = nextDays(NOWS[0]!, 1)[0]!;
    expect(formatSchedule({ kind: 'asap' })).toBe('As soon as possible');
    const text = formatSchedule({ kind: 'window', date: istDateKey(day.date), startHour: 10, endHour: 12 });
    expect(text).toContain(formatWindow(10, 12));
  });
});

describe('price total label and gate', () => {
  it('labels the total by whether anything is due now', () => {
    expect(totalLabel(500)).toBe('To pay now');
    expect(totalLabel(0)).toBe('Total');
  });

  it('needs both oorva_brand and oorva_booking_ux', () => {
    const flags = (on: string[]) => ({ isOn: (k: string) => on.includes(k) });
    expect(scheduleUxEnabled(flags(['oorva_brand', 'oorva_booking_ux']))).toBe(true);
    expect(scheduleUxEnabled(flags(['oorva_brand']))).toBe(false);
    expect(scheduleUxEnabled(flags(['oorva_booking_ux']))).toBe(false);
  });
});
