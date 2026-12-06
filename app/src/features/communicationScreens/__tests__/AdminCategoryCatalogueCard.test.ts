import { getMergeCandidates, normalizeShortName } from '../AdminCategoryCatalogueCard';
import type { AdminCategory } from '../../../lib/adminApi';

jest.mock('../../../lib/adminApi', () => ({ setCategoryCatalogueFields: jest.fn() }));

function row(id: string, overrides: Partial<AdminCategory> = {}): AdminCategory {
  return {
    id,
    name: id,
    slug: id,
    archetype: 'inspect_quote',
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
  it('returns only unmerged same-archetype categories, excluding itself, sorted', () => {
    const rows = [
      row('self', { sort_order: 1 }),
      row('b', { sort_order: 5 }),
      row('a', { sort_order: 2 }),
      row('merged', { sort_order: 3, merged_into_id: 'a' }),
      row('other-archetype', { sort_order: 4, archetype: 'fixed' }),
    ];
    expect(getMergeCandidates('self', 'inspect_quote', rows).map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('returns nothing when the category has no archetype', () => {
    expect(getMergeCandidates('self', null, [row('a')])).toEqual([]);
  });
});
