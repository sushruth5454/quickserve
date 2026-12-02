export interface MoneyReadbackSnapshot<T> {
  key: string;
  enabled: boolean;
  data: T | null;
  hasData: boolean;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  lastSuccessfulAt: number | null;
}

const emptySnapshot = <T>(key: string, enabled: boolean): MoneyReadbackSnapshot<T> => ({
  key,
  enabled,
  data: null,
  hasData: false,
  loading: false,
  refreshing: false,
  error: null,
  lastSuccessfulAt: null,
});

export class MoneyReadbackController<T> {
  private generation = 0;
  private snapshot: MoneyReadbackSnapshot<T>;
  private readonly listeners = new Set<() => void>();
  private emptyKey = '';
  private emptyValue: MoneyReadbackSnapshot<T> | null = null;

  constructor(key: string, enabled: boolean) {
    this.snapshot = this.emptyFor(key, enabled);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (key = this.snapshot.key, enabled = this.snapshot.enabled) => {
    if (this.snapshot.key !== key || this.snapshot.enabled !== enabled) {
      return this.emptyFor(key, enabled);
    }
    return this.snapshot;
  };

  configure(key: string, enabled: boolean) {
    if (key === this.snapshot.key && enabled === this.snapshot.enabled) return;
    this.generation += 1;
    this.snapshot = this.emptyFor(key, enabled);
    this.emit();
  }

  invalidate() {
    this.generation += 1;
    this.snapshot = this.emptyFor(this.snapshot.key, this.snapshot.enabled);
    this.emit();
  }

  async reload(read: () => Promise<T>): Promise<void> {
    if (!this.snapshot.enabled) return;
    const request = ++this.generation;
    this.snapshot = {
      ...this.snapshot,
      loading: !this.snapshot.hasData,
      refreshing: this.snapshot.hasData,
    };
    this.emit();
    try {
      const data = await read();
      if (request !== this.generation || !this.snapshot.enabled) return;
      this.snapshot = {
        ...this.snapshot,
        data,
        hasData: true,
        loading: false,
        refreshing: false,
        error: null,
        lastSuccessfulAt: Date.now(),
      };
      this.emit();
    } catch (cause) {
      if (request !== this.generation || !this.snapshot.enabled) return;
      this.snapshot = {
        ...this.snapshot,
        loading: false,
        refreshing: false,
        error: cause instanceof Error ? cause.message : String(cause),
      };
      this.emit();
    }
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }

  private emptyFor(key: string, enabled: boolean): MoneyReadbackSnapshot<T> {
    const cacheKey = JSON.stringify([key, enabled]);
    if (this.emptyValue && this.emptyKey === cacheKey) return this.emptyValue;
    this.emptyKey = cacheKey;
    this.emptyValue = emptySnapshot<T>(key, enabled);
    return this.emptyValue;
  }
}

export class MoneyActionScope<T> {
  private key: string;
  private state: T;

  constructor(key: string, initialState: T) {
    this.key = key;
    this.state = initialState;
  }

  configure(key: string, initialState: T) {
    if (this.key === key) return;
    this.key = key;
    this.state = initialState;
  }

  get(key: string): T | undefined {
    return this.key === key ? this.state : undefined;
  }

  isCurrent(key: string): boolean {
    return this.key === key;
  }

  update(key: string, update: (state: T) => T): boolean {
    if (this.key !== key) return false;
    this.state = update(this.state);
    return true;
  }
}

export function formatMoneyReadAt(value: number | null): string | null {
  return value == null
    ? null
    : new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

export function reconcileMoneyDraft<T>(draft: T | null, serverDraft: T, isDirty: boolean): T {
  return draft == null || !isDirty ? serverDraft : draft;
}
