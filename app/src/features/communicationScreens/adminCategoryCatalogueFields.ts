import type { AdminCategory } from '../../lib/adminApi';

export const SHORT_NAME_MAX_LENGTH = 22;

export function normalizeShortName(input: string): { value: string | null; error: string | null } {
  const value = input.trim();
  if (value.length === 0) return { value: null, error: null };
  if (value.length > SHORT_NAME_MAX_LENGTH) {
    return { value: null, error: `Short name must be ${SHORT_NAME_MAX_LENGTH} characters or fewer.` };
  }
  return { value, error: null };
}

/** Categories of the same family (vertical) that are not merged themselves. */
export function getMergeCandidates(categoryId: string, vertical: string | null, rows: AdminCategory[]): AdminCategory[] {
  if (!vertical) return [];
  return rows
    .filter((row) => row.id !== categoryId && !row.merged_into_id && row.vertical === vertical)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
}
