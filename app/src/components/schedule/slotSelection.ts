import { dayPart, formatSlotTime, formatWindow, istParts, parseScheduleDate, type DateInput, type DayPart } from '../../lib/schedule';

export type SlotState = 'available' | 'unavailable' | 'full';
export type SlotSelectionMode = 'single' | 'contiguous';

export interface SlotItem {
  key: string;
  start: DateInput;
  end?: DateInput;
  /** Overrides the generated label. */
  label?: string;
  /** Optional second line, for example "₹600". */
  priceLabel?: string;
  state: SlotState;
}

export interface SlotToggleResult {
  value: string[];
  /** Set when the tap changed nothing: the slot is not bookable, would leave a gap, or would exceed the maximum run. */
  rejected?: 'unavailable' | 'gap' | 'max';
}

/** Below this window width, or at this font scale and above, slots use 2 columns instead of 3 (doc 21 section 2.2). */
export const SLOT_TWO_COLUMN_WIDTH = 360;
export const SLOT_TWO_COLUMN_FONT_SCALE = 1.3;

export function resolveSlotColumns(windowWidth: number, fontScale: number): 2 | 3 {
  return windowWidth < SLOT_TWO_COLUMN_WIDTH || fontScale >= SLOT_TWO_COLUMN_FONT_SCALE ? 2 : 3;
}

/** Slots in time order. Slots with an unreadable start keep their relative order at the end. */
export function orderSlots(slots: readonly SlotItem[]): SlotItem[] {
  const time = (s: SlotItem) => {
    const t = parseScheduleDate(s.start).getTime();
    return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
  };
  return slots
    .map((slot, index) => ({ slot, index, t: time(slot) }))
    .sort((a, b) => (a.t === b.t ? a.index - b.index : a.t < b.t ? -1 : 1))
    .map((x) => x.slot);
}

/** The text on a slot chip: "10 AM – 12 PM" for whole-hour windows, "6:00 PM" for a start-only slot. */
export function slotLabel(slot: SlotItem): string {
  if (slot.label) return slot.label;
  const start = parseScheduleDate(slot.start);
  if (Number.isNaN(start.getTime())) return '';
  if (slot.end === undefined) return formatSlotTime(start);
  const end = parseScheduleDate(slot.end);
  if (Number.isNaN(end.getTime())) return formatSlotTime(start);
  const s = istParts(start);
  const e = istParts(end);
  const sameDay = s.year === e.year && s.month === e.month && s.day === e.day;
  if (sameDay && s.minute === 0 && e.minute === 0) return formatWindow(s.hour, e.hour);
  return `${formatSlotTime(start)} – ${formatSlotTime(end)}`;
}

/** Chip line 1: a priced slot (sports) shows only its start time so the price fits on line 2; the range stays in the summary. */
export function slotChipLabel(slot: SlotItem): string {
  return slot.priceLabel && !slot.label ? slotLabel({ ...slot, end: undefined }) : slotLabel(slot);
}

export interface SlotGroup {
  part: DayPart;
  title: 'Morning' | 'Afternoon' | 'Evening';
  slots: SlotItem[];
}

const PART_TITLE: Record<DayPart, SlotGroup['title']> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' };

/** Slots grouped Morning, Afternoon, Evening by India start hour. Empty groups are omitted. */
export function groupSlotsByDayPart(slots: readonly SlotItem[]): SlotGroup[] {
  const groups: SlotGroup[] = (['morning', 'afternoon', 'evening'] as const).map((part) => ({
    part,
    title: PART_TITLE[part],
    slots: [],
  }));
  for (const slot of orderSlots(slots)) {
    const start = parseScheduleDate(slot.start);
    if (Number.isNaN(start.getTime())) continue;
    groups.find((g) => g.part === dayPart(istParts(start).hour))!.slots.push(slot);
  }
  return groups.filter((g) => g.slots.length > 0);
}

/** True when slot `b` follows slot `a` directly: next in the list and, when `a` has an end, starting where `a` ends. */
function follows(a: SlotItem, b: SlotItem): boolean {
  if (a.end === undefined) return true;
  const end = parseScheduleDate(a.end).getTime();
  const start = parseScheduleDate(b.start).getTime();
  return Number.isNaN(end) || Number.isNaN(start) || end === start;
}

/** Whether `keys` is one unbroken run of slots in `slots` (no gap, none missing from the list). */
export function isContiguousRun(slots: readonly SlotItem[], keys: readonly string[]): boolean {
  if (keys.length === 0) return true;
  const ordered = orderSlots(slots);
  const indexes = keys.map((k) => ordered.findIndex((s) => s.key === k)).sort((a, b) => a - b);
  if (indexes[0]! < 0) return false;
  return indexes.every((i, n) => n === 0 || (i === indexes[n - 1]! + 1 && follows(ordered[i - 1]!, ordered[i]!)));
}

/**
 * The new selection after the user taps slot `key`.
 * - `single`: the tapped slot becomes the only selection (tapping the selected slot keeps it).
 * - `contiguous`: tapping the slot just before or after the run extends it, tapping an end shrinks it, tapping
 *   inside the run restarts the run at that slot, and tapping anywhere else is rejected as a gap. `maxContiguous`
 *   caps the run length.
 * A slot that is not `available` can only be tapped to drop it from the selection.
 */
export function toggleSlot(
  slots: readonly SlotItem[],
  selected: readonly string[],
  key: string,
  mode: SlotSelectionMode,
  maxContiguous?: number,
): SlotToggleResult {
  const ordered = orderSlots(slots);
  const target = ordered.findIndex((s) => s.key === key);
  const slot = ordered[target];
  const current = [...selected];
  if (!slot) return { value: current, rejected: 'unavailable' };
  if (slot.state !== 'available') {
    return selected.includes(key) ? { value: current.filter((k) => k !== key) } : { value: current, rejected: 'unavailable' };
  }

  if (mode === 'single') return { value: [key] };

  const run = selected
    .map((k) => ordered.findIndex((s) => s.key === k))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);
  if (run.length === 0) return { value: [key] };

  const first = run[0]!;
  const last = run[run.length - 1]!;
  const runKeys = run.map((i) => ordered[i]!.key);

  if (target >= first && target <= last) {
    if (run.length === 1) return { value: [] };
    if (target === first) return { value: runKeys.slice(1) };
    if (target === last) return { value: runKeys.slice(0, -1) };
    return { value: [key] };
  }

  const extendsAfter = target === last + 1 && follows(ordered[last]!, slot);
  const extendsBefore = target === first - 1 && follows(slot, ordered[first]!);
  if (!extendsAfter && !extendsBefore) return { value: current, rejected: 'gap' };
  if (maxContiguous !== undefined && run.length >= maxContiguous) return { value: current, rejected: 'max' };
  return { value: extendsAfter ? [...runKeys, key] : [key, ...runKeys] };
}
