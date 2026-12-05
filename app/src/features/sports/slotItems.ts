import type { SlotItem, SlotState } from '../../components/schedule';
import { formatINR } from '../../lib/money';
import type { SportsSlotAvailability } from './api';
import { slotCellState } from './model';

export function getSportsSlotItems(
  slots: readonly SportsSlotAvailability[],
  selectedStarts: readonly string[],
  participants: number,
): SlotItem[] {
  return slots.flatMap((slot): SlotItem[] => {
    const cell = slotCellState(slot, selectedStarts);
    if (!cell.visible) return [];
    const hasCapacity = slot.remaining == null || slot.remaining >= participants;
    const state: SlotState = cell.unavailable ? 'unavailable' : hasCapacity ? 'available' : 'full';
    return [{
      key: slot.starts_at,
      start: slot.starts_at,
      end: slot.ends_at,
      priceLabel: slot.price_paise != null ? `${formatINR(slot.price_paise)} / slot` : undefined,
      state,
    }];
  });
}

export function getSportsRun(
  slots: readonly SportsSlotAvailability[],
  selectedStart: string,
  slotCount: number,
): SportsSlotAvailability[] {
  const startIndex = slots.findIndex((slot) => slot.starts_at === selectedStart);
  return startIndex < 0 ? [] : slots.slice(startIndex, startIndex + slotCount);
}
