import type { SlotItem } from '../../components/schedule';
import { WINDOW_HOURS, WINDOW_START_HOURS, windowStart } from '../../lib/schedule';

interface FlagReader {
  isOn: (key: string) => boolean;
}

export function scheduleUxEnabled(flags: FlagReader): boolean {
  return flags.isOn('oorva_brand') && flags.isOn('oorva_booking_ux');
}

export interface DayLike {
  date: Date;
  key: string;
}

export function windowLabelText(hour: number): string {
  return `${hour}-${hour + WINDOW_HOURS}`;
}

/** Slot items for one day's 2-hour windows; `isOk` is the caller's existing availability rule. */
export function windowSlotItems(
  date: Date,
  isOk: (hour: number) => boolean,
  format: (startHour: number, endHour: number) => string,
): SlotItem[] {
  return WINDOW_START_HOURS.map((h) => ({
    key: String(h),
    start: windowStart(date, h),
    end: windowStart(date, h + WINDOW_HOURS),
    label: format(h, h + WINDOW_HOURS),
    state: isOk(h) ? ('available' as const) : ('unavailable' as const),
  }));
}

export function enabledDayKeys(days: readonly DayLike[], dayOk: (date: Date) => boolean): string[] {
  return days.filter((d) => dayOk(d.date)).map((d) => d.key);
}

export function dayIndexForKey(days: readonly DayLike[], key: string | undefined): number {
  if (!key) return -1;
  return days.findIndex((d) => d.key === key);
}

export function totalLabel(dueNow: number): string {
  return dueNow > 0 ? 'To pay now' : 'Total';
}
