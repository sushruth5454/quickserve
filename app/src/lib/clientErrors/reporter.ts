import { AppState, Platform } from 'react-native';
import { isDemoMode } from '../config';
import { CLIENT_ERROR_REPORTING_FLAG, isFeatureOn } from '../featureFlagModel';
import { createErrorBuffer, type KeyValueStore } from './buffer';
import { computeFingerprint, createThrottle } from './fingerprint';
import { scrubRoute, scrubText } from './scrub';

export type ClientErrorSource = 'global' | 'boundary' | 'manual';

type ClientErrorEvent = {
  fingerprint: string;
  error_name: string;
  message: string;
  stack: string | null;
  route: string | null;
  source: ClientErrorSource;
  app_version: string | null;
  build: string | null;
  runtime_version: string | null;
  platform: 'ios' | 'android' | 'web' | 'other';
  os_version: string | null;
  channel: string | null;
  install_id: string;
  flags: string[];
  occurrences: number;
};

const QUEUE_KEY = 'oorva.clientErrors.queue.v1';
const INSTALL_ID_KEY = 'oorva.clientErrors.installId.v1';
const FUNCTION_PATH = '/functions/v1/client-errors';
const QUEUE_CAP = 50;
const BATCH_MAX_EVENTS = 20;
// Server body limit is 16 KB; stay well under it.
const BATCH_MAX_CHARS = 12000;
const FLUSH_DELAY_MS = 5000;
const REQUEST_TIMEOUT_MS = 10000;
const MAX_FLUSH_ROUNDS = 5;
const MAX_FLAGS = 50;
const FLAG_NAME = /^[a-z0-9_]{1,64}$/;

// Native modules are loaded on first use so importing this module (via FeatureFlagsProvider) stays side-effect free.
type AsyncStorageModule = typeof import('@react-native-async-storage/async-storage').default;
type ExpoConstantsModule = typeof import('expo-constants').default;

function asyncStorage(): AsyncStorageModule {
  return (require('@react-native-async-storage/async-storage') as { default: AsyncStorageModule }).default;
}

function expoConstants(): ExpoConstantsModule {
  return (require('expo-constants') as { default: ExpoConstantsModule }).default;
}

const storage: KeyValueStore = {
  getItem: (key) => asyncStorage().getItem(key),
  setItem: (key, value) => asyncStorage().setItem(key, value),
};
const buffer = createErrorBuffer<ClientErrorEvent>(storage, QUEUE_KEY, QUEUE_CAP);
const throttle = createThrottle();

let enabled = true;
let flagNames: string[] = [];
let currentRoute: string | null = null;
// Held in memory only. It is sent at flush time so the server can verify the user; it is never queued.
let currentAccessToken: string | null = null;
let installIdPromise: Promise<string> | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<void> | null = null;
let handlersInstalled = false;

type NativeErrorUtils = {
  setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
  getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
};

type WebEventTarget = {
  addEventListener?: (
    type: string,
    listener: (event: { error?: unknown; message?: string; reason?: unknown }) => void,
  ) => void;
};

function platformName(): ClientErrorEvent['platform'] {
  if (Platform.OS === 'ios' || Platform.OS === 'android' || Platform.OS === 'web') return Platform.OS;
  return 'other';
}

function buildDeviceMeta() {
  const config = expoConstants().expoConfig;
  const runtime = config?.runtimeVersion;
  const androidCode = config?.android?.versionCode;
  const build =
    Platform.OS === 'ios'
      ? (config?.ios?.buildNumber ?? null)
      : Platform.OS === 'android' && androidCode != null
        ? String(androidCode)
        : null;
  // Dev builds report channel 'dev' and are never captured unless EXPO_PUBLIC_RELEASE_CHANNEL is set.
  const releaseChannel = (process.env.EXPO_PUBLIC_RELEASE_CHANNEL ?? '').trim();
  const channel = releaseChannel || (typeof __DEV__ !== 'undefined' && __DEV__ ? 'dev' : 'unset');
  return {
    app_version: config?.version ?? null,
    build,
    runtime_version: typeof runtime === 'string' ? runtime : null,
    platform: platformName(),
    os_version: Platform.Version != null ? String(Platform.Version) : null,
    channel,
  };
}

let cachedDeviceMeta: ReturnType<typeof buildDeviceMeta> | null = null;

function getDeviceMeta(): ReturnType<typeof buildDeviceMeta> {
  cachedDeviceMeta ??= buildDeviceMeta();
  return cachedDeviceMeta;
}

