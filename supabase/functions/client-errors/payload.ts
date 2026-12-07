export const MAX_BODY_BYTES = 16 * 1024;
export const MAX_EVENTS = 20;
export const PLATFORMS = ["ios", "android", "web", "other"] as const;

export type ClientErrorRow = {
  fingerprint: string;
  error_name: string;
  message: string;
  stack: string | null;
  route: string | null;
  source: string;
  app_version: string | null;
  build: string | null;
  runtime_version: string | null;
  platform: (typeof PLATFORMS)[number];
  os_version: string | null;
  channel: string | null;
  install_id: string;
  user_id: string | null;
  flags: string[];
  occurrences: number;
};

export type ParseResult =
  | { ok: true; rows: ClientErrorRow[] }
  | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FINGERPRINT = /^[A-Za-z0-9_-]{1,64}$/;
const SOURCES = ["global", "boundary", "manual"];

const REDACTIONS: Array<[RegExp, string]> = [
  [/eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g, "[jwt]"],
  [/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [token]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]"],
  [/[A-Za-z0-9._-]{2,}@[A-Za-z]{2,}(?![A-Za-z0-9.])/g, "[upi]"],
  [/(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)/g, "[phone]"],
  [/\+\d[\d\s-]{7,}\d/g, "[phone]"],
  [/(?<![\w.])(?:\d[ -]?){11,18}\d(?![\w.])/g, "[number]"],
];

export function redact(text: string): string {
  let out = text;
  for (const [pattern, replacement] of REDACTIONS) out = out.replace(pattern, replacement);
  return out;
}

function clip(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = redact(value).slice(0, max);
  return cleaned.length > 0 ? cleaned : null;
}

function cleanRoute(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.split(/[?#]/)[0];
  return clip(path, 200);
}

function cleanFlags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((flag): flag is string => typeof flag === "string" && /^[a-z0-9_]{1,64}$/.test(flag))
    .slice(0, 50);
}

function toRow(raw: unknown): ClientErrorRow | string {
  if (!raw || typeof raw !== "object") return "event must be an object";
  const e = raw as Record<string, unknown>;
  if (typeof e.fingerprint !== "string" || !FINGERPRINT.test(e.fingerprint)) return "invalid fingerprint";
  if (typeof e.platform !== "string" || !(PLATFORMS as readonly string[]).includes(e.platform)) {
    return "invalid platform";
  }
  if (typeof e.install_id !== "string" || e.install_id.length < 8 || e.install_id.length > 64) {
    return "invalid install_id";
  }
  if (typeof e.source !== "string" || !SOURCES.includes(e.source)) return "invalid source";
  const occurrences = e.occurrences === undefined ? 1 : e.occurrences;
  if (!Number.isInteger(occurrences) || (occurrences as number) < 1 || (occurrences as number) > 1000) {
    return "invalid occurrences";
  }
  return {
    fingerprint: e.fingerprint,
    error_name: clip(e.error_name, 100) ?? "Error",
    message: clip(e.message, 500) ?? "",
    stack: clip(e.stack, 2000),
    route: cleanRoute(e.route),
    source: e.source,
    app_version: clip(e.app_version, 40),
    build: clip(e.build, 40),
    runtime_version: clip(e.runtime_version, 60),
    platform: e.platform as ClientErrorRow["platform"],
    os_version: clip(e.os_version, 40),
    channel: clip(e.channel, 40),
    install_id: e.install_id,
    user_id: typeof e.user_id === "string" && UUID.test(e.user_id) ? e.user_id : null,
    flags: cleanFlags(e.flags),
    occurrences: occurrences as number,
  };
}

export function parseClientErrorPayload(body: unknown): ParseResult {
  if (!body || typeof body !== "object") return { ok: false, error: "body must be an object" };
  const events = (body as { events?: unknown }).events;
  if (!Array.isArray(events) || events.length < 1 || events.length > MAX_EVENTS) {
    return { ok: false, error: `events must be an array of 1-${MAX_EVENTS}` };
  }
  const rows: ClientErrorRow[] = [];
  for (const event of events) {
    const row = toRow(event);
    if (typeof row === "string") return { ok: false, error: row };
    rows.push(row);
  }
  return { ok: true, rows };
}
