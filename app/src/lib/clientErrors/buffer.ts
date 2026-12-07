export type KeyValueStore = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

export type ErrorBuffer<T> = {
  append(items: T[]): Promise<number>;
  peek(max: number): Promise<T[]>;
  drop(count: number): Promise<void>;
};

// Serializes every read-modify-write so concurrent appends and drops cannot lose items.
// When the cap is exceeded the oldest items are dropped.
export function createErrorBuffer<T>(store: KeyValueStore, key: string, cap: number): ErrorBuffer<T> {
  let chain: Promise<unknown> = Promise.resolve();

  const exclusive = <R>(task: () => Promise<R>): Promise<R> => {
    const run = chain.then(task);
    chain = run.catch(() => undefined);
    return run;
  };

  const read = async (): Promise<T[]> => {
    const raw = await store.getItem(key);
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  };

  return {
    append: (items) =>
      exclusive(async () => {
        const queued = [...(await read()), ...items];
        const kept = queued.length > cap ? queued.slice(queued.length - cap) : queued;
        await store.setItem(key, JSON.stringify(kept));
        return kept.length;
      }),
    peek: (max) => exclusive(async () => (await read()).slice(0, max)),
    drop: (count) =>
      exclusive(async () => {
        const remaining = (await read()).slice(count);
        await store.setItem(key, JSON.stringify(remaining));
      }),
  };
}