function randomHex(bytes: number): string {
  const cryptoApi = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array } }).crypto;
  const array = new Uint8Array(bytes);
  if (cryptoApi?.getRandomValues) {
    cryptoApi.getRandomValues(array);
  } else {
    for (let i = 0; i < bytes; i++) array[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(array, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function getInstallId(): Promise<string> {
  if (!installIdPromise) {
    installIdPromise = (async () => {
      try {
        const stored = await asyncStorage().getItem(INSTALL_ID_KEY);
        if (stored && /^[a-f0-9]{8,64}$/.test(stored)) return stored;
      } catch {
        // Fall through to a fresh id held in memory.
      }
      const fresh = randomHex(16);
      try {
        await asyncStorage().setItem(INSTALL_ID_KEY, fresh);
      } catch {
        // The id stays valid for this session only.
      }
      return fresh;
    })();
  }
  return installIdPromise;
}

function safeString(value: unknown): string {
  try {
    return String(value);
  } catch {
    return 'Unknown error';
  }
}

async function enqueueClientError(error: unknown, source: ClientErrorSource): Promise<void> {
  const deviceMeta = getDeviceMeta();
  if (!enabled || isDemoMode || deviceMeta.channel === 'dev') return;

  const original = error instanceof Error ? error : null;
  const name = scrubText(original?.name || 'Error', 100) || 'Error';
  const message = scrubText(original ? original.message : safeString(error), 500);
  const stack = original?.stack ? scrubText(original.stack, 2000) : null;
  const fingerprint = computeFingerprint(name, message, stack);

  const decision = throttle.admit(fingerprint, Date.now());
  if (!decision.send) return;

  const event: ClientErrorEvent = {
    fingerprint,
    error_name: name,
    message,
    stack,
    route: currentRoute,
    source,
    ...deviceMeta,
    install_id: await getInstallId(),
    flags: [...flagNames],
    occurrences: Math.min(1000, 1 + decision.suppressed),
  };
  await buffer.append([event]);
  scheduleFlush();
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushClientErrors();
  }, FLUSH_DELAY_MS);
}

async function nextBatch(): Promise<ClientErrorEvent[]> {
  const candidates = await buffer.peek(BATCH_MAX_EVENTS);
  const picked: ClientErrorEvent[] = [];
  let size = 0;
  for (const candidate of candidates) {
    const length = JSON.stringify(candidate).length + 1;
    if (picked.length > 0 && size + length > BATCH_MAX_CHARS) break;
    picked.push(candidate);
    size += length;
  }
  return picked;
}

type PostResult = 'sent' | 'rejected' | 'retry';

async function postBatch(
  url: string,
  anonKey: string,
  accessToken: string | null,
  batch: ClientErrorEvent[],
): Promise<PostResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: anonKey };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ events: batch }),
      signal: controller.signal,
    });
    if (response.ok) return 'sent';
    // Validation or size failures will never succeed on retry, so drop them. Everything else is retried later.
    if (response.status === 400 || response.status === 413) return 'rejected';
    return 'retry';
  } catch {
    return 'retry';
  } finally {
    clearTimeout(timer);
  }
}

async function runFlush(): Promise<void> {
  if (!enabled || isDemoMode) return;
  const base = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const anonKey = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();
  if (!base || !anonKey) return;

  for (let round = 0; round < MAX_FLUSH_ROUNDS; round++) {
    const batch = await nextBatch();
    if (batch.length === 0) return;
    const result = await postBatch(`${base}${FUNCTION_PATH}`, anonKey, currentAccessToken, batch);
    if (result === 'retry') return;
    await buffer.drop(batch.length);
  }
}

/** Single-flight: concurrent callers share the running flush. Never throws. */
export function flushClientErrors(): Promise<void> {
  if (!inFlight) {
    inFlight = runFlush()
      .catch(() => undefined)
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}

export function setClientErrorReportingFromFeatures(features: Record<string, unknown>): void {
  // Default ON: only an explicit OFF (or a parent switch being OFF) disables capture.
  const next = features[CLIENT_ERROR_REPORTING_FLAG] === undefined || isFeatureOn(features, CLIENT_ERROR_REPORTING_FLAG);
  if (enabled && !next) {
    // Switch turned off: discard anything still queued so nothing uploads later.
    void buffer.drop(Number.MAX_SAFE_INTEGER).catch(() => undefined);
  }
  enabled = next;
  flagNames = Object.keys(features)
    .filter((key) => features[key] === true && FLAG_NAME.test(key))
    .slice(0, MAX_FLAGS);
}

export function setClientErrorRoute(route: string | null | undefined): void {
  currentRoute = scrubRoute(route);
}

/** Pass the signed-in session's access token, or null on sign-out. Used only as the Authorization bearer. */
export function setClientErrorAccessToken(token: string | null | undefined): void {
  const trimmed = token?.trim() ?? '';
  currentAccessToken = trimmed ? trimmed : null;
}

/** Captures a caught failure. Never throws and never blocks the caller. */
export function reportError(error: unknown, context: { source: ClientErrorSource } = { source: 'manual' }): void {
  enqueueClientError(error, context.source).catch(() => undefined);
}

export function installGlobalErrorHandlers(): void {
  if (handlersInstalled) return;
  handlersInstalled = true;

  if (Platform.OS === 'web') {
    const target = globalThis as unknown as WebEventTarget;
    target.addEventListener?.('error', (event) => {
      if (!event.error && !event.message) return;
      reportError(event.error ?? event.message, { source: 'global' });
    });
    target.addEventListener?.('unhandledrejection', (event) => {
      reportError(event.reason, { source: 'global' });
    });
  } else {
    const errorUtils = (globalThis as unknown as { ErrorUtils?: NativeErrorUtils }).ErrorUtils;
    if (errorUtils?.setGlobalHandler) {
      const previous = errorUtils.getGlobalHandler?.();
      errorUtils.setGlobalHandler((error, isFatal) => {
        reportError(error, { source: 'global' });
        previous?.(error, isFatal);
      });
    }
  }

  AppState.addEventListener('change', (state) => {
    if (state === 'background' || state === 'inactive') void flushClientErrors();
  });
}
