export const DEDUPE_WINDOW_MS = 5 * 60 * 1000;
const MAX_TRACKED_FINGERPRINTS = 200;

function fnv1a(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

// Numbers and UUIDs are masked so the same bug with different ids or line numbers groups together.
export function computeFingerprint(name: string, message: string, stack: string | null): string {
  const topFrames = (stack ?? '').split('\n').slice(0, 3).join('\n');
  const basis = `${name}|${message}|${topFrames}`
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\d+/g, '#');
  return `${fnv1a(basis, 0x811c9dc5)}${fnv1a(basis, 0x9e3779b9)}`;
}

export type ThrottleDecision = { send: boolean; suppressed: number };

export type Throttle = {
  admit(fingerprint: string, now: number): ThrottleDecision;
};

// At most one send per fingerprint per window. Repeats in between are counted and
// carried into the next admitted event as `suppressed`.
export function createThrottle(windowMs = DEDUPE_WINDOW_MS, maxTracked = MAX_TRACKED_FINGERPRINTS): Throttle {
  const entries = new Map<string, { lastSentAt: number; suppressed: number }>();
  return {
    admit(fingerprint, now) {
      const entry = entries.get(fingerprint);
      if (entry && now - entry.lastSentAt < windowMs) {
        entry.suppressed += 1;
        return { send: false, suppressed: 0 };
      }
      const suppressed = entry?.suppressed ?? 0;
      entries.delete(fingerprint);
      entries.set(fingerprint, { lastSentAt: now, suppressed: 0 });
      if (entries.size > maxTracked) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      return { send: true, suppressed };
    },
  };
}
