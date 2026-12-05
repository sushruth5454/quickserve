/** Pure helpers for the Book screen's day + time-window picker and booking display formatting. */

/** Start hours of the 2-hour service windows (8–10 am … 6–8 pm). */
export const WINDOW_START_HOURS = [8, 10, 12, 14, 16, 18] as const;
export const WINDOW_HOURS = 2;
/** A window can be booked only if it starts at least this long from now (the pro needs travel time). */
export const MIN_LEAD_MINUTES = 60;

export interface DayOption {
  /** Midnight (India time) of the day. */
  date: Date;
  key: string;
  /** "Today", "Tomorrow", then "Mon". */
  label: string;
  /** Day of month, e.g. "16". */
  dayOfMonth: string;
}

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Service windows are wall-clock times in India, whatever timezone the phone is set to. IST is a fixed +5:30
 * offset with no daylight saving, so a plain shift is exact.
 */
export const SERVICE_TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

export interface IstParts {
  year: number;
  /** 1–12 */
  month: number;
  day: number;
  /** 0 = Sunday */
  weekday: number;
  hour: number;
  minute: number;
}

export function istParts(d: Date): IstParts {
  const x = new Date(d.getTime() + IST_OFFSET_MS);
  return {
    year: x.getUTCFullYear(),
    month: x.getUTCMonth() + 1,
    day: x.getUTCDate(),
    weekday: x.getUTCDay(),
    hour: x.getUTCHours(),
    minute: x.getUTCMinutes(),
  };
}

/** "2026-11-15" for the India calendar day containing `d`. */
export function istDateKey(d: Date): string {
  const p = istParts(d);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** Midnight in India of the day containing `d`. */
export function startOfDay(d: Date): Date {
  const p = istParts(d);
  return new Date(Date.UTC(p.year, p.month - 1, p.day) - IST_OFFSET_MS);
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * DAY_MS);
}

export const RFQ_NEEDED_BY_MAX_DAYS = 90;
export const PROPOSAL_DELIVER_BY_MAX_DAYS_AFTER_EVENT = 365;

/** India date key `days` after `now`'s India date. */
export function istDaysFrom(now: Date, days: number): string {
  return toDateKey(addDays(dateKeyToDate(istDateKey(now)), days));
}

export function rfqNeededByBounds(now: Date): { minDate: string; maxDate: string } {
  return { minDate: istDaysFrom(now, 0), maxDate: istDaysFrom(now, RFQ_NEEDED_BY_MAX_DAYS) };
}

/** Tomorrow (India) through 365 days after the event; no max when the event date is unknown. */
export function proposalDeliverByBounds(eventStart: string | null | undefined, now: Date): { minDate: string; maxDate?: string } {
  const minDate = istDaysFrom(now, 1);
  if (!eventStart) return { minDate };
  const maxDate = istDateKey(addDays(new Date(eventStart), PROPOSAL_DELIVER_BY_MAX_DAYS_AFTER_EVENT));
  return { minDate, maxDate };
}

export function nextDays(now: Date, count = 7): DayOption[] {
  const base = startOfDay(now);
  return Array.from({ length: count }, (_, i) => {
    const date = addDays(base, i);
    const p = istParts(date);
    return {
      date,
      key: istDateKey(date),
      label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : WEEKDAY[p.weekday]!,
      dayOfMonth: String(p.day),
    };
  });
}

/** `hour`:00 India time on the day containing `day`. */
export function windowStart(day: Date, hour: number): Date {
  return new Date(startOfDay(day).getTime() + hour * 3_600_000);
}

export function windowAvailable(day: Date, hour: number, now: Date): boolean {
  return windowStart(day, hour).getTime() - now.getTime() >= MIN_LEAD_MINUTES * 60_000;
}

/** First day (index into nextDays) that still has a bookable window. */
export function firstAvailableDay(days: DayOption[], now: Date): number {
  const i = days.findIndex((d) => WINDOW_START_HOURS.some((h) => windowAvailable(d.date, h, now)));
  return i < 0 ? 0 : i;
}

function hour12(h: number): string {
  const v = h % 12 === 0 ? 12 : h % 12;
  return String(v);
}

