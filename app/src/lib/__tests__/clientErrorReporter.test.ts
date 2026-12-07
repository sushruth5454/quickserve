type Reporter = typeof import('../clientErrors/reporter');

const mockStore = new Map<string, string>();
const QUEUE_KEY = 'oorva.clientErrors.queue.v1';
const USER_ID = '123e4567-e89b-42d3-a456-426614174000';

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

  it('captures a caught error with scrubbed text, route and user id', async () => {
    reporter.setClientErrorRoute('/bookings/42?token=abc#frag');
    reporter.setClientErrorUser(USER_ID);

    reporter.reportError(new Error('call 9876543210 failed for ravi@okaxis'), { source: 'manual' });
    await settle();

    const event = await firstEvent();
    expect(event.message).toBe('call [phone] failed for [upi]');
    expect(event.route).toBe('/bookings/42');
    expect(event.user_id).toBe(USER_ID);
    expect(event.source).toBe('manual');
    expect(event.channel).toBe('production');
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
