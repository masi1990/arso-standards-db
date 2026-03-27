import type { RedisClientType } from "redis";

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

export async function cacheGetJson<T>(redis: RedisClientType, key: string): Promise<T | null> {
  const raw = await redis.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function cacheSetJson(redis: RedisClientType, key: string, value: unknown, opts: CacheOptions) {
  await redis.set(key, JSON.stringify(value), { EX: opts.ttlSeconds });
}

export async function cacheGetOrSetJson<T>(
  redis: RedisClientType,
  key: string,
  opts: CacheOptions,
  fn: () => Promise<T>,
): Promise<{ value: T; hit: boolean }> {
  const cached = await cacheGetJson<T>(redis, key);
  if (cached != null) return { value: cached, hit: true };
  const value = await fn();
  // Best-effort set (don’t block response if Redis write fails).
  void cacheSetJson(redis, key, value, opts).catch(() => {});
  return { value, hit: false };
}

