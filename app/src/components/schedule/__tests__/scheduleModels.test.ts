import { applyDateSelection, completeRange, formatDateValue } from '../calendarSelection';
import { buildTimeOptions, formatTimeValue } from '../timeOptions';

describe('applyDateSelection', () => {
  it('single replaces the selection', () => {
    expect(applyDateSelection('single', ['2026-12-10'], '2026-12-12')).toEqual({ value: ['2026-12-12'] });
    expect(applyDateSelection('single', [], '2026-12-12')).toEqual({ value: ['2026-12-12'] });
  });

  it('multiple toggles, keeps keys ascending and honours the maximum', () => {
    let r = applyDateSelection('multiple', ['2026-12-12'], '2026-12-10', 3);
    expect(r).toEqual({ value: ['2026-12-10', '2026-12-12'] });
    r = applyDateSelection('multiple', r.value, '2027-01-02', 3);
    expect(r.value).toEqual(['2026-12-10', '2026-12-12', '2027-01-02']);
    expect(applyDateSelection('multiple', r.value, '2026-12-20', 3)).toEqual({ value: r.value, rejected: 'max' });
    expect(applyDateSelection('multiple', r.value, '2026-12-12', 3).value).toEqual(['2026-12-10', '2027-01-02']);
  });

  it('range sets a start, then an end on or after it, otherwise restarts', () => {
    expect(applyDateSelection('range', [], '2026-12-10').value).toEqual(['2026-12-10']);
    expect(applyDateSelection('range', ['2026-12-10'], '2026-12-14').value).toEqual(['2026-12-10', '2026-12-14']);
    expect(applyDateSelection('range', ['2026-12-10'], '2026-12-10').value).toEqual(['2026-12-10', '2026-12-10']);
    expect(applyDateSelection('range', ['2026-12-10'], '2026-12-05').value).toEqual(['2026-12-05']);
    expect(applyDateSelection('range', ['2026-12-10', '2026-12-14'], '2026-12-20').value).toEqual(['2026-12-20']);
    expect(applyDateSelection('range', ['2026-12-31'], '2027-01-02').value).toEqual(['2026-12-31', '2027-01-02']);
  });
});

describe('completeRange', () => {
  it('turns a start-only range into a one-day range and leaves everything else alone', () => {
    expect(completeRange('range', ['2026-12-10'])).toEqual(['2026-12-10', '2026-12-10']);
    expect(completeRange('range', ['2026-12-10', '2026-12-12'])).toEqual(['2026-12-10', '2026-12-12']);
    expect(completeRange('range', [])).toEqual([]);
    expect(completeRange('multiple', ['2026-12-10'])).toEqual(['2026-12-10']);
  });
});

describe('formatDateValue', () => {
  it('formats single, multiple and range values', () => {
    expect(formatDateValue('single', [])).toBe('');
    expect(formatDateValue('single', ['2026-12-10'])).toBe('Thu, 10 Dec');
    expect(formatDateValue('multiple', ['2026-12-10', '2026-12-12', '2026-12-13'])).toBe('3 dates');
    expect(formatDateValue('multiple', ['2026-12-10'])).toBe('Thu, 10 Dec');
    expect(formatDateValue('range', ['2026-12-10', '2026-12-12'])).toBe('Thu, 10 Dec – Sat, 12 Dec');
    expect(formatDateValue('range', ['2026-12-10', '2026-12-10'])).toBe('Thu, 10 Dec');
    expect(formatDateValue('range', ['2026-12-10'])).toBe('Thu, 10 Dec');
  });
});

describe('buildTimeOptions', () => {
  it('lists 48 half-hour times with 12-hour labels and 24-hour values', () => {
    const all = buildTimeOptions();
    expect(all).toHaveLength(48);
    expect(all[0]).toEqual({ value: '00:00', label: '12:00 AM', minutes: 0 });
    expect(all[1]!.value).toBe('00:30');
    expect(all[25]).toEqual({ value: '12:30', label: '12:30 PM', minutes: 750 });
    expect(all[47]).toEqual({ value: '23:30', label: '11:30 PM', minutes: 1410 });
  });

  it('applies inclusive min and max and a custom step', () => {
    expect(buildTimeOptions({ min: '06:00', max: '08:00' }).map((o) => o.value)).toEqual(['06:00', '06:30', '07:00', '07:30', '08:00']);
    expect(buildTimeOptions({ step: 60, min: '22:00', max: '24:00' }).map((o) => o.value)).toEqual(['22:00', '23:00']);
    expect(buildTimeOptions({ min: '23:00' }).map((o) => o.value)).toEqual(['23:00', '23:30']);
    expect(buildTimeOptions({ min: '12:00', max: '11:00' })).toEqual([]);
  });

  it('ignores unreadable bounds and a bad step', () => {
    expect(buildTimeOptions({ min: 'abc', max: '9pm', step: 0 })).toHaveLength(48);
  });

  it('formats minutes as HH:MM', () => {
    expect(formatTimeValue(0)).toBe('00:00');
    expect(formatTimeValue(1110)).toBe('18:30');
  });
});
