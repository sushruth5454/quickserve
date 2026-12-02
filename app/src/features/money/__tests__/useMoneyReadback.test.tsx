import React from 'react';

const mockDom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
Object.defineProperty(globalThis, 'window', { configurable: true, value: mockDom.window });
Object.defineProperty(globalThis, 'document', { configurable: true, value: mockDom.window.document });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: mockDom.window.navigator });
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockFocusManager = {
  focused: false,
  entries: new Set<{ focus: () => void; blur: () => void }>(),
  setFocused(next: boolean) {
    if (this.focused === next) return;
    this.focused = next;
    for (const entry of [...this.entries]) next ? entry.focus() : entry.blur();
  },
};
const mockAppState = {
  currentState: 'active',
  listeners: new Set<(state: string) => void>(),
  addEventListener: (_event: string, listener: (state: string) => void) => {
    mockAppState.listeners.add(listener);
    return { remove: () => mockAppState.listeners.delete(listener) };
  },
};

jest.doMock('expo-router', () => {
  const ReactModule = require('react') as typeof React;
  return {
    useFocusEffect(callback: () => void | (() => void)) {
      const callbackRef = ReactModule.useRef(callback);
      callbackRef.current = callback;
      ReactModule.useEffect(() => {
        let cleanup: (() => void) | undefined;
        const entry = {
          focus: () => {
            cleanup?.();
            const result = callbackRef.current();
            cleanup = typeof result === 'function' ? result : undefined;
          },
          blur: () => {
            cleanup?.();
            cleanup = undefined;
          },
        };
        mockFocusManager.entries.add(entry);
        if (mockFocusManager.focused) entry.focus();
        return () => {
          entry.blur();
          mockFocusManager.entries.delete(entry);
        };
      }, [callback]);
    },
  };
});
jest.doMock('react-native', () => ({ AppState: mockAppState }));

const { MoneyActionScope, MoneyReadbackController, reconcileMoneyDraft } =
  require('../moneyReadback') as typeof import('../moneyReadback');
const { useMoneyReadback } =
  require('../useMoneyReadback') as typeof import('../useMoneyReadback');
const { createRoot } = require('react-dom/client') as {
  createRoot: (container: Element) => { render: (node: React.ReactElement) => void; unmount: () => void };
};
const testAct = require('react').act as (callback: () => void | Promise<void>) => Promise<void>;

type Props = { keyValue: string; enabled: boolean; read: () => Promise<string> };
let result: ReturnType<typeof useMoneyReadback<string>> | undefined;
let root: ReturnType<typeof createRoot> | undefined;

