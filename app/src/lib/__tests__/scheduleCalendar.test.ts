import {
  addMonths,
  buildMonthGrid,
  compareMonths,
  dateKeyAccessibleLabel,
  dateKeyToDate,
  dateKeyWeekday,
  dayPart,
  formatMonthTitle,
  formatSchedule,
  formatSlotTime,
  formatTimeOfDay,
  formatWindow,
  istDateKey,
  parseDateKey,
  parseTimeOfDay,
  proposalDeliverByBounds,
  quickDateChips,
  rfqNeededByBounds,
  toDateKey,
  type MonthCell,
} from '../schedule';

/** An instant given as India wall-clock time. */
function ist(y: number, m: number, d: number, h = 0, min = 0): Date {
  return new Date(Date.UTC(y, m - 1, d, h, min) - 330 * 60_000);
}

function cells(weeks: (MonthCell | null)[][]): MonthCell[] {
  return weeks.flat().filter((c): c is MonthCell => c !== null);
}

describe('date keys', () => {
  it('parses real calendar days only', () => {
    expect(parseDateKey('2026-12-10')).toEqual({ year: 2026, month: 12, day: 10 });
    expect(parseDateKey('2028-02-29')).not.toBeNull();
    expect(parseDateKey('2026-02-29')).toBeNull();
    expect(parseDateKey('2026-02-30')).toBeNull();
    expect(parseDateKey('2026-13-01')).toBeNull();
    expect(parseDateKey('10 Dec 2026')).toBeNull();
  });

  it('round-trips through India midnight, including a leap day', () => {
    expect(istDateKey(dateKeyToDate('2028-02-29'))).toBe('2028-02-29');
    expect(dateKeyToDate('2026-12-10').toISOString()).toBe('2026-12-09T18:30:00.000Z');
    expect(Number.isNaN(dateKeyToDate('nope').getTime())).toBe(true);
  });

  it('turns instants into the India day, around midnight UTC and midnight IST', () => {
    expect(toDateKey('2026-12-09T18:29:00Z')).toBe('2026-12-09');
    expect(toDateKey('2026-12-09T18:30:00Z')).toBe('2026-12-10');
    expect(toDateKey(ist(2026, 12, 10, 0, 30))).toBe('2026-12-10');
    expect(toDateKey('2026-12-10')).toBe('2026-12-10');
    expect(toDateKey('2026-02-30')).toBe('');
    expect(toDateKey('garbage')).toBe('');
  });

  it('reports weekday and the spoken label', () => {
    expect(dateKeyWeekday('2026-12-10')).toBe(4);
    expect(dateKeyAccessibleLabel('2026-12-10')).toBe('Thursday 10 December');
    expect(dateKeyAccessibleLabel('2028-02-29')).toBe('Tuesday 29 February');
  });
});

describe('months', () => {
  it('adds months across year boundaries', () => {
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 });
    expect(addMonths({ year: 2026, month: 3 }, 14)).toEqual({ year: 2027, month: 5 });
    expect(addMonths({ year: 2026, month: 3 }, -15)).toEqual({ year: 2024, month: 12 });
    expect(addMonths({ year: 2026, month: 6 }, 0)).toEqual({ year: 2026, month: 6 });
  });

  it('compares and titles months', () => {
    expect(compareMonths({ year: 2026, month: 11 }, { year: 2026, month: 12 })).toBeLessThan(0);
    expect(compareMonths({ year: 2027, month: 1 }, { year: 2026, month: 12 })).toBeGreaterThan(0);
    expect(compareMonths({ year: 2026, month: 12 }, { year: 2026, month: 12 })).toBe(0);
    expect(formatMonthTitle({ year: 2026, month: 12 })).toBe('December 2026');
  });
});

