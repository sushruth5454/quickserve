import { dateKeyToDate, dayLabel } from '../../lib/schedule';

export type CalendarMode = 'single' | 'multiple' | 'range';

export interface DateSelectionResult {
  /** Date keys, ascending. Range: `[start]` while the end is still open, `[start, end]` once picked. */
  value: string[];
  /** Set when the tap changed nothing because `maxSelections` was reached. */
  rejected?: 'max';
}

/** The new selection after the user taps `key`. Pure so every mode can be tested without rendering. */
export function applyDateSelection(
  mode: CalendarMode,
  value: readonly string[],
  key: string,
  maxSelections?: number,
): DateSelectionResult {
  if (mode === 'single') return { value: [key] };

  if (mode === 'multiple') {
    if (value.includes(key)) return { value: value.filter((k) => k !== key) };
    if (maxSelections !== undefined && value.length >= maxSelections) return { value: [...value], rejected: 'max' };
    return { value: [...value, key].sort() };
  }

  // Range: the first tap sets the start, the next tap on or after it sets the end, any other tap starts over.
  const start = value[0];
  if (value.length === 1 && start !== undefined && key >= start) return { value: [start, key] };
  return { value: [key] };
}

/** A range with only a start is a one-day range. Other modes are unchanged. */
export function completeRange(mode: CalendarMode, value: readonly string[]): string[] {
  const start = value[0];
  return mode === 'range' && value.length === 1 && start !== undefined ? [start, start] : [...value];
}

/** Text for a date field: "Wed, 10 Dec", "3 dates", "Wed, 10 Dec – Fri, 12 Dec". Empty when nothing is selected. */
export function formatDateValue(mode: CalendarMode, value: readonly string[]): string {
  const first = value[0];
  if (first === undefined) return '';
  const label = (key: string) => {
    const d = dateKeyToDate(key);
    return Number.isNaN(d.getTime()) ? key : dayLabel(d);
  };
  if (mode === 'range') {
    const last = value[value.length - 1]!;
    return first === last ? label(first) : `${label(first)} – ${label(last)}`;
  }
  if (value.length === 1) return label(first);
  return `${value.length} dates`;
}
