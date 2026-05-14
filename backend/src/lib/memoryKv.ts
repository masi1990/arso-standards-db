/**
 * In-process key/value + sorted-set cache (single Node process).
 * Used for dashboard caching, token IP rate limits, and popular-search scores.
 */

export type MemoryKv = {
  /** Always true for the in-process store. */
  readonly isOpen: boolean;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, opts?: { EX?: number }): Promise<void>;
  /** Remove a key (e.g. one-time tokens after use). */
  del(key: string): Promise<void>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<void>;
  zRangeWithScores(
    key: string,
    start: number,
    stop: number,
    opts?: { REV?: boolean },
  ): Promise<Array<{ value: string; score: number }>>;
  ping(): Promise<string>;
};

type StringEntry = { value: string; expiresAt: number | null };

export function createMemoryKv(): MemoryKv {
  const strings = new Map<string, StringEntry>();
  const zsets = new Map<string, Map<string, number>>();

  function nowMs() {
    return Date.now();
  }

  function sweepKey(key: string): void {
    const e = strings.get(key);
    if (e && e.expiresAt != null && e.expiresAt <= nowMs()) strings.delete(key);
  }

  return {
    isOpen: true as boolean,

    async get(key: string): Promise<string | null> {
      sweepKey(key);
      const e = strings.get(key);
      if (!e) return null;
      if (e.expiresAt != null && e.expiresAt <= nowMs()) {
        strings.delete(key);
        return null;
      }
      return e.value;
    },

    async set(key: string, value: string, opts?: { EX?: number }): Promise<void> {
      const ex = opts?.EX;
      const expiresAt = ex != null ? nowMs() + ex * 1000 : null;
      strings.set(key, { value, expiresAt });
    },

    async del(key: string): Promise<void> {
      strings.delete(key);
    },

    async incr(key: string): Promise<number> {
      sweepKey(key);
      const cur = strings.get(key);
      const n = (cur ? Number.parseInt(cur.value, 10) : 0) + 1;
      const safe = Number.isFinite(n) ? n : 1;
      strings.set(key, { value: String(safe), expiresAt: cur?.expiresAt ?? null });
      return safe;
    },

    async expire(key: string, seconds: number): Promise<void> {
      const e = strings.get(key);
      if (!e) return;
      e.expiresAt = nowMs() + seconds * 1000;
    },

    async zRangeWithScores(key: string, start: number, stop: number, opts?: { REV?: boolean }) {
      const z = zsets.get(key);
      if (!z || z.size === 0) return [];

      const entries = [...z.entries()].map(([value, score]) => ({ value, score }));
      entries.sort((a, b) => (opts?.REV ? b.score - a.score : a.score - b.score));

      const end = stop >= start ? stop + 1 : entries.length;
      return entries.slice(start, end);
    },

    async ping(): Promise<string> {
      return "PONG";
    },
  };
}