describe('buildMonthGrid', () => {
  it('starts weeks on Monday with leading and trailing blanks (December 2026 starts on a Tuesday)', () => {
    const weeks = buildMonthGrid(2026, 12);
    expect(weeks).toHaveLength(5);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0]![0]).toBeNull();
    expect(weeks[0]![1]!.key).toBe('2026-12-01');
    expect(weeks[4]!.slice(4)).toEqual([null, null, null]);
    expect(weeks[4]![3]!.key).toBe('2026-12-31');
    for (const c of cells(weeks)) expect(weeks.some((w) => w[(c.weekday + 6) % 7] === c)).toBe(true);
  });

  it('puts a Sunday the 1st in the last column of the first week (March 2026)', () => {
    const weeks = buildMonthGrid(2026, 3);
    expect(weeks[0]!.slice(0, 6)).toEqual([null, null, null, null, null, null]);
    expect(weeks[0]![6]!.key).toBe('2026-03-01');
    expect(weeks[0]![6]!.weekday).toBe(0);
  });

  it('has no leading blanks when the 1st is a Monday (June 2026)', () => {
    expect(buildMonthGrid(2026, 6)[0]![0]!.key).toBe('2026-06-01');
  });

  it('counts leap-year February correctly', () => {
    expect(cells(buildMonthGrid(2028, 2))).toHaveLength(29);
    expect(cells(buildMonthGrid(2027, 2))).toHaveLength(28);
    expect(cells(buildMonthGrid(2100, 2))).toHaveLength(28);
    expect(cells(buildMonthGrid(2026, 12))).toHaveLength(31);
  });

  it('applies min, max, availability and today', () => {
    const grid = cells(
      buildMonthGrid(2026, 12, {
        minKey: '2026-12-05',
        maxKey: '2026-12-20',
        isDateEnabled: (k) => k !== '2026-12-10',
        todayKey: '2026-12-07',
      }),
    );
    const byKey = new Map(grid.map((c) => [c.key, c]));
    expect(byKey.get('2026-12-04')!.enabled).toBe(false);
    expect(byKey.get('2026-12-05')!.enabled).toBe(true);
    expect(byKey.get('2026-12-10')!.enabled).toBe(false);
    expect(byKey.get('2026-12-20')!.enabled).toBe(true);
    expect(byKey.get('2026-12-21')!.enabled).toBe(false);
    expect(grid.filter((c) => c.isToday).map((c) => c.key)).toEqual(['2026-12-07']);
  });
});

describe('quickDateChips', () => {
  const all = () => true;

  it('offers Today, Tomorrow and the first weekend day', () => {
    expect(quickDateChips(ist(2026, 12, 10, 10), all)).toEqual([
      { id: 'today', label: 'Today', dateKey: '2026-12-10' },
      { id: 'tomorrow', label: 'Tomorrow', dateKey: '2026-12-11' },
      { id: 'weekend', label: 'This weekend', dateKey: '2026-12-12' },
    ]);
  });

  it('uses the India day just after midnight IST (still the previous day in UTC)', () => {
    const chips = quickDateChips(new Date('2026-12-09T19:00:00Z'), all);
    expect(chips[0]).toEqual({ id: 'today', label: 'Today', dateKey: '2026-12-10' });
  });

  it('shows a chip only when its day is enabled', () => {
    const noToday = quickDateChips(ist(2026, 12, 10, 10), (k) => k !== '2026-12-10');
    expect(noToday.map((c) => c.id)).toEqual(['tomorrow', 'weekend']);
    const sundayOnly = quickDateChips(ist(2026, 12, 10, 10), (k) => k !== '2026-12-12');
    expect(sundayOnly.find((c) => c.id === 'weekend')!.dateKey).toBe('2026-12-13');
  });

  it('drops This weekend when no weekend day is enabled or it would repeat Today', () => {
    expect(quickDateChips(ist(2026, 12, 10, 10), (k) => dateKeyWeekday(k) >= 1 && dateKeyWeekday(k) <= 5).map((c) => c.id)).toEqual([
      'today',
      'tomorrow',
    ]);
    expect(quickDateChips(ist(2026, 12, 12, 10), all).map((c) => c.id)).toEqual(['today', 'tomorrow']);
  });
});

describe('time formatting', () => {
  it('classifies the part of day at the boundaries', () => {
    expect(dayPart(0)).toBe('morning');
    expect(dayPart(11)).toBe('morning');
    expect(dayPart(12)).toBe('afternoon');
    expect(dayPart(16)).toBe('afternoon');
    expect(dayPart(17)).toBe('evening');
    expect(dayPart(23)).toBe('evening');
  });

  it('formats windows in 12-hour time', () => {
    expect(formatWindow(10, 12)).toBe('10 AM – 12 PM');
    expect(formatWindow(8, 10)).toBe('8 AM – 10 AM');
    expect(formatWindow(12, 14)).toBe('12 PM – 2 PM');
    expect(formatWindow(22, 24)).toBe('10 PM – 12 AM');
    expect(formatWindow(10.5, 12)).toBe('10:30 AM – 12 PM');
  });

  it('formats an instant in India time', () => {
    expect(formatSlotTime(ist(2026, 12, 10, 18))).toBe('6:00 PM');
    expect(formatSlotTime('2026-12-09T18:30:00Z')).toBe('12:00 AM');
    expect(formatSlotTime('2026-12-09T18:29:00Z')).toBe('11:59 PM');
    expect(formatSlotTime(ist(2026, 12, 10, 12, 5))).toBe('12:05 PM');
    expect(formatSlotTime('not a date')).toBe('');
  });

  it('formats stored HH:MM values', () => {
    expect(parseTimeOfDay('18:30')).toBe(1110);
    expect(parseTimeOfDay('24:00')).toBe(1440);
    expect(parseTimeOfDay('24:30')).toBeNull();
    expect(parseTimeOfDay('7:00')).toBeNull();
    expect(parseTimeOfDay('12:60')).toBeNull();
    expect(formatTimeOfDay('18:00')).toBe('6:00 PM');
    expect(formatTimeOfDay('00:30')).toBe('12:30 AM');
    expect(formatTimeOfDay('12:00')).toBe('12:00 PM');
    expect(formatTimeOfDay('24:00')).toBe('12:00 AM');
    expect(formatTimeOfDay('bad')).toBe('bad');
  });
});

