/**
 * Cursor paging for list endpoints: `?limit=50&cursor=`.
 *
 * IDs are UUID version 7, which sort by creation time, so the cursor is simply
 * the last ID of the previous page.
 */
export interface PageQuery {
  limit?: number;
  cursor?: string;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

/**
 * Prisma arguments for one page. Fetches one extra row to know if more exist.
 * Combine `where` with other filters using AND: `where: { AND: [page.where, filter] }`,
 * so a filter on `id` cannot silently replace the cursor condition.
 */
export function pageArgs(query: PageQuery, order: 'asc' | 'desc' = 'asc') {
  const take = Math.min(Number(query.limit ?? DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);
  const cursor = query.cursor && /^[0-9a-f-]{36}$/i.test(query.cursor) ? query.cursor : undefined;
  const where = cursor ? { id: order === 'asc' ? { gt: cursor } : { lt: cursor } } : {};
  return { take: take + 1, orderBy: { id: order }, where };
}

/** Cuts the extra row and works out the next cursor. */
export function toPage<T extends { id: string }, R>(
  rows: T[],
  query: PageQuery,
  map: (row: T) => R,
): Page<R> {
  const take = Math.min(Number(query.limit ?? DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);
  const hasMore = rows.length > take;
  const pageRows = hasMore ? rows.slice(0, take) : rows;
  return {
    items: pageRows.map(map),
    nextCursor: hasMore ? pageRows[pageRows.length - 1]!.id : null,
  };
}
