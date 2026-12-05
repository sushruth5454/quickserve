import {
  groupSlotsByDayPart,
  isContiguousRun,
  resolveSlotColumns,
  slotChipLabel,
  slotLabel,
  toggleSlot,
  type SlotItem,
  type SlotState,
} from '../slotSelection';

function ist(h: number, min = 0): Date {
  return new Date(Date.UTC(2026, 11, 10, h, min) - 330 * 60_000);
}

/** One-hour slots starting at each hour in `hours`. */
function hourSlots(hours: number[], states: Record<number, SlotState> = {}): SlotItem[] {
  return hours.map((h) => ({ key: `s${h}`, start: ist(h), end: ist(h + 1), state: states[h] ?? 'available' }));
}

const DAY = hourSlots([8, 9, 10, 11, 12, 17, 18, 19]);

describe('resolveSlotColumns', () => {
  it('uses 3 columns normally and 2 below 360 px or at font scale 1.3', () => {
    expect(resolveSlotColumns(393, 1)).toBe(3);
    expect(resolveSlotColumns(360, 1)).toBe(3);
    expect(resolveSlotColumns(359, 1)).toBe(2);
    expect(resolveSlotColumns(320, 1)).toBe(2);
    expect(resolveSlotColumns(393, 1.29)).toBe(3);
    expect(resolveSlotColumns(393, 1.3)).toBe(2);
  });
});

describe('slotLabel and grouping', () => {
  it('labels whole-hour windows, start-only slots and custom labels', () => {
    expect(slotLabel({ key: 'a', start: ist(10), end: ist(12), state: 'available' })).toBe('10 AM – 12 PM');
    expect(slotLabel({ key: 'a', start: ist(18), state: 'available' })).toBe('6:00 PM');
    expect(slotLabel({ key: 'a', start: ist(18), end: ist(19, 30), state: 'available' })).toBe('6:00 PM – 7:30 PM');
    expect(slotLabel({ key: 'a', start: ist(18), label: 'Court 1', state: 'available' })).toBe('Court 1');
  });

  it('shows only the start time on priced chips and the full window otherwise', () => {
    expect(slotChipLabel({ key: 'a', start: ist(18), end: ist(19), priceLabel: '₹300 / slot', state: 'available' })).toBe('6:00 PM');
    expect(slotChipLabel({ key: 'a', start: ist(10), end: ist(12), state: 'available' })).toBe('10 AM – 12 PM');
    expect(slotChipLabel({ key: 'a', start: ist(10), end: ist(11), label: 'Court 1', priceLabel: '₹1', state: 'available' })).toBe('Court 1');
  });

  it('groups by India start hour, in time order, omitting empty groups', () => {
    const shuffled = [DAY[6]!, DAY[0]!, DAY[4]!, DAY[5]!, DAY[1]!];
    const groups = groupSlotsByDayPart(shuffled);
    expect(groups.map((g) => g.title)).toEqual(['Morning', 'Afternoon', 'Evening']);
    expect(groups.map((g) => g.slots.map((s) => s.key))).toEqual([['s8', 's9'], ['s12'], ['s17', 's18']]);
    expect(groupSlotsByDayPart(hourSlots([9, 10])).map((g) => g.part)).toEqual(['morning']);
    expect(groupSlotsByDayPart([])).toEqual([]);
  });

  it('puts 11:59 in the morning and 12:00 and 16:59 in the afternoon, 17:00 in the evening', () => {
    const slots: SlotItem[] = [
      { key: 'a', start: ist(11, 59), state: 'available' },
      { key: 'b', start: ist(12), state: 'available' },
      { key: 'c', start: ist(16, 59), state: 'available' },
      { key: 'd', start: ist(17), state: 'available' },
    ];
    expect(groupSlotsByDayPart(slots).map((g) => g.slots.map((s) => s.key))).toEqual([['a'], ['b', 'c'], ['d']]);
  });
});

describe('toggleSlot single', () => {
  it('replaces the selection and keeps a tapped selected slot', () => {
    expect(toggleSlot(DAY, [], 's9', 'single')).toEqual({ value: ['s9'] });
    expect(toggleSlot(DAY, ['s9'], 's12', 'single')).toEqual({ value: ['s12'] });
    expect(toggleSlot(DAY, ['s9'], 's9', 'single')).toEqual({ value: ['s9'] });
  });

  it('rejects unavailable and full slots and unknown keys', () => {
    const slots = hourSlots([8, 9, 10], { 9: 'unavailable', 10: 'full' });
    expect(toggleSlot(slots, ['s8'], 's9', 'single')).toEqual({ value: ['s8'], rejected: 'unavailable' });
    expect(toggleSlot(slots, [], 's10', 'single')).toEqual({ value: [], rejected: 'unavailable' });
    expect(toggleSlot(slots, [], 'zzz', 'single')).toEqual({ value: [], rejected: 'unavailable' });
  });
});