describe('formatSchedule', () => {
  it('formats ASAP', () => {
    expect(formatSchedule({ kind: 'asap' })).toBe('As soon as possible');
  });

  it('formats a window from a date key or an instant', () => {
    expect(formatSchedule({ kind: 'window', date: '2026-12-10', startHour: 10, endHour: 12 })).toBe('Thu, 10 Dec · 10 AM – 12 PM');
    expect(formatSchedule({ kind: 'window', date: ist(2026, 12, 10, 0, 30), startHour: 8, endHour: 10 })).toBe('Thu, 10 Dec · 8 AM – 10 AM');
  });

  it('formats a slot range and a start-only slot', () => {
    expect(formatSchedule({ kind: 'slot', start: ist(2026, 12, 10, 18), end: ist(2026, 12, 10, 20) })).toBe('Thu, 10 Dec · 6:00 PM – 8:00 PM');
    expect(formatSchedule({ kind: 'slot', start: '2026-12-10T12:30:00Z' })).toBe('Thu, 10 Dec · 6:00 PM');
  });

  it('uses the India day for slots near midnight UTC', () => {
    expect(formatSchedule({ kind: 'slot', start: '2026-12-09T19:00:00Z', end: '2026-12-09T20:00:00Z' })).toBe('Thu, 10 Dec · 12:30 AM – 1:30 AM');
    expect(formatSchedule({ kind: 'slot', start: '2026-12-09T18:00:00Z' })).toBe('Wed, 9 Dec · 11:30 PM');
  });

  it('formats a date alone', () => {
    expect(formatSchedule({ kind: 'date', date: '2028-02-29' })).toBe('Tue, 29 Feb');
  });

  it('formats recurring plans Monday first', () => {
    expect(formatSchedule({ kind: 'recurring', weekdays: [4, 1], from: '2026-12-15' })).toBe('Every Mon & Thu · from 15 Dec');
    expect(formatSchedule({ kind: 'recurring', weekdays: [5, 3, 1], from: '2026-12-15' })).toBe('Every Mon, Wed & Fri · from 15 Dec');
    expect(formatSchedule({ kind: 'recurring', weekdays: [0, 6] })).toBe('Every Sat & Sun');
    expect(formatSchedule({ kind: 'recurring', weekdays: [2] })).toBe('Every Tue');
    expect(formatSchedule({ kind: 'recurring', weekdays: [0, 1, 2, 3, 4, 5, 6, 1] })).toBe('Every day');
    expect(formatSchedule({ kind: 'recurring', weekdays: [], from: '2026-12-15' })).toBe('Recurring · from 15 Dec');
  });

  it('is empty for an unreadable date', () => {
    expect(formatSchedule({ kind: 'window', date: 'nope', startHour: 10, endHour: 12 })).toBe('');
    expect(formatSchedule({ kind: 'slot', start: 'nope' })).toBe('');
  });

  it('bounds the RFQ needed-by field from today to 90 days ahead (India date)', () => {
    const now = ist(2026, 3, 10, 23, 30);
    expect(rfqNeededByBounds(now)).toEqual({ minDate: '2026-03-11', maxDate: '2026-06-09' });
  });

  it('bounds the Proposal deliver-by field from tomorrow to 365 days after the event', () => {
    const now = ist(2026, 3, 10, 9);
    expect(proposalDeliverByBounds('2026-04-01T00:00:00.000Z', now)).toEqual({
      minDate: '2026-03-11',
      maxDate: '2027-04-01',
    });
    expect(proposalDeliverByBounds(null, now)).toEqual({ minDate: '2026-03-11' });
  });
});
