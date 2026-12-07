type Reporter = typeof import('../clientErrors/reporter');

const mockStore = new Map<string, string>();
const QUEUE_KEY = 'oorva.clientErrors.queue.v1';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => (mockStore.has(key) ? mockStore.get(key)! : null),
    setItem: async (key: string, value: string) => {
      mockStore.set(key, value);
    },
  },
}));

jest.mock('../config', () => ({ isDemoMode: false }));

async function settle(): Promise<void> {
  for (let i = 0; i < 100; i++) await Promise.resolve();
}

async function queued(): Promise<Array<Record<string, unknown>>> {
  return JSON.parse(mockStore.get(QUEUE_KEY) ?? '[]');
}

async function firstEvent(): Promise<Record<string, unknown>> {
  const [event] = await queued();
  if (!event) throw new Error('expected one queued event');
  return event;
}

function loadReporter(channel: string | undefined): Reporter {
  if (channel === undefined) delete process.env.EXPO_PUBLIC_RELEASE_CHANNEL;
  else process.env.EXPO_PUBLIC_RELEASE_CHANNEL = channel;
  jest.resetModules();
  return require('../clientErrors/reporter');
}

describe('client error reporter', () => {
  let reporter: Reporter;

  beforeEach(() => {
    jest.useFakeTimers();
    mockStore.clear();
    reporter = loadReporter('production');
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    delete process.env.EXPO_PUBLIC_RELEASE_CHANNEL;
  });

  it('captures a caught error with scrubbed text and route, and never a user id in the event', async () => {
    reporter.setClientErrorRoute('/bookings/42?token=abc#frag');
    reporter.setClientErrorAccessToken('signed-in-token');

    reporter.reportError(new Error('call 9876543210 failed for ravi@okaxis'), { source: 'manual' });
    await settle();

    const event = await firstEvent();
    expect(event.message).toBe('call [phone] failed for [upi]');
    expect(event.route).toBe('/bookings/42');
    expect(event).not.toHaveProperty('user_id');
    expect(JSON.stringify(event)).not.toContain('signed-in-token');
    expect(event.source).toBe('manual');
    expect(event.channel).toBe('production');
  });

  describe('flush', () => {
    const fetchMock = jest.fn(async () => ({ ok: true, status: 202 }));
    const originalFetch = global.fetch;
    const originalUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
    const originalKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

    beforeEach(() => {
      process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
      fetchMock.mockClear();
      global.fetch = fetchMock as unknown as typeof fetch;
    });

    afterEach(() => {
      global.fetch = originalFetch;
      if (originalUrl === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
      else process.env.EXPO_PUBLIC_SUPABASE_URL = originalUrl;
      if (originalKey === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
      else process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = originalKey;
    });

    function sentHeaders(): Record<string, string> {
      const [, init] = fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
      return init.headers;
    }

    it('sends the signed-in access token as a bearer and no user id in the body', async () => {
      reporter.setClientErrorAccessToken('  signed-in-token  ');
      reporter.reportError(new Error('boom'), { source: 'manual' });
      await settle();

      await reporter.flushClientErrors();

      expect(sentHeaders().Authorization).toBe('Bearer signed-in-token');
      const [, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
      const body = JSON.parse(init.body) as { events: Array<Record<string, unknown>> };
      expect(body.events[0]).not.toHaveProperty('user_id');
    });

    it('sends no Authorization header when signed out', async () => {
      reporter.setClientErrorAccessToken('signed-in-token');
      reporter.setClientErrorAccessToken(null);
      reporter.reportError(new Error('boom'), { source: 'manual' });
      await settle();

      await reporter.flushClientErrors();

      expect(sentHeaders()).not.toHaveProperty('Authorization');
      expect(sentHeaders().apikey).toBe('anon-key');
    });
  });

  it('sends only the names of switches that are on', async () => {
    reporter.setClientErrorReportingFromFeatures({
      booking_v2: true,
      disabled_thing: false,
      secret_value: 'do-not-send',
      'Bad Key': true,
    });

    reporter.reportError(new Error('boom'), { source: 'manual' });
    await settle();

    const event = await firstEvent();
    expect(event.flags).toEqual(['booking_v2']);
  });

  it('captures by default when the switch is absent', async () => {
    reporter.setClientErrorReportingFromFeatures({});

    reporter.reportError(new Error('boom'), { source: 'manual' });
    await settle();

    expect(await queued()).toHaveLength(1);
  });

  it('captures nothing and clears the queue when the switch is OFF', async () => {
    reporter.reportError(new Error('before switch off'), { source: 'manual' });
    await settle();
    expect(await queued()).toHaveLength(1);

    reporter.setClientErrorReportingFromFeatures({ client_error_reporting: false });
    await settle();
    expect(await queued()).toEqual([]);

    reporter.reportError(new Error('after switch off'), { source: 'manual' });
    await settle();
    expect(await queued()).toEqual([]);
  });

  it('does not capture dev builds', async () => {
    reporter = loadReporter(undefined);

    reporter.reportError(new Error('dev only'), { source: 'manual' });
    await settle();

    expect(await queued()).toEqual([]);
  });
});
