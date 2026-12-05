import { getSportsRun, getSportsSlotItems } from '../slotItems';
import { getAvailableSportsDurations, slotCellState, type SportsSlotAvailability } from '../model';

const slots: SportsSlotAvailability[] = [
  { starts_at: '2026-11-19T03:30:00.000Z', ends_at: '2026-11-19T04:30:00.000Z', state: 'past', price_paise: 50000, remaining: 4 },
  { starts_at: '2026-11-19T09:00:00.000Z', ends_at: '2026-11-19T10:00:00.000Z', state: 'free', price_paise: 50000, remaining: 4 },
  { starts_at: '2026-11-19T10:00:00.000Z', ends_at: '2026-11-19T11:00:00.000Z', state: 'free', price_paise: 50000, remaining: 2 },
  { starts_at: '2026-11-19T11:00:00.000Z', ends_at: '2026-11-19T12:00:00.000Z', state: 'taken', price_paise: 50000, remaining: 0 },
  { starts_at: '2026-11-19T12:00:00.000Z', ends_at: '2026-11-19T13:00:00.000Z', state: 'free', price_paise: 50000, remaining: 4 },
];

describe('getSportsSlotItems', () => {
  it('lists exactly the slots slotCellState makes visible, with the same unavailable and selection state', () => {
    const selected = [slots[1]!.starts_at];
    const items = getSportsSlotItems(slots, selected, 1);
    const visible = slots.filter((slot) => slotCellState(slot, selected).visible);

    expect(items.map((item) => item.key)).toEqual(visible.map((slot) => slot.starts_at));
    for (const item of items) {
      const slot = slots.find((candidate) => candidate.starts_at === item.key)!;
      const cell = slotCellState(slot, selected);
      expect(item.state === 'unavailable').toBe(cell.unavailable);
      expect(item.state === 'available').toBe(!cell.unavailable);
    }
  });

  it('marks a free slot full when remaining capacity is below the participant count', () => {
    const items = getSportsSlotItems(slots, [], 3);
    expect(items.find((item) => item.key === slots[2]!.starts_at)?.state).toBe('full');
    expect(items.find((item) => item.key === slots[1]!.starts_at)?.state).toBe('available');
  });
});

describe('contiguous sports selection', () => {
  it('selects only the largest allowed duration, which is contiguous and bookable', () => {
    const durations = getAvailableSportsDurations(slots, slots[1]!.starts_at, 1, 4);
    const run = getSportsRun(slots, slots[1]!.starts_at, Math.max(...durations));

    expect(durations).toEqual([1, 2]);
    expect(run.map((slot) => slot.starts_at)).toEqual([slots[1]!.starts_at, slots[2]!.starts_at]);
    expect(run.every((slot) => slot.state === 'free')).toBe(true);
  });

  it('returns no run when the start is not in the slot list', () => {
    expect(getSportsRun(slots, 'missing', 2)).toEqual([]);
  });
});
