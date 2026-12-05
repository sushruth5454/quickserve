import { formatTimeOfDay, parseTimeOfDay } from '../../lib/schedule';

export interface TimeOption {
  /** Stored value, 24-hour "HH:MM". */
  value: string;
  /** Shown value, 12-hour "6:00 PM". */
  label: string;
  /** Minutes since midnight. */
  minutes: number;
}

export const DEFAULT_TIME_STEP_MINUTES = 30;

/** "HH:MM" for minutes since midnight (0–1439). */
export function formatTimeValue(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Times of day from 00:00 in `step`-minute steps, 12-hour labels, stored as "HH:MM".
 * `min` and `max` are inclusive "HH:MM" bounds ("24:00" means the whole day). Unreadable bounds are ignored.
 */
export function buildTimeOptions({
  step = DEFAULT_TIME_STEP_MINUTES,
  min,
  max,
}: { step?: number; min?: string; max?: string } = {}): TimeOption[] {
  const size = Number.isFinite(step) && step >= 1 ? Math.floor(step) : DEFAULT_TIME_STEP_MINUTES;
  const lo = min === undefined ? 0 : (parseTimeOfDay(min) ?? 0);
  const hi = max === undefined ? 1439 : (parseTimeOfDay(max) ?? 1439);
  const out: TimeOption[] = [];
  for (let minutes = 0; minutes < 1440; minutes += size) {
    if (minutes < lo || minutes > hi) continue;
    const value = formatTimeValue(minutes);
    out.push({ value, label: formatTimeOfDay(value), minutes });
  }
  return out;
}
