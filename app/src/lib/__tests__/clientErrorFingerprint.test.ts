import { DEDUPE_WINDOW_MS, computeFingerprint, createThrottle } from '../clientErrors/fingerprint';

describe('computeFingerprint', () => {
  it('groups the same bug that differs only by ids and line numbers', () => {
    const a = computeFingerprint(
      'TypeError',
      'Cannot read booking 123',
      'at load (app.js:10:5)\nat run (app.js:20:1)',
    );
    const b = computeFingerprint(
      'TypeError',
      'Cannot read booking 987',
      'at load (app.js:44:9)\nat run (app.js:61:1)',
    );
    expect(a).toBe(b);
  });

  it('separates different messages', () => {
    const a = computeFingerprint('Error', 'payment failed', null);
    const b = computeFingerprint('Error', 'otp expired', null);
    expect(a).not.toBe(b);
  });
});

describe('createThrottle', () => {
  it('sends once per fingerprint per window and counts the repeats', () => {
    const throttle = createThrottle();
    const start = 1_000_000;

    expect(throttle.admit('fp', start)).toEqual({ send: true, suppressed: 0 });
    expect(throttle.admit('fp', start + 1000)).toEqual({ send: false, suppressed: 0 });
    expect(throttle.admit('fp', start + 2000)).toEqual({ send: false, suppressed: 0 });
    expect(throttle.admit('fp', start + DEDUPE_WINDOW_MS + 1)).toEqual({ send: true, suppressed: 2 });
  });

  it('tracks fingerprints independently', () => {
    const throttle = createThrottle();
    expect(throttle.admit('a', 0).send).toBe(true);
    expect(throttle.admit('b', 0).send).toBe(true);
  });
});