/** "8–10 am", "10 am–12 pm", "6–8 pm". */
export function windowLabel(hour: number): string {
  const end = hour + WINDOW_HOURS;
  const a = hour < 12 ? 'am' : 'pm';
  const b = end < 12 ? 'am' : 'pm';
  return a === b ? `${hour12(hour)}–${hour12(end)} ${b}` : `${hour12(hour)} ${a}–${hour12(end)} ${b}`;
}

/** "Mon, 16 Nov" */
export function dayLabel(d: Date): string {
  const p = istParts(d);
  return `${WEEKDAY[p.weekday]}, ${p.day} ${MONTH[p.month - 1]}`;
}

/** Human booking reference: "QS-FC000006" from a UUID. */
export function bookingRef(id: string): string {
  const compact = id.replace(/-/g, '').toUpperCase();
  // Demo-mode ids are already human refs ("QS1042").
  return compact.startsWith('QS') ? `QS-${compact.slice(2, 10)}` : `QS-${compact.slice(0, 8)}`;
}

/** "Mon, 16 Nov · 10 am–12 pm" when the time is a window start, otherwise "Mon, 16 Nov · 10:30 am". */
export function scheduleLabel(iso: string): string {
  const d = new Date(iso);
  const { hour: h, minute } = istParts(d);
  const onWindow = minute === 0 && (WINDOW_START_HOURS as readonly number[]).includes(h);
  const time = onWindow ? windowLabel(h) : `${hour12(h)}:${String(minute).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  return `${dayLabel(d)} · ${time}`;
}

/** Minimum notice for an urgent creator/event request; mirrors the server (0040). */
export const URGENT_MIN_HOURS = 2;

/** Start of an ASAP fixed-price booking: travel lead time from now, rounded up to the next 15 minutes. */
export function asapStart(now: Date): Date {
  const q = 15 * 60_000;
  return new Date(Math.ceil((now.getTime() + MIN_LEAD_MINUTES * 60_000) / q) * q);
}

/**
 * Start times for an urgent request: on the hour, at least URGENT_MIN_HOURS from now, between 7 am and 9 pm India
 * time, within the next 24 hours.
 */
export function urgentStartOptions(now: Date, count = 10): Date[] {
  const earliest = now.getTime() + URGENT_MIN_HOURS * 3_600_000;
  const first = Math.ceil((earliest + IST_OFFSET_MS) / 3_600_000) * 3_600_000 - IST_OFFSET_MS;
  const out: Date[] = [];
  for (let t = first; t < now.getTime() + DAY_MS && out.length < count; t += 3_600_000) {
    const h = istParts(new Date(t)).hour;
    if (h >= 7 && h <= 21) out.push(new Date(t));
  }
  return out;
}

/** "Today 4 pm", "Tomorrow 9 am" (India time). */
export function relativeTimeLabel(d: Date, now: Date): string {
  const diff = Math.round((startOfDay(d).getTime() - startOfDay(now).getTime()) / DAY_MS);
  const day = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : dayLabel(d);
  const { hour: h, minute } = istParts(d);
  return `${day} ${hour12(h)}${minute ? `:${String(minute).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Calendar, slot and schedule-summary helpers shared by `components/schedule` (doc 21 section 2).
// ---------------------------------------------------------------------------------------------------------------

/** A date as an India date key ("2026-12-10"), an ISO instant, or a Date. */
export type DateInput = Date | string;

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function makeDateKey(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** "2026-12-10" parsed to its calendar parts, or null when it is not a real calendar day. */
export function parseDateKey(key: string): { year: number; month: number; day: number } | null {
  const m = DATE_KEY_RE.exec(key);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** Midnight in India of a date key. An invalid key gives an Invalid Date. */
export function dateKeyToDate(key: string): Date {
  const p = parseDateKey(key);
  if (!p) return new Date(Number.NaN);
  return new Date(Date.UTC(p.year, p.month - 1, p.day) - IST_OFFSET_MS);
}

/** A date key or ISO instant to a Date. A bare date key means midnight in India. */
export function parseScheduleDate(input: DateInput): Date {
  if (input instanceof Date) return input;
  return DATE_KEY_RE.test(input) ? dateKeyToDate(input) : new Date(input);
}

function validDate(d: Date): boolean {
  return !Number.isNaN(d.getTime());
}

/** The India date key ("2026-12-10") of a date key, ISO instant or Date. Empty when unreadable. */
export function toDateKey(input: DateInput): string {
  if (typeof input === 'string' && DATE_KEY_RE.test(input)) return parseDateKey(input) ? input : '';
  const d = parseScheduleDate(input);
  return validDate(d) ? istDateKey(d) : '';
}

/** Weekday (0 = Sunday) of a date key, or -1 when the key is invalid. */
export function dateKeyWeekday(key: string): number {
  const p = parseDateKey(key);
  return p ? new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay() : -1;
}

/** "Wednesday 10 December": the spoken form used for accessibility labels. */
export function dateKeyAccessibleLabel(key: string): string {
  const p = parseDateKey(key);
  if (!p) return key;
  return `${WEEKDAY_FULL[dateKeyWeekday(key)]} ${p.day} ${MONTH_FULL[p.month - 1]}`;
}

export interface YearMonth {
  year: number;
  /** 1–12 */
  month: number;
}

export function monthOfDateKey(key: string): YearMonth | null {
  const p = parseDateKey(key);
  return p ? { year: p.year, month: p.month } : null;
}

export function addMonths(ym: YearMonth, delta: number): YearMonth {
  const total = ym.year * 12 + (ym.month - 1) + delta;
  return { year: Math.floor(total / 12), month: (((total % 12) + 12) % 12) + 1 };
}

/** Negative when `a` is before `b`. */
export function compareMonths(a: YearMonth, b: YearMonth): number {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

/** "December 2026" */
export function formatMonthTitle(ym: YearMonth): string {
  return `${MONTH_FULL[ym.month - 1] ?? ''} ${ym.year}`;
}

export interface MonthCell {
  key: string;
  /** Day of month, 1–31. */
  day: number;
  /** 0 = Sunday */
  weekday: number;
  enabled: boolean;
  isToday: boolean;
}

export interface MonthGridOptions {
  /** First selectable date key (inclusive). */
  minKey?: string;
  /** Last selectable date key (inclusive). */
  maxKey?: string;
  isDateEnabled?: (dateKey: string) => boolean;
  /** Date key to mark as today. */
  todayKey?: string;
}

/** Column headings of the Monday-first week. */
export const WEEK_HEADINGS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;

/**
 * Weeks of one month, Monday first. Every week has 7 entries; days outside the month are `null` (leading blanks
 * before the 1st, trailing blanks after the last day). Keys are plain calendar days, so they do not depend on the
 * phone's timezone.
 */
export function buildMonthGrid(year: number, month: number, opts: MonthGridOptions = {}): (MonthCell | null)[][] {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const lead = (first + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (MonthCell | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= daysInMonth; day++) {
    const key = makeDateKey(year, month, day);
    const enabled =
      (opts.minKey === undefined || key >= opts.minKey) &&
      (opts.maxKey === undefined || key <= opts.maxKey) &&
      (opts.isDateEnabled ? opts.isDateEnabled(key) : true);
    cells.push({ key, day, weekday: (first + day - 1) % 7, enabled, isToday: key === opts.todayKey });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (MonthCell | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export interface QuickDateChip {
  id: 'today' | 'tomorrow' | 'weekend';
  label: string;
  dateKey: string;
}

/**
 * Today, Tomorrow and This weekend (the first enabled Saturday or Sunday within 14 days). A chip appears only when
 * its day is enabled; "This weekend" is dropped when it would repeat the Today or Tomorrow chip.
 */
export function quickDateChips(now: Date, isEnabled: (dateKey: string) => boolean): QuickDateChip[] {
  const base = startOfDay(now);
  const out: QuickDateChip[] = [];
  const todayKey = istDateKey(base);
  const tomorrowKey = istDateKey(addDays(base, 1));
  if (isEnabled(todayKey)) out.push({ id: 'today', label: 'Today', dateKey: todayKey });
  if (isEnabled(tomorrowKey)) out.push({ id: 'tomorrow', label: 'Tomorrow', dateKey: tomorrowKey });
  for (let i = 0; i < 14; i++) {
    const d = addDays(base, i);
    const wd = istParts(d).weekday;
    const key = istDateKey(d);
    if ((wd === 6 || wd === 0) && isEnabled(key)) {
      if (!out.some((c) => c.dateKey === key)) out.push({ id: 'weekend', label: 'This weekend', dateKey: key });
      break;
    }
  }
  return out;
}

export type DayPart = 'morning' | 'afternoon' | 'evening';

/** Morning is before 12:00, afternoon 12:00–16:59, evening from 17:00. */
export function dayPart(hour: number): DayPart {
  return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
}

/** Clock text for minutes since midnight. Whole hours drop ":00" unless `alwaysMinutes`. */
function clock12(totalMinutes: number, alwaysMinutes: boolean): string {
  const m = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const suffix = h < 12 ? 'AM' : 'PM';
  return mm === 0 && !alwaysMinutes ? `${hour12(h)} ${suffix}` : `${hour12(h)}:${pad2(mm)} ${suffix}`;
}

/** "10 AM – 12 PM". Hours may be fractional (10.5 is 10:30). 24 means midnight. */
export function formatWindow(startHour: number, endHour: number): string {
  return `${clock12(startHour * 60, false)} – ${clock12(endHour * 60, false)}`;
}

/** "6:00 PM" for an instant, in India time. Empty for an invalid date. */
export function formatSlotTime(input: DateInput): string {
  const d = parseScheduleDate(input);
  if (!validDate(d)) return '';
  const p = istParts(d);
  return clock12(p.hour * 60 + p.minute, true);
}

/** "HH:MM" (24-hour, "24:00" allowed) to minutes since midnight, or null. */
export function parseTimeOfDay(value: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24 || (h === 24 && min !== 0)) return null;
  return h * 60 + min;
}

/** Stored "18:00" shown as "6:00 PM". An unreadable value is returned unchanged. */
export function formatTimeOfDay(value: string): string {
  const minutes = parseTimeOfDay(value);
  return minutes === null ? value : clock12(minutes, true);
}

export type ScheduleInput =
  | { kind: 'asap' }
  | { kind: 'date'; date: DateInput }
  | { kind: 'window'; date: DateInput; startHour: number; endHour: number }
  | { kind: 'slot'; start: DateInput; end?: DateInput }
  | { kind: 'recurring'; /** 0 = Sunday */ weekdays: readonly number[]; from?: DateInput };

function dayMonth(d: Date): string {
  const p = istParts(d);
  return `${p.day} ${MONTH[p.month - 1]}`;
}

/** Distinct weekdays, Monday first. */
function sortedWeekdays(weekdays: readonly number[]): number[] {
  return [...new Set(weekdays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort(
    (a, b) => ((a + 6) % 7) - ((b + 6) % 7),
  );
}

/** "Mon", "Mon & Thu", "Mon, Wed & Fri". */
function joinWeekdays(days: readonly number[]): string {
  const names = days.map((d) => WEEKDAY[d]!);
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

/**
 * The one schedule line used under every picker and on review, detail and draft cards (doc 21 section 2.4):
 * "As soon as possible", "Wed, 10 Dec · 10 AM – 12 PM", "Wed, 10 Dec · 6:00 PM – 8:00 PM",
 * "Every Mon & Thu · from 15 Dec". Empty when the input has no readable date.
 */
export function formatSchedule(input: ScheduleInput): string {
  switch (input.kind) {
    case 'asap':
      return 'As soon as possible';
    case 'date': {
      const d = parseScheduleDate(input.date);
      return validDate(d) ? dayLabel(d) : '';
    }
    case 'window': {
      const d = parseScheduleDate(input.date);
      return validDate(d) ? `${dayLabel(d)} · ${formatWindow(input.startHour, input.endHour)}` : '';
    }
    case 'slot': {
      const start = parseScheduleDate(input.start);
      if (!validDate(start)) return '';
      const from = formatSlotTime(start);
      const to = input.end === undefined ? '' : formatSlotTime(input.end);
      return `${dayLabel(start)} · ${to ? `${from} – ${to}` : from}`;
    }
    case 'recurring': {
      const days = sortedWeekdays(input.weekdays);
      const head = days.length === 0 ? 'Recurring' : days.length === 7 ? 'Every day' : `Every ${joinWeekdays(days)}`;
      const from = input.from === undefined ? null : parseScheduleDate(input.from);
      return from && validDate(from) ? `${head} · from ${dayMonth(from)}` : head;
    }
  }
}
