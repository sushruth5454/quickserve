import { createErrorBuffer, type KeyValueStore } from '../clientErrors/buffer';

function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: async (key) => (key in data ? data[key] : null),
    setItem: async (key, value) => {
      data[key] = value;
    },
  };
}

describe('createErrorBuffer', () => {
  it('drops the oldest items once the cap is exceeded', async () => {
    const store = memoryStore();
    const buffer = createErrorBuffer<number>(store, 'k', 3);

    await buffer.append([1, 2, 3, 4, 5]);

    expect(await buffer.peek(10)).toEqual([3, 4, 5]);
  });

  it('keeps every item when concurrent appends race', async () => {
    const buffer = createErrorBuffer<number>(memoryStore(), 'k', 100);

    await Promise.all(Array.from({ length: 10 }, (_, i) => buffer.append([i])));

    expect(await buffer.peek(100)).toHaveLength(10);
  });

  it('removes items from the front when dropping', async () => {
    const buffer = createErrorBuffer<number>(memoryStore(), 'k', 10);
    await buffer.append([1, 2, 3]);

    await buffer.drop(2);

    expect(await buffer.peek(10)).toEqual([3]);
  });

  it('treats corrupt stored data as empty', async () => {
    const buffer = createErrorBuffer<number>(memoryStore({ k: '{not json' }), 'k', 10);

    expect(await buffer.peek(10)).toEqual([]);
  });
});