describe('toggleSlot contiguous', () => {
  const slots = hourSlots([8, 9, 10, 11, 12]);

  it('starts a run, then extends after and before it', () => {
    let v = toggleSlot(slots, [], 's10', 'contiguous').value;
    expect(v).toEqual(['s10']);
    v = toggleSlot(slots, v, 's11', 'contiguous').value;
    expect(v).toEqual(['s10', 's11']);
    v = toggleSlot(slots, v, 's9', 'contiguous').value;
    expect(v).toEqual(['s9', 's10', 's11']);
    expect(isContiguousRun(slots, v)).toBe(true);
  });

  it('shrinks from either end and clears when the last slot is tapped', () => {
    expect(toggleSlot(slots, ['s9', 's10', 's11'], 's9', 'contiguous').value).toEqual(['s10', 's11']);
    expect(toggleSlot(slots, ['s9', 's10', 's11'], 's11', 'contiguous').value).toEqual(['s9', 's10']);
    expect(toggleSlot(slots, ['s9'], 's9', 'contiguous').value).toEqual([]);
  });

  it('restarts the run when a middle slot is tapped', () => {
    expect(toggleSlot(slots, ['s8', 's9', 's10'], 's9', 'contiguous').value).toEqual(['s9']);
  });

  it('rejects a gap and leaves the selection unchanged', () => {
    expect(toggleSlot(slots, ['s8', 's9'], 's11', 'contiguous')).toEqual({ value: ['s8', 's9'], rejected: 'gap' });
    expect(toggleSlot(slots, ['s10'], 's8', 'contiguous')).toEqual({ value: ['s10'], rejected: 'gap' });
  });

  it('enforces the maximum run length', () => {
    expect(toggleSlot(slots, ['s8', 's9'], 's10', 'contiguous', 2)).toEqual({ value: ['s8', 's9'], rejected: 'max' });
    expect(toggleSlot(slots, ['s8', 's9'], 's10', 'contiguous', 3).value).toEqual(['s8', 's9', 's10']);
    expect(toggleSlot(slots, ['s9', 's10'], 's8', 'contiguous', 2)).toEqual({ value: ['s9', 's10'], rejected: 'max' });
    expect(toggleSlot(slots, ['s9', 's10'], 's8', 'contiguous', 3).value).toEqual(['s8', 's9', 's10']);
  });

  it('cannot extend across an unavailable slot', () => {
    const blocked = hourSlots([8, 9, 10, 11], { 10: 'unavailable' });
    expect(toggleSlot(blocked, ['s8', 's9'], 's10', 'contiguous')).toEqual({ value: ['s8', 's9'], rejected: 'unavailable' });
    expect(toggleSlot(blocked, ['s8', 's9'], 's11', 'contiguous')).toEqual({ value: ['s8', 's9'], rejected: 'gap' });
  });

  it('treats slots as adjacent only when one ends where the next starts', () => {
    const withHole = [...hourSlots([8, 9]), ...hourSlots([11])];
    expect(toggleSlot(withHole, ['s9'], 's11', 'contiguous')).toEqual({ value: ['s9'], rejected: 'gap' });
    expect(isContiguousRun(withHole, ['s9', 's11'])).toBe(false);
  });

  it('works with the list in any order and with start-only slots', () => {
    const startOnly: SlotItem[] = [10, 8, 9].map((h) => ({ key: `s${h}`, start: ist(h), state: 'available' as const }));
    expect(toggleSlot(startOnly, ['s8'], 's9', 'contiguous').value).toEqual(['s8', 's9']);
  });

  it('drops a selected slot that has become unavailable', () => {
    const now = hourSlots([8, 9, 10], { 9: 'unavailable' });
    expect(toggleSlot(now, ['s8', 's9'], 's9', 'contiguous').value).toEqual(['s8']);
  });
});

describe('isContiguousRun', () => {
  it('accepts runs and rejects gaps or unknown keys', () => {
    const slots = hourSlots([8, 9, 10, 11]);
    expect(isContiguousRun(slots, [])).toBe(true);
    expect(isContiguousRun(slots, ['s10', 's9'])).toBe(true);
    expect(isContiguousRun(slots, ['s8', 's10'])).toBe(false);
    expect(isContiguousRun(slots, ['nope'])).toBe(false);
  });
});