function Harness({ keyValue, enabled, read }: Props) {
  result = useMoneyReadback({ key: keyValue, enabled, read });
  return null;
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function mount(props: Props) {
  await testAct(async () => {
    root = createRoot(document.createElement('div'));
    root.render(React.createElement(Harness, props));
    await flush();
  });
}

async function render(props: Props) {
  await testAct(async () => {
    root!.render(React.createElement(Harness, props));
    await flush();
  });
}

async function focus(next: boolean) {
  await testAct(async () => {
    mockFocusManager.setFocused(next);
    await flush();
  });
}

beforeEach(() => {
  mockFocusManager.focused = false;
  mockFocusManager.entries.clear();
  mockAppState.currentState = 'active';
  mockAppState.listeners.clear();
  result = undefined;
  root = undefined;
});

afterEach(async () => {
  if (root) await testAct(async () => {
    root!.unmount();
    await flush();
  });
  root = undefined;
  mockFocusManager.setFocused(false);
  mockAppState.listeners.clear();
});

afterAll(() => mockDom.window.close());

describe('money readback', () => {
  it('MN-READBACK-LATEST-KEY keeps December data when the November request finishes late', async () => {
    const december = deferred<string>();
    const november = deferred<string>();
    const newCaller = deferred<string>();
    const read = jest.fn()
      .mockReturnValueOnce(november.promise)
      .mockReturnValueOnce(december.promise)
      .mockReturnValueOnce(newCaller.promise);
    await mount({ keyValue: 'provider:user-a:provider:2026-11', enabled: true, read });
    await focus(true);
    expect(read).toHaveBeenCalledTimes(1);

    await render({ keyValue: 'provider:user-a:provider:2026-12', enabled: true, read });
    expect(read).toHaveBeenCalledTimes(2);
    await testAct(async () => {
      december.resolve('December statement');
      await flush();
    });
    expect(result?.data).toBe('December statement');

    await render({ keyValue: 'provider:user-b:provider:2026-12', enabled: true, read });
    expect(result?.hasData).toBe(false);
    await testAct(async () => {
      november.resolve('November statement');
      await flush();
    });
    expect(result?.hasData).toBe(false);
    expect(result?.data).toBeNull();
    await testAct(async () => {
      newCaller.resolve('Caller B statement');
      await flush();
    });
    expect(result?.data).toBe('Caller B statement');
  });

  it('MN-READBACK-FOCUS-OFF does not fetch while the read capability is disabled', async () => {
    const read = jest.fn().mockResolvedValue('receipt');
    await mount({ keyValue: 'receipt:user-a:customer:payment-a', enabled: false, read });
    await focus(true);
    expect(read).not.toHaveBeenCalled();

    await render({ keyValue: 'receipt:user-a:customer:payment-a', enabled: true, read });
    expect(read).toHaveBeenCalledTimes(1);
    expect(result?.data).toBe('receipt');
    await testAct(async () => {
      mockAppState.currentState = 'background';
      for (const listener of [...mockAppState.listeners]) listener('background');
      await flush();
      expect(result?.hasData).toBe(false);
      expect(result?.lastSuccessfulAt).toBeNull();
      mockAppState.currentState = 'active';
      for (const listener of [...mockAppState.listeners]) listener('active');
      await flush();
    });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('MN-READBACK-BLUR-INVALIDATES clears old data and retries a failed refocus read', async () => {
    const initial = deferred<string>();
    const obsoleteRefresh = deferred<string>();
    const refocus = deferred<string>();
    const retry = deferred<string>();
    const read = jest.fn()
      .mockReturnValueOnce(initial.promise)
      .mockReturnValueOnce(obsoleteRefresh.promise)
      .mockReturnValueOnce(refocus.promise)
      .mockReturnValueOnce(retry.promise);
    await mount({ keyValue: 'earnings:user-a:provider:week', enabled: true, read });
    await focus(true);
    await testAct(async () => {
      initial.resolve('prior earnings');
      await flush();
    });
    expect(result?.data).toBe('prior earnings');

    let obsoleteRequest!: Promise<void>;
    await testAct(async () => {
      obsoleteRequest = result!.reload();
      await flush();
    });
    expect(result?.data).toBe('prior earnings');
    expect(result?.refreshing).toBe(true);
    await focus(false);
    expect(result?.hasData).toBe(false);
    expect(result?.lastSuccessfulAt).toBeNull();

    await focus(true);
    expect(result?.loading).toBe(true);
    expect(result?.data).toBeNull();
    await testAct(async () => {
      obsoleteRefresh.resolve('obsolete pre-blur earnings');
      await obsoleteRequest;
      await flush();
    });
    expect(result?.data).toBeNull();
    await testAct(async () => {
      refocus.reject(new Error('resume read failed'));
      await flush();
    });
    expect(result).toMatchObject({
      hasData: false,
      error: 'resume read failed',
      data: null,
    });

    let retryRequest!: Promise<void>;
    await testAct(async () => {
      retryRequest = result!.reload();
      await flush();
    });
    expect(read).toHaveBeenCalledTimes(4);
    await testAct(async () => {
      retry.resolve('resumed earnings');
      await retryRequest;
      await flush();
    });
    expect(result?.data).toBe('resumed earnings');
  });

  it('MN-READBACK-EARNINGS-ERROR retains same-key data and exposes the failed refresh', async () => {
    const controller = new MoneyReadbackController<string[]>('earnings:user-a:provider', true);
    await controller.reload(async () => ['payout']);
    const lastSuccessfulAt = controller.getSnapshot().lastSuccessfulAt;
    await controller.reload(async () => { throw new Error('network unavailable'); });

    expect(controller.getSnapshot()).toMatchObject({
      data: ['payout'],
      hasData: true,
      loading: false,
      refreshing: false,
      error: 'network unavailable',
      lastSuccessfulAt,
    });

    const retry = deferred<string[]>();
    const retryRequest = controller.reload(() => retry.promise);
    expect(controller.getSnapshot()).toMatchObject({
      data: ['payout'],
      refreshing: true,
      error: 'network unavailable',
      lastSuccessfulAt,
    });
    retry.resolve(['updated payout']);
    await retryRequest;
    expect(controller.getSnapshot()).toMatchObject({
      data: ['updated payout'],
      refreshing: false,
      error: null,
    });
  });

  it('MN-EDITORS-FAIL-DIRTY keeps the dirty draft when the server refresh fails', async () => {
    const controller = new MoneyReadbackController<{ fee: number }>('fees:admin-a:provider', true);
    await controller.reload(async () => ({ fee: 100 }));
    const dirtyDraft = { fee: 125 };
    await controller.reload(async () => { throw new Error('summary read failed'); });

    expect(reconcileMoneyDraft(dirtyDraft, { fee: 100 }, true)).toEqual({ fee: 125 });
    expect(controller.getSnapshot()).toMatchObject({
      data: { fee: 100 },
      error: 'summary read failed',
    });
  });

  it('MN-BOOKING-KEY-SCOPED-DRAFT-ACTION clears prior booking state and rejects obsolete updates', () => {
    type BookingActionState = { refundRupees: string; refundNote: string; busy: string | null };
    const empty: BookingActionState = { refundRupees: '', refundNote: '', busy: null };
    const scope = new MoneyActionScope('user-a:provider:booking-a', empty);
    expect(scope.update('user-a:provider:booking-a', (state) => ({
      ...state,
      refundRupees: '125',
      refundNote: 'Prior booking draft',
      busy: 'partial_refund',
    }))).toBe(true);
    expect(scope.get('user-a:provider:booking-a')).toMatchObject({
      refundRupees: '125',
      refundNote: 'Prior booking draft',
      busy: 'partial_refund',
    });

    scope.configure('user-b:customer:booking-b', empty);
    expect(scope.get('user-a:provider:booking-a')).toBeUndefined();
    expect(scope.get('user-b:customer:booking-b')).toEqual(empty);
    expect(scope.isCurrent('user-a:provider:booking-a')).toBe(false);
    expect(scope.update('user-a:provider:booking-a', (state) => ({ ...state, busy: null }))).toBe(false);
    expect(scope.get('user-b:customer:booking-b')).toEqual(empty);
  });

  it('MN-RECEIPT-READBACK-ERROR distinguishes a transport error from a successful empty receipt', async () => {
    const controller = new MoneyReadbackController<string | null>('receipt:user-a:customer:payment-a', true);
    await controller.reload(async () => { throw new Error('receipt read failed'); });
    expect(controller.getSnapshot()).toMatchObject({
      data: null,
      hasData: false,
      error: 'receipt read failed',
    });

    await controller.reload(async () => null);
    expect(controller.getSnapshot()).toMatchObject({
      data: null,
      hasData: true,
      error: null,
    });
  });
});
