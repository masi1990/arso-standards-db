import type { MemoryKv } from "./memoryKv.js";

export type CacheOptions = {
  /** seconds */
  ttlSeconds: number;
};

export function buildCacheKey(parts: Array<string | number | null | undefined>) {
  return parts
    .filter((p) => p != null && String(p).length > 0)
    .map((p) => String(p).replace(/\s+/g, "_"))
    .join(":");
}

export async function cacheGetJson<T>(kv: MemoryKv, key: string): Promise<T | null> {
  const raw = await kv.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function cacheSetJson(kv: MemoryKv, key: string, value: unknown, opts: CacheOptions) {
  await kv.set(key, JSON.stringify(value), { EX: opts.ttlSeconds });
}

export async function cacheGetOrSetJson<T>(
  kv: MemoryKv,
  key: string,
  opts: CacheOptions,
  fn: () => Promise<T>,
): Promise<{ value: T; hit: boolean }> {
  const cached = await cacheGetJson<T>(kv, key);
  if (cached != null) return { value: cached, hit: true };
  const value = await fn();
  void cacheSetJson(kv, key, value, opts).catch(() => {});
  return { value, hit: false };
}

