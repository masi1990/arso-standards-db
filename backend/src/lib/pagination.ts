export type CursorPage<T> = {
  items: T[];
  nextCursor: string | null;
};

export type CursorParams = {
  cursor?: string | null;
  limit?: number;
};

export function clampLimit(limit: number | undefined, max = 200) {
  const n = Math.floor(Number(limit ?? 50));
  if (!Number.isFinite(n)) return 50;
  return Math.min(max, Math.max(1, n));
}

/**
 * Cursor helpers for "id-based" pagination.
 * For Prisma, you typically use:
 * - `cursor: { id: cursor }`, `skip: 1`, `take: limit`, `orderBy: { id: 'asc' }`
 */
export function nextCursorFromLast<T extends { id: string }>(items: T[]): string | null {
  if (!items.length) return null;
  return items[items.length - 1]!.id ?? null;
}

