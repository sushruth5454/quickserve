// Pure helpers for the Supabase Auth "Send SMS" hook. Auth sends { user: { phone }, sms: { otp } } signed with the
// Standard Webhooks scheme; we deliver the OTP through MSG91 using a DLT-registered template.

export interface Msg91Config {
  authKey: string;
  templateId: string;
  senderId?: string;
}

export interface HookSms {
  mobile: string;
  otp: string;
}

export interface SendResult {
  ok: boolean;
  status: number;
  reason: string;
}

const MSG91_OTP_URL = "https://control.msg91.com/api/v5/otp";
const SIGNATURE_TOLERANCE_SECONDS = 300;

export function msg91ConfigFromEnv(env: { get(key: string): string | undefined }): Msg91Config | null {
  if ((env.get("SMS_PROVIDER") ?? "").trim().toLowerCase() !== "msg91") return null;
  const authKey = env.get("MSG91_AUTH_KEY")?.trim();
  const templateId = env.get("MSG91_TEMPLATE_ID")?.trim();
  if (!authKey || !templateId) return null;
  return { authKey, templateId, senderId: env.get("MSG91_SENDER_ID")?.trim() || undefined };
}

function base64ToBytes(b64: string): Uint8Array {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Standard Webhooks: signed content is `${id}.${timestamp}.${body}`, HMAC-SHA256 with the base64 key after `whsec_`.
export async function verifyStandardWebhook(
  headers: Headers,
  body: string,
  secret: string,
  nowSeconds: number,
): Promise<boolean> {
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const signatureHeader = headers.get("webhook-signature");
  if (!id || !timestamp || !signatureHeader) return false;
  const ts = Number(timestamp);
  if (!Number.isInteger(ts) || Math.abs(nowSeconds - ts) > SIGNATURE_TOLERANCE_SECONDS) return false;

  let keyBytes: Uint8Array;
  try {
    keyBytes = base64ToBytes(secret.replace(/^v1,/, "").replace(/^whsec_/, ""));
  } catch {
    return false;
  }
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes.buffer as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${timestamp}.${body}`));
  const expected = bytesToBase64(new Uint8Array(mac));

  return signatureHeader.split(" ").some((entry) => {
    const [version, signature] = entry.split(",");
    return version === "v1" && signature !== undefined && constantTimeEqual(signature, expected);
  });
}

export function parseHookPayload(raw: string): HookSms | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const phone = (parsed as { user?: { phone?: unknown } } | null)?.user?.phone;
  const otp = (parsed as { sms?: { otp?: unknown } } | null)?.sms?.otp;
  if (typeof phone !== "string" || typeof otp !== "string") return null;
  const mobile = phone.replace(/\D/g, "");
  if (!/^\d{10,15}$/.test(mobile) || !/^\d{4,10}$/.test(otp)) return null;
  return { mobile, otp };
}

export function maskMobile(mobile: string): string {
  return `***${mobile.slice(-4)}`;
}

// Retries only network errors, timeouts and 5xx; the OTP is never logged, and error messages (which can contain the URL)
// are not logged either, only the error name.
export async function sendMsg91Otp(
  config: Msg91Config,
  sms: HookSms,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number; attempts?: number } = {},
): Promise<SendResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 2000;
  const attempts = options.attempts ?? 2;

  const url = new URL(MSG91_OTP_URL);
  url.searchParams.set("template_id", config.templateId);
  url.searchParams.set("mobile", sms.mobile);
  url.searchParams.set("otp", sms.otp);
  if (config.senderId) url.searchParams.set("sender", config.senderId);

  let lastReason = "unknown";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { authkey: config.authKey },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status >= 500 && attempt < attempts) {
        await res.body?.cancel();
        lastReason = `provider_status_${res.status}`;
        continue;
      }
      const data = (await res.json().catch(() => null)) as { type?: unknown } | null;
      const ok = res.ok && data?.type === "success";
      return { ok, status: res.status, reason: ok ? "sent" : `provider_status_${res.status}` };
    } catch (err) {
      lastReason = err instanceof Error && err.name === "TimeoutError" ? "timeout" : "network";
    }
  }
  return { ok: false, status: 503, reason: lastReason };
}
