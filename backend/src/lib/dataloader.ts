export type BatchLoadFn<K, V> = (keys: readonly K[]) => Promise<ReadonlyArray<V>>;

/**
 * Minimal DataLoader-like helper to prevent N+1 queries.
 *
 * Usage pattern:
 * - create a loader per request
 * - call `load(key)` multiple times
 * - the loader batches calls into a single `batchLoadFn(keys)` microtask
 */
export function createDataLoader<K, V>(batchLoadFn: BatchLoadFn<K, V>) {
  let queue: K[] = [];
  let resolvers: Array<(v: V) => void> = [];
  let rejecters: Array<(e: unknown) => void> = [];
  let scheduled = false;

  const flush = async () => {
    scheduled = false;
    const keys = queue;
    const res = resolvers;
    const rej = rejecters;
    queue = [];
    resolvers = [];
    rejecters = [];

    try {
      const values = await batchLoadFn(keys);
      for (let i = 0; i < res.length; i++) res[i]!(values[i] as V);
    } catch (e) {
      for (const r of rej) r(e);
    }
  };

  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => void flush());
  };

  return {
    load(key: K) {
      return new Promise<V>((resolve, reject) => {
        queue.push(key);
        resolvers.push(resolve);
        rejecters.push(reject);
        schedule();
      });
    },
  };
}

