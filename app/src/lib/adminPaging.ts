/** One bounded page of an admin list; the screens send it only when oorva_cx_admin is on. */
export interface AdminPageRequest {
  limit: number;
  offset?: number;
}

export const ADMIN_PAGE_SIZE = 25;
// Server pages clamp at 500 rows; one extra peek row must still fit.
export const ADMIN_MAX_ROWS = 400;

export const adminPageArgs = (page?: AdminPageRequest): Record<string, unknown> =>
  page ? { p_limit: page.limit, p_offset: page.offset ?? 0 } : {};

/** Ask for one extra row so the caller can tell whether more rows exist without a count query. */
export const adminPeekPage = (shown: number): AdminPageRequest => ({
  limit: Math.min(shown, ADMIN_MAX_ROWS) + 1,
  offset: 0,
});

export function adminSlicePage<T>(rows: readonly T[], shown: number): { rows: T[]; hasMore: boolean } {
  const visible = Math.min(shown, ADMIN_MAX_ROWS);
  return { rows: rows.slice(0, visible), hasMore: rows.length > visible };
}

/** True when more rows exist than this screen may show, so the cap notice replaces "Load more". */
export const adminAtCap = (shown: number, hasMore: boolean): boolean => hasMore && shown >= ADMIN_MAX_ROWS;
