import { getMergeCandidates, normalizeShortName } from '../adminCategoryCatalogueFields';
import type { AdminCategory } from '../../../lib/adminApi';

jest.mock('../../../lib/adminApi', () => ({ setCategoryCatalogueFields: jest.fn() }));

function row(id: string, overrides: Partial<AdminCategory> = {}): AdminCategory {
  return {
    id,
    name: id,
    slug: id,
    archetype: 'inspect_quote',
    vertical: 'household-help',
    sort_order: 0,
    merged_into_id: null,
    ...overrides,
  } as AdminCategory;
}

describe('normalizeShortName', () => {
  it('trims and returns null for blank input', () => {
    expect(normalizeShortName('  Maid & helper  ')).toEqual({ value: 'Maid & helper', error: null });
    expect(normalizeShortName('   ')).toEqual({ value: null, error: null });
  });

  it('accepts exactly 22 characters and rejects 23', () => {
    const ok = 'a'.repeat(22);
    expect(normalizeShortName(ok)).toEqual({ value: ok, error: null });
    expect(normalizeShortName(`${ok}b`).error).toMatch(/22 characters/);
  });
});

describe('getMergeCandidates', () => {
  it('returns only unmerged same-family categories, excluding itself, sorted', () => {
    const rows = [
      row('self', { sort_order: 1 }),
      row('b', { sort_order: 5 }),
      row('a', { sort_order: 2 }),
      row('merged', { sort_order: 3, merged_into_id: 'a' }),
      row('other-family', { sort_order: 4, vertical: 'creators' }),
      row('other-archetype-same-family', { sort_order: 6, archetype: 'time_based' }),
    ];
    expect(getMergeCandidates('self', 'household-help', rows).map((r) => r.id)).toEqual([
      'a',
      'b',
      'other-archetype-same-family',
    ]);
  });

  it('returns nothing when the category has no vertical', () => {
    expect(getMergeCandidates('self', null, [row('a')])).toEqual([]);
  });
});
