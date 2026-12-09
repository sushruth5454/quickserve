// Web smoke test: logs in with the Supabase test OTP and visits every screen against the configured E2E project.
// Expects the Oorva experience by default (Oorva is the final brand). Run by .github/workflows/e2e-web.yml and
// e2e-local.yml. Env: BASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY, SHOTS_DIR, E2E_CUSTOMER_PHONE, NEW_PRO_PHONE,
// GUEST_E2E_PHONE (required). E2E_MODE=fallback runs the short oorva_brand kill-switch smoke (fallback-smoke.mjs).
// E2E_FLAGS / E2E_OORVA_BRAND=off only exist for ad-hoc runs against a non-Oorva project.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { chromium, devices } from 'playwright';
import { DEMO_IDS, runAllServiceScenarios } from './all-services.mjs';
import { assertCalendarOpen, assertTimeSheetOpen, auditSchedule, chooseSportsDate, closeSheet, istKey, openField, pickDay, pickFirstEnabledDay, sportsChipRegex } from './schedule-ux.mjs';
import { runFallbackSmoke } from './fallback-smoke.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:8081';
const SHOTS = process.env.SHOTS_DIR ?? 'e2e-shots';
const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const QA_MARKER = process.env.QA_MARKER ?? `QA-E2E manual-${Date.now()}`;
const FALLBACK_MODE = process.env.E2E_MODE === 'fallback';
const E2E_FLAGS_ON = process.env.E2E_FLAGS !== 'off';
const OORVA_BRAND_ON = process.env.E2E_OORVA_BRAND !== 'off';
const ASSISTANT_NAME = OORVA_BRAND_ON ? 'Oorva AI' : 'QuickServe AI';
const ROLE_WELCOME_TEXT = OORVA_BRAND_ON ? 'Welcome to Oorva' : 'Welcome to QuickServe';
const CITY = (process.env.EXPO_PUBLIC_DEMO_CITY ?? '').trim() || 'Vijayawada';
const TOP_RATED_HOME_TITLE = E2E_FLAGS_ON ? `Top rated in ${CITY}` : 'Top rated near you';
const TOP_RATED_DETAIL_TITLE = `Top rated in ${CITY}`;
const TOP_RATED_RANKING_SUMMARY = /^\d+ verified pros? \u00b7 ranked by average rating, then review count$/;
const PRIVATE_LOCAL_E2E = process.env.PROJECT_REF === 'local'
  && process.env.SUPABASE_MGMT_URL === 'http://127.0.0.1:54399';
// The Oorva pass pins every oorva_*_ux switch ON through e2e-flags.py pin (see e2e/e2e-flags.json).
// The app shows the Oorva schedule UI (calendar sheet, slot chips) on any stack once Oorva is ON.
const SCHEDULE_UX_UI = OORVA_BRAND_ON && E2E_FLAGS_ON;
// CX6 steps that also seed/mutate data through private fixtures stay on the local stack only.
const BOOKING_SCHEDULE_UX = PRIVATE_LOCAL_E2E && SCHEDULE_UX_UI;
const SCHEDULE_SLOT_CHIP = /^\d{1,2}(?::\d{2})? [AP]M – \d{1,2}(?::\d{2})? [AP]M$/;
const SCHEDULE_SUMMARY_LINE = /^[A-Z][a-z]{2}, \d{1,2} [A-Z][a-z]{2} · \d/;
const PHONE = process.env.E2E_CUSTOMER_PHONE ?? '919000001001';
const OTP = '123456';
const ADMIN_E2E_PHONE = process.env.ADMIN_E2E_PHONE;
const RAVI = '11111111-1111-1111-1111-111111111111';
const RAVI_E2E_PHONE = '+919000000101';
// Fresh-provider onboarding user: test OTP number reset by e2e-web.yml before each run (no seed data).
const NEW_PRO_PHONE = process.env.NEW_PRO_PHONE ?? '9000000301';
// Pass B requires a separate, workflow-reset SMS test account that has no completed customer role.
const GUEST_E2E_PHONE = process.env.GUEST_E2E_PHONE?.trim() ?? '';
const OTP_COOLDOWN_MS = 60_000; // Matches the verify screen's resend timer.
const seeded = (prefix, n) => `${prefix}${String(n).padStart(6, '0')}-5eed-5eed-8000-000000000000`;
// Mirrors pg_temp.demo_sid in seed-all-services.sql for its deterministic demo fixture keys.
const seededDemoId = (key) => {
  const hash = createHash('md5').update(`quickserve-demo-all-services:${key}`).digest('hex');
  return `${hash.slice(0, 8)}-5eed-de00-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
};
// E2E-only twin (seed-all-services.sql): reset on every seed, never shared with the founder's demo booking.
const INSPECT_QUOTE_BOOKING_ID = seededDemoId('booking:inspect-quote-e2e');
const QUOTE_WINDOW_LABELS = new Map([
  [8, '8–10 am'],
  [10, '10 am–12 pm'],
  [12, '12–2 pm'],
  [14, '2–4 pm'],
  [16, '4–6 pm'],
  [18, '6–8 pm'],
]);
function dayLabelFromDateKey(key) {
  const [year, month, day] = key.split('-').map(Number);
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  const monthName = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][month - 1];
  return `${weekday}, ${day} ${monthName}`;
}

mkdirSync(SHOTS, { recursive: true });
const pageErrors = [];
const consoleErrors = [];
const httpFailures = [];
const appFeatureResponses = [];
let qaProductEnquiryId = null;
let localE2eCustomerToken = null;
const failures = [];
const softFailures = [];
const skippedSteps = [];
const blockedSteps = [];
let shot = 0;
let bookAgainAppFlag = null;
let guestBookBoundaryPassed = false;
let guestVenuePath = null;
let guestVenueName = null;
if (FALLBACK_MODE) {
  process.exit(await runFallbackSmoke());
}

const otpCooldownPath = `${SHOTS}/otp-cooldowns.json`;
let otpCooldowns = {};
if (existsSync(otpCooldownPath)) {
  try {
    otpCooldowns = JSON.parse(readFileSync(otpCooldownPath, 'utf8'));
    if (!otpCooldowns || typeof otpCooldowns !== 'object' || Array.isArray(otpCooldowns)) throw new Error('expected an object');
  } catch (error) {
    throw new Error(`OTP cooldown state is invalid: ${String(error?.message ?? error)}`);
  }
}

const browser = await chromium.launch();
const context = await browser.newContext({
  ...devices['iPhone 15'],
  geolocation: { latitude: 16.4995, longitude: 80.656 },
  permissions: ['geolocation'],
  // Customers are in India; slot windows are checked against providers' IST working hours.
  timezoneId: 'Asia/Kolkata',
});
const page = await context.newPage();
page.setDefaultTimeout(20000);
page.on('pageerror', (e) => pageErrors.push(`[${page.url()}] ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(`[${page.url()}] ${m.text()}`);
});
page.on('response', (response) => {
  if (
    response.request().method() === 'POST'
    && new URL(response.url()).pathname.endsWith('/rest/v1/rpc/get_app_features')
  ) {
    appFeatureResponses.push(response);
  }
});
page.on('request', (request) => {
  if (
    request.method() !== 'POST'
    || !new URL(request.url()).pathname.endsWith('/rest/v1/rpc/get_product_enquiry')
  ) return;
  const args = request.postDataJSON();
  if (typeof args?.p_enquiry_id === 'string') qaProductEnquiryId = args.p_enquiry_id;
});
function recordHttpFailures(pageName, target) {
  target.on('response', (response) => {
    if (response.status() !== 403) return;
    const url = new URL(response.url());
    const path = url.pathname.replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi, '[UUID]');
    httpFailures.push({
      page: pageName,
      route: new URL(target.url()).pathname,
      status: response.status(),
      method: response.request().method(),
      host: url.host,
      path,
    });
  });
}
recordHttpFailures('app', page);
const guestContext = await browser.newContext({
  ...devices['iPhone 15'],
  geolocation: { latitude: 16.4995, longitude: 80.656 },
  permissions: ['geolocation'],
  timezoneId: 'Asia/Kolkata',
});
const guestPage = await guestContext.newPage();
guestPage.setDefaultTimeout(20000);
guestPage.on('pageerror', (e) => pageErrors.push(`[guest ${guestPage.url()}] ${e.message}`));
guestPage.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(`[guest ${guestPage.url()}] ${m.text()}`);
});
recordHttpFailures('guest', guestPage);

const guestPrivateDataRequests = [];
const guestSportsCommitRequests = [];
guestPage.on('request', (request) => {
  const url = new URL(request.url());
  if (
    /\/rest\/v1\/rpc\/(?:get_my_|list_my_)[^/]*$/.test(url.pathname)
    || url.pathname === '/rest/v1/profiles'
  ) {
    guestPrivateDataRequests.push({ method: request.method(), url: request.url() });
  }
  if (url.pathname.endsWith('/rest/v1/rpc/book_sports_slot')) {
    guestSportsCommitRequests.push({ method: request.method(), url: request.url() });
  }
});

async function snap(name, target = page) {
  shot += 1;
  await target.waitForTimeout(800);
  await target.screenshot({ path: `${SHOTS}/${String(shot).padStart(2, '0')}-${name}.png` });
}

async function step(name, fn, target = page) {
  console.log(`> ${name}`);
  try {
    await fn();
    await snap(name, target);
  } catch (e) {
    const actual = {
      url: target.url(),
      body: await target.locator('body').innerText().catch(() => '<body unavailable>'),
    };
    const msg = `${String(e?.message ?? e).split('\n')[0]} | actual=${JSON.stringify({
      url: actual.url,
      body: redactPhoneNumbers(actual.body).slice(0, 2400),
    })}`;
    failures.push(`${name}: ${msg}`);
    console.log(`  FAILED: ${msg}`);
    await snap(`${name}-FAILED`, target).catch(() => undefined);
  }
}

function redactPhoneNumbers(value) {
  return value.replace(/(?<!\d)(?:\+?\d[\d\s()-]{6,}\d)(?!\d)/g, '[REDACTED-PHONE]');
}

const visible = (text) => page.getByText(text, { exact: true }).first().waitFor({ state: 'visible' });
const goOn = async (target, path) => {
  await target.goto(BASE + path);
  await target.waitForLoadState('networkidle').catch(() => undefined);
};
const go = (path) => goOn(page, path);
async function assertBrandAppearance(screen, target = page) {
  const logo = target.getByTestId(`oorva-brand-${screen}`);
  const count = await logo.count();
  if (!OORVA_BRAND_ON) {
    if (count) throw new Error(`${screen} unexpectedly mounted the Oorva logo while oorva_brand is OFF`);
    if (screen === 'welcome') {
      await target.getByText(ROLE_WELCOME_TEXT, { exact: true }).waitFor({ state: 'visible' });
    } else if (screen === 'login' || screen === 'admin') {
      // Router keeps the previous screen mounted, so the brand label can appear twice; wait for a visible one.
      await target.getByText('QuickServe', { exact: true }).locator('visible=true').first().waitFor({ state: 'visible' });
    }
    return;
  }

  if (screen === 'home' && (await publicAppFeatures()).oorva_home_ux) {
    if (count) throw new Error('home mounted the Oorva logo while oorva_home_ux is ON (UX-CUST-001 removes it)');
    return;
  }

  // With oorva_provider_ux ON the dashboard uses the composition header (identity caption "Oorva", no logo).
  if (screen === 'provider' && (await publicAppFeatures()).oorva_provider_ux) {
    if (count) throw new Error('provider mounted the Oorva logo while oorva_provider_ux is ON (composition header replaces it)');
    await target.getByText('Oorva', { exact: true }).locator('visible=true').first().waitFor({ state: 'visible' });
    return;
  }

  await logo.waitFor({ state: 'visible' });
  const image = await logo.evaluate((element) => {
    const imageElement = element.tagName.toLowerCase() === 'img' ? element : element.querySelector('img');
    return {
      tag: imageElement?.tagName.toLowerCase() ?? '',
      alt: imageElement?.getAttribute('alt') ?? imageElement?.getAttribute('aria-label') ?? '',
      src: imageElement?.getAttribute('src') ?? '',
    };
  });
  if (image.tag !== 'img' || image.alt !== 'Oorva' || !image.src) {
    throw new Error(`${screen} did not render the selected Oorva logo image: ${JSON.stringify(image)}`);
  }
}
// Scrolls the screen's main scroll view (react-native-web renders it as an overflow div) and takes an extra shot.
async function snapScrolled(name, dy = 640) {
  await page.mouse.move(195, 420);
  await page.mouse.wheel(0, dy);
  await page.waitForTimeout(400);
  await snap(name);
}
const optional = async (name, fn) => {
  try {
    await fn();
  } catch (e) {
    console.log(`  (optional ${name} skipped: ${String(e?.message ?? e).split('\n')[0]})`);
  }
};

async function rest(path) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

async function publicAppFeatures() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_app_features`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!res.ok) throw new Error(`get_app_features: ${res.status}`);
  return res.json();
}

// Call self-service RPCs with the signed-in browser session; never use service-role credentials or table writes.
async function currentUserRpc(name, args = {}) {
  const result = await page.evaluate(async ({ url, anonKey, functionName, params }) => {
    let accessToken = null;
    for (const key of Object.keys(localStorage)) {
      try {
        const value = JSON.parse(localStorage.getItem(key) ?? 'null');
        const sessions = [value, value?.currentSession, value?.session, value?.data?.session];
        const session = sessions.find((candidate) => typeof candidate?.access_token === 'string');
        if (session) {
          accessToken = session.access_token;
          break;
        }
      } catch {
        continue;
      }
    }
    if (!accessToken) return { ok: false, status: 0, error: 'Signed-in session token is missing from browser storage.' };
    const response = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/rpc/${functionName}`, {
      method: 'POST',
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const body = await response.text();
    let data = null;
    try {
      data = body ? JSON.parse(body) : null;
    } catch {
      data = null;
    }
    return { ok: response.ok, status: response.status, resultExists: data !== null, error: response.ok ? '' : body };
  }, { url: SUPABASE_URL, anonKey: ANON, functionName: name, params: args });
  if (!result.ok) throw new Error(`${name} RPC failed (${result.status}): ${result.error}`);
  return result.resultExists;
}

function phoneKey(phone) {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  return digits;
}

function phoneE164(phone) {
  const digits = phoneKey(phone);
  if (!/^[6-9]\d{9}$/.test(digits)) throw new Error(`Invalid E2E test phone configuration: ${JSON.stringify({ validIndianMobile: false })}`);
  return `+91${digits}`;
}

function phoneRoleCollisions(roles) {
  const firstRoleByPhone = new Map();
  const collisions = [];
  for (const [role, phone] of roles) {
    const key = phoneKey(phone);
    if (!key) continue;
    if (firstRoleByPhone.has(key)) collisions.push([firstRoleByPhone.get(key), role]);
    else firstRoleByPhone.set(key, role);
  }
  return collisions;
}

function getGuestE2ePhone() {
  const digits = GUEST_E2E_PHONE.replace(/\D/g, '');
  const normalized = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  const phoneRoles = [
    ['E2E_CUSTOMER_PHONE', PHONE],
    ['NEW_PRO_PHONE', NEW_PRO_PHONE],
    ['RAVI_SIGN_IN', RAVI_E2E_PHONE],
    ['GUEST_E2E_PHONE', GUEST_E2E_PHONE],
  ];
  if (ADMIN_E2E_PHONE?.trim()) phoneRoles.push(['ADMIN_E2E_PHONE', ADMIN_E2E_PHONE.trim()]);
  const phoneCollisions = phoneRoleCollisions(phoneRoles);
  if (!/^[6-9]\d{9}$/.test(normalized) || phoneCollisions.length) {
    throw new Error(`OTP test phones must be distinct; GUEST_E2E_PHONE must also be SMS-test-enabled: ${JSON.stringify({
      configured: !!GUEST_E2E_PHONE,
      validIndianMobile: /^[6-9]\d{9}$/.test(normalized),
      phoneRoleCollisions: phoneCollisions,
    })}`);
  }
  return GUEST_E2E_PHONE;
}

async function waitForOtpCooldown(target, flowName) {
  const savedTimestamp = otpCooldowns[flowName];
  const lastSentAt = Number(savedTimestamp ?? 0);
  if (!Number.isFinite(lastSentAt) || lastSentAt < 0) {
    throw new Error(`OTP cooldown timestamp is invalid for ${flowName}: ${JSON.stringify(savedTimestamp)}`);
  }
  const remaining = OTP_COOLDOWN_MS - (Date.now() - lastSentAt);
  if (remaining > 0) {
    console.log(`  Waiting ${Math.ceil(remaining / 1000)}s for the prior OTP cooldown to expire.`);
    await target.waitForTimeout(remaining);
  }
}

function recordOtpSent(flowName) {
  otpCooldowns[flowName] = Date.now();
  writeFileSync(otpCooldownPath, JSON.stringify(otpCooldowns, null, 2));
}

async function sendOtpFromUi(target, phone, flowName) {
  await waitForOtpCooldown(target, flowName);
  const responsePromise = target.waitForResponse((response) =>
    response.request().method() === 'POST'
    && new URL(response.url()).pathname === '/auth/v1/otp',
  );
  await target.getByLabel('Mobile number, India plus 91').fill(phone);
  await target.getByText('Send OTP', { exact: true }).click();
  const response = await responsePromise;
  const responseBody = redactPhoneNumbers(await response.text());
  if (response.status() === 429) {
    throw new Error(`${flowName} OTP request was rate-limited (HTTP 429): ${responseBody.slice(0, 400)}`);
  }
  if (!response.ok()) {
    throw new Error(`${flowName} OTP send failed (HTTP ${response.status()}): ${responseBody.slice(0, 400)}`);
  }
  recordOtpSent(flowName);
  await target.getByText('Verify your number', { exact: true }).waitFor({ state: 'visible' });
}

/** Signs a second test user in through the Auth API (fixed test OTP) and returns their access token. */
async function signInAs(phone) {
  const headers = { apikey: ANON, 'Content-Type': 'application/json' };
  await waitForOtpCooldown(page, 'signInAs');
  const sent = await fetch(`${SUPABASE_URL}/auth/v1/otp`, { method: 'POST', headers, body: JSON.stringify({ phone }) });
  const sentBody = redactPhoneNumbers(await sent.text());
  if (sent.status === 429) throw new Error(`OTP request for signInAs was rate-limited (HTTP 429): ${sentBody.slice(0, 400)}`);
  if (!sent.ok) throw new Error(`OTP request for signInAs failed (HTTP ${sent.status}): ${sentBody.slice(0, 400)}`);
  recordOtpSent('signInAs');
  const res = await fetch(`${SUPABASE_URL}/auth/v1/verify`, { method: 'POST', headers, body: JSON.stringify({ phone, token: OTP, type: 'sms' }) });
  const verifyResponseText = await res.text();
  const verifyBody = redactPhoneNumbers(verifyResponseText);
  if (!res.ok) throw new Error(`verify ${res.status}: ${verifyBody.slice(0, 400)}`);
  return JSON.parse(verifyResponseText).access_token;
}

function getAdminPhone() {
  const raw = ADMIN_E2E_PHONE?.trim();
  if (!raw || !/^(?:\+91)?[6-9]\d{9}$/.test(raw)) {
    throw new Error('ADMIN_E2E_PHONE must be a 10-digit Indian number or +91 E.164 number');
  }
  return raw.startsWith('+91') ? raw : `+91${raw}`;
}

async function grantE2eAdminMembership(phone) {
  if (process.env.DEMO_PROJECT !== '1') {
    throw new Error('Admin E2E membership may only be provisioned when DEMO_PROJECT=1');
  }
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const projectRef = process.env.PROJECT_REF;
  if (!token || !projectRef) {
    throw new Error('Admin E2E requires the demo project reference and Management API token');
  }

  const query = `insert into public.admins (user_id)
    select id from auth.users where phone = '${phone}'
    on conflict (user_id) do nothing`;
  const response = await fetch(
    `${process.env.SUPABASE_MGMT_URL ?? 'https://api.supabase.com'}/v1/projects/${encodeURIComponent(projectRef)}/database/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query }),
    },
  );
  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(`Admin E2E provisioning failed (${response.status}): ${responseText.slice(0, 200)}`);
  }
  if (responseText.trim()) {
    let result;
    try {
      result = JSON.parse(responseText);
    } catch {
      throw new Error('Admin E2E provisioning returned an invalid Management API response');
    }
    if (result?.error) throw new Error('Management API returned a database error');
  }
}

function skipStep(name, reason) {
  const message = `${name}: ${reason}`;
  skippedSteps.push(message);
  console.log(`  SKIPPED: ${reason}`);
}

function blockStep(name, reason) {
  const message = `${name}: ${reason}`;
  skippedSteps.push(message);
  blockedSteps.push(message);
  console.warn(`  SKIPPED: BLOCKED: ${reason}`);
  console.warn(`::warning::BLOCKED ${message}`);
}

// ---------- Auth (per-phone OTP cooldown state is shared between the two E2E passes) ----------
await step('login-help-link', async () => {
  await go('/login');
  await page.getByRole('link', { name: 'Need help signing in?' }).click();
  await visible('Sign-in help');
  await visible('Changed your number?');
  await page.getByRole('button', { name: /^Email / }).waitFor({ state: 'visible' });
  await go('/login');
});
if (E2E_FLAGS_ON) {
  await step('guest-private-routes-no-personal-data', async () => {
    for (const path of ['/bookings', '/account']) {
      guestPrivateDataRequests.length = 0;
      await goOn(guestPage, path);
      const promptVisible = await guestPage.getByText('Sign in to continue', { exact: true }).first().isVisible().catch(() => false);
      if (!promptVisible || guestPrivateDataRequests.length) {
        throw new Error(`guest ${path} gate did not stay private: ${JSON.stringify({
          path,
          promptVisible,
          privateDataRequests: guestPrivateDataRequests,
          url: guestPage.url(),
          body: await guestPage.locator('body').innerText().catch(() => '<body unavailable>'),
        })}`);
      }
    }
  }, guestPage);

  await step('guest-sports-browse-book-login-boundary', async () => {
    await goOn(guestPage, '/');
    await guestPage.getByText(/Search services, shops, venues/).first().waitFor({ state: 'visible' });
    await guestPage.getByText('Sports & venues', { exact: true }).first().click();
    await guestPage.waitForURL((url) => new URL(url).pathname === '/sports');
    await guestPage.getByText('Badminton', { exact: true }).first().click();
    await guestPage.waitForURL((url) => new URL(url).pathname === '/sports/badminton');

    const initialSlotsResponsePromise = guestPage.waitForResponse((response) =>
      response.request().method() === 'POST' && response.url().includes('/rest/v1/rpc/get_sports_slots'),
    );
    const venueName = 'Benz Circle Demo Badminton Courts';
    await guestPage.getByText(venueName, { exact: true }).first().click();
    const venuePath = `/venue/${DEMO_IDS.sportsVenue}`;
    await guestPage.waitForURL((url) => new URL(url).pathname === venuePath);
    await guestPage.getByText('Choose an activity and slot', { exact: true }).first().waitFor();

    const initialResponse = await initialSlotsResponsePromise;
    if (!initialResponse.ok()) {
      throw new Error(`guest get_sports_slots failed (${initialResponse.status()}): ${await initialResponse.text()}`);
    }
    let candidateDate = initialResponse.request().postDataJSON().p_date;
    let slots = await initialResponse.json();
    let selectedSlot = null;
    const checkedDates = [];
    for (let offset = 0; offset < 7; offset++) {
      if (offset > 0) {
        const nextDate = new Date(`${candidateDate}T00:00:00.000Z`);
        nextDate.setUTCDate(nextDate.getUTCDate() + 1);
        candidateDate = nextDate.toISOString().slice(0, 10);
        const responsePromise = guestPage.waitForResponse((response) =>
          response.request().method() === 'POST'
          && response.url().includes('/rest/v1/rpc/get_sports_slots')
          && response.request().postDataJSON().p_date === candidateDate,
        );
        const dateLabel = new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          weekday: 'short',
          day: 'numeric',
          month: 'short',
        }).format(new Date(`${candidateDate}T12:00:00+05:30`));
        await chooseSportsDate(guestPage, candidateDate, dateLabel);
        const response = await responsePromise;
        if (!response.ok()) {
          throw new Error(`guest get_sports_slots failed for ${candidateDate} (${response.status()}): ${await response.text()}`);
        }
        slots = await response.json();
      }
      if (!Array.isArray(slots)) {
        throw new Error(`guest get_sports_slots returned unexpected data: ${JSON.stringify({ candidateDate, slots })}`);
      }
      const freeSlots = slots.filter((slot) => slot.state === 'free' && (slot.remaining == null || slot.remaining >= 1));
      checkedDates.push({ date: candidateDate, free: freeSlots.length });
      if (!freeSlots.length) continue;

      const startsAt = freeSlots[0].starts_at;
      const timeLabel = new Date(startsAt).toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: 'numeric',
        minute: '2-digit',
      });
      const escapedLabel = timeLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      await guestPage.getByRole('radio', { name: timeLabel, exact: true })
        .or(guestPage.getByRole('button', { name: new RegExp(`^${escapedLabel}(,|$)`) }))
        .or(guestPage.getByRole('button', { name: sportsChipRegex(startsAt) }))
        .first()
        .click();
      selectedSlot = { date: candidateDate, startsAt, timeLabel };
      break;
    }
    if (!selectedSlot) {
      throw new Error(`guest could not select a free sports slot: ${JSON.stringify({
        checkedDates,
        url: guestPage.url(),
        body: await guestPage.locator('body').innerText(),
      })}`);
    }

    const commitButton = guestPage.getByRole('button', { name: /^(Book|Send request)$/ }).last();
    await commitButton.waitFor({ state: 'visible' });
    if (!await commitButton.isEnabled()) {
      throw new Error(`guest sports commit action stayed disabled: ${JSON.stringify({
        selectedSlot,
        label: await commitButton.getAttribute('aria-label'),
        body: await guestPage.locator('body').innerText(),
      })}`);
    }
    await commitButton.click();
    await guestPage.waitForURL((url) => new URL(url).pathname === '/login', { timeout: 5000 }).catch(() => undefined);
    const loginUrl = new URL(guestPage.url());
    const returnTo = loginUrl.searchParams.get('returnTo');
    if (loginUrl.pathname !== '/login' || returnTo !== venuePath || guestSportsCommitRequests.length) {
      throw new Error(`guest Book action did not gate at login and preserve the venue: ${JSON.stringify({
        selectedSlot,
        expectedReturnTo: venuePath,
        actualReturnTo: returnTo,
        url: guestPage.url(),
        sportsCommitRequests: guestSportsCommitRequests,
        body: await guestPage.locator('body').innerText(),
      })}`);
    }
    guestVenueName = venueName;
    guestVenuePath = venuePath;
    guestBookBoundaryPassed = true;
  }, guestPage);

  if (!GUEST_E2E_PHONE) {
    const boundaryNote = guestBookBoundaryPassed
      ? ''
      : 'The guest Book-to-login boundary also failed. ';
    blockStep(
      'guest-otp-customer-role-return',
      `${boundaryNote}Owner action: add a dedicated fresh test-only phone to Supabase sms_test_otp and provide it as GUEST_E2E_PHONE.`,
    );
  } else if (!guestBookBoundaryPassed) {
    blockStep(
      'guest-otp-customer-role-return',
      'The guest Book-to-login boundary did not pass; the customer OTP/role/return substep is blocked until that boundary passes.',
    );
  } else {
    await step('guest-otp-customer-role-return', async () => {
      const guestPhone = getGuestE2ePhone();
      await sendOtpFromUi(guestPage, guestPhone, 'G-01 guest');
      await guestPage.getByLabel('6-digit verification code').fill(OTP);
      await guestPage.waitForURL((url) => new URL(url).pathname === '/role');
      await guestPage.getByText(ROLE_WELCOME_TEXT, { exact: true }).waitFor({ state: 'visible' });
      await assertBrandAppearance('welcome', guestPage);
      if (OORVA_BRAND_ON) await snap('brand-welcome-role', guestPage);
      await guestPage.getByRole('radio', { name: /^I need a service\./ }).click();
      const venueResponsePromise = guestPage.waitForResponse((response) => {
        if (
          response.request().method() !== 'POST'
          || !new URL(response.url()).pathname.endsWith('/rest/v1/rpc/get_sports_venue')
        ) return false;
        return response.request().postDataJSON()?.p_id === DEMO_IDS.sportsVenue;
      }, { timeout: 20000 });
      await guestPage.getByText('Continue', { exact: true }).last().click();
      await guestPage.waitForURL((url) => new URL(url).pathname === guestVenuePath);
      let venueResponse;
      try {
        venueResponse = await venueResponsePromise;
      } catch (error) {
        throw new Error(`return-to-venue get_sports_venue response was not observed: ${JSON.stringify({
          expectedPath: guestVenuePath,
          expectedVenueId: DEMO_IDS.sportsVenue,
          failure: error instanceof Error ? error.message : String(error),
          url: guestPage.url(),
          body: await guestPage.locator('body').innerText(),
        })}`);
      }
      const venueResponseBody = redactPhoneNumbers(await venueResponse.text());
      if (!venueResponse.ok()) {
        throw new Error(`return-to-venue get_sports_venue failed (HTTP ${venueResponse.status()}): ${venueResponseBody.slice(0, 400)}`);
      }
      let returnedVenue;
      try {
        returnedVenue = JSON.parse(venueResponseBody);
      } catch {
        returnedVenue = null;
      }
      if (!returnedVenue || returnedVenue.name !== guestVenueName) {
        throw new Error(`return-to-venue get_sports_venue returned no matching venue: ${JSON.stringify({
          expectedName: guestVenueName,
          actualName: returnedVenue?.name ?? null,
          status: venueResponse.status(),
        })}`);
      }
      await guestPage.locator(`text="${guestVenueName}" >> visible=true`).first().waitFor({ state: 'visible' });
    }, guestPage);
  }
} else {
  await step('guest-browse-off-gate', async () => {
    await goOn(guestPage, '/');
    await guestPage.getByLabel('Mobile number, India plus 91').waitFor({ state: 'visible' });
    const actualPath = new URL(guestPage.url()).pathname;
    if (actualPath !== '/login') {
      throw new Error(`guest_browse OFF should redirect the guest home to /login: ${JSON.stringify({
        expectedPath: '/login',
        actualPath,
        url: guestPage.url(),
        body: await guestPage.locator('body').innerText(),
      })}`);
    }
  }, guestPage);
}
await step('login', async () => {
  await go('/login');
  await assertBrandAppearance('login');
  await snap('brand-sign-in');
  const phoneCollisions = phoneRoleCollisions([
    ['E2E_CUSTOMER_PHONE', PHONE],
    ['NEW_PRO_PHONE', NEW_PRO_PHONE],
    ['RAVI_SIGN_IN', RAVI_E2E_PHONE],
  ]);
  if (phoneCollisions.length) {
    throw new Error(`OTP test roles must use separate phones: ${JSON.stringify({ phoneRoleCollisions: phoneCollisions })}`);
  }
  await sendOtpFromUi(page, phoneKey(PHONE), 'existing customer');
});
await optional('ux-otp-paste', async () => {
  const code = page.getByLabel('6-digit verification code');
  await code.waitFor({ state: 'visible' });
  // A partial formatted paste is normalised to digits and, being incomplete, never submits the code.
  await code.fill('12 34');
  const pasted = await code.inputValue();
  await snap('ux-otp-paste');
  await code.fill('');
  if (pasted !== '1234') throw new Error(`OTP paste was not normalised to digits: ${JSON.stringify(pasted)}`);
});
await step('verify', async () => {
  await page.getByLabel('6-digit verification code').fill(OTP);
  await page.waitForURL((u) => new URL(u).pathname === '/dashboard');
  await page.getByText(/^You're (?:marked )?(online|offline)$/).first().waitFor();
});
await step('returning-provider-switch-to-customer', async () => {
  await go('/pro-account');
  await page.getByText('Switch to customer mode', { exact: true }).click();
  await page.waitForURL((u) => new URL(u).pathname === '/');
  await visible('Bookings');
});

await runAllServiceScenarios({ page, go, step, visible, qaMarker: QA_MARKER, scheduleUx: SCHEDULE_UX_UI });
const sportsScenarioBookingMatch = new URL(page.url()).pathname.match(/^\/sports-booking\/([0-9a-f-]{36})$/i);
const sportsScenarioBookingId = sportsScenarioBookingMatch?.[1] ?? null;
if (!sportsScenarioBookingId) {
  throw new Error(`sports booking scenario did not finish on its detail route: ${JSON.stringify({ url: page.url() })}`);
}
if (PRIVATE_LOCAL_E2E) {
  localE2eCustomerToken = await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      try {
        const value = JSON.parse(localStorage.getItem(key) ?? 'null');
        const sessions = [value, value?.currentSession, value?.session, value?.data?.session];
        const session = sessions.find((candidate) => typeof candidate?.access_token === 'string');
        if (session) return session.access_token;
      } catch {
        continue;
      }
    }
    return null;
  });
  if (!localE2eCustomerToken) {
    throw new Error(`MK-ADMIN authenticated customer token was not present after the customer journey: ${JSON.stringify({
      url: page.url(),
      storageKeys: await page.evaluate(() => Object.keys(localStorage)),
    })}`);
  }
}
if (PRIVATE_LOCAL_E2E) {
  await step('MK-READ-admin-and-enquiry-retry-customer', async () => {
    const enquiryId = qaProductEnquiryId;
    if (!enquiryId) {
      throw new Error(`MK-READ customer enquiry fixture was not observed: ${JSON.stringify({
        url: page.url(),
        body: await page.locator('body').innerText(),
      })}`);
    }

    let retryEnabled = false;
    let injectedFailures = 0;
    const routePattern = '**/rest/v1/rpc/get_product_enquiry';
    const matchesEnquiry = (response) =>
      response.request().method() === 'POST'
      && new URL(response.url()).pathname.endsWith('/rest/v1/rpc/get_product_enquiry')
      && response.request().postDataJSON()?.p_enquiry_id === enquiryId;
    const routeHandler = async (route) => {
      if (route.request().postDataJSON()?.p_enquiry_id === enquiryId && !retryEnabled) {
        injectedFailures += 1;
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'MK-READ injected enquiry read failure' }),
        });
        return;
      }
      await route.continue();
    };
    await page.route(routePattern, routeHandler);
    try {
      const failurePromise = page.waitForResponse((response) =>
        matchesEnquiry(response) && response.status() === 503,
      );
      await go(`/enquiry/${enquiryId}`);
      const failure = await failurePromise;
      const failureBody = await page.locator('body').innerText();
      const retryButton = page.getByRole('button', { name: 'Try again', exact: true }).first();
      await retryButton.waitFor({ state: 'visible' });
      const unavailableVisible = await page.getByText('Enquiry unavailable', { exact: true }).isVisible().catch(() => false);
      if (!failureBody.includes('MK-READ injected enquiry read failure') || unavailableVisible) {
        throw new Error(`MK-READ failure was not represented as a retryable read error: ${JSON.stringify({
          enquiryId,
          status: failure.status(),
          injectedFailures,
          retryVisible: await retryButton.isVisible().catch(() => false),
          unavailableVisible,
          body: failureBody,
        })}`);
      }
      await snap('mk-read-enquiry-error');

      retryEnabled = true;
      const retryPromise = page.waitForResponse((response) =>
        matchesEnquiry(response) && response.ok(),
      );
      await retryButton.click();
      const recoveredResponse = await retryPromise;
      const recoveredRows = await recoveredResponse.json();
      const recoveredThread = Array.isArray(recoveredRows)
        ? recoveredRows.find((row) => row.id === enquiryId)
        : null;
      await page.getByText(QA_MARKER, { exact: false }).last().waitFor({ state: 'visible' });
      await page.getByText('Conversation status: open', { exact: true }).first().waitFor({ state: 'visible' });
      const retryButtonCount = await page.getByRole('button', { name: 'Try again', exact: true }).count();
      const actual = {
        enquiryId,
        initialStatus: failure.status(),
        injectedFailures,
        recoveredStatus: recoveredResponse.status(),
        recoveredThreadId: recoveredThread?.id ?? null,
        recoveredThreadStatus: recoveredThread?.status ?? null,
        retryButtonCount,
        qaMarkerVisible: await page.getByText(QA_MARKER, { exact: false }).last().isVisible().catch(() => false),
      };
      if (
        recoveredResponse.status() !== 200
        || recoveredThread?.id !== enquiryId
        || recoveredThread?.status !== 'open'
        || retryButtonCount !== 0
        || !actual.qaMarkerVisible
      ) {
        throw new Error(`MK-READ enquiry retry did not recover the same current thread: ${JSON.stringify(actual)}`);
      }
      console.log(`MK-READ-admin-and-enquiry-retry customer: ${JSON.stringify(actual)}`);
      await snap('mk-read-enquiry-recovered');
    } finally {
      await page.unroute(routePattern, routeHandler);
    }
  });
}

// ---------- Customer ----------
await step('home', async () => {
  await go('/');
  await assertBrandAppearance('home');
  if (E2E_FLAGS_ON) {
    await page.getByText(/Search services, shops, venues/).first().waitFor({ state: 'visible' });
    for (const pillar of ['Home services', 'Shops & products', 'Sports & venues', 'Creators & freelancers']) {
      await visible(pillar);
    }
    await visible('Verified providers');
    await visible('See the price before you pay');
    await visible('Secure online payments');
    const legacyHomeVisible = await page.getByText('Choose a category', { exact: true }).first().isVisible().catch(() => false);
    if (legacyHomeVisible) {
      throw new Error(`home_v2 ON still rendered the legacy category header: ${JSON.stringify({
        legacyHomeVisible,
        url: page.url(),
        body: await page.locator('body').innerText(),
      })}`);
    }
  } else {
    await visible('Choose a category');
    await page.getByRole('button', { name: /^(Home & vehicle services|Home services)$/ }).first().waitFor({ state: 'visible' });
  }
});
await step('MK-HOME-explicit-flag-matrix-before-after', async () => {
  await go('/');
  const flags = await publicAppFeatures();
  const expected = { oorva_brand: OORVA_BRAND_ON, oorva_home_ux: true };
  const actual = { oorva_brand: flags.oorva_brand, oorva_home_ux: flags.oorva_home_ux };
  if (actual.oorva_brand !== expected.oorva_brand || actual.oorva_home_ux !== expected.oorva_home_ux) {
    throw new Error(`unexpected home/brand flag matrix: ${JSON.stringify({ expected, actual })}`);
  }
  await assertBrandAppearance('home');
  console.log(`MK-HOME-explicit-flag-matrix-before-after ${JSON.stringify(actual)}`);
});
if (PRIVATE_LOCAL_E2E && E2E_FLAGS_ON) {
  await step('MK-PILLAR-portrait-before-after', async () => {
    const originalViewport = page.viewportSize();
    if (!originalViewport) {
      throw new Error(`Expected a measurable browser viewport: ${JSON.stringify({ url: page.url() })}`);
    }

    const labels = ['Home services', 'Shops & products', 'Sports & venues', 'Creators & freelancers'];
    try {
      for (const width of [320, 393]) {
        await page.setViewportSize({ width, height: 844 });
        await go('/');
        const labelResults = await Promise.all(labels.map(async (label) => ({
          label,
          visible: await page.getByText(label, { exact: true }).first().isVisible().catch(() => false),
        })));
        const layout = await page.evaluate(() => ({
          viewportWidth: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
        }));
        const result = {
          width,
          labels: labelResults,
          layout,
          body: (await page.locator('body').innerText()).slice(0, 1200),
        };
        if (labelResults.some((item) => !item.visible) || layout.scrollWidth > layout.viewportWidth + 1) {
          throw new Error(`Pillar titles did not remain visible and within the portrait viewport: ${JSON.stringify(result)}`);
        }
        await snap(`mk-pillar-portrait-${width}`);
      }
    } finally {
      await page.setViewportSize(originalViewport);
    }
  });
}
await step('unified-search-flag', async () => {
  const searchTabVisible = await page.getByText('Search', { exact: true }).first().isVisible().catch(() => false);
  if (searchTabVisible !== E2E_FLAGS_ON) {
    throw new Error(`unified_search tab visibility did not match this pass: ${JSON.stringify({
      expectedVisible: E2E_FLAGS_ON,
      actualVisible: searchTabVisible,
      url: page.url(),
      body: await page.locator('body').innerText(),
    })}`);
  }
  await go('/search');
  if (E2E_FLAGS_ON) {
    const body = await page.locator('body').innerText();
    if (!body.includes('Type at least 2 letters')) {
      throw new Error(`unified_search route did not match this pass: ${JSON.stringify({
        expected: 'search input with minimum-length hint',
        actual: body,
        url: page.url(),
      })}`);
    }
  } else {
    const actualPath = new URL(page.url()).pathname;
    const legacyHome = await page.locator('body').innerText();
    const legacyHomeVisible = legacyHome.includes('Choose a category');
    if (actualPath !== '/' || !legacyHomeVisible) {
      throw new Error(`unified_search OFF did not safely fall back to the legacy home: ${JSON.stringify({
        expectedPath: '/',
        actualPath,
        expectedLegacyHomeVisible: true,
        legacyHomeVisible,
        body: legacyHome,
      })}`);
    }
  }
  await go('/');
});
await step('home-family-drilldown-and-marketplace-entry-points', async () => {
  if (E2E_FLAGS_ON) {
    await page.getByText('Home services', { exact: true }).first().click();
    await visible('Choose a service');
    await visible(/^AC repair$/i);
    await page.getByRole('button', { name: /^AC repair, Request a quote$/i }).click();
    await page.waitForURL(/\/category\/ac-repair(?:\?|$)/);
    await go('/');
    await page.getByText('Sports & venues', { exact: true }).first().click();
    await page.waitForURL((url) => new URL(url).pathname === '/sports');
    await go('/');
    await page.getByText('Shops & products', { exact: true }).first().click();
    await page.waitForURL((url) => new URL(url).pathname === '/shop');
    await go('/');
    await page.getByText('Creators & freelancers', { exact: true }).first().click();
    await page.waitForURL((url) => new URL(url).pathname === '/creators');
    await visible('How it works');
  } else {
    await page.getByRole('button', { name: /^(Home & vehicle services|Home services)$/ }).first().click();
    await visible('Choose a service');
    await visible(/^AC repair$/i);
    await page.getByRole('button', { name: /^AC repair, Request a quote$/i }).click();
    await page.waitForURL(/\/category\/ac-repair(?:\?|$)/);
    await go('/');
    await page.getByRole('button', { name: 'Learning & sessions' }).click();
    await visible('Demo Home Tutor');
    await go('/');
    await page.getByRole('button', { name: 'Sports & venues' }).click();
    await page.waitForURL(/\/sports/);
    await go('/');
    await page.getByRole('button', { name: 'Shop local' }).click();
    await page.waitForURL(/\/shop/);
    await go('/');
    await go('/creators');
    const creatorsOff = await page.locator('body').innerText();
    if (!/Creators & freelancers is not available right now/i.test(creatorsOff)) {
      throw new Error(`creators_landing OFF did not render its disabled state: ${JSON.stringify({
        url: page.url(),
        body: creatorsOff,
      })}`);
    }
    await go('/');
  }
});
if (PRIVATE_LOCAL_E2E && E2E_FLAGS_ON) {
  await step('SP-T14-sports-selection-detail-before-after', async () => {
    if (
      process.env.DEMO_PROJECT !== '1'
      || process.env.PROJECT_REF !== 'local'
      || process.env.SUPABASE_MGMT_URL !== 'http://127.0.0.1:54399'
    ) {
      throw new Error('SP-T14 flag comparison is restricted to the disposable local E2E backend');
    }
    const token = process.env.SUPABASE_ACCESS_TOKEN;
    if (!token) throw new Error('Local Management API token is missing for SP-T14');

    const privateQuery = async (query) => {
      const response = await fetch('http://127.0.0.1:54399/v1/projects/local/database/query', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'quickserve-oorva-private-e2e',
        },
        body: JSON.stringify({ query }),
      });
      const responseText = await response.text();
      if (!response.ok) {
        throw new Error(`Local database query failed (${response.status}): ${responseText.slice(0, 500)}`);
      }
      let result = [];
      if (responseText.trim()) {
        try {
          result = JSON.parse(responseText);
        } catch {
          throw new Error('Local Management API returned invalid JSON');
        }
      }
      if (result?.error || (Array.isArray(result) && result.some((row) => row?.error))) {
        throw new Error(`Local database query returned an error: ${JSON.stringify(result?.error ?? result)}`);
      }
      return result;
    };
    const readFlags = async () => {
      const rows = await privateQuery(
        "select key, enabled from public.feature_flags where key in ('oorva_brand', 'oorva_sports_ux')",
      );
      if (!Array.isArray(rows)) {
        throw new Error(`SP-T14 feature flag query returned an unexpected shape: ${JSON.stringify(rows)}`);
      }
      const actual = Object.fromEntries(rows.map((row) => [row.key, row.enabled]));
      const missing = ['oorva_brand', 'oorva_sports_ux'].filter((key) => typeof actual[key] !== 'boolean');
      if (missing.length) {
        throw new Error(`SP-T14 required feature flags are missing: ${JSON.stringify({ missing, actual })}`);
      }
      return actual;
    };
    const applyFlags = async (values) => {
      const payload = JSON.stringify(values);
      if (payload.includes('$flags$')) throw new Error('Unsafe SP-T14 feature flag snapshot payload');
      await privateQuery(
        'update public.feature_flags f set enabled = v.value::boolean, updated_at = now() '
        + `from json_each_text($flags$${payload}$flags$::json) v where f.key = v.key`,
      );
      const actual = await readFlags();
      const mismatches = Object.fromEntries(
        Object.entries(values)
          .filter(([key, value]) => actual[key] !== value)
          .map(([key, value]) => [key, { expected: value, actual: actual[key] }]),
      );
      if (Object.keys(mismatches).length) {
        throw new Error(`SP-T14 feature flag update/readback mismatch: ${JSON.stringify({ mismatches, actual })}`);
      }
    };
    const captureState = async (name, familyEnabled) => {
      const featuresPromise = page.waitForResponse((response) =>
        response.request().method() === 'POST'
        && new URL(response.url()).pathname.endsWith('/rest/v1/rpc/get_app_features'),
      );
      await go('/');
      const featuresResponse = await featuresPromise;
      if (!featuresResponse.ok()) {
        throw new Error(`SP-T14 get_app_features failed (${featuresResponse.status()}): ${await featuresResponse.text()}`);
      }
      const features = await featuresResponse.json();
      const actualFlags = {
        oorva_brand: features?.oorva_brand,
        oorva_sports_ux: features?.oorva_sports_ux,
      };
      const expectedFlags = { oorva_brand: familyEnabled, oorva_sports_ux: familyEnabled };
      const flagMismatches = Object.fromEntries(
        Object.entries(expectedFlags)
          .filter(([key, value]) => actualFlags[key] !== value)
          .map(([key, value]) => [key, { expected: value, actual: actualFlags[key] }]),
      );
      if (Object.keys(flagMismatches).length) {
        throw new Error(`SP-T14 app feature state mismatch: ${JSON.stringify({ expectedFlags, actualFlags, flagMismatches })}`);
      }

      await go('/sports');
      const expectedHome = `sports-home-${familyEnabled ? 'family' : 'legacy'}`;
      await page.getByTestId(expectedHome).waitFor({ state: 'visible' });
      await snap(`sp-t14-${name}-selection`);
      const activity = page.getByRole('button', { name: 'Badminton sports venues', exact: true });
      await activity.waitFor({ state: 'visible' });
      const venueResponsePromise = page.waitForResponse((response) =>
        response.request().method() === 'POST'
        && new URL(response.url()).pathname.endsWith('/rest/v1/rpc/search_sports_venues')
        && response.request().postDataJSON()?.p_activity_slug === 'badminton',
      );
      await activity.click();
      await page.waitForURL((url) => new URL(url).pathname === '/sports/badminton');
      const venueResponse = await venueResponsePromise;
      if (!venueResponse.ok()) {
        throw new Error(`SP-T14 search_sports_venues failed (${venueResponse.status()}): ${await venueResponse.text()}`);
      }
      const rows = await venueResponse.json();
      const venue = Array.isArray(rows) ? rows.find((row) => row.id === DEMO_IDS.sportsVenue) : null;
      if (!venue) {
        throw new Error(`SP-T14 expected the same seeded venue in the detail state: ${JSON.stringify({
          expectedVenueId: DEMO_IDS.sportsVenue,
          actualRows: rows,
          url: page.url(),
          body: await page.locator('body').innerText(),
        })}`);
      }
      const venueName = 'Benz Circle Demo Badminton Courts';
      await page.getByText(venueName, { exact: true }).first().waitFor({ state: 'visible' });
      const priceLabel = (await page.locator('body').innerText())
        .split('\n')
        .find((line) => line.startsWith('From ₹') && line.endsWith('/ slot'));
      if (!priceLabel) {
        throw new Error(`SP-T14 venue price was not visible in the detail state: ${JSON.stringify({
          venueId: venue.id,
          expectedMinimumPricePaise: venue.min_price_paise,
          body: await page.locator('body').innerText(),
        })}`);
      }
      await snap(`sp-t14-${name}-detail`);
      return {
        appFlags: actualFlags,
        activitySlug: 'badminton',
        homeComposition: familyEnabled ? 'family' : 'legacy',
        priceLabel,
        venueId: venue.id,
        venueName,
      };
    };

    const originalFlags = await readFlags();
    let restoreRequired = false;
    try {
      restoreRequired = true;
      await applyFlags({ oorva_brand: false, oorva_sports_ux: false });
      const before = await captureState('before', false);
      await applyFlags({ oorva_brand: true, oorva_sports_ux: true });
      const after = await captureState('after', true);
      if (
        before.activitySlug !== after.activitySlug
        || before.venueId !== after.venueId
        || before.venueName !== after.venueName
        || before.priceLabel !== after.priceLabel
        || before.homeComposition === after.homeComposition
      ) {
        throw new Error(`SP-T14 before/after states did not match the same selection/detail data: ${JSON.stringify({
          before,
          after,
        })}`);
      }
      console.log(`SP-T14 matching actual selection/detail states: ${JSON.stringify({ before, after })}`);
    } finally {
      if (restoreRequired) await applyFlags(originalFlags);
    }
  });
}
if (PRIVATE_LOCAL_E2E && E2E_FLAGS_ON && OORVA_BRAND_ON) {
  await step('IMG-category-display-format', async () => {
    if (
      process.env.DEMO_PROJECT !== '1'
      || process.env.PROJECT_REF !== 'local'
      || process.env.SUPABASE_MGMT_URL !== 'http://127.0.0.1:54399'
    ) {
      throw new Error('IMG category display check is restricted to the disposable local E2E backend');
    }
    const token = process.env.SUPABASE_ACCESS_TOKEN;
    if (!token) throw new Error('Local Management API token is missing for the IMG category display check');
    const flagKeys = ['creators_landing', 'oorva_brand', 'oorva_home_ux', 'oorva_catalogue_ux', 'oorva_creators_ux', 'oorva_sports_ux', 'category_images', 'oorva_catalogue_grid_ux'];
    const privateQuery = async (query) => {
      const response = await fetch('http://127.0.0.1:54399/v1/projects/local/database/query', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'quickserve-oorva-private-e2e',
        },
        body: JSON.stringify({ query }),
      });
      const responseText = await response.text();
      if (!response.ok) throw new Error(`Local database query failed (${response.status}): ${responseText.slice(0, 500)}`);
      return responseText.trim() ? JSON.parse(responseText) : [];
    };
    const readFlags = async () => {
      const rows = await privateQuery(
        `select key, enabled from public.feature_flags where key in (${flagKeys.map((key) => `'${key}'`).join(', ')})`,
      );
      return Object.fromEntries(rows.map((row) => [row.key, row.enabled]));
    };
    const applyFlags = async (values) => {
      const payload = JSON.stringify(values);
      await privateQuery(
        'update public.feature_flags f set enabled = v.value::boolean, updated_at = now() '
        + `from json_each_text($flags$${payload}$flags$::json) v where f.key = v.key`,
      );
      const actual = await readFlags();
      const bad = Object.entries(values).filter(([key, value]) => actual[key] !== value);
      if (bad.length) throw new Error(`IMG flag readback mismatch: ${JSON.stringify({ bad, actual })}`);
    };
    const imagesLoaded = async (selector) => {
      await page.waitForFunction((css) => {
        const images = [...document.querySelectorAll(`${css} img`)];
        return images.length > 0 && images.every((image) => image.complete);
      }, selector, { timeout: 15000 }).catch(() => undefined);
      return page.evaluate((css) => {
        const images = [...document.querySelectorAll(`${css} img`)];
        return { total: images.length, loaded: images.filter((image) => image.complete && image.naturalWidth > 0).length };
      }, selector);
    };
    const rowReport = () => page.evaluate(() => {
      const rows = [...document.querySelectorAll('[role="button"][aria-label]')]
        .filter((element) => /, (Request a quote|View packages|Book a session|Compare quotes)$/.test(element.getAttribute('aria-label') ?? ''));
      return rows.map((row) => {
        const label = row.getAttribute('aria-label') ?? '';
        const name = label.replace(/, [^,]+$/, '');
        const rect = row.getBoundingClientRect();
        const leaves = [...row.querySelectorAll('div, span')].filter((node) => node.children.length === 0 && node.textContent === name);
        const nameNode = leaves[0];
        const nameRect = nameNode?.getBoundingClientRect();
        const thumb = row.querySelector('img, svg')?.getBoundingClientRect();
        return {
          name,
          left: Math.round(rect.left),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          nameHeight: nameRect ? Math.round(nameRect.height) : null,
          truncated: nameNode ? nameNode.scrollWidth > nameNode.clientWidth + 1 || nameNode.scrollHeight > nameNode.clientHeight + 1 : null,
          hasImage: !!row.querySelector('img'),
          thumbWidth: thumb ? Math.round(thumb.width) : null,
        };
      });
    });
    const checkRows = (rows, width, label) => {
      if (rows.length < 3) throw new Error(`${label}@${width}: expected service rows, got ${rows.length}`);
      const lefts = new Set(rows.map((row) => row.left));
      const widths = new Set(rows.map((row) => row.width));
      const heights = new Set(rows.map((row) => row.height));
      if (lefts.size !== 1 || widths.size !== 1) throw new Error(`${label}@${width}: rows are not a single column: ${JSON.stringify([...lefts])} ${JSON.stringify([...widths])}`);
      const truncated = rows.filter((row) => row.truncated).map((row) => row.name);
      if (truncated.length) throw new Error(`${label}@${width}: names cut off: ${JSON.stringify(truncated)}`);
      const wrapped = rows.filter((row) => row.nameHeight != null && row.nameHeight > 30).map((row) => row.name);
      const tooTall = rows.filter((row) => row.nameHeight != null && row.nameHeight > 54).map((row) => row.name);
      if (tooTall.length) throw new Error(`${label}@${width}: names exceed 2 lines: ${JSON.stringify(tooTall)}`);
      console.log(`IMG ${label}@${width}: ${rows.length} rows, heights ${JSON.stringify([...heights])}, with photo ${rows.filter((row) => row.hasImage).length}, two-line names ${JSON.stringify(wrapped)}`);
    };

    const originalFlags = await readFlags();
    const originalViewport = page.viewportSize();
    try {
      await applyFlags({
        creators_landing: true,
        oorva_brand: true,
        oorva_home_ux: true,
        oorva_catalogue_ux: true,
        oorva_creators_ux: true,
        oorva_sports_ux: true,
        category_images: true,
        oorva_catalogue_grid_ux: false,
      });
      for (const width of [393, 320]) {
        await page.setViewportSize({ width, height: 844 });

        await go('/');
        await page.getByTestId('home-pillar-grid').waitFor({ state: 'visible' });
        const pillars = await imagesLoaded('[data-testid="home-pillar-grid"]');
        if (pillars.loaded < 4) throw new Error(`pillars@${width}: expected 4 photos, got ${JSON.stringify(pillars)}`);
        await snap(`img-home-pillars-${width}`);

        await page.getByText('Home services', { exact: true }).first().click();
        await visible('Choose a service');
        await visible(/^AC repair$/i);
        await imagesLoaded('body');
        checkRows(await rowReport(), width, 'home-services');
        await snap(`img-home-services-drilldown-${width}`);
        await snapScrolled(`img-home-services-drilldown-${width}-scrolled`, 900);

        await applyFlags({ creators_landing: false });
        await go('/');
        await page.getByText('Creators & freelancers', { exact: true }).first().click();
        await visible('Choose a service');
        await imagesLoaded('body');
        checkRows(await rowReport(), width, 'creators-events');
        await snap(`img-creators-events-drilldown-${width}`);
        await applyFlags({ creators_landing: true });

        await go('/creators');
        await visible('How it works');
        await imagesLoaded('body');
        checkRows(await rowReport(), width, 'creators');
        await snap(`img-creators-${width}`);

        await go('/sports');
        await page.getByText('Badminton', { exact: true }).first().waitFor({ state: 'visible' });
        const sports = await imagesLoaded('body');
        if (sports.loaded < 4) throw new Error(`sports@${width}: expected activity photos, got ${JSON.stringify(sports)}`);
        await snap(`img-sports-grid-${width}`);
      }

      // Grid with photos (category_images ON): the layout customers see; the icon fallback is checked below.
      await applyFlags({ oorva_catalogue_grid_ux: true });
      await page.setViewportSize({ width: 393, height: 844 });
      await go('/');
      await page.getByText('Home services', { exact: true }).first().click();
      await visible('Choose a service');
      await page.locator('[data-testid^="catalogue-grid-"]').first().waitFor({ state: 'visible' });
      const gridPhotos = await imagesLoaded('[data-testid^="catalogue-grid-"]');
      if (gridPhotos.loaded < 3) throw new Error(`home-services grid@393: expected category photos, got ${JSON.stringify(gridPhotos)}`);
      await snap('catg-home-services-grid-photos-393');
      await applyFlags({ oorva_catalogue_grid_ux: false });

      await applyFlags({ category_images: false });
      await page.setViewportSize({ width: 393, height: 844 });
      await go('/');
      await page.getByText('Home services', { exact: true }).first().click();
      await visible('Choose a service');
      const fallback = await rowReport();
      if (fallback.some((row) => row.hasImage)) throw new Error('category_images OFF still rendered photos');
      checkRows(fallback, 393, 'home-services-icons');
      await snap('img-home-services-icon-fallback-393');

      await applyFlags({ oorva_catalogue_grid_ux: true, creators_landing: false });
      const gridReport = () => page.evaluate(() => [...document.querySelectorAll('[data-testid^="catalogue-grid-"]')].map((grid) => {
        const tiles = [...grid.querySelectorAll('[role="button"]')].map((tile) => tile.getBoundingClientRect());
        return {
          testId: grid.getAttribute('data-testid'),
          tiles: tiles.length,
          columns: new Set(tiles.map((rect) => Math.round(rect.left))).size,
          widths: new Set(tiles.map((rect) => Math.round(rect.width))).size,
        };
      }));
      const checkGrid = async (width, label) => {
        const grids = await gridReport();
        if (!grids.length) throw new Error(`${label}@${width}: no catalogue grid rendered (oorva_catalogue_grid_ux ON)`);
        const expectedColumns = width < 360 ? 2 : 3;
        for (const grid of grids) {
          if (grid.tiles < 1 || grid.tiles > 6) throw new Error(`${label}@${width}: ${grid.testId} has ${grid.tiles} tiles, expected 1-6`);
          if (grid.widths !== 1) throw new Error(`${label}@${width}: ${grid.testId} tiles are not one width`);
          const expected = Math.min(expectedColumns, grid.tiles);
          if (grid.columns !== expected) throw new Error(`${label}@${width}: ${grid.testId} has ${grid.columns} columns, expected ${expected}`);
        }
        console.log(`CATG ${label}@${width}: ${JSON.stringify(grids.map((grid) => [grid.testId, grid.tiles, grid.columns]))}`);
      };
      for (const width of [393, 320]) {
        await page.setViewportSize({ width, height: 844 });
        await go('/');
        await page.getByText('Home services', { exact: true }).first().click();
        await visible('Choose a service');
        await page.locator('[data-testid^="catalogue-grid-"]').first().waitFor({ state: 'visible' });
        await checkGrid(width, 'home-services-grid');
        await snap(`catg-home-services-grid-${width}`);

        await go('/');
        await page.getByText('Creators & freelancers', { exact: true }).first().click();
        await visible('Choose a service');
        await page.locator('[data-testid^="catalogue-grid-"]').first().waitFor({ state: 'visible' });
        await checkGrid(width, 'creators-events-grid');
        await snap(`catg-creators-events-grid-${width}`);
      }

      await page.setViewportSize({ width: 393, height: 844 });
      await go('/');
      await page.getByText('Home services', { exact: true }).first().click();
      await visible('Choose a service');
      await page.locator('[data-testid^="catalogue-grid-"]').first().waitFor({ state: 'visible' });
      const seeAll = page.getByText(/^See all \d+$/).first();
      if (await seeAll.count()) {
        const total = Number((await seeAll.innerText()).match(/\d+/)[0]);
        await seeAll.click();
        await page.locator('[data-testid="catalogue-section-grid"]').waitFor({ state: 'visible' });
        const shown = await page.locator('[data-testid="catalogue-section-grid"] [role="button"]').count();
        if (shown !== total) throw new Error(`See all screen shows ${shown} items, expected ${total}`);
        await snap('catg-section-see-all-393');
      } else {
        console.log('CATG see-all: no grid section has more than 6 items in this seed; See all not exercised');
      }

      // The Creators landing (/creators, creators_landing ON) reuses the same grid.
      await applyFlags({ creators_landing: true });
      await go('/creators');
      await page.locator('[data-testid^="catalogue-grid-"]').first().waitFor({ state: 'visible' });
      await checkGrid(393, 'creators-landing-grid');
      await snap('catg-creators-landing-grid-393');
    } finally {
      await page.setViewportSize(originalViewport ?? { width: 393, height: 844 });
      await applyFlags(originalFlags);
    }
  });
}
await optional('home-top-rated', async () => {
  await go('/');
  await page.getByText(TOP_RATED_HOME_TITLE, { exact: true }).first().scrollIntoViewIfNeeded();
  await page.mouse.move(195, 420);
  await page.mouse.wheel(0, 200);
  await snap('home-top-rated');
});
await step('top-rated-see-all', async () => {
  await go('/');
  const topRatedHeading = page.getByRole('heading', { name: TOP_RATED_HOME_TITLE, exact: true }).first();
  await topRatedHeading.waitFor({ state: 'visible' });
  await topRatedHeading.locator('xpath=../..').getByText('See all', { exact: true }).click();
  await page.waitForURL(/\/top-rated$/);
  await page.getByRole('heading', { name: TOP_RATED_DETAIL_TITLE, exact: true }).first().waitFor({ state: 'visible' });
  await page.getByText(TOP_RATED_RANKING_SUMMARY).first().waitFor({ state: 'visible' });
});

// ---------- Location picker ----------
// Demo-seed runs set EXPO_PUBLIC_DEMO_CITY, which becomes the app's launch city.
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const managedAreas = await rest('geo_areas?select=name,geo_cities(name)&active=eq.true&order=sort_order').catch(() => []);
const managedArea = managedAreas.find((area) => area.geo_cities?.name?.toLowerCase() === CITY.toLowerCase());
await step('location-picker', async () => {
  await go('/');
  await page.getByLabel(/^Service location:/).first().click();
  await page.waitForURL(/\/location$/);
  await visible('Select location');
  await visible('Saved addresses');
  await page.getByText(/^Flat 302, Sri Sai Residency/).first().waitFor();
});
await optional('location-search-managed-area', async () => {
  if (!managedArea) throw new Error(`No active managed areas are configured for ${CITY}`);
  await page.getByLabel('Search for an area or address').first().fill(managedArea.name.slice(0, 3));
  await visible(managedArea.name);
});
await optional('location-pick-managed-area', async () => {
  if (!managedArea) throw new Error(`No active managed areas are configured for ${CITY}`);
  await page.getByText(managedArea.name, { exact: true }).first().click();
  await page.waitForURL((u) => new URL(u).pathname === '/');
  await page.getByText(new RegExp(`^${escapeRe(managedArea.name)}, ${escapeRe(CITY)}$`)).first().waitFor();
});
await step('location-search-providers', async () => {
  await go('/location');
  const home = CITY === 'Vijayawada' ? /^Flat 302, Sri Sai Residency/ : /^Flat 302, Sai Residency/;
  await page.getByText(home).first().click();
  await go('/category/ac-repair?name=AC%20Repair');
  await page.getByText(/verified pros? near Benz Circle/i).first().waitFor();
});
await step('location-add-address-sheet', async () => {
  await go('/location');
  await page.getByText('Add new address', { exact: true }).first().click();
  await visible('House / flat no., street, landmark');
});
await step('location-pick-saved-home', async () => {
  await go('/location');
  // Stay in the seeded city so the category checks below see the demo providers.
  const home = CITY === 'Vijayawada' ? /^Flat 302, Sri Sai Residency/ : /^Flat 302, Sai Residency/;
  await page.getByText(home).first().click();
  await page.waitForURL((u) => new URL(u).pathname === '/');
  await page.getByText(new RegExp(`^Benz Circle, ${escapeRe(CITY)}$`)).first().waitFor();
});
const catalogResponse = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_catalog`, {
  method: 'POST',
  headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_city: CITY }),
});
if (!catalogResponse.ok) throw new Error(`rpc/get_catalog ${catalogResponse.status}: ${await catalogResponse.text()}`);
const categories = (await catalogResponse.json()).filter((category) => category.archetype != null);
// Each archetype has its own landing screen: pro list (inspect_quote), packages (fixed), sessions
// (time_based) or creator list plus "Get proposals" (proposal).
const LANDING = {
  inspect_quote: /verified pros? near|pros nearby yet|No pros match/,
  fixed: /^Book package$|Request final quote|Get proposal|No packages live yet/,
  time_based: /^Choose session$|No sessions available yet/,
  proposal: /pros near you$|No pros listed nearby yet/,
};
for (const c of categories) {
  await step(`category-${c.slug}`, async () => {
    await go(`/category/${c.slug}?name=${encodeURIComponent(c.name)}`);
    await page.getByText(LANDING[c.archetype] ?? LANDING.inspect_quote).first().waitFor();
  });
}
if (PRIVATE_LOCAL_E2E && E2E_FLAGS_ON) {
  await step('MK-PACKAGE-two-city-visible-result', async () => {
    const verifyCityPackages = async (addressLabel, expectedProvider, excludedProvider) => {
      await go('/location');
      const addresses = page.getByText(addressLabel, { exact: true });
      const address = addresses.first();
      const addressCount = await addresses.count();
      if (addressCount === 0) {
        throw new Error(`Expected saved city address was absent: ${JSON.stringify({
          addressLabel,
          addressCount,
          body: (await page.locator('body').innerText()).slice(0, 1200),
        })}`);
      }

      await address.click();
      await page.waitForURL((url) => new URL(url).pathname === '/', { timeout: 10000 }).catch(() => undefined);
      const selectedPath = new URL(page.url()).pathname;
      if (selectedPath !== '/') {
        throw new Error(`Selecting ${addressLabel} did not return home: ${JSON.stringify({
          addressLabel,
          expectedPath: '/',
          actualPath: selectedPath,
          body: (await page.locator('body').innerText()).slice(0, 1200),
        })}`);
      }

      await go('/category/house-cleaning?name=House%20Cleaning');
      await page.waitForFunction(
        () => /Laxmi Home Cleaning|Durga Demo Home Care|No packages live yet/.test(document.body.innerText),
        null,
        { timeout: 15000 },
      ).catch(() => undefined);
      const body = await page.locator('body').innerText();
      const result = {
        addressLabel,
        expectedProvider,
        excludedProvider,
        expectedVisible: body.includes(expectedProvider),
        excludedVisible: body.includes(excludedProvider),
        body: body.slice(0, 1600),
      };
      if (!result.expectedVisible || result.excludedVisible) {
        throw new Error(`Package results did not match the selected city: ${JSON.stringify(result)}`);
      }
      await snap(`mk-package-${expectedProvider.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
    };

    await verifyCityPackages('Sangareddy (demo)', 'Laxmi Home Cleaning', 'Durga Demo Home Care');
    await verifyCityPackages('Demo home', 'Durga Demo Home Care', 'Laxmi Home Cleaning');
  });

  await step('MK-FRESH-top-rated-city-error', async () => {
    const alternateCity = 'Sangareddy';
    const previousProviderName = 'MK-FRESH previous-city provider';
    const injectedError = 'MK-FRESH top-rated city failure';
    const routePattern = '**/rest/v1/rpc/list_top_rated_public';
    let previousCity = null;
    let previousCityResponseSeen = false;
    let alternateCityFailureSeen = false;
    const syntheticPreviousCityProvider = {
      id: '11111111-1111-4111-8111-111111111111',
      city: null,
      rating_avg: 4.8,
      rating_count: 7,
      jobs_completed: 12,
      years_experience: 5,
      is_online: true,
      on_leave_until: null,
      profiles: { full_name: previousProviderName, avatar_url: null },
      provider_services: [],
    };
    const routeHandler = async (route) => {
      const request = route.request();
      const payload = request.postDataJSON();
      const requestCity = typeof payload?.p_city === 'string' ? payload.p_city : null;
      if (requestCity?.toLowerCase() === alternateCity.toLowerCase()) {
        alternateCityFailureSeen = true;
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 'E2E_MK_FRESH',
            message: injectedError,
            details: 'Synthetic city-scoped failure',
            hint: '',
          }),
        });
        return;
      }
      if (!previousCityResponseSeen) {
        previousCityResponseSeen = true;
        previousCity = requestCity;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([{ ...syntheticPreviousCityProvider, city: requestCity }]),
        });
        return;
      }
      await route.continue();
    };
    const isTopRatedCityResponse = (response, city) =>
      response.request().method() === 'POST'
      && new URL(response.url()).pathname.endsWith('/rest/v1/rpc/list_top_rated_public')
      && response.request().postDataJSON()?.p_city === city;
    const isTopRatedOtherCityResponse = (response) => {
      if (
        response.request().method() !== 'POST'
        || !new URL(response.url()).pathname.endsWith('/rest/v1/rpc/list_top_rated_public')
      ) return false;
      const requestCity = response.request().postDataJSON()?.p_city;
      return typeof requestCity === 'string' && requestCity.toLowerCase() !== alternateCity.toLowerCase();
    };
    const home = CITY === 'Vijayawada' ? /^Flat 302, Sri Sai Residency/ : /^Flat 302, Sai Residency/;

    await page.route(routePattern, routeHandler);
    try {
      const previousCityResponsePromise = page.waitForResponse(isTopRatedOtherCityResponse);
      await go('/top-rated');
      const previousCityResponse = await previousCityResponsePromise;
      const previousRows = await previousCityResponse.json();
      if (
        !previousCityResponse.ok()
        || !Array.isArray(previousRows)
        || previousRows[0]?.profiles?.full_name !== previousProviderName
        || !previousCity
      ) {
        throw new Error(`Could not establish the previous-city result fixture: ${JSON.stringify({
          status: previousCityResponse.status(),
          previousCity,
          previousRows,
        })}`);
      }
      await page.getByText(previousProviderName, { exact: true }).waitFor({ state: 'visible' });

      await go('/location');
      const alternateAddress = page.getByText('Sangareddy (demo)', { exact: true }).first();
      const alternateAddressCount = await page.getByText('Sangareddy (demo)', { exact: true }).count();
      if (!alternateAddressCount) {
        throw new Error(`Private E2E seed has no Sangareddy address: ${JSON.stringify({
          alternateAddressCount,
          body: (await page.locator('body').innerText()).slice(0, 1200),
        })}`);
      }
      await alternateAddress.click();
      await page.waitForURL((url) => new URL(url).pathname === '/', { timeout: 10000 });

      const alternateCityResponsePromise = page.waitForResponse((response) =>
        isTopRatedCityResponse(response, alternateCity),
      );
      await go('/top-rated');
      const alternateCityResponse = await alternateCityResponsePromise;
      await page.getByRole('heading', { name: `Top rated in ${alternateCity}`, exact: true }).first().waitFor({ state: 'visible' });
      await page.getByText(injectedError, { exact: true }).first().waitFor({ state: 'visible' });
      const staleRows = await page.getByText(previousProviderName, { exact: true }).count();
      if (
        alternateCityResponse.status() !== 503
        || !alternateCityFailureSeen
        || previousCity.toLowerCase() === alternateCity.toLowerCase()
        || staleRows
      ) {
        throw new Error(`Top-rated city failure leaked or used the wrong city: ${JSON.stringify({
          previousCity,
          alternateCity,
          responseStatus: alternateCityResponse.status(),
          alternateCityFailureSeen,
          staleRows,
          body: (await page.locator('body').innerText()).slice(0, 1600),
        })}`);
      }
    } finally {
      await page.unroute(routePattern, routeHandler);
      await go('/location');
      await page.getByText(home).first().click();
      await page.waitForURL((url) => new URL(url).pathname === '/', { timeout: 10000 });
      await page.getByText(new RegExp(`^Benz Circle, ${escapeRe(CITY)}$`)).first().waitFor({ state: 'visible' });
    }
  });
}

// ---------- Creator proposal, end to end ----------
// A random event day, so a recent run's 30-minute payment hold on the test pro never blocks this one.
const proposalDay = 20 + Math.floor(Math.random() * 60);
// Customer browses a creator, sends a brief to that creator only, the creator replies with a fixed proposal
// (through the API as the +919000000101 test pro), and the customer compares, accepts and reaches checkout.
const PRO_ID = '11111111-1111-1111-1111-111111111111';
const iso = (days) => new Date(Date.now() + days * 86400000).toISOString();
let proToken = null;
let proReelServiceId = null;
let briefRequestId = null;
let proposalSent = false;
let proposalCompared = false;
let qaApprovalShopId = null;
let qaApprovalShopName = null;
let qaApprovalSkipReason = null;
async function asPro(path, body, method = 'POST') {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers: { apikey: ANON, Authorization: `Bearer ${proToken}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: body == null ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}
await step('proposal-flow-pro-offers-reel-maker', async () => {
  proToken = await signInAs(RAVI_E2E_PHONE);
  const [reel] = await asPro('/rest/v1/categories?select=id&slug=eq.reel-maker', null, 'GET');
  if (!reel?.id) throw new Error('authenticated category query did not find reel-maker');
  await asPro('/functions/v1/provider-service', {
    action: 'save_service', categoryId: reel.id, skillLevel: 'expert', visitFee: 0, labourRate: 100000, rateUnit: 'job',
    specialisations: [], brands: [], tools: [], attributes: { styles: ['cinematic', 'fast-cut'] },
    maxTravelKm: null, travelFeeMode: 'none', travelFeeFlat: 0, travelFeePerKm: 0,
  });
  const rows = await asPro(`/rest/v1/provider_services?select=id&provider_id=eq.${PRO_ID}&category_id=eq.${reel.id}`, null, 'GET');
  proReelServiceId = rows[0]?.id;
  if (!proReelServiceId) throw new Error('reel-maker service not saved');
});
await step('phase-7a-owner-submits-shop', async () => {
  const existingShop = await asPro('/rest/v1/rpc/get_my_shop', {});
  if (existingShop) {
    qaApprovalSkipReason = 'the existing test provider already owns a shop; refusing to overwrite unmarked data';
    console.log(`  SKIPPED: ${qaApprovalSkipReason}`);
    return;
  }
  qaApprovalShopName = `${QA_MARKER} approval shop`;
  qaApprovalShopId = await asPro('/rest/v1/rpc/save_shop', {
    p_name: qaApprovalShopName,
    p_description: `${QA_MARKER} synthetic owner submission and admin approval; no real sales.`,
    p_address_line: '88 QA Demo Market Road',
    p_city: 'Vijayawada Demo',
    p_area: 'Benz Circle',
    p_lat: 16.5000,
    p_lng: 80.6560,
    p_delivery_radius_km: 10,
    p_offers_delivery: false,
    p_offers_pickup: true,
    p_whatsapp_contact: false,
    p_gstin: null,
    p_category_slugs: ['sanitaryware'],
  });
  await asPro('/rest/v1/rpc/submit_shop', { p_shop_id: qaApprovalShopId });
  const submitted = await asPro('/rest/v1/rpc/get_my_shop', {});
  if (submitted?.id !== qaApprovalShopId || submitted.status !== 'submitted') {
    throw new Error(`owner submission did not persist submitted status (got ${submitted?.status ?? 'no shop'})`);
  }
});
await step('proposal-flow-customer-sends-brief', async () => {
  if (!proReelServiceId) {
    throw new Error(`reel-maker service was not created for the proposal flow: ${JSON.stringify({ proReelServiceId })}`);
  }
  // The test pro works in Vijayawada; requests are routed only within the request's city.
  await go('/location');
  await page.getByText(/^Flat 302, Sri Sai Residency/).first().click();
  await page.waitForURL((u) => new URL(u).pathname === '/');
  await go(`/provider/${PRO_ID}?category=reel-maker`);
  await page.getByText('Request proposal', { exact: true }).first().click();
  await page.waitForURL(/\/request\/new/);
  await page.getByText(/^Request a proposal from /).first().waitFor();
  await page.getByLabel('What do you need?').first().fill(`${QA_MARKER} 30-second launch reel for my cafe, vertical, 2 revisions`);
  await page.getByLabel('Number of deliverables').first().fill('2');
  await page.getByText('9:16', { exact: true }).first().click();
  const deliverByKey = iso(proposalDay).slice(0, 10);
  // Oorva renders the date as a FieldRow button ("Deliver by, Pick a date" or "Event date, Pick a date").
  const deliverByRow = page.getByRole('button', { name: /^(Deliver by|Event date), / }).first();
  if (await deliverByRow.count()) {
    await deliverByRow.click();
    const [y, m, d] = deliverByKey.split('-').map(Number);
    const deliverByDate = new Date(Date.UTC(y, m - 1, d, 12));
    const spokenDay = `${deliverByDate.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })} ${d} ${deliverByDate.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })}`;
    await page.getByRole('button', { name: 'Done', exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
    let picked = false;
    for (let hops = 0; hops < 5 && !picked; hops += 1) {
      const dayCell = page.getByRole('button', { name: spokenDay, exact: true }).first();
      if (await dayCell.waitFor({ state: 'visible', timeout: 2000 }).then(() => true, () => false)) {
        await dayCell.click();
        picked = true;
      } else {
        await page.getByRole('button', { name: 'Next month', exact: true }).first().click();
      }
    }
    if (!picked) throw new Error(`calendar day not found in the date sheet: ${spokenDay}`);
    await page.getByRole('button', { name: 'Done', exact: true }).first().click();
    const dateSet = await page.getByRole('button', { name: /^(Deliver by|Event date), (?!Pick a date)/ }).count();
    if (!dateSet) throw new Error(`date row still shows the placeholder after picking ${spokenDay}`);
  } else {
    await page.getByLabel(/^(Deliver by|Event date)$/).first().fill(deliverByKey);
  }
  await page.getByLabel('Venue / area').first().fill('Benz Circle cafe');
  await page.getByLabel('Maximum budget only (₹)').first().fill('15000');
  await page.getByText(/^Send to /).first().click();
  await page.waitForURL(/\/request\/[0-9a-f-]{36}$/);
  briefRequestId = new URL(page.url()).pathname.split('/').pop();
  await visible('Waiting for proposals');
});
await step('proposal-flow-pro-sends-proposal', async () => {
  if (!briefRequestId) {
    throw new Error(`customer brief was not created; not sending a proposal: ${JSON.stringify({ briefRequestId })}`);
  }
  const inbox = await asPro('/rest/v1/service_request_provider_view?select=id&id=eq.' + briefRequestId, null, 'GET');
  if (inbox.length !== 1) throw new Error('targeted creator did not receive the brief');
  await asPro('/rest/v1/rpc/send_proposal', {
    p_request_id: briefRequestId,
    p_items: [{ kind: 'package', title: '30-second launch reel', qty: 1, unit: 'job', unit_price: 1200000 }],
    p_schedule: [
      { label: 'Booking advance', amount: 300000, due_rule: 'at_booking' },
      { label: 'On delivery', amount: 900000, due_rule: 'on_delivery' },
    ],
    p_valid_until: iso(3),
    p_note: `${QA_MARKER} fixed proposal`,
    p_deliverables: [{ type: 'edited_reel', qty: 1, spec: '30s vertical 1080p with captions' }],
  });
  proposalSent = true;
});
await step('proposal-flow-customer-compares', async () => {
  if (!proposalSent || !briefRequestId) {
    throw new Error(`proposal comparison prerequisites are missing: ${JSON.stringify({ proposalSent, briefRequestId })}`);
  }
  await go(`/request/${briefRequestId}`);
  await page.getByText('₹12,000', { exact: true }).first().waitFor();
  await page.getByText('View / ask provider', { exact: true }).first().click();
  await page.waitForURL(/\/proposal\//);
  // The request comparison remains mounted behind the pushed proposal detail screen.
  await page.getByText('Payment milestones', { exact: true }).last().waitFor({ state: 'visible' });
  await visible('Booking advance');
  await page.getByText(/30s vertical 1080p|edited_reel/i).first().waitFor();
  proposalCompared = true;
});
await step('proposal-flow-accept-and-checkout', async () => {
  if (!proposalCompared) {
    throw new Error(`proposal was not compared; checkout cannot continue: ${JSON.stringify({ proposalCompared })}`);
  }
  await page.getByText(/^Accept & reserve · Total today ₹/).first().click();
  await visible('Secure checkout');
  await page.getByText(/^Pay ₹/).last().click();
  await page.waitForURL(/\/booking\/[0-9a-f-]{36}$/);
});
await optional('proposal-flow-cleanup', async () => {
  // Later steps browse the demo city, so switch back from the test pro's city.
  await go('/location');
  await page.getByText('Demo home', { exact: true }).first().click();
  await page.waitForURL((u) => new URL(u).pathname === '/');
  // Keep the shared test pro to its seeded trades so it does not appear as a live creator.
  if (proReelServiceId) await asPro(`/rest/v1/provider_services?id=eq.${proReelServiceId}`, { active: false }, 'PATCH');
});
await step('category-sort-sheet', async () => {
  await go('/category/ac-repair?name=AC%20Repair');
  await page.getByLabel(/^Sort:/).first().click();
  await visible('Sort by');
});
await step('category-sort-top-rated', async () => {
  await page.getByText('Top rated', { exact: true }).click();
  await page.getByLabel('Sort: Top rated').first().waitFor();
});
await step('category-filter-sheet', async () => {
  await page.getByText('Filters', { exact: true }).first().click();
  await visible('Minimum rating');
});
await step('category-filter-applied', async () => {
  await page.getByText('Expert', { exact: true }).last().click();
  await page.getByText(/^(Show \d+ pros?|Show results|No matches)$/).first().click();
  await page.getByText(/verified pros? near|pros nearby yet|No pros match/).first().waitFor();
});
await step('provider-detail', async () => {
  await go(`/provider/${RAVI}`);
  await visible('Ratings & reviews');
});
await optional('provider-detail-scrolled', () => snapScrolled('provider-detail-scrolled', 900));
await step('provider-detail-fixed-service-routes-to-packages', async () => {
  const fixedServiceRows = await asPro(
    `/rest/v1/provider_services?select=id,provider_id,categories(slug,archetype)&id=eq.${DEMO_IDS.fixedService}&active=eq.true`,
    null,
    'GET',
  );
  const fixedService = fixedServiceRows[0];
  if (!fixedService?.provider_id || !fixedService.categories?.slug) {
    throw new Error(`seeded fixed service is unavailable: ${JSON.stringify({ fixedServiceRows })}`);
  }
  const providerServices = await asPro(`/rest/v1/provider_services?select=id,categories(archetype)&provider_id=eq.${fixedService.provider_id}&active=eq.true`, null, 'GET');
  if (
    fixedService.categories.archetype !== 'fixed' ||
    providerServices.length !== 1 ||
    providerServices[0]?.categories?.archetype !== 'fixed'
  ) {
    throw new Error(`expected a fixed-only provider fixture; got ${JSON.stringify({ fixedService, providerServices })}`);
  }
  await go(`/provider/${fixedService.provider_id}?category=${encodeURIComponent(fixedService.categories.slug)}`);
  await visible('Ratings & reviews');
  if (await page.getByText(/^(Visit fee|Labour per )/).count()) {
    throw new Error('fixed service profile still shows visit-fee pricing');
  }
  const packageTitle = 'Demo 2 BHK deep clean';
  await page.getByRole('button', { name: `Select package: ${packageTitle}`, exact: true }).click();
  await page.getByRole('button', { name: 'Book package', exact: true }).click();
  await page.waitForURL((url) => url.pathname.startsWith('/book/'));
  const actualRoute = new URL(page.url());
  const actual = {
    providerServiceId: actualRoute.pathname.split('/').pop(),
    packageId: actualRoute.searchParams.get('packageId'),
  };
  const expected = {
    providerServiceId: fixedService.id,
    packageId: DEMO_IDS.fixedPackage,
  };
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`fixed package did not route to the exact service/package; actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`);
  }
  await page.locator(`text="${packageTitle}" >> visible=true`).first().waitFor();
});
await step('book-screen', async () => {
  const raviServices = await asPro(
    `/rest/v1/provider_services?select=id&provider_id=eq.${RAVI}&active=eq.true&limit=1`,
    null,
    'GET',
  );
  if (!raviServices[0]) throw new Error(`no active service for Ravi: ${JSON.stringify({ raviServices })}`);
  await go(`/book/${raviServices[0].id}`);
  await page.getByText(/& book$/).first().waitFor();
  await visible('Price details');
});
await step('book-screen-ready', async () => {
  await page.getByLabel('Describe the problem').first().fill('Split AC not cooling, only the fan runs');
  if (SCHEDULE_UX_UI) {
    await page.getByLabel(/^Date, /).first().click();
    await page.getByRole('button', { name: 'Tomorrow', exact: true }).first().click();
    await page.getByRole('button', { name: 'Done', exact: true }).first().click();
    await page.getByRole('button', { name: '10 AM – 12 PM', exact: true }).first().click();
    await page.getByText(/^[A-Z][a-z]{2}, \d{1,2} [A-Z][a-z]{2} · 10 AM – 12 PM$/).first().waitFor();
    return;
  }
  await page.getByText('Schedule', { exact: true }).first().click();
  await page.getByLabel(/^Tomorrow, /).first().click();
  await page.getByText('10 am–12 pm', { exact: true }).first().click();
  await page.getByText(/arrives .* between 10 am–12 pm/).first().waitFor();
});
await optional('book-screen-scrolled', () => snapScrolled('book-screen-scrolled', 800));

// ---------- QuickServe AI (live Gemini via the ai-assistant function; nothing is booked or paid) ----------
let assistantDraftReady = false;
await step('assistant-open-from-home', async () => {
  await go('/');
  await page.getByLabel(/^Ask (Oorva|QuickServe) AI$/).first().click();
  await page.waitForURL(/\/assistant$/);
  await visible(ASSISTANT_NAME);
  await page.getByLabel(`Message ${ASSISTANT_NAME}`).first().waitFor();
  // A recent conversation is resumed automatically; start fresh so old cards can't satisfy the checks below.
  await page.waitForTimeout(2500);
  if (await page.getByText('Continuing your last chat').count()) {
    await page.getByLabel('New chat').first().click();
    await page.getByText('Continuing your last chat').first().waitFor({ state: 'detached' });
  }
});
await step('assistant-draft-or-busy-fallback', async () => {
  if (process.env.E2E_AI_UNAVAILABLE === '1') {
    skipStep('assistant-draft-or-busy-fallback', 'No AI provider key in this backend (local E2E stack); hosted E2E covers the assistant.');
    return;
  }
  await page.getByLabel(`Message ${ASSISTANT_NAME}`).first().fill('AC not cooling, making noise, need tomorrow evening');
  let http429Seen = false;
  let resolveRateLimit;
  const rateLimitResponse = new Promise((resolve) => {
    resolveRateLimit = resolve;
  });
  const onAssistantResponse = (response) => {
    if (response.status() === 429 && response.url().includes('/functions/v1/ai-assistant')) {
      http429Seen = true;
      resolveRateLimit();
    }
  };
  page.on('response', onAssistantResponse);
  let outcome;
  try {
    await page.getByLabel('Send message').first().click();
    outcome = await Promise.race([
      page.getByText(/Understanding your request|Switching to a backup AI model|Working on it/).first().waitFor({ timeout: 30000 }).then(() => 'progress'),
      rateLimitResponse.then(() => 'http-429'),
    ]);
    if (outcome !== 'http-429') {
      outcome = await Promise.race([
        page.waitForFunction((busyText) => {
          const body = document.body?.innerText ?? '';
          return body.includes('Review & pay')
            || body.includes(busyText)
            || body.includes("You've used today's")
            || body.includes("You're sending messages very quickly");
        }, `${ASSISTANT_NAME.replace(' AI', '')} AI is busy right now`, { timeout: 150000 }).then(() => 'message'),
        rateLimitResponse.then(() => 'http-429'),
      ]);
    }
  } finally {
    page.off('response', onAssistantResponse);
  }
  const assistantText = await page.locator('body').innerText();
  const limitCopy = assistantText.match(/You've used today's[^\n]*|You're sending messages very quickly[^\n]*/)?.[0] ?? '';
  if (http429Seen || outcome === 'http-429' || limitCopy) {
    skipStep(
      'assistant-draft-or-busy-fallback',
      `AI assistant rate limit${http429Seen || outcome === 'http-429' ? ' (HTTP 429)' : ''}; draft/review path was not validated${limitCopy ? `: ${limitCopy}` : '.'}`,
    );
    return;
  }
  // Live progress from real server work, then either a draft or an explicit busy fallback.
  assistantDraftReady = await page.getByText('Review & pay', { exact: true }).last().isVisible().catch(() => false);
  if (!assistantDraftReady) {
    await page.getByText(new RegExp(`${ASSISTANT_NAME.replace(' AI', '')} AI is busy right now`)).last().waitFor({ state: 'visible' });
    await page.getByText('Try again', { exact: true }).last().waitFor({ state: 'visible' });
    const warning = 'AI assistant returned a generic unavailable response; the draft/review path was not validated and the cause may be transient or permanent.';
    softFailures.push(warning);
    console.warn(`::warning::${warning}`);
    return;
  }
  await page.getByText('Review & pay', { exact: true }).last().waitFor({ state: 'visible' });
  await page.getByText('Booking draft', { exact: true }).first().waitFor();
  await page.getByText(/^Done in \d+\.\ds · \d+ steps?$/).first().waitFor();
  await page.getByText('Issue', { exact: true }).first().waitFor();
  await page.getByText('You reported', { exact: true }).first().waitFor();
});
await optional('assistant-draft-scrolled', () => snapScrolled('assistant-draft-scrolled', 600));
await step('assistant-review-prefills-book', async () => {
  if (!assistantDraftReady) {
    skipStep('assistant-review-prefills-book', 'No assistant draft was produced to review.');
    return;
  }
  const availabilityResponsePromise = page.waitForResponse((response) =>
    response.request().method() === 'POST'
    && new URL(response.url()).pathname.endsWith('/rest/v1/rpc/get_provider_availability'),
  { timeout: 20000 });
  await page.getByText('Review & pay', { exact: true }).last().click();
  await page.waitForURL(/\/book\//);
  const availabilityResponse = await availabilityResponsePromise;
  if (!availabilityResponse.ok()) {
    throw new Error(`provider availability read failed after assistant prefill: HTTP ${availabilityResponse.status()}`);
  }
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.getByText(new RegExp(`^Pre-filled by ${ASSISTANT_NAME.replace(' AI', '')} AI`)).first().waitFor();
  const desc = await page.getByLabel('Describe the problem').first().inputValue();
  if (!/cool|AC/i.test(desc)) throw new Error(`description not pre-filled: "${desc}"`);
  // Job brief for the pro, not the customer's raw last message; time preferences live in the slot, not the text.
  if (!/^Issue: /m.test(desc) || !/Customer reported: "/.test(desc)) throw new Error(`description is not a job brief: "${desc}"`);
  if (/tomorrow evening/i.test(desc.split('\n').find((l) => l.startsWith('Issue:')) ?? '')) throw new Error(`issue line holds the time preference: "${desc}"`);
  const requestedSlot = new URL(page.url()).searchParams.get('slot') ?? '';
  const requestedSlotParts = /^(\d{4}-\d{2}-\d{2})@(8|10|12|14|16|18)$/.exec(requestedSlot);
  if (!requestedSlotParts) throw new Error(`assistant did not prefill a scheduled time window: ${JSON.stringify({ requestedSlot, url: page.url() })}`);
  const requestedDay = dayLabelFromDateKey(requestedSlotParts[1]);
  if (SCHEDULE_UX_UI) {
    const summaryLines = (await page.locator('body').innerText())
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => SCHEDULE_SUMMARY_LINE.test(line));
    if (summaryLines.length === 1 && summaryLines[0].startsWith(`${requestedDay} · `)) return;
    if (summaryLines.length) {
      throw new Error(`Book screen selected a different slot instead of preserving or safely clearing the assistant slot: ${JSON.stringify({ requestedSlot, summaryLines })}`);
    }
    await page.getByText('Pick a time slot to continue', { exact: true }).first().waitFor({ state: 'visible' });
    const option = page.getByRole('button', { name: SCHEDULE_SLOT_CHIP }).first();
    if (!(await option.count()) || !(await option.isEnabled())) {
      throw new Error(`stale assistant slot fallback did not offer a selectable time: ${JSON.stringify({ requestedSlot })}`);
    }
    await option.click();
    await page.getByText(SCHEDULE_SUMMARY_LINE).first().waitFor({ state: 'visible' });
    if (await page.getByText('Pick a time slot to continue', { exact: true }).first().isVisible().catch(() => false)) {
      throw new Error('valid time selection left the booking blocked');
    }
    return;
  }
  const requestedWindow = QUOTE_WINDOW_LABELS.get(Number(requestedSlotParts[2]));
  if (!requestedWindow) throw new Error(`assistant prefilled an unsupported time window: ${JSON.stringify({ requestedSlot })}`);
  const bodyAfterAvailability = await page.locator('body').innerText();
  const arrivalLines = bodyAfterAvailability
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes(' arrives ') && line.includes(', between '));
  const requestedArrival = `arrives ${requestedDay}, between ${requestedWindow}.`;
  if (arrivalLines.length === 1 && arrivalLines[0].includes(requestedArrival)) {
    // Keep the requested slot only when the Book screen still considers it bookable.
    return;
  }
  if (arrivalLines.length) {
    throw new Error(`Book screen selected a different slot instead of preserving or safely clearing the assistant slot: ${JSON.stringify({
      requestedSlot,
      arrivalLines,
    })}`);
  }

  await page.getByText('Pick a time slot to continue', { exact: true }).first().waitFor({ state: 'visible' });
  let reselectedWindow = null;
  for (const label of QUOTE_WINDOW_LABELS.values()) {
    const option = page.getByRole('button', { name: label, exact: true }).first();
    if (await option.count() && await option.isEnabled()) {
      await option.click();
      reselectedWindow = label;
      break;
    }
  }
  if (!reselectedWindow) {
    throw new Error(`stale assistant slot fallback did not offer a selectable time: ${JSON.stringify({
      requestedSlot,
      body: bodyAfterAvailability.slice(-1800),
    })}`);
  }
  const selectedArrival = page.getByText(/arrives .* between .+\./).first();
  await selectedArrival.waitFor({ state: 'visible' });
  const selectedArrivalText = await selectedArrival.innerText();
  if (!selectedArrivalText.includes(`between ${reselectedWindow}.`)) {
    throw new Error(`valid time selection did not replace the stale assistant slot: ${JSON.stringify({
      requestedSlot,
      reselectedWindow,
      selectedArrivalText,
    })}`);
  }
  if (await page.getByText('Pick a time slot to continue', { exact: true }).first().isVisible().catch(() => false)) {
    throw new Error(`valid time selection left the booking blocked: ${JSON.stringify({ selectedArrivalText })}`);
  }
  const descriptionAfterSlotReselect = await page.getByLabel('Describe the problem').first().inputValue();
  if (descriptionAfterSlotReselect !== desc) {
    throw new Error(`reselecting a stale assistant slot changed the job brief: ${JSON.stringify({
      before: desc,
      after: descriptionAfterSlotReselect,
    })}`);
  }
});
await step('bookings-active', async () => {
  await go('/bookings');
  await visible('My activity');
  const response = appFeatureResponses.at(-1);
  if (!response) {
    throw new Error(`get_app_features response was not observed before the book_again check: ${JSON.stringify({
      url: page.url(),
      responseCount: appFeatureResponses.length,
      body: await page.locator('body').innerText(),
    })}`);
  }
  if (!response.ok()) {
    throw new Error(`get_app_features failed while checking book_again (${response.status()}): ${await response.text()}`);
  }
  const appFeatures = await response.json();
  bookAgainAppFlag = appFeatures?.book_again;
  if (bookAgainAppFlag !== E2E_FLAGS_ON) {
    throw new Error(`book_again app flag did not match this pass: ${JSON.stringify({
      expected: E2E_FLAGS_ON,
      actual: bookAgainAppFlag,
      appFeatures,
      url: page.url(),
    })}`);
  }
});
await step('bookings-past', async () => {
  await page.getByText('Past', { exact: true }).first().click();
  const completedSeedBooking = page.getByRole('button', {
    name: /Electrician with Srinivas Rao Electricals, Completed/,
  }).first();
  await completedSeedBooking.waitFor({ state: 'visible' });
  await completedSeedBooking.getByText('Frequent MCB tripping in the kitchen', { exact: true }).waitFor({ state: 'visible' });
  const bookAgainButton = completedSeedBooking.getByText('Book again', { exact: true }).first();
  if (bookAgainAppFlag === true) {
    await bookAgainButton.waitFor({ state: 'visible' });
  } else if (await bookAgainButton.isVisible().catch(() => false)) {
    throw new Error(`book_again visibility did not match this pass: ${JSON.stringify({
      expectedVisible: E2E_FLAGS_ON,
      actualVisible: true,
      bookAgainAppFlag,
      completedFixtureVisible: await completedSeedBooking.isVisible().catch(() => false),
      url: page.url(),
      body: await page.locator('body').innerText(),
    })}`);
  }
  await page.waitForTimeout(500);
});
await step('my-activity-requests-segment', async () => {
  await page.getByTestId('activity-segment-requests').click();
  await page.getByTestId('my-activity-panel-requests').waitFor();
});
await step('my-activity-shop-segment', async () => {
  await page.getByTestId('activity-segment-shop').click();
  await page.getByTestId('my-activity-panel-shop').waitFor();
  await visible('Product enquiries');
  await visible('Product RFQs');
});
if (PRIVATE_LOCAL_E2E && E2E_FLAGS_ON) {
  await step('MK-OFF-same-entity-history-cancel-private-backend', async () => {
    const featureKeys = ['products', 'product_enquiries', 'product_rfq', 'oorva_brand', 'oorva_shops_ux'];
    const featureOn = { products: true, product_enquiries: true, product_rfq: true };
    const featureOff = { products: false, product_enquiries: true, product_rfq: true };
    const sqlLiteral = (value) => `'${String(value).replaceAll("'", "''")}'`;
    const sqlUuid = (value) => `${sqlLiteral(value)}::uuid`;
    const privateQuery = async (query) => {
      if (
        !PRIVATE_LOCAL_E2E
        || process.env.DEMO_PROJECT !== '1'
        || process.env.PROJECT_REF !== 'local'
        || process.env.SUPABASE_MGMT_URL !== 'http://127.0.0.1:54399'
      ) {
        throw new Error('O18 fixture/flag management is restricted to the disposable local E2E backend');
      }
      const token = process.env.SUPABASE_ACCESS_TOKEN;
      if (!token) throw new Error('Local Management API token is missing');
      const response = await fetch('http://127.0.0.1:54399/v1/projects/local/database/query', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'quickserve-oorva-private-e2e',
        },
        body: JSON.stringify({ query }),
      });
      const responseText = await response.text();
      if (!response.ok) {
        throw new Error(`Local database query failed (${response.status}): ${responseText.slice(0, 500)}`);
      }
      let result = [];
      if (responseText.trim()) {
        try {
          result = JSON.parse(responseText);
        } catch {
          throw new Error('Local Management API returned invalid JSON');
        }
      }
      if (result?.error || (Array.isArray(result) && result.some((row) => row?.error))) {
        throw new Error(`Local database query returned an error: ${JSON.stringify(result?.error ?? result)}`);
      }
      return result;
    };
    const readFlags = async () => {
      const rows = await privateQuery(
        "select key, enabled from public.feature_flags where key in ('products', 'product_enquiries', 'product_rfq', 'oorva_brand', 'oorva_shops_ux')",
      );
      if (!Array.isArray(rows)) throw new Error(`Feature flag query returned an unexpected shape: ${JSON.stringify(rows)}`);
      return Object.fromEntries(rows.map((row) => [row.key, row.enabled]));
    };
    const applyFlags = async (values) => {
      const payload = JSON.stringify(values);
      if (payload.includes('$flags$')) throw new Error('Unsafe feature flag snapshot payload');
      await privateQuery(
        'update public.feature_flags f set enabled = v.value::boolean, updated_at = now() '
        + `from json_each_text($flags$${payload}$flags$::json) v where f.key = v.key`,
      );
      const actual = await readFlags();
      const mismatches = Object.fromEntries(
        Object.entries(values).filter(([key, value]) => actual[key] !== value).map(([key, value]) => [key, { expected: value, actual: actual[key] }]),
      );
      if (Object.keys(mismatches).length) {
        throw new Error(`Feature flag update/readback mismatch: ${JSON.stringify({ mismatches, actual })}`);
      }
    };
    const refreshFeatureState = async (expected) => {
      const responsePromise = page.waitForResponse((response) =>
        response.request().method() === 'POST'
        && new URL(response.url()).pathname.endsWith('/rest/v1/rpc/get_app_features'),
      );
      await page.reload();
      const response = await responsePromise;
      if (!response.ok()) throw new Error(`get_app_features failed after local toggle (${response.status()}): ${await response.text()}`);
      const actual = await response.json();
      const mismatches = Object.fromEntries(
        Object.entries(expected).filter(([key, value]) => actual?.[key] !== value).map(([key, value]) => [key, { expected: value, actual: actual?.[key] }]),
      );
      if (Object.keys(mismatches).length) {
        throw new Error(`App feature state did not refresh: ${JSON.stringify({ expected, actual, mismatches })}`);
      }
    };
    const rpc = async (token, name, args = {}) => {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      const body = await response.text();
      let data = null;
      try {
        data = body ? JSON.parse(body) : null;
      } catch {
        data = null;
      }
      return { ok: response.ok, status: response.status, body, data };
    };
    const requireRpcSuccess = (name, result) => {
      if (!result.ok) {
        throw new Error(`${name} RPC expected success; actual=${JSON.stringify({ status: result.status, body: result.body })}`);
      }
      return result.data;
    };
    const requireFeatureDenial = (name, result) => {
      const actual = { ok: result.ok, status: result.status, body: result.body };
      if (result.ok || !/feature|product|disabled|turned off|not enabled/i.test(result.body)) {
        throw new Error(`${name} was not rejected by the capability-off guard; actual=${JSON.stringify(actual)} expected=non-2xx capability-off error`);
      }
    };
    const requireNotFoundDenial = (name, result, expectedText) => {
      const actual = { ok: result.ok, status: result.status, body: result.body };
      if (result.ok || !result.body.toLowerCase().includes(expectedText)) {
        throw new Error(`${name} did not hide the same entity from an outsider; actual=${JSON.stringify(actual)} expectedError=${JSON.stringify(expectedText)}`);
      }
    };
    const currentAccessToken = async () => page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        try {
          const value = JSON.parse(localStorage.getItem(key) ?? 'null');
          const sessions = [value, value?.currentSession, value?.session, value?.data?.session];
          const session = sessions.find((candidate) => typeof candidate?.access_token === 'string');
          if (session) return session.access_token;
        } catch {
          continue;
        }
      }
      return null;
    });
    const userIdFromAccessToken = (token, role) => {
      const payload = token.split('.')[1];
      if (!payload) throw new Error(`Authenticated ${role} token has no JWT payload`);
      let claims;
      try {
        claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      } catch {
        throw new Error(`Authenticated ${role} token payload is invalid JSON`);
      }
      const id = claims?.sub;
      if (typeof id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
        throw new Error(`Authenticated ${role} token has an invalid subject: ${JSON.stringify({ role, subject: id ?? null })}`);
      }
      return id;
    };
    const readRfqQuoteState = async (rfqId, quoteId) => {
      const rows = await privateQuery(
        `select r.status as rfq_status, q.status as quote_status `
        + `from public.rfqs r join public.supplier_quotes q on q.rfq_id = r.id `
        + `where r.id = ${sqlUuid(rfqId)} and q.id = ${sqlUuid(quoteId)}`,
      );
      if (!Array.isArray(rows) || rows.length !== 1) {
        throw new Error(`Expected one RFQ/quote state row; actual=${JSON.stringify(rows)} expected={rfqId:${JSON.stringify(rfqId)},quoteId:${JSON.stringify(quoteId)}}`);
      }
      return rows[0];
    };

    let snapshot = null;
    let testError = null;
    const cleanupErrors = [];
    let shopId = null;
    let productId = null;
    let enquiryId = null;
    let quoteId = null;
    const rfqIds = [];
    try {
      const initialFlags = await readFlags();
      const missingFlags = featureKeys.filter((key) => typeof initialFlags[key] !== 'boolean');
      if (missingFlags.length) throw new Error(`Required local feature flags are missing: ${JSON.stringify({ missingFlags, actual: initialFlags })}`);
      snapshot = Object.fromEntries(featureKeys.map((key) => [key, initialFlags[key]]));
      const initialProductFlags = Object.fromEntries(featureKeys.slice(0, 3).map((key) => [key, initialFlags[key]]));
      if (JSON.stringify(initialProductFlags) !== JSON.stringify(featureOn)) {
        throw new Error(`Pass B did not start with the expected product capabilities ON: ${JSON.stringify({ actual: initialProductFlags, expected: featureOn })}`);
      }
      const shopUxOn = { oorva_brand: true, oorva_shops_ux: true };
      await applyFlags(shopUxOn);
      await refreshFeatureState(shopUxOn);

      const customerPhone = phoneE164(PHONE);
      const ownerPhone = getAdminPhone();
      const outsiderPhone = phoneE164(NEW_PRO_PHONE);
      const roleCollisions = phoneRoleCollisions([
        ['customer', customerPhone],
        ['shop owner/admin', ownerPhone],
        ['outsider', outsiderPhone],
      ]);
      if (roleCollisions.length) throw new Error(`O18 test identities must be distinct: ${JSON.stringify({ roleCollisions })}`);

      const customerToken = await currentAccessToken();
      if (!customerToken) throw new Error('Signed-in customer session token is missing');
      const ownerToken = await signInAs(ownerPhone);
      await grantE2eAdminMembership(ownerPhone);
      const outsiderToken = await signInAs(outsiderPhone);

      const userIds = new Map([
        ['customer', userIdFromAccessToken(customerToken, 'customer')],
        ['shop owner/admin', userIdFromAccessToken(ownerToken, 'shop owner/admin')],
        ['outsider', userIdFromAccessToken(outsiderToken, 'outsider')],
      ]);
      const userRows = await privateQuery(
        `select id from auth.users where id in (${[...userIds.values()].map(sqlUuid).join(', ')})`,
      );
      if (!Array.isArray(userRows)) throw new Error(`Test identity lookup returned an unexpected shape: ${JSON.stringify(userRows)}`);
      const existingUserIds = new Set(userRows.map((row) => row.id));
      const missingRoles = [...userIds].filter(([, id]) => !existingUserIds.has(id)).map(([role]) => role);
      if (missingRoles.length) {
        throw new Error(`Authenticated private E2E identities are absent from auth.users: ${JSON.stringify({
          missingRoles,
          expectedIds: Object.fromEntries(userIds),
          actualIds: userRows.map((row) => row.id),
        })}`);
      }

      const existingShop = requireRpcSuccess('get_my_shop', await rpc(ownerToken, 'get_my_shop'));
      const hasExistingShop = Array.isArray(existingShop) ? existingShop.some(Boolean) : existingShop != null;
      if (hasExistingShop) {
        throw new Error(`Shop owner identity is not isolated; refusing to reuse an existing shop: ${JSON.stringify({ existingShop })}`);
      }
      const categoryRows = await privateQuery(
        "select id from public.product_categories where slug = 'tiles' and active = true limit 1",
      );
      if (!Array.isArray(categoryRows) || !categoryRows[0]?.id) {
        throw new Error(`Active Tiles product category is missing: ${JSON.stringify(categoryRows)}`);
      }

      shopId = randomUUID();
      productId = randomUUID();
      const shopName = `${QA_MARKER} O18 private history shop`;
      const productName = `${QA_MARKER} O18 history product`;
      await privateQuery(
        'insert into public.shops '
        + '(id, owner_id, name, description, address_line, city, area, lat, lng, delivery_radius_km, offers_delivery, offers_pickup, status) '
        + `values (${sqlUuid(shopId)}, ${sqlUuid(userIds.get('shop owner/admin'))}, ${sqlLiteral(shopName)}, `
        + `${sqlLiteral(`${QA_MARKER} isolated local-only fixture`)}, ${sqlLiteral('88 QA Demo Market Road')}, `
        + `${sqlLiteral('Vijayawada')}, ${sqlLiteral('Benz Circle')}, 16.5, 80.6, 20, true, true, 'verified')`,
      );
      await privateQuery(
        `insert into public.shop_categories (shop_id, category_id) values (${sqlUuid(shopId)}, ${sqlUuid(categoryRows[0].id)})`,
      );
      await privateQuery(
        'insert into public.products (id, shop_id, category_id, name, brand, model, description, specs, unit) '
        + `values (${sqlUuid(productId)}, ${sqlUuid(shopId)}, ${sqlUuid(categoryRows[0].id)}, `
        + `${sqlLiteral(productName)}, 'O18', 'History', `
        + `${sqlLiteral(`${QA_MARKER} private E2E product`)}, '{"size":"10x10"}'::jsonb, 'box')`,
      );
      const ownerShop = requireRpcSuccess('get_my_shop fixture read', await rpc(ownerToken, 'get_my_shop'));
      const ownerShopRecord = Array.isArray(ownerShop) ? ownerShop[0] : ownerShop;
      if (ownerShopRecord?.id !== shopId) {
        throw new Error(`Shop owner could not read the generated fixture: ${JSON.stringify({ expectedShopId: shopId, actual: ownerShopRecord })}`);
      }

      const enquiryText = `${QA_MARKER} existing enquiry history ${randomUUID()}`;
      const ownerReplyText = `${QA_MARKER} existing owner reply ${randomUUID()}`;
      const enquiryData = requireRpcSuccess(
        'start_product_enquiry',
        await rpc(customerToken, 'start_product_enquiry', { p_shop_id: shopId, p_product_id: productId, p_body: enquiryText }),
      );
      enquiryId = Array.isArray(enquiryData) ? enquiryData[0]?.id : enquiryData?.id ?? enquiryData;
      if (typeof enquiryId !== 'string' || !enquiryId) {
        throw new Error(`start_product_enquiry returned no enquiry ID: ${JSON.stringify(enquiryData)}`);
      }
      requireRpcSuccess(
        'send_enquiry_message',
        await rpc(ownerToken, 'send_enquiry_message', { p_enquiry_id: enquiryId, p_body: ownerReplyText }),
      );

      const longDescriptionPrefix = `${QA_MARKER} O18 MK23 long product details`;
      const longProductDescription = `${longDescriptionPrefix} ${'Long description remains below Ask shop. '.repeat(30)}`;
      const productSpecs = { size: '10x10', finish: 'matte', material: 'ceramic', thickness: '8mm' };
      await privateQuery(
        "update public.products set description = "
        + `${sqlLiteral(longProductDescription)}, specs = ${sqlLiteral(JSON.stringify(productSpecs))}::jsonb, `
        + `unit = 'box', indicative_price_paise = 12500, in_stock = false where id = ${sqlUuid(productId)}`,
      );
      for (let index = 2; index <= 6; index++) {
        const additionalProductId = randomUUID();
        const additionalProductName = `${QA_MARKER} O18 history product ${index}`;
        await privateQuery(
          'insert into public.products (id, shop_id, category_id, name, brand, model, description, specs, unit) '
          + `values (${sqlUuid(additionalProductId)}, ${sqlUuid(shopId)}, ${sqlUuid(categoryRows[0].id)}, `
          + `${sqlLiteral(additionalProductName)}, 'O18', 'History', `
          + `${sqlLiteral(`${QA_MARKER} private E2E history item`)}, '{"size":"10x10"}'::jsonb, 'box')`,
        );
        const additionalEnquiryData = requireRpcSuccess(
          `start_product_enquiry history item ${index}`,
          await rpc(customerToken, 'start_product_enquiry', {
            p_shop_id: shopId,
            p_product_id: additionalProductId,
            p_body: `${QA_MARKER} additional enquiry ${index} ${randomUUID()}`,
          }),
        );
        const additionalEnquiryId = Array.isArray(additionalEnquiryData)
          ? additionalEnquiryData[0]?.id
          : additionalEnquiryData?.id ?? additionalEnquiryData;
        if (typeof additionalEnquiryId !== 'string' || !additionalEnquiryId) {
          throw new Error(`Additional start_product_enquiry returned no ID: ${JSON.stringify(additionalEnquiryData)}`);
        }
      }

      const neededBy = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const createRfq = async (title) => {
        const data = requireRpcSuccess('create_rfq', await rpc(customerToken, 'create_rfq', {
          p_category_id: categoryRows[0].id,
          p_title: title,
          p_items: [{ description: 'Existing material', specs: { size: '10x10' }, quantity: 2, unit: 'box' }],
          p_city: 'Vijayawada',
          p_area: 'Benz Circle',
          p_lat: 16.5,
          p_lng: 80.6,
          p_needs_delivery: true,
          p_needed_by: neededBy,
          p_notes: `${QA_MARKER} existing RFQ history`,
        }));
        const id = typeof data === 'string' ? data : data?.id;
        if (typeof id !== 'string' || !id) throw new Error(`create_rfq returned no RFQ ID: ${JSON.stringify(data)}`);
        rfqIds.push(id);
        return id;
      };
      const rfqTitle = `${QA_MARKER} O18 same-entity history RFQ ${randomUUID()}`;
      const rfqId = await createRfq(rfqTitle);
      const quoteProbeId = await createRfq(`${QA_MARKER} O18 quote capability probe ${randomUUID()}`);
      const getRfqItemId = async (id) => {
        const rows = await privateQuery(`select id from public.rfq_items where rfq_id = ${sqlUuid(id)} limit 1`);
        if (!Array.isArray(rows) || !rows[0]?.id) throw new Error(`RFQ item is missing: ${JSON.stringify({ rfqId: id, rows })}`);
        return rows[0].id;
      };
      const rfqItemId = await getRfqItemId(rfqId);
      const quoteProbeItemId = await getRfqItemId(quoteProbeId);
      const quoteData = requireRpcSuccess(
        'send_supplier_quote_for_business',
        await rpc(ownerToken, 'send_supplier_quote_for_business', {
          p_rfq_id: rfqId,
          p_shop_id: shopId,
          p_items: [{ rfq_item_id: rfqItemId, brand: 'O18', model: 'History', specs: { size: '10x10' }, unit_price_paise: 1000, gst_rate_bp: 0, available: true }],
          p_delivery_charge_paise: 0,
          p_delivery_days: null,
          p_valid_until: null,
          p_notes: `${QA_MARKER} existing quote history`,
        }),
      );
      quoteId = typeof quoteData === 'string' ? quoteData : quoteData?.id;
      if (typeof quoteId !== 'string' || !quoteId) throw new Error(`Quote RPC returned no quote ID: ${JSON.stringify(quoteData)}`);
      const initialState = await readRfqQuoteState(rfqId, quoteId);
      if (initialState.rfq_status !== 'open' || initialState.quote_status !== 'sent') {
        throw new Error(`Initial same-entity state is not open/sent: ${JSON.stringify({ actual: initialState, expected: { rfq_status: 'open', quote_status: 'sent' } })}`);
      }

      await step('MK-SHOPS-detail-before-after', async () => {
        await go(`/shop/${shopId}`);
        await visible('Catalogue');
        const askThisShop = page.getByRole('button', { name: 'Ask this shop', exact: true });
        await askThisShop.waitFor({ state: 'visible' });
        const cataloguePrecedesAsk = await page.evaluate(() => {
          const catalogue = Array.from(document.querySelectorAll('body *'))
            .find((element) => element.children.length === 0 && (element.textContent ?? '').trim() === 'Catalogue');
          const ask = document.querySelector('[aria-label="Ask this shop"]');
          return Boolean(catalogue && ask && (catalogue.compareDocumentPosition(ask) & 4));
        });
        if (!cataloguePrecedesAsk) throw new Error('Shop Catalogue did not precede Ask this shop.');
        if (await page.getByLabel('Message', { exact: true }).count()) {
          throw new Error('Shop enquiry composer was expanded before Ask this shop.');
        }
        await askThisShop.click();
        await page.getByLabel('Message', { exact: true }).waitFor({ state: 'visible' });

        await go(`/product/${productId}`);
        await page.getByRole('button', { name: 'Ask shop', exact: true }).waitFor({ state: 'visible' });
        await visible('₹125 / box');
        await visible('Currently unavailable');
        const productActionPrecedesDetails = await page.evaluate((marker) => {
          const ask = document.querySelector('[data-testid="shops-product-ask"]');
          const description = Array.from(document.querySelectorAll('body *'))
            .find((element) => element.children.length === 0 && (element.textContent ?? '').includes(marker));
          const specsToggle = document.querySelector('[data-testid="shops-product-specs-toggle"]');
          return Boolean(
            ask && description && specsToggle
            && (ask.compareDocumentPosition(description) & 4)
            && (ask.compareDocumentPosition(specsToggle) & 4),
          );
        }, longDescriptionPrefix);
        if (!productActionPrecedesDetails) throw new Error('Ask shop was not before the long product details.');

        await page.getByRole('button', { name: 'Show all specifications', exact: true }).click();
        await visible('material: ceramic');
        await visible('thickness: 8mm');
        await page.getByRole('button', { name: 'Ask shop', exact: true }).click();
        await page.getByLabel('Message', { exact: true }).waitFor({ state: 'visible' });
        await go('/bookings');
      });

      await applyFlags(featureOff);
      await refreshFeatureState(featureOff);

      await step('MK-SHOPS-sixth-enquiry-view-all', async () => {
        const historyReadOnly = { products: true, product_enquiries: false, product_rfq: true };
        try {
          await applyFlags(historyReadOnly);
          await refreshFeatureState(historyReadOnly);

          await go('/shop');
          const viewAll = page.getByTestId('shops-enquiries-view-all');
          await viewAll.waitFor({ state: 'visible' });
          if (await page.getByText(productName, { exact: true }).count()) {
            throw new Error('The sixth enquiry appeared in the five-item Shop preview.');
          }

          await viewAll.click();
          await page.waitForURL((url) =>
            new URL(url).pathname === '/bookings'
            && new URL(url).searchParams.get('segment') === 'shop',
          );
          const panel = page.getByTestId('my-activity-panel-shop');
          await panel.waitFor({ state: 'visible' });
          await panel.getByText(productName, { exact: true }).waitFor({ state: 'visible' });
          await panel.getByText('Existing history is read-only while new enquiries are turned off.', { exact: true })
            .waitFor({ state: 'visible' });
          if (await page.getByLabel('Message', { exact: true }).count()) {
            throw new Error('Shop activity exposed a composer while product enquiries were OFF.');
          }
        } finally {
          await applyFlags(featureOff);
          await refreshFeatureState(featureOff);
        }
      });

      const ownerEnquiryRows = requireRpcSuccess(
        'get_product_enquiry owner same-ID read',
        await rpc(ownerToken, 'get_product_enquiry', { p_enquiry_id: enquiryId }),
      );
      const ownerEnquiry = Array.isArray(ownerEnquiryRows)
        ? ownerEnquiryRows.find((row) => row?.id === enquiryId)
        : ownerEnquiryRows?.id === enquiryId ? ownerEnquiryRows : null;
      if (!ownerEnquiry || ownerEnquiry.business_role !== 'owner') {
        throw new Error(`Shop owner did not read the same enquiry ID with owner context: ${JSON.stringify({
          expected: { enquiryId, business_role: 'owner' },
          actual: ownerEnquiryRows,
        })}`);
      }
      const customerRfq = requireRpcSuccess(
        'get_rfq customer history read',
        await rpc(customerToken, 'get_rfq', { p_rfq_id: rfqId }),
      );
      if (!JSON.stringify(customerRfq).includes(rfqId)) {
        throw new Error(`RFQ owner did not read the same RFQ ID: ${JSON.stringify({ expectedRfqId: rfqId, actual: customerRfq })}`);
      }

      await go('/bookings');
      await page.getByTestId('activity-segment-shop').click();
      const enquiryPanel = page.getByTestId('my-activity-panel-shop');
      await enquiryPanel.waitFor();
      const enquiryCard = enquiryPanel.getByText(productName, { exact: true });
      await enquiryCard.waitFor({ state: 'visible' });
      await enquiryCard.click();
      await page.waitForURL((url) => new URL(url).pathname === `/enquiry/${enquiryId}`);

      await visible(enquiryText);
      await visible(ownerReplyText);
      await visible('Existing enquiry history is read-only while product enquiries are turned off.');
      if (await page.getByLabel('Message', { exact: true }).count()) {
        throw new Error(`Read-only enquiry still exposes a message composer: ${JSON.stringify({ enquiryId, messageInputs: await page.getByLabel('Message', { exact: true }).count() })}`);
      }
      if (await page.getByLabel('Send message', { exact: true }).count()) {
        throw new Error(`Read-only enquiry still exposes Send message: ${JSON.stringify({ enquiryId, sendButtons: await page.getByLabel('Send message', { exact: true }).count() })}`);
      }

      await go('/bookings');
      const activityNavigationActual = async (expectedText = null) => page.evaluate((expected) => {
        const describeElement = (element) => {
          const style = window.getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return {
            role: element.getAttribute('role'),
            label: element.getAttribute('aria-label'),
            testId: element.getAttribute('data-testid'),
            text: (element.innerText ?? '').replace(/\s+/g, ' ').slice(0, 500),
            visible: style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
            backgroundColor: style.backgroundColor,
            color: style.color,
          };
        };
        const tablists = Array.from(document.querySelectorAll('[role="tablist"]')).map(describeElement);
        const tabs = Array.from(document.querySelectorAll('[role="tab"]')).map(describeElement);
        const panels = Array.from(document.querySelectorAll('[data-testid^="my-activity-panel-"]')).map(describeElement);
        const matchingTextNodes = expected == null
          ? []
          : Array.from(document.querySelectorAll('body *'))
            .filter((element) => element.children.length === 0 && (element.textContent ?? '').trim() === expected)
            .slice(0, 20)
            .map(describeElement);
        return {
          url: window.location.href,
          counts: {
            tablists: tablists.length,
            visibleTablists: tablists.filter((element) => element.visible).length,
            tabs: tabs.length,
            visibleTabs: tabs.filter((element) => element.visible).length,
            panels: panels.length,
            visiblePanels: panels.filter((element) => element.visible).length,
            matchingTextNodes: matchingTextNodes.length,
            visibleMatchingTextNodes: matchingTextNodes.filter((element) => element.visible).length,
          },
          tablists,
          tabs,
          panels,
          matchingTextNodes,
          body: (document.body?.innerText ?? '').slice(0, 2400),
        };
      }, expectedText);
      const activityTabList = page.getByRole('tablist', { name: 'Activity segments' });
      const shopTab = activityTabList.getByRole('tab', { name: /^Shop/ });
      const productRfqsHeading = page.getByText('Product RFQs', { exact: true }).filter({ visible: true }).first();
      let clickTarget = null;
      let postClick = null;
      let rfqCard;
      try {
        await activityTabList.waitFor({ state: 'visible' });
        await shopTab.waitFor({ state: 'visible' });
        clickTarget = {
          tablistLocator: {
            matches: await activityTabList.count(),
            visible: await activityTabList.isVisible(),
          },
          shopTabLocator: {
            matches: await shopTab.count(),
            visible: await shopTab.isVisible(),
          },
          element: await shopTab.evaluate((element) => {
            const style = window.getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return {
              role: element.getAttribute('role'),
              name: element.getAttribute('aria-label'),
              testId: element.getAttribute('data-testid'),
              text: (element.innerText ?? '').replace(/\s+/g, ' ').trim(),
              visible: style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
              bounds: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
            };
          }),
        };
        await shopTab.click();
        await productRfqsHeading.waitFor({ state: 'visible' });
        rfqCard = page.getByText(rfqTitle, { exact: true }).filter({ visible: true }).first();
        await rfqCard.waitFor({ state: 'visible' });
        postClick = await activityNavigationActual();
        console.log(`O18 Shop tab DOM diagnostics: ${JSON.stringify({ clickTarget, postClick })}`);
      } catch (error) {
        throw new Error(`Accessible Shop tab did not show the RFQ history: ${JSON.stringify({
          clickTarget,
          postClick,
          actual: await activityNavigationActual(),
          waitError: String(error?.message ?? error),
        })}`);
      }
      await rfqCard.click();
      await page.waitForURL((url) => new URL(url).pathname === `/rfq/${rfqId}`);
      const rfqDetailTitle = page.getByText(rfqTitle, { exact: true }).filter({ visible: true }).first();
      try {
        await rfqDetailTitle.waitFor({ state: 'visible' });
      } catch (error) {
        throw new Error(`Same-ID RFQ detail title was not visible: ${JSON.stringify({
          rfqId,
          clickTarget,
          postClick,
          actual: await activityNavigationActual(rfqTitle),
          waitError: String(error?.message ?? error),
        })}`);
      }
      const showOfferLines = page.getByRole('button', { name: 'Show offer lines', exact: true });
      const showOfferLinesCount = await showOfferLines.count();
      if (showOfferLinesCount < 1) {
        throw new Error(`RFQ offer details could not be expanded: ${JSON.stringify({
          rfqId,
          quoteId,
          showOfferLinesCount,
          body: (await page.locator('body').innerText()).slice(0, 1800),
        })}`);
      }
      await showOfferLines.first().click();
      await page.getByText(/History/).first().waitFor({ state: 'visible' });
      await visible('Existing RFQ history is read-only while new RFQs are turned off. You may cancel your own open request.');
      const cancelButtons = page.getByRole('button', { name: 'Cancel request', exact: true });
      if (!(await cancelButtons.count())) throw new Error(`RFQ owner cannot see Cancel request for ${JSON.stringify({ rfqId })}`);
      const chooseButtons = page.getByRole('button', { name: 'Choose this supplier', exact: true });
      const chooseButtonCount = await chooseButtons.count();
      if (chooseButtonCount !== 0) {
        throw new Error(`Supplier selection remained visible while products are OFF: ${JSON.stringify({
          rfqId,
          chooseButtonCount,
          historyVisible: true,
        })}`);
      }

      requireNotFoundDenial(
        'outsider get_product_enquiry',
        await rpc(outsiderToken, 'get_product_enquiry', { p_enquiry_id: enquiryId }),
        'enquiry not found',
      );
      requireNotFoundDenial(
        'outsider get_rfq',
        await rpc(outsiderToken, 'get_rfq', { p_rfq_id: rfqId }),
        'rfq not found',
      );
      requireNotFoundDenial(
        'outsider cancel_rfq',
        await rpc(outsiderToken, 'cancel_rfq', { p_rfq_id: rfqId }),
        'rfq not found',
      );
      const afterOutsider = await readRfqQuoteState(rfqId, quoteId);
      if (afterOutsider.rfq_status !== 'open' || afterOutsider.quote_status !== 'sent') {
        throw new Error(`Outsider changed same-entity RFQ/quote state: ${JSON.stringify({ actual: afterOutsider, expected: { rfq_status: 'open', quote_status: 'sent' } })}`);
      }

      requireFeatureDenial(
        'new start_product_enquiry',
        await rpc(customerToken, 'start_product_enquiry', { p_shop_id: shopId, p_product_id: productId, p_body: `${QA_MARKER} denied new enquiry` }),
      );
      requireFeatureDenial(
        'new create_rfq',
        await rpc(customerToken, 'create_rfq', {
          p_category_id: categoryRows[0].id,
          p_title: `${QA_MARKER} denied new RFQ ${randomUUID()}`,
          p_items: [{ description: 'New material', specs: { size: '10x10' }, quantity: 2, unit: 'box' }],
          p_city: 'Vijayawada',
          p_area: 'Benz Circle',
          p_lat: 16.5,
          p_lng: 80.6,
          p_needs_delivery: true,
          p_needed_by: neededBy,
          p_notes: `${QA_MARKER} denied new RFQ`,
        }),
      );
      requireFeatureDenial(
        'new send_enquiry_message',
        await rpc(ownerToken, 'send_enquiry_message', { p_enquiry_id: enquiryId, p_body: `${QA_MARKER} denied new reply` }),
      );
      requireFeatureDenial(
        'new send_supplier_quote_for_business',
        await rpc(ownerToken, 'send_supplier_quote_for_business', {
          p_rfq_id: quoteProbeId,
          p_shop_id: shopId,
          p_items: [{ rfq_item_id: quoteProbeItemId, brand: 'O18', model: 'Off probe', specs: { size: '10x10' }, unit_price_paise: 1000, gst_rate_bp: 0, available: true }],
          p_delivery_charge_paise: 0,
          p_delivery_days: null,
          p_valid_until: null,
          p_notes: `${QA_MARKER} denied new quote`,
        }),
      );
      requireFeatureDenial(
        'select_supplier_quote',
        await rpc(customerToken, 'select_supplier_quote', { p_quote_id: quoteId }),
      );

      let cancelDialogMessage = '';
      const handleCancelDialog = async (dialog) => {
        cancelDialogMessage = dialog.message();
        await dialog.accept();
      };
      const expectedCancelCopy = 'This closes your request. Outstanding quotes will not be selected. No payment will be taken.';
      const cancelResponsePromise = page.waitForResponse((response) =>
        response.request().method() === 'POST'
        && new URL(response.url()).pathname.endsWith('/rest/v1/rpc/cancel_rfq')
        && response.request().postDataJSON()?.p_rfq_id === rfqId,
      ).then(
        (response) => ({ response }),
        (error) => ({ error: String(error?.message ?? error) }),
      );
      page.on('dialog', handleCancelDialog);
      try {
        await cancelButtons.first().click();
      } finally {
        page.off('dialog', handleCancelDialog);
      }
      if (cancelDialogMessage) {
        if (!cancelDialogMessage.includes(expectedCancelCopy)) {
          throw new Error(`Unexpected cancel confirmation dialog: ${JSON.stringify({ rfqId, message: cancelDialogMessage })}`);
        }
      } else {
        await visible(expectedCancelCopy);
        const confirmationButtons = page.getByRole('button', { name: 'Cancel request', exact: true });
        const confirmationButtonCount = await confirmationButtons.count();
        if (confirmationButtonCount < 2) {
          throw new Error(`Custom RFQ cancellation confirmation is missing its confirm action: ${JSON.stringify({
            rfqId,
            confirmationButtonCount,
            expectedCancelCopy,
            body: await page.locator('body').innerText(),
          })}`);
        }
        await confirmationButtons.last().click();
      }
      const cancelOutcome = await cancelResponsePromise;
      if ('error' in cancelOutcome) {
        throw new Error(`Owner cancel_rfq response was not observed: ${JSON.stringify({
          rfqId,
          cancelDialogMessage,
          expectedCancelCopy,
          waitError: cancelOutcome.error,
          body: await page.locator('body').innerText(),
        })}`);
      }
      const cancelResponse = cancelOutcome.response;
      if (!cancelResponse.ok()) {
        throw new Error(`Owner cancel_rfq failed (${cancelResponse.status()}): ${await cancelResponse.text()}`);
      }
      const afterOwnerCancel = await readRfqQuoteState(rfqId, quoteId);
      if (afterOwnerCancel.rfq_status !== 'cancelled' || afterOwnerCancel.quote_status !== 'rejected') {
        throw new Error(`Owner cancellation did not atomically resolve the same RFQ/quote: ${JSON.stringify({ actual: afterOwnerCancel, expected: { rfq_status: 'cancelled', quote_status: 'rejected' } })}`);
      }

      await applyFlags(featureOn);
      await refreshFeatureState(featureOn);
      await step('MK-ENQUIRY-same-PK-counterpart-refresh', async () => {
        let ownerClosed = false;
        try {
          await go(`/enquiry/${enquiryId}`);
          await visible(enquiryText);
          await visible(ownerReplyText);
          await visible('Conversation status: open');
          requireRpcSuccess(
            'owner closes the same enquiry ID',
            await rpc(ownerToken, 'set_product_enquiry_status', { p_enquiry_id: enquiryId, p_status: 'closed' }),
          );
          ownerClosed = true;

          await go('/bookings');
          await go(`/enquiry/${enquiryId}`);
          await visible('Conversation status: closed');
          await visible('Reopen this enquiry to send a message.');
          const customerClosedRows = requireRpcSuccess(
            'customer reads the same closed enquiry after counterpart refresh',
            await rpc(customerToken, 'get_product_enquiry', { p_enquiry_id: enquiryId }),
          );
          const customerClosed = Array.isArray(customerClosedRows)
            ? customerClosedRows.find((row) => row?.id === enquiryId)
            : customerClosedRows?.id === enquiryId ? customerClosedRows : null;
          const actual = {
            enquiryId,
            url: page.url(),
            customerClosed,
            messageInputs: await page.getByLabel('Message', { exact: true }).count(),
            sendButtons: await page.getByLabel('Send message', { exact: true }).count(),
            reopenButtons: await page.getByRole('button', { name: 'Reopen', exact: true }).count(),
          };
          if (
            customerClosed?.id !== enquiryId
            || customerClosed.status !== 'closed'
            || customerClosed.can_change_status !== true
            || customerClosed.can_reopen !== true
            || customerClosed.active_enquiry_id !== null
            || actual.messageInputs !== 0
            || actual.sendButtons !== 0
            || actual.reopenButtons !== 1
          ) {
            throw new Error(`Counterpart refresh did not preserve same-ID closed state and customer actions: ${JSON.stringify({
              actual,
              expected: {
                enquiryId,
                status: 'closed',
                can_change_status: true,
                can_reopen: true,
                active_enquiry_id: null,
                messageInputs: 0,
                sendButtons: 0,
                reopenButtons: 1,
              },
            })}`);
          }

          await page.getByRole('button', { name: 'Reopen', exact: true }).click();
          await visible('Conversation status: open');
          ownerClosed = false;
        } finally {
          if (ownerClosed) {
            const restore = await rpc(ownerToken, 'set_product_enquiry_status', { p_enquiry_id: enquiryId, p_status: 'open' });
            if (!restore.ok) {
              cleanupErrors.push(`counterpart refresh state restore: ${JSON.stringify({
                enquiryId,
                status: restore.status,
                body: restore.body,
              })}`);
            }
          }
        }
      });
    } catch (error) {
      testError = error;
    } finally {
      if (snapshot) {
        try {
          await applyFlags(snapshot);
          await refreshFeatureState(snapshot);
        } catch (error) {
          cleanupErrors.push(`flag restoration: ${String(error?.message ?? error)}`);
        }
      }
      try {
        if (rfqIds.length) {
          await privateQuery(`delete from public.rfqs where id in (${rfqIds.map(sqlUuid).join(', ')})`);
        }
        if (shopId) await privateQuery(`delete from public.shops where id = ${sqlUuid(shopId)}`);
        const remaining = await privateQuery(
          `select (select count(*)::int from public.shops where id = ${shopId ? sqlUuid(shopId) : 'null::uuid'}) as shops, `
          + `(select count(*)::int from public.products where shop_id = ${shopId ? sqlUuid(shopId) : 'null::uuid'}) as products, `
          + `(select count(*)::int from public.product_enquiries where shop_id = ${shopId ? sqlUuid(shopId) : 'null::uuid'}) as enquiries, `
          + `(select count(*)::int from public.rfqs where id in (${rfqIds.length ? rfqIds.map(sqlUuid).join(', ') : 'null::uuid'})) as rfqs`,
        );
        if (
          !Array.isArray(remaining)
          || remaining[0]?.shops !== 0
          || remaining[0]?.products !== 0
          || remaining[0]?.enquiries !== 0
          || remaining[0]?.rfqs !== 0
        ) {
          throw new Error(`O18 fixture cleanup readback failed: ${JSON.stringify(remaining)}`);
        }
      } catch (error) {
        cleanupErrors.push(`fixture cleanup: ${String(error?.message ?? error)}`);
      }
      try {
        await go('/bookings');
        await page.getByTestId('activity-segment-requests').click();
        await page.getByTestId('my-activity-panel-requests').waitFor();
      } catch (error) {
        cleanupErrors.push(`return to customer activity: ${String(error?.message ?? error)}`);
      }
    }
    if (testError || cleanupErrors.length) {
      throw new Error(`O18 private capability scenario failed: ${JSON.stringify({
        testError: testError ? String(testError?.message ?? testError) : null,
        cleanupErrors,
      })}`);
    }
  });
}
if (PRIVATE_LOCAL_E2E && E2E_FLAGS_ON) {
  await step('MK-BUSINESS-inbox-context', async () => {
    const sqlLiteral = (value) => `'${String(value).replaceAll("'", "''")}'`;
    const sqlUuid = (value) => `${sqlLiteral(value)}::uuid`;
    const privateQuery = async (query) => {
      if (
        !PRIVATE_LOCAL_E2E
        || process.env.DEMO_PROJECT !== '1'
        || process.env.PROJECT_REF !== 'local'
        || process.env.SUPABASE_MGMT_URL !== 'http://127.0.0.1:54399'
      ) {
        throw new Error('MK-BUSINESS fixtures are restricted to the disposable local E2E backend');
      }
      const token = process.env.SUPABASE_ACCESS_TOKEN;
      if (!token) throw new Error('Local Management API token is missing for MK-BUSINESS');
      const response = await fetch('http://127.0.0.1:54399/v1/projects/local/database/query', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'quickserve-oorva-private-e2e',
        },
        body: JSON.stringify({ query }),
      });
      const responseText = await response.text();
      if (!response.ok) {
        throw new Error(`Local database query failed (${response.status}): ${responseText.slice(0, 500)}`);
      }
      let result = [];
      if (responseText.trim()) {
        try {
          result = JSON.parse(responseText);
        } catch {
          throw new Error('Local Management API returned invalid JSON');
        }
      }
      if (result?.error || (Array.isArray(result) && result.some((row) => row?.error))) {
        throw new Error(`Local database query returned an error: ${JSON.stringify(result?.error ?? result)}`);
      }
      return result;
    };
    const rpc = async (token, name, args = {}) => {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      const body = await response.text();
      let data = null;
      try {
        data = body ? JSON.parse(body) : null;
      } catch {
        data = null;
      }
      return { ok: response.ok, status: response.status, body, data };
    };
    const requireRpcSuccess = (name, result) => {
      if (!result.ok) {
        throw new Error(`${name} RPC expected success; actual=${JSON.stringify({ status: result.status, body: result.body })}`);
      }
      return result.data;
    };

    let memberId = null;
    let ownerIds = [];
    let shopIds = [];
    let rfqId = null;
    let testError = null;
    const cleanupErrors = [];
    try {
      if (!localE2eCustomerToken) throw new Error('MK-BUSINESS member session is missing');
      const memberClaims = JSON.parse(Buffer.from(localE2eCustomerToken.split('.')[1], 'base64url').toString('utf8'));
      memberId = memberClaims?.sub;
      if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(memberId ?? '')) {
        throw new Error(`MK-BUSINESS member token has an invalid subject: ${JSON.stringify({ memberId: memberId ?? null })}`);
      }

      const ownerPhoneInputs = [
        process.env.O28_OWNER_A_PHONE?.trim() ?? '',
        process.env.O28_OWNER_B_PHONE?.trim() ?? '',
      ];
      if (ownerPhoneInputs.some((phone) => !phone)) {
        throw new Error(`MK-BUSINESS local owner phone settings are missing: ${JSON.stringify({
          ownerAConfigured: Boolean(ownerPhoneInputs[0]),
          ownerBConfigured: Boolean(ownerPhoneInputs[1]),
        })}`);
      }
      const ownerPhones = ownerPhoneInputs.map(phoneE164);
      const phoneCollisions = phoneRoleCollisions([
        ['member', PHONE],
        ['shop A owner', ownerPhones[0]],
        ['shop B owner', ownerPhones[1]],
      ]);
      if (phoneCollisions.length) {
        throw new Error(`MK-BUSINESS test identities must be distinct: ${JSON.stringify({ phoneCollisions })}`);
      }
      const ownerPhoneKeys = ownerPhones.flatMap((phone) => {
        const digits = phoneKey(phone);
        return [digits, `91${digits}`];
      });
      const existingOwnerRows = await privateQuery(
        `select id, regexp_replace(phone, '[^0-9]', '', 'g') as phone_digits from auth.users `
        + `where regexp_replace(phone, '[^0-9]', '', 'g') in (${ownerPhoneKeys.map(sqlLiteral).join(', ')})`,
      );
      if (!Array.isArray(existingOwnerRows) || existingOwnerRows.length) {
        throw new Error(`MK-BUSINESS owner identities are not fresh: ${JSON.stringify({ expected: [], actual: existingOwnerRows })}`);
      }
      for (const phone of ownerPhones) {
        const ownerToken = await signInAs(phone);
        let ownerClaims;
        try {
          const ownerPayload = typeof ownerToken === 'string' ? ownerToken.split('.')[1] : '';
          if (!ownerPayload) throw new Error('missing JWT payload');
          ownerClaims = JSON.parse(Buffer.from(ownerPayload, 'base64url').toString('utf8'));
        } catch {
          throw new Error(`MK-BUSINESS owner token payload is invalid: ${JSON.stringify({
            tokenPresent: typeof ownerToken === 'string',
            payloadPresent: typeof ownerToken === 'string' && Boolean(ownerToken.split('.')[1]),
          })}`);
        }
        const ownerId = ownerClaims?.sub;
        if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(ownerId ?? '')) {
          throw new Error(`MK-BUSINESS owner token has an invalid subject: ${JSON.stringify({ ownerId: ownerId ?? null })}`);
        }
        ownerIds.push(ownerId);
      }
      if (new Set(ownerIds).size !== 2 || ownerIds.includes(memberId)) {
        throw new Error(`MK-BUSINESS owner/member identities collided: ${JSON.stringify({ ownerIds, memberId })}`);
      }
      const profileRows = await privateQuery(
        `select id from public.profiles where id in (${[...ownerIds, memberId].map(sqlUuid).join(', ')})`,
      );
      if (!Array.isArray(profileRows) || profileRows.length !== 3) {
        throw new Error(`MK-BUSINESS fixture profiles are missing: ${JSON.stringify({ expectedIds: [...ownerIds, memberId], actual: profileRows })}`);
      }
      const existingShops = await privateQuery(
        `select id, owner_id from public.shops where owner_id in (${ownerIds.map(sqlUuid).join(', ')})`,
      );
      if (!Array.isArray(existingShops) || existingShops.length) {
        throw new Error(`MK-BUSINESS owners already have shops; refusing to overwrite: ${JSON.stringify({ existingShops })}`);
      }
      const existingMemberships = await privateQuery(
        `select owner_id, member_id from public.business_members `
        + `where member_id = ${sqlUuid(memberId)} and owner_id in (${ownerIds.map(sqlUuid).join(', ')})`,
      );
      if (!Array.isArray(existingMemberships) || existingMemberships.length) {
        throw new Error(`MK-BUSINESS memberships are not isolated: ${JSON.stringify({ existingMemberships })}`);
      }
      const categories = await privateQuery(
        "select id from public.product_categories where slug = 'tiles' and active = true limit 1",
      );
      if (!Array.isArray(categories) || !categories[0]?.id) {
        throw new Error(`MK-BUSINESS active Tiles category is missing: ${JSON.stringify(categories)}`);
      }
      const flags = await privateQuery(
        "select key, enabled from public.feature_flags where key in ('merchant_staff', 'products', 'product_rfq')",
      );
      const flagValues = Object.fromEntries((Array.isArray(flags) ? flags : []).map((row) => [row.key, row.enabled]));
      if (flagValues.merchant_staff !== true || flagValues.products !== true || flagValues.product_rfq !== true) {
        throw new Error(`MK-BUSINESS required capabilities are not ON: ${JSON.stringify({ expected: { merchant_staff: true, products: true, product_rfq: true }, actual: flagValues })}`);
      }

      shopIds = [randomUUID(), randomUUID()];
      const shopNames = [
        `${QA_MARKER} O28 shop A ${randomUUID().slice(0, 8)}`,
        `${QA_MARKER} O28 shop B ${randomUUID().slice(0, 8)}`,
      ];
      for (let index = 0; index < shopIds.length; index += 1) {
        await privateQuery(
          'insert into public.shops '
          + '(id, owner_id, name, description, address_line, city, area, lat, lng, delivery_radius_km, offers_delivery, offers_pickup, status) '
          + `values (${sqlUuid(shopIds[index])}, ${sqlUuid(ownerIds[index])}, ${sqlLiteral(shopNames[index])}, `
          + `${sqlLiteral(`${QA_MARKER} isolated O28 shop fixture`)}, ${sqlLiteral('88 QA Demo Market Road')}, `
          + `${sqlLiteral('Vijayawada')}, ${sqlLiteral('Benz Circle')}, 16.5, 80.6, 50, true, true, 'verified')`,
        );
        await privateQuery(
          `insert into public.shop_categories (shop_id, category_id) values (${sqlUuid(shopIds[index])}, ${sqlUuid(categories[0].id)})`,
        );
      }
      await privateQuery(
        'insert into public.business_members (owner_id, member_id, role, active) values '
        + `(${sqlUuid(ownerIds[0])}, ${sqlUuid(memberId)}, 'staff', true), `
        + `(${sqlUuid(ownerIds[1])}, ${sqlUuid(memberId)}, 'staff', true)`,
      );

      const rfqTitle = `${QA_MARKER} O28 two-shop RFQ ${randomUUID()}`;
      const createdRfq = requireRpcSuccess('create_rfq', await rpc(localE2eCustomerToken, 'create_rfq', {
        p_category_id: categories[0].id,
        p_title: rfqTitle,
        p_items: [{ description: 'Two-shop inbox test material', specs: { size: '10x10' }, quantity: 1, unit: 'box' }],
        p_city: 'Vijayawada',
        p_area: 'Benz Circle',
        p_lat: 16.5,
        p_lng: 80.6,
        p_needs_delivery: true,
        p_needed_by: '2099-12-31',
        p_notes: `${QA_MARKER} two-shop inbox context`,
      }));
      rfqId = typeof createdRfq === 'string' ? createdRfq : createdRfq?.id;
      if (typeof rfqId !== 'string' || !rfqId) {
        throw new Error(`MK-BUSINESS create_rfq returned no RFQ ID: ${JSON.stringify(createdRfq)}`);
      }
      const recipients = await privateQuery(
        `select shop_id from public.rfq_recipients where rfq_id = ${sqlUuid(rfqId)}`,
      );
      const recipientIds = Array.isArray(recipients) ? recipients.map((row) => row.shop_id) : [];
      const missingRecipients = shopIds.filter((id) => !recipientIds.includes(id));
      if (missingRecipients.length) {
        throw new Error(`MK-BUSINESS RFQ did not reach both fixture shops: ${JSON.stringify({
          rfqId,
          expectedShopIds: shopIds,
          actualRecipients: recipients,
          missingRecipients,
        })}`);
      }

      const listResponsePromise = page.waitForResponse((response) =>
        response.request().method() === 'POST'
        && new URL(response.url()).pathname.endsWith('/rest/v1/rpc/list_my_supplier_rfqs'),
      );
      await go('/merchant-rfqs');
      const listResponse = await listResponsePromise;
      if (!listResponse.ok()) {
        throw new Error(`MK-BUSINESS supplier list failed: ${JSON.stringify({ status: listResponse.status(), body: await listResponse.text() })}`);
      }
      const listRows = await listResponse.json();
      const expectedByShop = new Map(shopIds.map((id, index) => [id, shopNames[index]]));
      const actualRows = Array.isArray(listRows)
        ? listRows.filter((row) => row.rfq_id === rfqId && expectedByShop.has(row.shop_id))
        : [];
      const actualByShop = new Map(actualRows.map((row) => [row.shop_id, row.shop_name]));
      const mismatches = shopIds.filter((id, index) => actualByShop.get(id) !== shopNames[index]);
      if (actualRows.length !== 2 || mismatches.length) {
        throw new Error(`MK-BUSINESS list did not retain both named business contexts: ${JSON.stringify({
          rfqId,
          expected: shopIds.map((shopId, index) => ({ shop_id: shopId, shop_name: shopNames[index] })),
          actual: actualRows.map((row) => ({ shop_id: row.shop_id, shop_name: row.shop_name, rfq_id: row.rfq_id })),
          mismatches,
        })}`);
      }

      for (let index = 0; index < shopIds.length; index += 1) {
        const row = page.getByRole('button', { name: `${rfqTitle}. ${shopNames[index]}` });
        await row.waitFor({ state: 'visible' });
        const detailResponsePromise = page.waitForResponse((response) => {
          const request = response.request();
          if (request.method() !== 'POST' || !new URL(response.url()).pathname.endsWith('/rest/v1/rpc/get_supplier_rfq_for_business')) {
            return false;
          }
          try {
            const body = request.postDataJSON();
            return body?.p_rfq_id === rfqId && body?.p_shop_id === shopIds[index];
          } catch {
            return false;
          }
        });
        await row.click();
        const detailResponse = await detailResponsePromise;
        if (!detailResponse.ok()) {
          throw new Error(`MK-BUSINESS detail read failed: ${JSON.stringify({ shopId: shopIds[index], status: detailResponse.status(), body: await detailResponse.text() })}`);
        }
        const detailRows = await detailResponse.json();
        const detail = Array.isArray(detailRows) ? detailRows[0] : detailRows;
        if (detail?.shop_id !== shopIds[index] || detail?.shop_name !== shopNames[index]) {
          throw new Error(`MK-BUSINESS route changed shop identity: ${JSON.stringify({
            rfqId,
            expected: { shop_id: shopIds[index], shop_name: shopNames[index] },
            actual: { shop_id: detail?.shop_id ?? null, shop_name: detail?.shop_name ?? null },
          })}`);
        }
        const detailHeading = page.getByRole('heading', { name: rfqTitle, exact: true });
        await detailHeading.waitFor({ state: 'visible' });
        const detailHeaderText = await detailHeading.locator('xpath=..').innerText();
        if (!detailHeaderText.includes(shopNames[index])) {
          throw new Error(`MK-BUSINESS detail header lost business context: ${JSON.stringify({
            expectedShopName: shopNames[index],
            actualHeaderText: detailHeaderText,
          })}`);
        }
        if (new URL(page.url()).pathname !== `/rfq/merchant/${rfqId}`) {
          throw new Error(`MK-BUSINESS detail route used a different RFQ: ${JSON.stringify({ expectedRfqId: rfqId, actualUrl: page.url(), shopId: shopIds[index] })}`);
        }
        await go('/merchant-rfqs');
      }
    } catch (error) {
      testError = error;
    } finally {
      try {
        if (rfqId) await privateQuery(`delete from public.rfqs where id = ${sqlUuid(rfqId)}`);
        if (memberId && ownerIds.length) {
          await privateQuery(
            `delete from public.business_members where member_id = ${sqlUuid(memberId)} `
            + `and owner_id in (${ownerIds.map(sqlUuid).join(', ')})`,
          );
        }
        if (shopIds.length) {
          await privateQuery(`delete from public.shops where id in (${shopIds.map(sqlUuid).join(', ')})`);
        }
        const remaining = await privateQuery(
          `select (select count(*)::int from public.shops where id in (${shopIds.length ? shopIds.map(sqlUuid).join(', ') : 'null::uuid'})) as shops, `
          + ` (select count(*)::int from public.rfqs where id = ${rfqId ? sqlUuid(rfqId) : 'null::uuid'}) as rfqs, `
          + ` (select count(*)::int from public.business_members where member_id = ${memberId ? sqlUuid(memberId) : 'null::uuid'} `
          + `and owner_id in (${ownerIds.length ? ownerIds.map(sqlUuid).join(', ') : 'null::uuid'})) as memberships`,
        );
        if (!Array.isArray(remaining) || remaining[0]?.shops !== 0 || remaining[0]?.rfqs !== 0 || remaining[0]?.memberships !== 0) {
          throw new Error(`MK-BUSINESS fixture cleanup readback failed: ${JSON.stringify(remaining)}`);
        }
      } catch (error) {
        cleanupErrors.push(String(error?.message ?? error));
      }
      try {
        await go('/bookings');
        await page.getByTestId('activity-segment-requests').click();
        await page.getByTestId('my-activity-panel-requests').waitFor();
      } catch (error) {
        cleanupErrors.push(`return to customer activity: ${String(error?.message ?? error)}`);
      }
    }
    if (testError || cleanupErrors.length) {
      throw new Error(`MK-BUSINESS inbox context failed: ${JSON.stringify({
        testError: testError ? String(testError?.message ?? testError) : null,
        cleanupErrors,
      })}`);
    }
  });
}
if (PRIVATE_LOCAL_E2E && E2E_FLAGS_ON) {
  const o27Context = await browser.newContext({
    ...devices['iPhone 15'],
    geolocation: { latitude: 16.4995, longitude: 80.656 },
    permissions: ['geolocation'],
    timezoneId: 'Asia/Kolkata',
  });
  const o27Page = await o27Context.newPage();
  o27Page.setDefaultTimeout(20000);
  o27Page.on('pageerror', (e) => pageErrors.push(`[O27 ${o27Page.url()}] ${e.message}`));
  o27Page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`[O27 ${o27Page.url()}] ${m.text()}`);
  });
  recordHttpFailures('O27 owner', o27Page);

  try {
    await step('MK-WORKSPACE-catalogue-before-after', async () => {
      const sqlLiteral = (value) => `'${String(value).replaceAll("'", "''")}'`;
      const sqlUuid = (value) => `${sqlLiteral(value)}::uuid`;
      const privateQuery = async (query) => {
        if (
          !PRIVATE_LOCAL_E2E
          || process.env.DEMO_PROJECT !== '1'
          || process.env.PROJECT_REF !== 'local'
          || process.env.SUPABASE_MGMT_URL !== 'http://127.0.0.1:54399'
        ) {
          throw new Error('O27 fixtures and flag changes are restricted to the disposable local E2E backend');
        }
        const token = process.env.SUPABASE_ACCESS_TOKEN;
        if (!token) throw new Error('Local Management API token is missing for O27');
        const response = await fetch('http://127.0.0.1:54399/v1/projects/local/database/query', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'User-Agent': 'quickserve-oorva-private-e2e',
          },
          body: JSON.stringify({ query }),
        });
        const responseText = await response.text();
        if (!response.ok) {
          throw new Error(`Local database query failed (${response.status}): ${responseText.slice(0, 500)}`);
        }
        let result = [];
        if (responseText.trim()) {
          try {
            result = JSON.parse(responseText);
          } catch {
            throw new Error('Local Management API returned invalid JSON for O27');
          }
        }
        if (result?.error || (Array.isArray(result) && result.some((row) => row?.error))) {
          throw new Error(`Local O27 database query returned an error: ${JSON.stringify(result?.error ?? result)}`);
        }
        return result;
      };
      const rpc = async (token, name, args = {}) => {
        const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
          method: 'POST',
          headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(args),
        });
        const body = await response.text();
        let data = null;
        try {
          data = body ? JSON.parse(body) : null;
        } catch {
          data = null;
        }
        return { ok: response.ok, status: response.status, body, data };
      };
      const requireRpcSuccess = (name, result) => {
        if (!result.ok) {
          throw new Error(`${name} RPC expected success; actual=${JSON.stringify({ status: result.status, body: result.body })}`);
        }
        return result.data;
      };
      const userIdFromToken = (token, role) => {
        const payload = token.split('.')[1];
        if (!payload) throw new Error(`O27 ${role} token has no JWT payload`);
        let claims;
        try {
          claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        } catch {
          throw new Error(`O27 ${role} token payload is invalid JSON`);
        }
        const id = claims?.sub;
        if (typeof id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
          throw new Error(`O27 ${role} token has an invalid subject: ${JSON.stringify({ id: id ?? null })}`);
        }
        return id;
      };
      const privateFlags = async () => {
        const rows = await privateQuery(
          "select key, enabled from public.feature_flags where key in ('oorva_brand', 'oorva_merchant_shop_ux', 'products', 'product_enquiries')",
        );
        if (!Array.isArray(rows) || rows.length !== 4) {
          throw new Error(`O27 feature flag rows are missing: ${JSON.stringify(rows)}`);
        }
        return Object.fromEntries(rows.map((row) => [row.key, row.enabled]));
      };
      const applyLocalFlags = async (values) => {
        const payload = JSON.stringify(values);
        if (payload.includes('$flags$')) throw new Error('Unsafe O27 feature flag snapshot payload');
        await privateQuery(
          'update public.feature_flags f set enabled = v.value::boolean, updated_at = now() '
          + `from json_each_text($flags$${payload}$flags$::json) v where f.key = v.key`,
        );
        const actual = await privateFlags();
        const mismatches = Object.fromEntries(
          Object.entries(values)
            .filter(([key, value]) => actual[key] !== value)
            .map(([key, value]) => [key, { expected: value, actual: actual[key] }]),
        );
        if (Object.keys(mismatches).length) {
          throw new Error(`O27 local feature flag update did not persist: ${JSON.stringify({ mismatches, actual })}`);
        }
      };
      const refreshOwnerFeatures = async () => {
        const responsePromise = o27Page.waitForResponse((response) =>
          response.request().method() === 'POST'
          && new URL(response.url()).pathname.endsWith('/rest/v1/rpc/get_app_features'),
        );
        await o27Page.reload();
        const response = await responsePromise;
        if (!response.ok()) {
          throw new Error(`O27 get_app_features failed after local toggle (${response.status()}): ${await response.text()}`);
        }
        await o27Page.waitForLoadState('networkidle').catch(() => undefined);
      };

      let flagSnapshot = null;
      let ownerId = null;
      let customerId = null;
      let shopId = null;
      let productId = null;
      let enquiryId = null;
      let identitySetWasFresh = false;
      let ownerToken = null;
      let customerToken = null;
      let phoneKeys = [];
      let testError = null;
      const cleanupErrors = [];

      try {
        const ownerPhoneInput = process.env.O27_OWNER_PHONE?.trim() ?? '';
        const customerPhoneInput = process.env.O27_CUSTOMER_PHONE?.trim() ?? '';
        if (!ownerPhoneInput || !customerPhoneInput) {
          throw new Error(`O27 local test phone settings are missing: ${JSON.stringify({
            ownerConfigured: Boolean(ownerPhoneInput),
            customerConfigured: Boolean(customerPhoneInput),
          })}`);
        }
        const ownerPhone = phoneE164(ownerPhoneInput);
        const customerPhone = phoneE164(customerPhoneInput);
        const collisions = phoneRoleCollisions([
          ['O27 shop owner', ownerPhone],
          ['O27 enquiry customer', customerPhone],
          ['E2E_CUSTOMER_PHONE', PHONE],
          ['NEW_PRO_PHONE', NEW_PRO_PHONE],
          ['RAVI_SIGN_IN', RAVI_E2E_PHONE],
          ['GUEST_E2E_PHONE', GUEST_E2E_PHONE],
          ['ADMIN_E2E_PHONE', ADMIN_E2E_PHONE ?? ''],
          ['O28_OWNER_A_PHONE', process.env.O28_OWNER_A_PHONE ?? ''],
          ['O28_OWNER_B_PHONE', process.env.O28_OWNER_B_PHONE ?? ''],
        ]);
        if (collisions.length) {
          throw new Error(`O27 identities must be distinct from other E2E roles: ${JSON.stringify({ collisions })}`);
        }
        const phoneDigits = [ownerPhone, customerPhone].map(phoneKey);
        phoneKeys = phoneDigits.flatMap((digits) => [digits, `91${digits}`]);
        const existingUsers = await privateQuery(
          `select id, regexp_replace(phone, '[^0-9]', '', 'g') as phone_digits from auth.users `
          + `where regexp_replace(phone, '[^0-9]', '', 'g') in (${phoneKeys.map(sqlLiteral).join(', ')})`,
        );
        if (!Array.isArray(existingUsers) || existingUsers.length) {
          throw new Error(`O27 test identities are not fresh: ${JSON.stringify({ expected: [], actual: existingUsers })}`);
        }
        identitySetWasFresh = true;

        await goOn(o27Page, '/login');
        await sendOtpFromUi(o27Page, ownerPhoneInput, 'O27-shop-owner');
        await o27Page.getByLabel('6-digit verification code').fill(OTP);
        await o27Page.waitForURL((url) => new URL(url).pathname === '/role');
        await o27Page.getByText(ROLE_WELCOME_TEXT, { exact: true }).waitFor({ state: 'visible' });
        await o27Page.getByLabel('Your name').fill(`${QA_MARKER} O27 shop owner`);
        await o27Page.getByRole('radio', { name: /^I need a service\./ }).click();
        await o27Page.getByText('Continue', { exact: true }).last().click();
        await o27Page.waitForURL((url) => ['/', '/dashboard'].includes(new URL(url).pathname));
        ownerToken = await o27Page.evaluate(() => {
          for (const key of Object.keys(localStorage)) {
            try {
              const value = JSON.parse(localStorage.getItem(key) ?? 'null');
              const sessions = [value, value?.currentSession, value?.session, value?.data?.session];
              const session = sessions.find((candidate) => typeof candidate?.access_token === 'string');
              if (session) return session.access_token;
            } catch {
              continue;
            }
          }
          return null;
        });
        if (!ownerToken) throw new Error('O27 owner login did not persist a browser access token');
        ownerId = userIdFromToken(ownerToken, 'shop owner');
        customerToken = await signInAs(customerPhone);
        customerId = userIdFromToken(customerToken, 'enquiry customer');
        if (ownerId === customerId) throw new Error(`O27 owner and customer IDs collided: ${JSON.stringify({ ownerId, customerId })}`);

        const identityRows = await privateQuery(
          `select id from auth.users where id in (${sqlUuid(ownerId)}, ${sqlUuid(customerId)})`,
        );
        const profileRows = await privateQuery(
          `select id from public.profiles where id in (${sqlUuid(ownerId)}, ${sqlUuid(customerId)})`,
        );
        if (!Array.isArray(identityRows) || identityRows.length !== 2 || !Array.isArray(profileRows) || profileRows.length !== 2) {
          throw new Error(`O27 fresh auth/profile identities are incomplete: ${JSON.stringify({ identityRows, profileRows })}`);
        }
        const existingShop = requireRpcSuccess('get_my_business_shop before O27 fixture', await rpc(ownerToken, 'get_my_business_shop'));
        const existingShopRows = Array.isArray(existingShop) ? existingShop.filter(Boolean) : existingShop ? [existingShop] : [];
        if (existingShopRows.length) {
          throw new Error(`O27 owner already has a shop; refusing to reuse it: ${JSON.stringify(existingShopRows)}`);
        }

        flagSnapshot = await privateFlags();
        if (flagSnapshot.products !== true || flagSnapshot.product_enquiries !== true) {
          throw new Error(`O27 local capability flags must be ON for product/inbox fixtures: ${JSON.stringify({ actual: flagSnapshot })}`);
        }

        await applyLocalFlags({ oorva_brand: false, oorva_merchant_shop_ux: false });
        await goOn(o27Page, '/merchant-shop');
        await o27Page.getByText('Set up your shop', { exact: true }).waitFor({ state: 'visible' });
        const setupButton = o27Page.getByRole('button', { name: 'Save shop details', exact: true });
        await setupButton.waitFor({ state: 'visible' });
        if (!(await setupButton.isEnabled()) || await o27Page.getByText(/^Product catalogue \(/).count()) {
          throw new Error(`New shop setup was not the primary action with both brand/leaf OFF: ${JSON.stringify({
            saveEnabled: await setupButton.isEnabled(),
            body: await o27Page.locator('body').innerText(),
          })}`);
        }
        await applyLocalFlags({ oorva_brand: true, oorva_merchant_shop_ux: true });
        await refreshOwnerFeatures();
        await o27Page.getByText('Set up your shop', { exact: true }).waitFor({ state: 'visible' });
        await o27Page.getByRole('button', { name: 'Save shop details', exact: true }).waitFor({ state: 'visible' });

        const categoryRows = await privateQuery(
          "select id from public.product_categories where slug = 'tiles' and active = true limit 1",
        );
        if (!Array.isArray(categoryRows) || !categoryRows[0]?.id) {
          throw new Error(`O27 active Tiles category is missing: ${JSON.stringify(categoryRows)}`);
        }
        shopId = randomUUID();
        productId = randomUUID();
        const shopName = `${QA_MARKER} O27 isolated shop ${randomUUID().slice(0, 8)}`;
        const productName = `${QA_MARKER} O27 catalogue item ${randomUUID().slice(0, 8)}`;
        await privateQuery(
          'insert into public.shops '
          + '(id, owner_id, name, description, address_line, city, area, lat, lng, delivery_radius_km, offers_delivery, offers_pickup, status) '
          + `values (${sqlUuid(shopId)}, ${sqlUuid(ownerId)}, ${sqlLiteral(shopName)}, `
          + `${sqlLiteral(`${QA_MARKER} isolated O27 local-only shop`)}, ${sqlLiteral('88 QA O27 Market Road')}, `
          + `${sqlLiteral('Vijayawada')}, ${sqlLiteral('Benz Circle')}, 16.5, 80.6, 20, true, true, 'verified')`,
        );
        await privateQuery(
          `insert into public.shop_categories (shop_id, category_id) values (${sqlUuid(shopId)}, ${sqlUuid(categoryRows[0].id)})`,
        );
        await privateQuery(
          'insert into public.products (id, shop_id, category_id, name, brand, model, description, specs, unit, active, in_stock) '
          + `values (${sqlUuid(productId)}, ${sqlUuid(shopId)}, ${sqlUuid(categoryRows[0].id)}, `
          + `${sqlLiteral(productName)}, 'O27', 'Workspace', ${sqlLiteral(`${QA_MARKER} O27 local catalogue product`)}, `
          + `${sqlLiteral(JSON.stringify({ size: '10x10' }))}::jsonb, 'box', true, true)`,
        );
        const ownerShopResult = requireRpcSuccess('get_my_business_shop O27 fixture read', await rpc(ownerToken, 'get_my_business_shop'));
        const ownerShop = Array.isArray(ownerShopResult) ? ownerShopResult[0] : ownerShopResult;
        if (ownerShop?.id !== shopId || ownerShop?.business_role !== 'owner') {
          throw new Error(`O27 shop owner readback mismatched: ${JSON.stringify({
            expected: { id: shopId, business_role: 'owner' },
            actual: ownerShop,
          })}`);
        }

        const assertExistingShopOrder = async (workspaceEnabled) => {
          const body = await o27Page.locator('body').innerText();
          const catalogueIndex = body.indexOf('Product catalogue (1/500)');
          const detailsIndex = body.indexOf('\nShop details\n');
          const shopNameIndex = body.indexOf(shopName);
          const editDetailsCount = await o27Page.getByRole('button', { name: 'Edit shop details', exact: true }).count();
          const shopNameFieldCount = await o27Page.getByLabel('Shop name', { exact: true }).count();
          const actual = { shopNameIndex, catalogueIndex, detailsIndex, editDetailsCount, shopNameFieldCount };
          if (shopNameIndex < 0 || catalogueIndex < 0 || detailsIndex < 0) {
            throw new Error(`O27 existing shop sections are missing: ${JSON.stringify({ actual, body })}`);
          }
          if (workspaceEnabled) {
            if (!(shopNameIndex < catalogueIndex && catalogueIndex < detailsIndex) || editDetailsCount !== 1 || shopNameFieldCount !== 0) {
              throw new Error(`O27 enabled existing-shop order is wrong: ${JSON.stringify({ actual, expected: 'readiness < catalogue < collapsed details' })}`);
            }
          } else if (!(shopNameIndex < detailsIndex && detailsIndex < catalogueIndex) || editDetailsCount !== 0 || shopNameFieldCount < 1) {
            throw new Error(`O27 legacy existing-shop order is wrong: ${JSON.stringify({ actual, expected: 'readiness < expanded details < catalogue' })}`);
          }
        };

        await goOn(o27Page, '/merchant-shop');
        await o27Page.getByText(productName, { exact: true }).waitFor({ state: 'visible' });
        await applyLocalFlags({ oorva_brand: false, oorva_merchant_shop_ux: false });
        await refreshOwnerFeatures();
        await assertExistingShopOrder(false);

        await applyLocalFlags({ oorva_brand: true, oorva_merchant_shop_ux: false });
        await refreshOwnerFeatures();
        await assertExistingShopOrder(false);

        await applyLocalFlags({ oorva_brand: false, oorva_merchant_shop_ux: true });
        await refreshOwnerFeatures();
        await assertExistingShopOrder(false);

        await applyLocalFlags({ oorva_brand: true, oorva_merchant_shop_ux: true });
        await refreshOwnerFeatures();
        await assertExistingShopOrder(true);

        const enquiryText = `${QA_MARKER} O27 unique customer asks about catalogue ${randomUUID()}`;
        const createdEnquiry = requireRpcSuccess(
          'start_product_enquiry O27 fixture',
          await rpc(customerToken, 'start_product_enquiry', { p_shop_id: shopId, p_product_id: productId, p_body: enquiryText }),
        );
        enquiryId = Array.isArray(createdEnquiry) ? createdEnquiry[0]?.id : createdEnquiry?.id ?? createdEnquiry;
        if (typeof enquiryId !== 'string' || !enquiryId) {
          throw new Error(`O27 start_product_enquiry returned no ID: ${JSON.stringify(createdEnquiry)}`);
        }
        const inboxRows = requireRpcSuccess('list_shop_product_enquiries O27 readback', await rpc(ownerToken, 'list_shop_product_enquiries'));
        const inbox = Array.isArray(inboxRows) ? inboxRows.find((row) => row?.id === enquiryId) : null;
        if (
          !inbox
          || inbox.shop_id !== shopId
          || inbox.shop_name !== shopName
          || inbox.product_name !== productName
          || Number(inbox.shop_unread) < 1
        ) {
          throw new Error(`O27 inbox API lost business-labelled unread work: ${JSON.stringify({
            expected: { id: enquiryId, shop_id: shopId, shop_name: shopName, product_name: productName, shop_unread: 1 },
            actual: inbox,
            rows: inboxRows,
          })}`);
        }
        await goOn(o27Page, '/merchant-enquiries');
        await o27Page.getByText('Shop enquiries', { exact: true }).waitFor({ state: 'visible' });
        const inboxItem = o27Page.getByRole('button').filter({ hasText: productName }).first();
        await inboxItem.waitFor({ state: 'visible' });
        const inboxItemText = await inboxItem.innerText();
        const inboxBody = await o27Page.locator('body').innerText();
        const workIndex = inboxBody.indexOf(productName);
        const manageIndex = inboxBody.indexOf('Manage my shop');
        if (
          !inboxItemText.includes(shopName)
          || !/\b1 new\b/.test(inboxItemText)
          || workIndex < 0
          || manageIndex <= workIndex
        ) {
          throw new Error(`O27 inbox did not place business-labelled unread work before the secondary Manage link: ${JSON.stringify({
            expected: { shopName, productName, unread: '1 new', manageAfterWork: true },
            actual: { inboxItemText, workIndex, manageIndex, inboxBody },
          })}`);
        }
      } catch (error) {
        testError = error;
      } finally {
        if (flagSnapshot) {
          try {
            await applyLocalFlags(flagSnapshot);
            await refreshOwnerFeatures();
            const restored = await privateFlags();
            const mismatches = Object.fromEntries(
              Object.entries(flagSnapshot)
                .filter(([key, value]) => restored[key] !== value)
                .map(([key, value]) => [key, { expected: value, actual: restored[key] }]),
            );
            if (Object.keys(mismatches).length) {
              throw new Error(`O27 local flag restoration mismatch: ${JSON.stringify({ mismatches, restored })}`);
            }
          } catch (error) {
            cleanupErrors.push(`local feature flag restore: ${String(error?.message ?? error)}`);
          }
        }
        try {
          if (shopId) await privateQuery(`delete from public.shops where id = ${sqlUuid(shopId)}`);
          if (identitySetWasFresh && phoneKeys.length) {
            const usersByPhone = await privateQuery(
              `select id from auth.users where regexp_replace(phone, '[^0-9]', '', 'g') in (${phoneKeys.map(sqlLiteral).join(', ')})`,
            );
            const cleanupIds = [...new Set([
              ownerId,
              customerId,
              ...(Array.isArray(usersByPhone) ? usersByPhone.map((row) => row.id) : []),
            ].filter(Boolean))];
            if (cleanupIds.length) {
              await privateQuery(`delete from auth.users where id in (${cleanupIds.map(sqlUuid).join(', ')})`);
            }
            const idsSql = cleanupIds.length ? cleanupIds.map(sqlUuid).join(', ') : 'null::uuid';
            const shopSql = shopId ? sqlUuid(shopId) : 'null::uuid';
            const productSql = productId ? sqlUuid(productId) : 'null::uuid';
            const enquirySql = enquiryId ? sqlUuid(enquiryId) : 'null::uuid';
            const remaining = await privateQuery(
              `select (select count(*)::int from auth.users where id in (${idsSql})) as users, `
              + `(select count(*)::int from public.profiles where id in (${idsSql})) as profiles, `
              + `(select count(*)::int from public.shops where id = ${shopSql}) as shops, `
              + `(select count(*)::int from public.products where id = ${productSql}) as products, `
              + `(select count(*)::int from public.product_enquiries where id = ${enquirySql}) as enquiries, `
              + `(select count(*)::int from public.product_enquiry_messages where enquiry_id = ${enquirySql}) as messages`,
            );
            if (
              !Array.isArray(remaining)
              || Number(remaining[0]?.users) !== 0
              || Number(remaining[0]?.profiles) !== 0
              || Number(remaining[0]?.shops) !== 0
              || Number(remaining[0]?.products) !== 0
              || Number(remaining[0]?.enquiries) !== 0
              || Number(remaining[0]?.messages) !== 0
            ) {
              throw new Error(`O27 local fixture cleanup readback failed: ${JSON.stringify(remaining)}`);
            }
          }
        } catch (error) {
          cleanupErrors.push(`local fixture cleanup: ${String(error?.message ?? error)}`);
        }
      }
      if (testError || cleanupErrors.length) {
        throw new Error(`MK-WORKSPACE catalogue before/after failed: ${JSON.stringify({
          testError: testError ? String(testError?.message ?? testError) : null,
          cleanupErrors,
        })}`);
      }
    }, o27Page);
  } finally {
    try {
      await o27Context.close();
    } catch (error) {
      failures.push(`O27 owner context cleanup: ${String(error?.message ?? error)}`);
    }
  }
}
await step('my-activity-sports-segment', async () => {
  const sportsBookingsResponsePromise = page.waitForResponse((response) =>
    response.request().method() === 'POST'
    && response.url().includes('/rest/v1/rpc/list_my_customer_sports_bookings'),
  );
  await page.getByTestId('activity-segment-sports').click();
  const sportsPanel = page.getByTestId('my-activity-panel-sports');
  await sportsPanel.waitFor();
  const response = await sportsBookingsResponsePromise;
  if (!response.ok()) {
    throw new Error(`sports booking list failed: ${JSON.stringify({ bookingId: sportsScenarioBookingId, status: response.status(), body: await response.text() })}`);
  }
  const rows = await response.json();
  const booking = Array.isArray(rows)
    ? rows.find((row) => row.id === sportsScenarioBookingId)
    : null;
  const expected = {
    id: sportsScenarioBookingId,
    venue_name: 'Benz Circle Demo Badminton Courts',
    activity_name: 'Badminton',
    resource_name: 'Demo Court 1',
    status: 'requested',
    payment_mode: 'pay_at_venue',
    price_paise: 30000,
    customer_fee_paise: 0,
    total_paise: 30000,
    participants: 1,
    paid_at: null,
    refund_paise: 0,
  };
  const actual = booking ? {
    id: booking.id,
    venue_name: booking.venue_name,
    activity_name: booking.activity_name,
    resource_name: booking.resource_name,
    status: booking.status,
    payment_mode: booking.payment_mode,
    price_paise: booking.price_paise,
    customer_fee_paise: booking.customer_fee_paise,
    total_paise: booking.total_paise,
    participants: booking.participants,
    paid_at: booking.paid_at,
    refund_paise: booking.refund_paise,
    starts_at: booking.starts_at,
    ends_at: booking.ends_at,
  } : null;
  const fixtureMismatch = !actual
    || Object.entries(expected).some(([key, value]) => actual[key] !== value)
    || !Number.isFinite(Date.parse(actual.starts_at))
    || !Number.isFinite(Date.parse(actual.ends_at));
  if (fixtureMismatch) {
    const availableRows = Array.isArray(rows)
      ? rows.map((row) => ({
          id: row.id,
          venue_name: row.venue_name,
          activity_name: row.activity_name,
          resource_name: row.resource_name,
          status: row.status,
          payment_mode: row.payment_mode,
          price_paise: row.price_paise,
          total_paise: row.total_paise,
          starts_at: row.starts_at,
          ends_at: row.ends_at,
        }))
      : rows;
    throw new Error(`sports booking fixture mismatch: ${JSON.stringify({ expected, actual, availableRows })}`);
  }

  const timeRange = await page.evaluate((row) => {
    const format = (value) => new Date(value).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
    return `${format(row.starts_at)} – ${format(row.ends_at)}`;
  }, booking);
  const accessibleName = `View sports booking for ${booking.venue_name}, ${booking.activity_name}, ${booking.resource_name}, ${timeRange}`;
  const bookingCard = sportsPanel.getByRole('button', { name: accessibleName, exact: true });
  const cardCount = await bookingCard.count();
  const cardText = cardCount === 1 ? await bookingCard.innerText() : null;
  const expectedVisible = ['Waiting for venue', '1 participant', '₹300', 'Pay at venue', timeRange];
  const missingVisible = expectedVisible.filter((value) => !cardText?.includes(value));
  const cards = await sportsPanel.getByRole('button').evaluateAll((elements) =>
    elements.map((element) => ({
      accessibleName: element.getAttribute('aria-label'),
      text: element.innerText,
    })),
  );
  if (cardCount !== 1 || missingVisible.length > 0 || /Refund requested|Paid online/i.test(cardText ?? '')) {
    throw new Error(`sports booking card mismatch: ${JSON.stringify({
      bookingId: sportsScenarioBookingId,
      expected,
      actual,
      expectedAccessibleName: accessibleName,
      cardCount,
      cardText,
      missingVisible,
      cards,
    })}`);
  }
});
await step('my-activity-services-segment', async () => {
  await page.getByTestId('activity-segment-services').click();
  await page.getByTestId('my-activity-panel-services').waitFor();
  await visible('Active');
});
for (const [n, label, scrolled] of [
  [1, 'pending-payment'],
  [3, 'start-code'],
  [6, 'quote', true],
  [7, 'awaiting-payment'],
  [8, 'change-order', true],
  [9, 'end-otp'],
  [10, 'review-form', true],
  [11, 'closed'],
  [16, 'disputed'],
]) {
  await step(`booking-fc${n}-${label}`, async () => {
    await go(`/booking/${seeded('fc', n)}`);
    await page.getByText(/^QS-[0-9A-F]{8} · /).first().waitFor();
    if (n === 1) {
      await visible('Payment pending');
      await visible('Ask support a question');
      if (await page.getByRole('button', { name: 'Call', exact: true }).count()) {
        throw new Error('call button should be hidden until masked calling is available');
      }
    }
    if (n === 10) await visible('Pauses payment to the pro while support reviews');
  });
  if (scrolled) await optional(`booking-fc${n}-scrolled`, () => snapScrolled(`booking-fc${n}-${label}-scrolled`, 900));
}
await step('booking-fc3-cancel-copy', async () => {
  await go(`/booking/${seeded('fc', 3)}`);
  await page.getByText(/^QS-[0-9A-F]{8} · /).first().waitFor();
  await page.getByRole('button', { name: 'Cancel booking', exact: true }).first().click();
  await visible('Cancel this booking?');
  const previewCopy = page.getByText(/(?:You'll be refunded|will be charged)/).last();
  await previewCopy.waitFor({ state: 'visible' });
  const actual = (await previewCopy.innerText()).trim();
  if (!actual.includes('₹')) {
    throw new Error(`expected server cancellation preview to include ₹: ${JSON.stringify({ actual })}`);
  }
  await page.getByRole('button', { name: 'Keep booking', exact: true }).click();
});
await step('booking-chat-send', async () => {
  await go(`/chat/${seeded('fc', 9)}`);
  const box = page.getByLabel('Message', { exact: true }).first();
  await box.waitFor();
  await box.fill(`${QA_MARKER} web chat`);
  await page.getByLabel('Send message').first().click();
  await page.getByText(`${QA_MARKER} web chat`, { exact: true }).first().waitFor();
});
// ---------- Unread: the pro (Ravi, booking fc6) messages the signed-in customer through the API ----------
const FC6 = seeded('fc', 6);
const unreadBody = `${QA_MARKER} unread ${Date.now()}`;
await step('unread-badge-on-booking', async () => {
  const token = await signInAs(RAVI_E2E_PHONE);
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/send_booking_message`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_booking_id: FC6, p_body: unreadBody }),
  });
  if (!res.ok) throw new Error(`send as pro: ${res.status} ${await res.text()}`);
  await go(`/booking/${FC6}`);
  await page.getByLabel(/^Chat with .*, \d+ unread$/).first().waitFor();
});
await step('unread-chat-divider', async () => {
  await go(`/chat/${FC6}`);
  await visible('New messages');
  await page.getByText(unreadBody).first().waitFor();
});
await step('unread-cleared-after-reading', async () => {
  await page.waitForTimeout(2000);
  await go(`/booking/${FC6}`);
  await page.getByLabel(/^Chat with [^,]+$/).first().waitFor();
});
await step('me-customer', async () => {
  await go('/account');
  await visible('Switch to provider mode');
});
await step('coins-wallet', async () => {
  const coinsConfigResponse = page.waitForResponse((response) =>
    response.request().method() === 'POST' && response.url().includes('/rest/v1/rpc/get_coins_config'),
  );
  await go('/account');
  const response = await coinsConfigResponse;
  const config = response.ok() ? await response.json() : null;
  if (config?.coins_earning_enabled === false && config.coins_redemption_enabled === false) {
    skipStep('coins-wallet', 'Earning and redemption are disabled; the wallet entry is correctly hidden.');
    return;
  }
  await page.getByText('Seva Coins', { exact: true }).first().click();
  await page.waitForURL(/\/coins$/);
  await page.locator('text="Seva Coins" >> visible=true').last().waitFor();
  await page.locator('text=/^History$/i >> visible=true').first().waitFor();
});
await optional('me-customer-scrolled', () => snapScrolled('me-customer-scrolled', 900));
await step('info-safety', async () => {
  await go('/info/safety');
  await visible('Safety & booking details');
});

// ---------- Customer, dark mode ----------
await page.emulateMedia({ colorScheme: 'dark' });
for (const [name, path, wait] of [
  ['dark-home', '/', E2E_FLAGS_ON ? 'Home services' : 'Choose a category'],
  ['dark-category', '/category/ac-repair?name=AC%20Repair', null],
  ['dark-provider-detail', `/provider/${RAVI}`, 'Ratings & reviews'],
  ['dark-booking-quote', `/booking/${seeded('fc', 6)}`, null],
  ['dark-bookings', '/bookings', 'My activity'],
  ['dark-location-picker', '/location', 'Saved addresses'],
  ['dark-me-customer', '/account', 'Switch to provider mode'],
]) {
  await step(name, async () => {
    await go(path);
    if (wait) await visible(wait);
    else await page.getByText(/^QS-[0-9A-F]{8} · |verified pros? near|pros nearby yet/).first().waitFor();
    if (name === 'dark-home' && E2E_FLAGS_ON) {
      await page.getByText(/Search services, shops, venues/).first().waitFor({ state: 'visible' });
      const legacyHomeVisible = await page.getByText('Choose a category', { exact: true }).first().isVisible().catch(() => false);
      if (legacyHomeVisible) {
        throw new Error(`dark home_v2 ON still rendered the legacy category header: ${JSON.stringify({
          legacyHomeVisible,
          url: page.url(),
          body: await page.locator('body').innerText(),
        })}`);
      }
    }
  });
}
await optional('dark-home-top-rated', async () => {
  await go('/');
  await page.getByText(TOP_RATED_HOME_TITLE, { exact: true }).first().scrollIntoViewIfNeeded();
  await page.mouse.move(195, 420);
  await page.mouse.wheel(0, 200);
  await snap('dark-home-top-rated');
});
await step('dark-top-rated-see-all', async () => {
  await go('/top-rated');
  await page.getByRole('heading', { name: TOP_RATED_DETAIL_TITLE, exact: true }).first().waitFor({ state: 'visible' });
  await page.getByText(TOP_RATED_RANKING_SUMMARY).first().waitFor({ state: 'visible' });
});
await page.emulateMedia({ colorScheme: 'light' });
await step('me-customer-again', async () => {
  await go('/account');
  await visible('Switch to provider mode');
});

// ---------- Interaction consistency (doc 21): calendar, slot and time pickers ----------
async function cx6At320(fn, pg = page) {
  const original = pg.viewportSize() ?? { width: 393, height: 852 };
  await pg.setViewportSize({ width: 320, height: 844 });
  await pg.waitForTimeout(700);
  try {
    await fn();
  } finally {
    await pg.setViewportSize(original);
    await pg.waitForTimeout(500);
  }
}
// Opens a DateField, proves the CalendarSheet appeared, audits and captures it at 393 and 320 px, then picks a day.
async function cx6Calendar(fieldName, shotName, { fromOffset = 1, pg = page } = {}) {
  await openField(pg, fieldName);
  await assertCalendarOpen(pg);
  await auditSchedule(pg);
  await snap(`${shotName}-393`, pg);
  await cx6At320(async () => {
    await auditSchedule(pg);
    await snap(`${shotName}-320`, pg);
  }, pg);
  const picked = await pickFirstEnabledDay(pg, fromOffset);
  await closeSheet(pg);
  return picked;
}
async function cx6Slots(shotName, { chips = true, pg = page } = {}) {
  await auditSchedule(pg, { chips });
  await snap(`${shotName}-393`, pg);
  await cx6At320(async () => {
    await auditSchedule(pg, { chips });
    await snap(`${shotName}-320`, pg);
  }, pg);
}
// doc 21 "Prices": the screen must render a PriceBreakdown row labelled with a money total.
async function cx6Prices(pg, rowLabel, shotName) {
  const row = pg.getByLabel(rowLabel).locator('visible=true').first();
  await row.scrollIntoViewIfNeeded();
  await row.waitFor({ state: 'visible', timeout: 15000 });
  console.log(`  price row: ${await row.getAttribute('aria-label')}`);
  if (shotName) await snap(`${shotName}-393`, pg);
}
// Local-only fixtures for screens the seeded demo data does not expose to the Ravi/customer E2E identities.
async function cx6Db(sql) {
  if (process.env.DEMO_PROJECT !== '1' || process.env.PROJECT_REF !== 'local' || process.env.SUPABASE_MGMT_URL !== 'http://127.0.0.1:54399') {
    throw new Error('CX6 fixtures are restricted to the disposable local E2E backend');
  }
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error('local Management API token is missing');
  const response = await fetch('http://127.0.0.1:54399/v1/projects/local/database/query', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'quickserve-oorva-private-e2e' },
    body: JSON.stringify({ query: sql }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`local query failed (${response.status}): ${text.slice(0, 300)}`);
  const result = text.trim() ? JSON.parse(text) : [];
  if (result?.error) throw new Error(`local query error: ${JSON.stringify(result.error)}`);
  return result;
}
// Makes Ravi an active manager of a seeded demo provider for the duration of fn; the previous membership is restored.
async function cx6AsManagerOf(ownerId, fn) {
  const previous = await cx6Db(`select role, active from public.business_members where owner_id = '${ownerId}' and member_id = '${RAVI}'`);
  await cx6Db(`insert into public.business_members (owner_id, member_id, role, active) values ('${ownerId}', '${RAVI}', 'manager', true) on conflict (owner_id, member_id) do update set role = 'manager', active = true`);
  try {
    return await fn();
  } finally {
    if (previous[0]) {
      await cx6Db(`update public.business_members set role = '${previous[0].role}', active = ${previous[0].active} where owner_id = '${ownerId}' and member_id = '${RAVI}'`);
    } else {
      await cx6Db(`delete from public.business_members where owner_id = '${ownerId}' and member_id = '${RAVI}'`);
    }
  }
}
// "Owner inputs": with the switches ON there is no typed text input for hours, times or dates.
async function cx6NoTypedScheduleInputs(pg) {
  const count = await pg.getByRole('textbox', { name: /24-hour|YYYY-MM-DD|^(Opens|Closes|From|Until|Date)$/ }).locator('visible=true').count();
  if (count) throw new Error(`${count} typed text input(s) for hours/dates are still visible`);
}
if (BOOKING_SCHEDULE_UX) {
  await step('cx6-book-calendar-and-slots', async () => {
    const raviServices = await asPro(`/rest/v1/provider_services?select=id&provider_id=eq.${RAVI}&active=eq.true&limit=1`, null, 'GET');
    await go(`/book/${raviServices[0].id}`);
    await page.getByRole('button', { name: /^Date, / }).first().waitFor();
    await cx6Calendar(/^Date, /, 'cx6-book-calendar');
    await cx6Slots('cx6-book-slots');
    await cx6Prices(page, /^(To pay now|Total): ₹/, 'cx6-book-prices');
  });
  await step('cx6-package-booking-schedule', async () => {
    await go(`/book/${DEMO_IDS.fixedService}?packageId=${DEMO_IDS.fixedPackage}`);
    await page.getByRole('button', { name: /^Date, / }).first().waitFor();
    await cx6Calendar(/^Date, /, 'cx6-package-calendar');
    await cx6Slots('cx6-package-slots');
    await cx6Prices(page, /^(To pay now|Total): ₹/, 'cx6-package-prices');
  });
  await step('cx6-recurring-new-plan', async () => {
    await go(`/recurring/new/${DEMO_IDS.timeService}?archetype=time_based`);
    await page.getByRole('button', { name: /^Start date, / }).first().waitFor();
    await cx6Calendar(/^Start date, /, 'cx6-recurring-start-date');
    await cx6Slots('cx6-recurring-visit-time');
    const customChip = page.getByText('Choose dates', { exact: true });
    if (!await customChip.count()) {
      console.log('  CX6 recurring-custom-dates: not applicable (the seeded Demo Home Tutor category does not allow the custom-dates frequency)');
      return;
    }
    await customChip.first().click();
    await page.getByRole('button', { name: /^Choose visit dates, / }).first().waitFor();
    await openField(page, /^Choose visit dates, /);
    await assertCalendarOpen(page);
    const firstDay = await pickFirstEnabledDay(page, 1);
    const secondDay = await pickFirstEnabledDay(page, Number(Math.round((new Date(firstDay) - new Date(istKey(0))) / 86400000)) + 1);
    await auditSchedule(page);
    await snap('cx6-recurring-custom-dates-393');
    await cx6At320(async () => {
      await auditSchedule(page);
      await snap('cx6-recurring-custom-dates-320');
    });
    await closeSheet(page);
    if (firstDay === secondDay) throw new Error('multi-select picked the same day twice');
  });
  await step('cx6-sports-venue-contiguous-slots', async () => {
    await go(`/venue/${DEMO_IDS.sportsVenue}`);
    await page.getByText('Choose an activity and slot', { exact: true }).first().waitFor();
    await page.getByRole('button', { name: /^Date, / }).first().waitFor();
    await cx6Calendar(/^Date, /, 'cx6-sports-calendar');
    const chipLocator = page.getByRole('button', { name: /^\d{1,2}(?::\d{2})? [AP]M(?: – |,|$)/ }).locator('visible=true');
    let hasSlots = false;
    for (let offset = 0; offset < 8 && !hasSlots; offset++) {
      if (offset > 0) {
        const day = new Date(Date.now() + 330 * 60000 + offset * 86400000).toISOString().slice(0, 10);
        await chooseSportsDate(page, day, 'cx6-no-legacy-date-button');
      }
      hasSlots = await chipLocator.first().waitFor({ timeout: 4000 }).then(() => true, () => false);
    }
    if (!hasSlots) throw new Error('no sports slots on any of the next 8 days');
    const count = await chipLocator.count();
    let selected = 0;
    for (let i = 0; i < count && selected < 2; i++) {
      const chip = chipLocator.nth(i);
      if (/unavailable|full/.test((await chip.getAttribute('aria-label')) ?? '')) continue;
      await chip.click();
      selected += 1;
    }
    if (selected < 1) throw new Error('no selectable sports slot chip');
    await cx6Slots('cx6-sports-slots');
  });
  await step('cx6-rfq-needed-by', async () => {
    await go('/rfq/new');
    await page.locator('text="Tiles" >> visible=true').last().click();
    await page.getByRole('button', { name: /^Needed-by date, / }).first().waitFor();
    await cx6Calendar(/^Needed-by date, /, 'cx6-rfq-needed-by');
    await page.getByTestId('rfq-needed-by-summary').first().waitFor();
  });
  await step('cx6-request-new-date', async () => {
    const cats = await asPro(`/rest/v1/categories?select=id,name&archetype=eq.proposal&active=eq.true&limit=1`, null, 'GET');
    if (!cats[0]) throw new Error('no active proposal-archetype category is visible');
    await go(`/request/new?categoryId=${cats[0].id}&name=${encodeURIComponent(cats[0].name)}`);
    const field = /^(Event date|Deliver by), /;
    await page.getByRole('button', { name: field }).locator('visible=true').first().waitFor({ timeout: 15000 });
    await cx6Calendar(field, 'cx6-request-new-date');
    await auditSchedule(page);
    await snap('cx6-request-new-date-picked-393');
  });
  await step('cx6-sports-checkout-prices', async () => {
    const id = sportsScenarioBookingId;
    const [before] = await cx6Db(`select status, payment_mode, customer_fee_paise, total_paise, pay_by, hold_expires_at from public.sports_bookings where id = '${id}'`);
    if (!before) throw new Error('sports scenario booking row not found');
    try {
      await cx6Db(`update public.sports_bookings set status = 'awaiting_payment', payment_mode = 'online', customer_fee_paise = 2900, total_paise = price_paise + 2900, pay_by = now() + interval '1 hour', hold_expires_at = now() + interval '1 hour' where id = '${id}'`);
      await go(`/sports-checkout/${id}`);
      await cx6Prices(page, /^Total: ₹/, 'cx6-sports-checkout-prices');
      await cx6At320(async () => {
        await snap('cx6-sports-checkout-prices-320');
      });
    } finally {
      const nullable = (v) => (v == null ? 'null' : `'${v}'`);
      await cx6Db(`update public.sports_bookings set status = '${before.status}', payment_mode = '${before.payment_mode}', customer_fee_paise = ${before.customer_fee_paise}, total_paise = ${before.total_paise ?? 'null'}, pay_by = ${nullable(before.pay_by)}, hold_expires_at = ${nullable(before.hold_expires_at)} where id = '${id}'`);
    }
  });
  await go('/account');
}

// ---------- Provider ----------
await step('switch-to-provider', async () => {
  await page.getByText('Switch to provider mode', { exact: true }).click();
  await page.waitForURL(/\/dashboard$/);
  await page.getByText(/^You're (?:marked )?(online|offline)$/).filter({ visible: true }).first().waitFor();
  await assertBrandAppearance('provider');
});
await step('dashboard-next-job', async () => {
  await visible('Next job');
  await page.getByText(/^You're (?:marked )?(online|offline)$/).filter({ visible: true }).first().waitFor();
});
await optional('dashboard-scrolled', () => snapScrolled('dashboard-scrolled', 700));
await step('earnings', async () => {
  await go('/earnings');
  await visible('Earnings');
  await page.getByText(/\d+% commission/).last().waitFor({ state: 'visible' });
});
await optional('earnings-scrolled', () => snapScrolled('earnings-scrolled', 700));
for (const [n, label] of [
  [1, 'request'],
  [3, 'accepted'],
  [6, 'completion-code'],
]) {
  await step(`provider-booking-fb${n}-${label}`, async () => {
    await go(`/booking/${seeded('fb', n)}`);
    await page.getByText(/^QS-[0-9A-F]{8} · /).first().waitFor();
  });
}
await step('provider-booking-fb4', async () => {
  await go(`/booking/${seeded('fb', 4)}`);
  await page.getByText(/^QS-[0-9A-F]{8} · /).first().waitFor();
});
let demoQuoteProviderReady = false;
const inspectQuotePath = `/quote/${INSPECT_QUOTE_BOOKING_ID}?changeOrder=0`;
const demoQuoteContext = await browser.newContext({
  ...devices['iPhone 15'],
  geolocation: { latitude: 16.4995, longitude: 80.656 },
  permissions: ['geolocation'],
  timezoneId: 'Asia/Kolkata',
});
const demoQuotePage = await demoQuoteContext.newPage();
demoQuotePage.setDefaultTimeout(20000);
demoQuotePage.on('pageerror', (e) => pageErrors.push(`[quote provider ${demoQuotePage.url()}] ${e.message}`));
demoQuotePage.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(`[quote provider ${demoQuotePage.url()}] ${m.text()}`);
});
recordHttpFailures('quote provider', demoQuotePage);
await step('quote-editor-demo-provider-login', async () => {
  await goOn(demoQuotePage, '/login');
  // Reuse the workflow-authorized Ravi identity and share the API/UI OTP cooldown bucket.
  await sendOtpFromUi(demoQuotePage, phoneKey(RAVI_E2E_PHONE), 'signInAs');
  await demoQuotePage.getByLabel('6-digit verification code').fill(OTP);
  await demoQuotePage.waitForURL((url) => new URL(url).pathname === '/dashboard');
  await demoQuotePage.getByText(/New requests|Active jobs|Waiting for requests|You're offline|You're marked|Marketplace status/).first().waitFor();
  demoQuoteProviderReady = true;
}, demoQuotePage);
await step('quote-editor-seed-all-services-inspect-quote', async () => {
  if (!demoQuoteProviderReady) {
    skipStep('quote-editor-seed-all-services-inspect-quote', 'Seeded AC repair quote-provider login did not complete.');
    return;
  }
  await goOn(demoQuotePage, inspectQuotePath);
  await demoQuotePage.getByText(/^(Send to customer|Send quote( · .+)?)$/).first().waitFor();
  await demoQuotePage.getByText('Add from my rate card', { exact: true }).first().waitFor();
  const lineTitles = await demoQuotePage.getByLabel(/^Line \d+ description$/).evaluateAll((els) => els.map((e) => e.value));
  if (!lineTitles.includes('Synthetic capacitor') || !lineTitles.includes('Protective cleaning consumables')) {
    throw new Error(`seeded itemized quote lines were not loaded: ${JSON.stringify({ bookingId: INSPECT_QUOTE_BOOKING_ID, lineTitles })}`);
  }
}, demoQuotePage);
await step('quote-editor-rate-card-pick', async () => {
  if (!demoQuoteProviderReady) {
    skipStep('quote-editor-rate-card-pick', 'Seeded AC repair quote-provider login did not complete.');
    return;
  }
  await demoQuotePage.getByLabel(/^Add Gas refill \(split AC\), /).first().click();
  await demoQuotePage.getByLabel('Line 1 description').first().waitFor();
  const values = await demoQuotePage.getByLabel(/^Line \d+ description$/).evaluateAll((els) => els.map((e) => e.value));
  if (!values.includes('Gas refill (split AC)')) throw new Error(`seeded rate-card item was not added: ${JSON.stringify({ values })}`);
  await demoQuotePage.getByText(/^(You receive|Breakdown)$/).first().waitFor();
}, demoQuotePage);
await optional('quote-editor-scrolled', async () => {
  if (!demoQuoteProviderReady) return;
  await demoQuotePage.mouse.move(195, 420);
  await demoQuotePage.mouse.wheel(0, 900);
  await demoQuotePage.waitForTimeout(400);
  await snap('quote-editor-scrolled', demoQuotePage);
});
if (BOOKING_SCHEDULE_UX) {
  const ravi = demoQuotePage;
  const requireRavi = () => {
    if (!demoQuoteProviderReady) throw new Error('CX6 provider steps need the seeded Ravi login');
  };
  await step('cx6-quote-price-breakdown', async () => {
    requireRavi();
    await goOn(ravi, inspectQuotePath);
    await ravi.getByText(/^(Send to customer|Send quote( · .+)?)$/).first().waitFor();
    await cx6Prices(ravi, /^(Labour|Add-ons only|Quote total|Add-on total|To pay now|Total): ₹/, 'cx6-quote-price-breakdown');
    await ravi.getByText(/^(Send quote|Send add-ons|Send change order)( · ₹.+)?$/).first().waitFor();
    await auditSchedule(ravi);
    await cx6At320(async () => {
      await auditSchedule(ravi);
      await snap('cx6-quote-price-breakdown-320', ravi);
    }, ravi);
  });
  await step('cx6-provider-recurring-reschedule', async () => {
    requireRavi();
    await cx6AsManagerOf(seededDemoId('provider:demo-home-tutor'), async () => {
      await goOn(ravi, `/recurring/provider/${DEMO_IDS.recurringPlan}`);
      const reschedule = ravi.getByText('Request reschedule', { exact: true }).locator('visible=true').first();
      await reschedule.waitFor({ timeout: 20000 });
      await reschedule.click();
      const field = /^New date/;
      await ravi.getByRole('button', { name: field }).locator('visible=true').first().waitFor({ timeout: 10000 });
      await cx6Calendar(field, 'cx6-recurring-reschedule', { pg: ravi });
      await cx6Slots('cx6-recurring-reschedule-time', { pg: ravi });
    });
  });
  await step('cx6-proposal-compose-deliver-by', async () => {
    requireRavi();
    const providerId = seededDemoId('provider:candid-photographer');
    const requestId = seededDemoId('e2e:request:candid-photographer');
    const [flag] = await cx6Db(`select enabled from public.feature_flags where key = 'creator_delivery_deadline'`);
    if (!flag) throw new Error('creator_delivery_deadline switch is missing');
    await cx6Db(`update public.feature_flags set enabled = true, updated_at = now() where key = 'creator_delivery_deadline'`);
    try {
      await cx6AsManagerOf(providerId, async () => {
        await goOn(ravi, `/proposal/compose/${requestId}`);
        const field = /^I will deliver by, /;
        await ravi.getByRole('button', { name: field }).locator('visible=true').first().waitFor({ timeout: 20000 });
        await cx6Calendar(field, 'cx6-proposal-deliver-by', { pg: ravi });
        await auditSchedule(ravi);
        await snap('cx6-proposal-deliver-by-picked-393', ravi);
      });
    } finally {
      await cx6Db(`update public.feature_flags set enabled = ${flag.enabled}, updated_at = now() where key = 'creator_delivery_deadline'`);
    }
  });
  await step('cx6-venue-owner-hours-price-block', async () => {
    requireRavi();
    const [original] = await cx6Db(`select owner_id from public.sports_venues where id = '${DEMO_IDS.sportsVenue}'`);
    if (!original) throw new Error('demo sports venue not found');
    try {
      await cx6Db(`update public.sports_venues set owner_id = '${RAVI}' where id = '${DEMO_IDS.sportsVenue}'`);
      await goOn(ravi, '/sports/manage');
      await ravi.waitForTimeout(3000);
      console.log('  venue-owner screen: ' + (await ravi.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 900));
      await snap('cx6-venue-owner-manage-393', ravi);
      await ravi.getByRole('button', { name: /^Select venue / }).locator('visible=true').first().click();
      const edit = ravi.getByRole('button', { name: /^Edit .+ resource .+, \d+ minute slot$/ }).locator('visible=true').first();
      await edit.scrollIntoViewIfNeeded({ timeout: 20000 });
      await edit.click();
      const closed = ravi.getByText('Closed — tap to set hours', { exact: true }).locator('visible=true').first();
      if (await closed.count()) await closed.click();
      const opens = ravi.getByRole('button', { name: /^Opens, / }).locator('visible=true').first();
      await opens.scrollIntoViewIfNeeded();
      await opens.waitFor({ timeout: 10000 });
      await cx6NoTypedScheduleInputs(ravi);
      await openField(ravi, /^Opens, /);
      await assertTimeSheetOpen(ravi);
      await auditSchedule(ravi);
      await snap('cx6-venue-owner-hours-timefield-393', ravi);
      await closeSheet(ravi);
      await auditSchedule(ravi);
      await snap('cx6-venue-owner-hours-393', ravi);
      await cx6At320(async () => {
        await auditSchedule(ravi);
        await snap('cx6-venue-owner-hours-320', ravi);
      }, ravi);
      const priceFrom = ravi.getByRole('button', { name: /^From, / }).locator('visible=true').first();
      await priceFrom.scrollIntoViewIfNeeded();
      await openField(ravi, /^From, /);
      await assertTimeSheetOpen(ravi);
      await snap('cx6-venue-owner-price-timefield-393', ravi);
      await closeSheet(ravi);
      const blockDate = ravi.getByRole('button', { name: /^Date, / }).locator('visible=true').last();
      await blockDate.scrollIntoViewIfNeeded();
      await cx6Calendar(/^Date, /, 'cx6-venue-owner-block-date', { pg: ravi });
      await cx6NoTypedScheduleInputs(ravi);
    } finally {
      await cx6Db(`update public.sports_venues set owner_id = '${original.owner_id}' where id = '${DEMO_IDS.sportsVenue}'`);
    }
  });
}if (demoQuoteProviderReady) await demoQuotePage.emulateMedia({ colorScheme: 'dark' });
await step('dark-quote-editor-seed-all-services', async () => {
  if (!demoQuoteProviderReady) {
    skipStep('dark-quote-editor-seed-all-services', 'Seeded AC repair quote-provider login did not complete.');
    return;
  }
  await goOn(demoQuotePage, inspectQuotePath);
  await demoQuotePage.getByText(/^(Send to customer|Send quote( · .+)?)$/).first().waitFor();
  await demoQuotePage.getByText('Add from my rate card', { exact: true }).first().waitFor();
}, demoQuotePage);
await demoQuotePage.emulateMedia({ colorScheme: 'light' });
if (PRIVATE_LOCAL_E2E && E2E_FLAGS_ON) {
  const o25MemberContext = await browser.newContext({
    ...devices['iPhone 15'],
    geolocation: { latitude: 16.4995, longitude: 80.656 },
    permissions: ['geolocation'],
    timezoneId: 'Asia/Kolkata',
  });
  const o25MemberPage = await o25MemberContext.newPage();
  o25MemberPage.setDefaultTimeout(20000);
  o25MemberPage.on('pageerror', (e) => pageErrors.push(`[O25 member ${o25MemberPage.url()}] ${e.message}`));
  o25MemberPage.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`[O25 member ${o25MemberPage.url()}] ${m.text()}`);
  });
  recordHttpFailures('O25 member', o25MemberPage);

  await step('ID-MJOB-WEB-REMOTE-CANCEL-SAME-PK', async () => {
    if (!demoQuoteProviderReady) throw new Error('O25 browser case requires the seeded Ravi owner login');

    const bookingId = FC6;
    const ownerId = RAVI;
    const memberId = '22222222-2222-2222-2222-222222222222';
    const sqlLiteral = (value) => `'${String(value).replaceAll("'", "''")}'`;
    const sqlUuid = (value) => `${sqlLiteral(value)}::uuid`;
    const privateQuery = async (query) => {
      if (
        !PRIVATE_LOCAL_E2E
        || process.env.DEMO_PROJECT !== '1'
        || process.env.PROJECT_REF !== 'local'
        || process.env.SUPABASE_MGMT_URL !== 'http://127.0.0.1:54399'
      ) {
        throw new Error('O25 fixture management is restricted to the disposable local E2E backend');
      }
      const token = process.env.SUPABASE_ACCESS_TOKEN;
      if (!token) throw new Error('Local Management API token is missing');
      const response = await fetch('http://127.0.0.1:54399/v1/projects/local/database/query', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'quickserve-oorva-private-e2e',
        },
        body: JSON.stringify({ query }),
      });
      const responseText = await response.text();
      if (!response.ok) {
        throw new Error(`Local database query failed (${response.status}): ${responseText.slice(0, 500)}`);
      }
      let result = [];
      if (responseText.trim()) {
        try {
          result = JSON.parse(responseText);
        } catch {
          throw new Error('Local Management API returned invalid JSON');
        }
      }
      if (result?.error || (Array.isArray(result) && result.some((row) => row?.error))) {
        throw new Error(`Local database query returned an error: ${JSON.stringify(result?.error ?? result)}`);
      }
      return result;
    };
    const accessToken = async (target) => target.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        try {
          const value = JSON.parse(localStorage.getItem(key) ?? 'null');
          if (typeof value?.access_token === 'string') return value.access_token;
        } catch {
          // Ignore non-JSON local-storage values.
        }
      }
      return null;
    });
    const jwtSubject = (token) => {
      const payload = token.split('.')[1];
      if (!payload) throw new Error('Authenticated E2E session token has no payload');
      const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (typeof claims.sub !== 'string') throw new Error('Authenticated E2E session has no subject');
      return claims.sub;
    };

    let previousMembership = [];
    let membershipChanged = false;
    try {
      const customerToken = await accessToken(page);
      if (!customerToken) throw new Error('Customer session is missing from the primary E2E page');
      const customerId = jwtSubject(customerToken);
      const bookingRows = await privateQuery(
        `select id::text, customer_id::text, provider_id::text, status::text as status `
        + `from public.bookings where id = ${sqlUuid(bookingId)}`,
      );
      if (
        !Array.isArray(bookingRows)
        || bookingRows.length !== 1
        || bookingRows[0].provider_id !== ownerId
        || bookingRows[0].customer_id !== customerId
      ) {
        throw new Error(`O25 fixture actor/booking mismatch: ${JSON.stringify({ bookingId, customerId, bookingRows })}`);
      }
      const flagRows = await privateQuery(
        "select enabled from public.feature_flags where key = 'merchant_staff'",
      );
      if (flagRows.length !== 1 || flagRows[0].enabled !== true) {
        throw new Error(`merchant_staff must be enabled in the private E2E stack: ${JSON.stringify(flagRows)}`);
      }
      previousMembership = await privateQuery(
        `select role, active from public.business_members `
        + `where owner_id = ${sqlUuid(ownerId)} and member_id = ${sqlUuid(memberId)}`,
      );
      await privateQuery(
        `update public.bookings set status = 'accepted', scheduled_at = now() + interval '1 day', `
        + `accepted_at = coalesce(accepted_at, now()), updated_at = now() where id = ${sqlUuid(bookingId)}`,
      );
      await privateQuery(
        `insert into public.business_members (owner_id, member_id, role, active) `
        + `values (${sqlUuid(ownerId)}, ${sqlUuid(memberId)}, 'staff', true) `
        + `on conflict (owner_id, member_id) do update set role = 'staff', active = true`,
      );
      membershipChanged = true;
      const preparedRows = await privateQuery(
        `select status::text as status from public.bookings where id = ${sqlUuid(bookingId)}`,
      );
      if (preparedRows.length !== 1 || preparedRows[0].status !== 'accepted') {
        throw new Error(`O25 booking fixture was not accepted: ${JSON.stringify(preparedRows)}`);
      }

      await goOn(demoQuotePage, `/merchant-job/${bookingId}`);
      await demoQuotePage.getByText(/accepted|confirmed/i).first().waitFor({ state: 'visible' });
      const ownerCancel = demoQuotePage.getByRole('button', { name: /can't attend/i }).first();
      await ownerCancel.waitFor({ state: 'visible' });
      if (!await ownerCancel.isEnabled()) throw new Error('Provider owner cancellation action was disabled for an accepted booking');
      await snap('ID-T09-owner-action-before-cancel', demoQuotePage);

      await goOn(o25MemberPage, '/login');
      await sendOtpFromUi(o25MemberPage, phoneKey('+919000000102'), 'O25 team member');
      await o25MemberPage.getByLabel('6-digit verification code').fill(OTP);
      await o25MemberPage.waitForURL((url) => new URL(url).pathname === '/dashboard');
      const stateRequestPromise = o25MemberPage.waitForRequest((request) =>
        request.url().includes(bookingId) || (request.postData() ?? '').includes(bookingId),
      );
      await goOn(o25MemberPage, `/merchant-job/${bookingId}`);
      const stateRequest = await stateRequestPromise;
      if (!o25MemberPage.url().endsWith(`/merchant-job/${bookingId}`)) {
        throw new Error(`O25 member route changed unexpectedly: ${JSON.stringify({ bookingId, url: o25MemberPage.url() })}`);
      }
      if (!stateRequest.url().includes(bookingId) && !(stateRequest.postData() ?? '').includes(bookingId)) {
        throw new Error(`O25 member booking read did not use the shared booking PK: ${JSON.stringify({
          bookingId,
          requestUrl: stateRequest.url(),
          requestBody: stateRequest.postData(),
        })}`);
      }
      await o25MemberPage.getByText(/accepted|confirmed/i).first().waitFor({ state: 'visible' });
      await o25MemberPage.getByText(unreadBody, { exact: true }).first().waitFor({ state: 'visible' });
      const exposedOwnerActions = await o25MemberPage.getByRole('button').evaluateAll((buttons) =>
        buttons
          .map((button) => `${button.getAttribute('aria-label') ?? ''} ${button.textContent ?? ''}`.trim())
          .filter((name) => /cancel|no.?show|can't attend/i.test(name)),
      );
      if (exposedOwnerActions.length) {
        throw new Error(`Team member was shown owner-only actions: ${JSON.stringify({ bookingId, exposedOwnerActions })}`);
      }
      await snap('ID-T09-member-before-cancel', o25MemberPage);

      const memberToken = await accessToken(o25MemberPage);
      if (!memberToken) throw new Error('Team-member session is missing from the O25 browser context');
      const deniedResponse = await fetch(`${SUPABASE_URL}/rest/v1/rpc/provider_cancel_booking`, {
        method: 'POST',
        headers: { apikey: ANON, Authorization: `Bearer ${memberToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          p_booking_id: bookingId,
          p_reason: 'provider_cancellation',
          p_note: null,
        }),
      });
      const deniedBody = await deniedResponse.text();
      if (deniedResponse.ok) {
        throw new Error(`Team-member provider cancellation unexpectedly succeeded: ${JSON.stringify({
          bookingId,
          status: deniedResponse.status,
          body: deniedBody.slice(0, 500),
        })}`);
      }
      if (!/only (?:the )?provider|not authorized|unauthorized|permission|forbidden/i.test(deniedBody)) {
        throw new Error(`Team-member provider cancellation failed for an unexpected reason: ${JSON.stringify({
          bookingId,
          status: deniedResponse.status,
          body: deniedBody.slice(0, 500),
        })}`);
      }
      const afterDeniedRows = await privateQuery(
        `select status::text as status from public.bookings where id = ${sqlUuid(bookingId)}`,
      );
      if (afterDeniedRows.length !== 1 || afterDeniedRows[0].status !== 'accepted') {
        throw new Error(`Unauthorized member action changed booking state: ${JSON.stringify(afterDeniedRows)}`);
      }

      await go(`/booking/${bookingId}`);
      await page.getByText(/accepted|confirmed/i).first().waitFor({ state: 'visible' });
      const cancelResponsePromise = page.waitForResponse((response) =>
        response.request().method() === 'POST'
        && new URL(response.url()).pathname.endsWith('/rest/v1/rpc/cancel_booking'),
      );
      await page.getByRole('button', { name: 'Cancel booking', exact: true }).first().click();
      await visible('Cancel this booking?');
      await page.getByRole('button', { name: 'Cancel booking', exact: true }).last().click();
      const cancelResponse = await cancelResponsePromise;
      if (!cancelResponse.ok()) {
        throw new Error(`Customer cancellation failed (${cancelResponse.status()}): ${(await cancelResponse.text()).slice(0, 500)}`);
      }

      await o25MemberPage.getByText(/cancelled/i).first().waitFor({ state: 'visible' });
      await o25MemberPage.getByText(/chat (?:is )?closed/i).first().waitFor({ state: 'visible' });
      const composer = o25MemberPage.getByLabel('Message', { exact: true });
      if (await composer.count() && await composer.isEnabled()) {
        throw new Error('Team-member message composer remained enabled after cancellation');
      }
      const sendButton = o25MemberPage.getByRole('button', { name: /send/i });
      if (await sendButton.count() && await sendButton.first().isEnabled()) {
        throw new Error('Team-member Send action remained enabled after cancellation');
      }
      await o25MemberPage.getByText(unreadBody, { exact: true }).first().waitFor({ state: 'visible' });
      await snap('ID-T09-member-after-cancel', o25MemberPage);
    } finally {
      if (membershipChanged) {
        if (previousMembership.length) {
          const previousRole = sqlLiteral(previousMembership[0].role);
          const previousActive = previousMembership[0].active ? 'true' : 'false';
          await privateQuery(
            `update public.business_members set role = ${previousRole}, active = ${previousActive} `
            + `where owner_id = ${sqlUuid(ownerId)} and member_id = ${sqlUuid(memberId)}`,
          );
        } else {
          await privateQuery(
            `delete from public.business_members where owner_id = ${sqlUuid(ownerId)} `
            + `and member_id = ${sqlUuid(memberId)}`,
          );
        }
      }
    }
  }, o25MemberPage);
  await o25MemberContext.close();
}
// The later UX capture pages run as a customer/admin, where /dashboard redirects to home; capture the real provider
// dashboard here with the seeded provider session instead.
const providerDashboardTexts = /New requests|Active jobs|Waiting for requests|You're offline|You're marked/;
const captureProviderDashboard = async (name, apply, restore) => {
  if (!demoQuoteProviderReady) throw new Error('seeded provider session is not available');
  await goOn(demoQuotePage, '/dashboard');
  if (new URL(demoQuotePage.url()).pathname !== '/dashboard') {
    throw new Error(`expected /dashboard, got ${new URL(demoQuotePage.url()).pathname}`);
  }
  await demoQuotePage.getByText(providerDashboardTexts).first().waitFor();
  await apply();
  try {
    await snap(name, demoQuotePage);
  } finally {
    await restore();
  }
};
const demoQuoteViewport = demoQuotePage.viewportSize();
await optional('ux-320-dashboard', () => captureProviderDashboard(
  'ux-320-dashboard',
  () => demoQuotePage.setViewportSize({ width: 320, height: 844 }),
  () => demoQuotePage.setViewportSize(demoQuoteViewport),
));
await optional('ux-200-text-dashboard', () => captureProviderDashboard(
  'ux-200-text-dashboard',
  () => demoQuotePage.evaluate(() => { document.documentElement.style.zoom = '2'; }),
  () => demoQuotePage.evaluate(() => { document.documentElement.style.zoom = ''; }),
));
await demoQuoteContext.close();
await step('job-history', async () => {
  await go('/jobs');
  await visible('Job history');
});
// Provider onboarding v2 (docs/08): an already-submitted provider resumes at the review step; sections are editable.
await step('onboarding-resume-review', async () => {
  await go('/onboarding');
  await visible('Your profile');
  await page.getByText(/^Profile \d+% complete$/).first().waitFor();
});
await step('provider-profile-hub', async () => {
  await go('/provider-profile');
  await visible('Profile strength');
  await visible('Holiday mode');
});
for (const [section, title] of [
  ['basics', 'Tell customers about you'],
  ['services', 'Services & skills'],
  ['area', 'Where do you work?'],
  ['hours', 'When can you work?'],
  ['portfolio', 'Your work, links & credentials'],
  ['payouts', 'Payouts & verification'],
]) {
  await step(`provider-profile-${section}`, async () => {
    await go(`/provider-profile/${section}`);
    await page.getByText(title, { exact: true }).first().waitFor();
  });
}
await step('provider-profile-preview', async () => {
  await go('/provider-profile');
  await page.getByText('Preview', { exact: true }).first().click();
  await page.getByText(/^This is how customers (will )?see your profile/).first().waitFor();
});
await step('me-provider', async () => {
  await go('/pro-account');
  await visible('Switch to customer mode');
  await visible('My services');
  await page.getByLabel(/^Edit (AC repair|Electrician)$/i).first().waitFor();
});
await step('provider-profile-editor-back-to-hub', async () => {
  await page.getByText('Provider profile', { exact: true }).click();
  await page.waitForURL((u) => new URL(u).pathname === '/provider-profile');
  await page.getByText('Service area', { exact: true }).click();
  await visible('Where do you work?');
  await page.getByLabel('Go back').last().click();
  await page.waitForURL((u) => new URL(u).pathname === '/provider-profile');
  await visible('Profile strength');
  await page.getByLabel('Go back').last().click();
  await page.waitForURL((u) => new URL(u).pathname === '/pro-account');
  await visible('My services');
});
await optional('me-provider-scrolled', () => snapScrolled('me-provider-scrolled', 800));

// ---------- Provider, dark mode ----------
await page.emulateMedia({ colorScheme: 'dark' });
for (const [name, path, wait] of [
  ['dark-dashboard', '/dashboard', null],
  ['dark-earnings', '/earnings', 'Earnings'],
  ['dark-me-provider', '/pro-account', 'Switch to customer mode'],
  ['dark-provider-booking-fb4', `/booking/${seeded('fb', 4)}`, null],
]) {
  await step(name, async () => {
    await go(path);
    if (wait) await visible(wait);
    else await page.getByText(/^QS-[0-9A-F]{8} · |New requests|Active jobs|^You're (?:marked )?(?:online|offline)$/).filter({ visible: true }).first().waitFor();
  });
}
await page.emulateMedia({ colorScheme: 'light' });
await step('me-provider-light', async () => {
  await go('/pro-account');
  await visible('Switch to customer mode');
});

// ---------- Logout from the provider side ----------
await step('logout-confirm', async () => {
  await page.getByText('Log out', { exact: true }).first().click();
  await visible('Log out?');
});
await step('logout-login-screen', async () => {
  await page.getByText('Log out', { exact: true }).last().click();
  await page.getByLabel('Mobile number, India plus 91').waitFor();
  const path = new URL(page.url()).pathname;
  if (!/\/login$/.test(path)) throw new Error(`expected /login, got ${path}`);
});
await step('after-logout-deep-link', async () => {
  await go('/dashboard');
  await page.getByLabel('Mobile number, India plus 91').waitFor();
});

// ---------- Provider signup/onboarding or returning-provider dashboard verification (docs/08) ----------
// A 1x1 PNG is enough: the app resizes it client-side before uploading to the public avatars/portfolio buckets.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function chooseImage(trigger) {
  const chooser = page.waitForEvent('filechooser', { timeout: 15000 });
  // Without this, a failed trigger leaves the chooser rejection unhandled and crashes the whole run.
  chooser.catch(() => undefined);
  await trigger();
  await (await chooser).setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG });
}
let newProReturningProvider = false;
const skipOnboardingStepForReturningProvider = (name) => {
  if (!newProReturningProvider) return false;
  skipStep(name, 'Returning provider onboarding cannot be replayed.');
  return true;
};
await step('new-pro-login', async () => {
  await go('/login');
  await sendOtpFromUi(page, NEW_PRO_PHONE, 'new-provider');
  await page.getByLabel('6-digit verification code').fill(OTP);
  const destination = await Promise.race([
    page.waitForURL((url) => new URL(url).pathname === '/dashboard').then(() => 'dashboard'),
    visible(ROLE_WELCOME_TEXT).then(() => 'role'),
  ]);
  if (destination === 'role') await assertBrandAppearance('welcome');
  if (destination === 'dashboard') {
    newProReturningProvider = true;
    console.log('  Returning provider detected after login; onboarding form steps will be skipped.');
  }
});
await step('new-pro-role', async () => {
  if (newProReturningProvider) {
    console.log('  Returning provider is already on /dashboard; the role screen is not shown.');
    return;
  }
  await optional('name', () => page.getByLabel('Your name').first().fill('Kiran Test Pro', { timeout: 3000 }));
  await page.getByLabel(/^I provide services\./).first().click();
  const existingProvider = await currentUserRpc('get_my_provider');
  console.log(`  get_my_provider: ${existingProvider ? 'provider exists' : 'no provider record'}`);
  if (existingProvider) {
    newProReturningProvider = true;
    await page.reload();
    await go('/account');
    await visible('Manage jobs and earnings');
    await page.getByText('Switch to provider mode', { exact: true }).first().click();
    await page.waitForURL((url) => new URL(url).pathname === '/dashboard');
    console.log('  Returning provider confirmed by get_my_provider and switched through the account UI.');
    return;
  }
  await currentUserRpc('save_provider_basics', {
    p_full_name: 'Kiran Test Pro',
    p_avatar_url: null,
    p_gender: null,
    p_languages: ['English'],
    p_years_experience: 6,
    p_bio: 'AC technician for 6 years. Split and window AC service, gas refills and installations.',
  });
  console.log('  Provider role initialized through save_provider_basics RPC.');
  if (!(await currentUserRpc('get_my_provider'))) {
    throw new Error('save_provider_basics completed but get_my_provider still returned no provider record.');
  }
  await page.reload();
  await go('/onboarding');
  await visible('Tell customers about you');
});
await step('new-pro-basics', async () => {
  if (skipOnboardingStepForReturningProvider('new-pro-basics')) return;
  await chooseImage(async () => {
    await page.getByLabel('Change profile photo').first().click();
    await page.getByText('Choose from gallery', { exact: true }).first().click();
  });
  const name = page.getByLabel('Full name').first();
  if (!(await name.inputValue())) await name.fill('Kiran Test Pro');
  await page.getByText('Telugu', { exact: true }).first().click();
  await page.getByLabel('Short bio').first().fill('AC technician for 6 years. Split and window AC service, gas refills and installations.');
  await page.getByText('Save & continue', { exact: true }).first().click();
  await visible('Services & skills');
});
await step('new-pro-services', async () => {
  if (skipOnboardingStepForReturningProvider('new-pro-services')) return;
  // Oorva keeps the editor closed once a service exists; a re-run may already have the AC Repair card saved with these prices.
  const savedCard = page.getByText(/^Visit ₹199 · Labour ₹499\/job$/).first();
  const alreadySaved = await savedCard.waitFor({ timeout: 5000 }).then(() => true, () => false);
  if (!alreadySaved) {
    // Oorva opens the category editor by itself when the provider has no services yet; the add button only exists once one is saved.
    const categoryRadio = page.getByRole('radio', { name: /^AC repair/i }).first();
    if (!(await categoryRadio.waitFor({ timeout: 5000 }).then(() => true, () => false))) {
      await page.getByRole('button', { name: /^(Add another service|Add a service)$/ }).first().click();
    }
    await categoryRadio.click();
    await page.getByText('Next', { exact: true }).click();
    await page.getByText('Step 2 of 6').waitFor();
    await optional('specialisation', () => page.getByText('Select all', { exact: true }).first().click({ timeout: 3000 }));
    await page.getByText('Next', { exact: true }).click();
    await page.getByText('Step 3 of 6').waitFor();
    await page.getByText('Next', { exact: true }).click();
    await page.getByText('Step 4 of 6').waitFor();
    await page.getByLabel('Visit fee in rupees').first().fill('199');
    await page.getByLabel('Labour rate per job in rupees').first().fill('499');
    await page.getByText('Next', { exact: true }).click();
    await page.getByText('Step 5 of 6').waitFor();
    await page.getByText('Next', { exact: true }).click();
    await page.getByText('Step 6 of 6').waitFor();
    await page.getByText(/^Save (service|changes)$/).first().click();
    await savedCard.waitFor();
  } else {
    console.log('  AC Repair service already saved with the test rate card; editor not reopened.');
  }
  // Legacy footer says "Continue"; the Oorva footer says "Done".
  await page.getByRole('button', { name: /^(Done|Continue)$/ }).first().click();
  await visible('Where do you work?');
});
await step('new-pro-area', async () => {
  if (skipOnboardingStepForReturningProvider('new-pro-area')) return;
  await page.getByText('Use my current location', { exact: true }).first().click();
  await page.getByText(/^Covers about /).first().waitFor();
  const city = page.getByLabel('City').first();
  if (!(await city.inputValue())) await city.fill('Vijayawada');
  await page.getByText('8 km', { exact: true }).first().click();
  await page.getByText('Save & continue', { exact: true }).first().click();
  await visible('When can you work?');
});
await step('new-pro-hours', async () => {
  if (skipOnboardingStepForReturningProvider('new-pro-hours')) return;
  await page.getByText('Mon–Sat, 9 am–7 pm', { exact: true }).first().click();
  await page.getByText(/9 am–7 pm/).first().waitFor();
  await page.getByText('Save & continue', { exact: true }).first().click();
  await visible('Your work, links & credentials');
});
await step('new-pro-portfolio', async () => {
  if (skipOnboardingStepForReturningProvider('new-pro-portfolio')) return;
  await chooseImage(async () => {
    await page.getByText('Add work photo', { exact: true }).first().click();
    await page.getByText('Choose from gallery', { exact: true }).first().click();
  });
  await page.getByText('Work photos (1/12)', { exact: true }).first().waitFor();
  await page.getByText('Continue', { exact: true }).first().click();
  await visible('Payouts & verification');
});
await step('new-pro-payouts', async () => {
  if (skipOnboardingStepForReturningProvider('new-pro-payouts')) return;
  // Razorpay Route / RazorpayX are not enabled on the test account yet: the function must answer with the
  // "temporarily unavailable" state instead of failing, and onboarding continues.
  await page.getByLabel('Name as on PAN / bank account', { exact: true }).first().fill('KIRAN TEST PRO');
  await page.getByLabel('PAN', { exact: true }).first().fill('ABCPK1234F');
  await page.getByLabel('Email', { exact: true }).first().fill('kiran.e2e@example.com');
  await page.getByLabel('Bank account number', { exact: true }).first().fill('123456789012');
  await page.getByLabel('Re-enter account number', { exact: true }).first().fill('123456789012');
  await page.getByLabel('IFSC', { exact: true }).first().fill('HDFC0000001');
  await page.getByText('Verify & save', { exact: true }).first().click();
  await page.getByText(/temporarily unavailable|Verifying|Verified/).first().waitFor({ timeout: 45000 });
  await page.getByText('Continue', { exact: true }).first().click();
  await visible('Review & submit');
});
await step('new-pro-submit', async () => {
  if (skipOnboardingStepForReturningProvider('new-pro-submit')) return;
  await page.getByRole('checkbox').first().click();
  await page.getByText('Submit profile', { exact: true }).first().click();
  await page.waitForURL((u) => new URL(u).pathname === '/dashboard');
});
await step('new-pro-dashboard-status', async () => {
  await go('/dashboard');
  await page.getByText(/^(Under review|Action needed|You are live)$/).first().waitFor();
});
await step('new-pro-hub', async () => {
  await go('/provider-profile');
  await visible('Profile strength');
});

// ---------- Admin: feature switches are rendered from registry metadata ----------
await step('admin-feature-registry', async () => {
  const openAccountForCurrentRole = async () => {
    await go('/account');
    const accountLanding = new URL(page.url()).pathname;
    const accountPath = accountLanding === '/dashboard' ? '/pro-account' : '/account';
    if (!['/account', '/dashboard'].includes(accountLanding)) {
      throw new Error(`Account route resolved unexpectedly: ${JSON.stringify({ pathname: accountLanding })}`);
    }
    if (accountPath === '/pro-account') await go(accountPath);
    return accountPath;
  };

  await openAccountForCurrentRole();
  await page.getByText('Log out', { exact: true }).first().click();
  await visible('Log out?');
  await page.getByText('Log out', { exact: true }).last().click();
  await page.getByLabel('Mobile number, India plus 91').waitFor();
  const adminPhone = getAdminPhone();
  await page.getByLabel('Mobile number, India plus 91').fill(adminPhone.slice(3));
  await page.getByText('Send OTP', { exact: true }).click();
  await visible('Verify your number');
  await page.getByLabel('6-digit verification code').fill(OTP);
  await page.waitForURL((u) => ['/', '/dashboard'].includes(new URL(u).pathname));
  await grantE2eAdminMembership(adminPhone);
  const accountPath = await openAccountForCurrentRole();
  await page.getByText('Admin portal', { exact: true }).click();
  await page.waitForURL((u) => new URL(u).pathname === '/admin');
  await assertBrandAppearance('admin');
  await snap('admin-brand-header');
  await page.getByLabel('Go back').last().click();
  await page.waitForURL((u) => new URL(u).pathname === accountPath);
  await page.getByRole('button', { name: /Admin portal/ }).last().waitFor({ state: 'visible' });
  await page.getByRole('button', { name: /Admin portal/ }).last().click();
  await page.waitForURL((u) => new URL(u).pathname === '/admin');

  if (PRIVATE_LOCAL_E2E) {
    await step('MK-READ-admin-and-enquiry-retry-admin', async () => {
      let retryEnabled = false;
      let injectedFailures = 0;
      const routePattern = '**/rest/v1/rpc/admin_list_shops';
      const matchesSubmitted = (response) =>
        response.request().method() === 'POST'
        && new URL(response.url()).pathname.endsWith('/rest/v1/rpc/admin_list_shops')
        && response.request().postDataJSON()?.p_status === 'submitted';
      const routeHandler = async (route) => {
        if (route.request().postDataJSON()?.p_status === 'submitted' && !retryEnabled) {
          injectedFailures += 1;
          await route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'MK-READ injected admin shop-list failure' }),
          });
          return;
        }
        await route.continue();
      };
      await page.route(routePattern, routeHandler);
      try {
        const failurePromise = page.waitForResponse((response) =>
          matchesSubmitted(response) && response.status() === 503,
        );
        await go('/admin/shops');
        const failure = await failurePromise;
        const errorBody = await page.locator('body').innerText();
        const retryButton = page.getByRole('button', { name: 'Try again', exact: true }).first();
        await retryButton.waitFor({ state: 'visible' });
        if (!errorBody.includes('MK-READ injected admin shop-list failure')) {
          throw new Error(`MK-READ admin failure was not presented with Retry: ${JSON.stringify({
            status: failure.status(),
            injectedFailures,
            retryVisible: await retryButton.isVisible().catch(() => false),
            body: errorBody,
          })}`);
        }
        await snap('mk-read-admin-shop-error');

        retryEnabled = true;
        const retryPromise = page.waitForResponse((response) =>
          matchesSubmitted(response) && response.ok(),
        );
        await retryButton.click();
        const recoveredResponse = await retryPromise;
        const recoveredRows = await recoveredResponse.json();
        const recoveredShop = Array.isArray(recoveredRows) && qaApprovalShopId
          ? recoveredRows.find((row) => row.id === qaApprovalShopId)
          : null;
        const actual = {
          status: failure.status(),
          injectedFailures,
          recoveredStatus: recoveredResponse.status(),
          recoveredRowCount: Array.isArray(recoveredRows) ? recoveredRows.length : null,
          qaApprovalShopId,
          recoveredShopStatus: recoveredShop?.status ?? null,
          body: await page.locator('body').innerText(),
        };
        if (
          recoveredResponse.status() !== 200
          || !Array.isArray(recoveredRows)
          || (qaApprovalShopId && recoveredShop?.status !== 'submitted')
          || !(await page.getByText('Shop verification', { exact: true }).isVisible().catch(() => false))
        ) {
          throw new Error(`MK-READ admin shop-list retry did not recover the submitted state: ${JSON.stringify(actual)}`);
        }
        console.log(`MK-READ-admin-and-enquiry-retry admin: ${JSON.stringify(actual)}`);
        await snap('mk-read-admin-shop-recovered');
      } finally {
        await page.unroute(routePattern, routeHandler);
      }
    });
  }

  await step('phase-7a-admin-approves-submitted-shop', async () => {
    if (!qaApprovalShopId) {
      if (PRIVATE_LOCAL_E2E) {
        throw new Error(`MK-ADMIN required same-shop fixture is missing: ${JSON.stringify({
          qaApprovalShopId,
          qaApprovalShopName,
          qaApprovalSkipReason,
        })}`);
      }
      console.log(`  SKIPPED: ${qaApprovalSkipReason ?? 'owner submission did not create a safe QA shop'}`);
      return;
    }
    await go('/admin/shops');
    await page.locator('text="Shop management" >> visible=true').last().waitFor();
    await page.getByText('all', { exact: true }).first().click();
    await page.getByText(qaApprovalShopName, { exact: true }).waitFor();
    const shopCard = page.getByText(qaApprovalShopName, { exact: true })
      .locator('xpath=ancestor::*[.//*[@role="button"]][1]');
    await shopCard.getByRole('button', { name: 'Verify', exact: true }).click();
    try {
      await shopCard.getByText('Verified', { exact: true }).waitFor({ state: 'visible' });
    } catch {
      const bodyText = await page.locator('body').innerText();
      throw new Error(`admin shop verification did not update the submitted row: ${JSON.stringify({
        shopId: qaApprovalShopId,
        shopName: qaApprovalShopName,
        bodyText: bodyText.slice(-1200),
      })}`);
    }
    if (PRIVATE_LOCAL_E2E) {
      await page.reload();
      await page.locator('text="Shop management" >> visible=true').last().waitFor();
      const adminReadbackPromise = page.waitForResponse((response) =>
        response.request().method() === 'POST'
        && new URL(response.url()).pathname.endsWith('/rest/v1/rpc/admin_list_shops')
        && response.request().postDataJSON()?.p_status === 'all',
      );
      await page.getByText('all', { exact: true }).first().click();
      const adminResponse = await adminReadbackPromise;
      await shopCard.getByText('Verified', { exact: true }).waitFor({ state: 'visible' });
      const adminRows = await adminResponse.json();
      const adminShop = Array.isArray(adminRows)
        ? adminRows.find((row) => row.id === qaApprovalShopId)
        : null;
      const ownerShop = await asPro('/rest/v1/rpc/get_my_shop', {});
      if (!localE2eCustomerToken) {
        throw new Error(`MK-ADMIN signed-in customer token was unavailable for public shop read: ${JSON.stringify({
          shopId: qaApprovalShopId,
          adminStatus: adminShop?.status ?? null,
          ownerStatus: ownerShop?.status ?? null,
        })}`);
      }
      const customerPublicResponse = await fetch(`${SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/rpc/get_shop`, {
        method: 'POST',
        headers: { apikey: ANON, Authorization: `Bearer ${localE2eCustomerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_id: qaApprovalShopId }),
      });
      const customerPublicBody = await customerPublicResponse.text();
      let customerPublicRows = null;
      try {
        customerPublicRows = customerPublicBody ? JSON.parse(customerPublicBody) : null;
      } catch {
        customerPublicRows = null;
      }
      const customerPublicShop = Array.isArray(customerPublicRows)
        ? customerPublicRows.find((row) => row.id === qaApprovalShopId)
        : null;
      const verifyButtonCount = await shopCard.getByRole('button', { name: 'Verify', exact: true }).count();
      const actual = {
        shopId: qaApprovalShopId,
        adminStatus: adminShop?.status ?? null,
        ownerId: ownerShop?.id ?? null,
        ownerStatus: ownerShop?.status ?? null,
        customerPublicStatus: customerPublicResponse.status,
        customerPublicId: customerPublicShop?.id ?? null,
        customerPublicName: customerPublicShop?.name ?? null,
        verifyButtonCount,
      };
      if (
        !adminResponse.ok()
        || adminShop?.status !== 'verified'
        || ownerShop?.id !== qaApprovalShopId
        || ownerShop?.status !== 'verified'
        || !customerPublicResponse.ok
        || customerPublicShop?.id !== qaApprovalShopId
        || customerPublicShop?.name !== qaApprovalShopName
        || verifyButtonCount !== 0
      ) {
        throw new Error(`MK-ADMIN same-shop admin/owner/customer-public reads or action visibility diverged: ${JSON.stringify({
          actual,
          adminRows,
          ownerShop,
          customerPublicBody,
        })}`);
      }
      console.log(`MK-ADMIN-same-shop-cross-role-no-verify: ${JSON.stringify(actual)}`);
    }
  });
  await go('/admin');

  const rows = [
    { key: 'ai_assistant', enabled: true, label: 'AI assistant', description: 'AI tools.', group_name: 'AI', sort_order: 10, updated_at: new Date().toISOString() },
    { key: 'urgent_requests', enabled: true, label: 'Urgent creator requests', description: 'Urgent requests.', group_name: 'Bookings', sort_order: 20, updated_at: new Date().toISOString() },
    { key: 'fixed_asap', enabled: true, label: 'ASAP for fixed-price services', description: 'ASAP bookings.', group_name: 'Bookings', sort_order: 30, updated_at: new Date().toISOString() },
    { key: 'e2e_registry_probe', enabled: false, label: 'E2E registry probe', description: 'Proves admin switches are data-driven.', group_name: 'E2E', sort_order: 999, updated_at: new Date().toISOString() },
  ];
  let probeEnabled = false;
  const featureSetCalls = [];
  await page.route('**/rest/v1/rpc/admin_list_features', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }),
  );
  await page.route('**/rest/v1/rpc/admin_set_feature', async (route) => {
    const body = route.request().postDataJSON();
    featureSetCalls.push(body);
    if (body.p_key === 'e2e_registry_probe') probeEnabled = body.p_enabled;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ai_assistant: true,
        urgent_requests: true,
        fixed_asap: true,
        e2e_registry_probe: probeEnabled,
        archetypes: { inspect_quote: true, fixed: true, time_based: true, proposal: true, remote: false },
      }),
    });
  });
  await page.getByText('Features', { exact: true }).click();
  await page.waitForURL((u) => new URL(u).pathname === '/admin/features');
  await visible('E2E registry probe');
  for (const label of [
    'AI assistant',
    'Urgent creator requests',
    'ASAP for fixed-price services',
    'E2E registry probe',
    'Repair & inspection',
    'Fixed-price packages',
    'Time-based sessions',
    'Creators & events',
    'Remote services',
  ]) await visible(label);
  const switches = page.getByRole('switch');
  const switchCount = await switches.count();
  if (switchCount !== 9) throw new Error(`expected 4 registry + 5 archetype switches, got ${JSON.stringify({ switchCount })}`);
  const probeResponse = page.waitForResponse((response) => {
    if (new URL(response.url()).pathname !== '/rest/v1/rpc/admin_set_feature') return false;
    try {
      return response.request().postDataJSON()?.p_key === 'e2e_registry_probe';
    } catch {
      return false;
    }
  }, { timeout: 10000 }).catch(() => null);
  await switches.nth(3).click();
  const response = await probeResponse;
  const result = {
    probeEnabled,
    probeCalls: featureSetCalls.filter((call) => call.p_key === 'e2e_registry_probe'),
    responseStatus: response?.status() ?? null,
    switchCount,
    body: (await page.locator('body').innerText()).slice(0, 1200),
  };
  if (!response || !probeEnabled || result.probeCalls.length !== 1 || result.probeCalls[0].p_enabled !== true) {
    throw new Error(`admin UI did not send and apply the dynamic registry key: ${JSON.stringify(result)}`);
  }
});

const UX_CAPTURE_ROUTES = [
  ['ux-merchant-workspace', '/merchant-work'],
  ['ux-venue-manage', '/sports/manage'],
  ['ux-creator-delivery', '/proposal-delivery/00000000-0000-4000-8000-000000000000'],
  ['ux-provider-dashboard-reviews', '/dashboard'],
  ['ux-sports-return', '/sports'],
];
for (const [name, path] of UX_CAPTURE_ROUTES) {
  await optional(name, async () => {
    await go(path);
    await snap(name);
  });
}
const uxViewport = page.viewportSize();
// Soft checks: a miss is recorded in report.json softFailures (visible in the run summary) without failing the run.
const uxSoft = async (name, fn) => {
  try {
    await fn();
  } catch (e) {
    softFailures.push(`ux:${name}: ${String(e?.message ?? e).split('\n')[0]}`);
  }
};
// review_replies is ON only for the /provider-reviews capture on the disposable local stack and is restored OFF afterwards (hosted runs never toggle it).
const setLocalReviewReplies = async (enabled) => {
  const response = await fetch('http://127.0.0.1:54399/v1/projects/local/database/query', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': 'quickserve-oorva-private-e2e',
    },
    body: JSON.stringify({ query: `update public.feature_flags set enabled = ${enabled ? 'true' : 'false'}, updated_at = now() where key = 'review_replies'` }),
  });
  if (!response.ok) throw new Error(`review_replies toggle failed (${response.status})`);
};
const reviewRepliesToggled = PRIVATE_LOCAL_E2E && OORVA_BRAND_ON && !!process.env.SUPABASE_ACCESS_TOKEN;
if (reviewRepliesToggled) await uxSoft('review-replies-on', () => setLocalReviewReplies(true));
await uxSoft('provider-reviews', async () => {
  await go('/provider-reviews');
  await page.getByText('Reviews', { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 });
  await snap('ux-provider-reviews');
});
if (OORVA_BRAND_ON) {
  await uxSoft('brand-text-scan', async () => {
    const leaks = [];
    for (const path of ['/', '/dashboard', '/provider-reviews', '/sports', '/merchant-work']) {
      await go(path);
      const match = (await page.locator('body').innerText()).match(/.{0,30}QuickServe.{0,30}/s);
      if (match) leaks.push(`${path}: ${match[0].replace(/\s+/g, ' ')}`);
    }
    if (leaks.length) throw new Error(`visible "QuickServe" text with oorva_brand ON: ${leaks.join(' | ')}`);
  });
}
await uxSoft('dark-home', async () => {
  await page.emulateMedia({ colorScheme: 'dark' });
  try {
    await go('/');
    await snap('ux-dark-home');
    await go('/provider-reviews');
    await snap('ux-dark-provider-reviews');
  } finally {
    await page.emulateMedia({ colorScheme: 'light' });
  }
});
if (uxViewport) {
  try {
    await page.setViewportSize({ width: 320, height: 844 });
    await optional('ux-320-home', async () => {
      await go('/');
      await snap('ux-320-home');
    });
    await optional('ux-320-merchant-workspace', async () => {
      await go('/merchant-work');
      await snap('ux-320-merchant-workspace');
    });
    await optional('ux-320-provider-reviews', async () => {
      await go('/provider-reviews');
      await snap('ux-320-provider-reviews');
    });
    await optional('ux-320-sports', async () => {
      await go('/sports');
      await snap('ux-320-sports');
    });
    await page.setViewportSize(uxViewport);
    await optional('ux-200-text-merchant-workspace', async () => {
      await go('/merchant-work');
      await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
      await snap('ux-200-text-merchant-workspace');
      await page.evaluate(() => { document.documentElement.style.zoom = ''; });
    });
    for (const [name, path] of [['home', '/'], ['provider-reviews', '/provider-reviews']]) {
      await optional(`ux-200-text-${name}`, async () => {
        await go(path);
        await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
        await snap(`ux-200-text-${name}`);
        await page.evaluate(() => { document.documentElement.style.zoom = ''; });
      });
    }
  } finally {
    await page.setViewportSize(uxViewport);
  }
}

if (reviewRepliesToggled) await uxSoft('review-replies-off', () => setLocalReviewReplies(false));

await browser.close();

const guestOtpBlocked = blockedSteps.some((blocked) => blocked.startsWith('guest-otp-customer-role-return:'));
const guestJourneyFailed = failures.some((failure) =>
  failure.startsWith('guest-sports-browse-book-login-boundary:')
  || failure.startsWith('guest-otp-customer-role-return:'),
);
const guestJourneyStatus = !E2E_FLAGS_ON
  ? 'NOT_APPLICABLE'
  : guestOtpBlocked
    ? 'BLOCKED'
    : guestJourneyFailed
      ? 'FAILED'
      : 'PASS';
const status = failures.length || pageErrors.length ? 'FAILED' : blockedSteps.length ? 'BLOCKED' : 'PASS';
writeFileSync(`${SHOTS}/report.json`, JSON.stringify({ status, guestJourneyStatus, failures, softFailures, skippedSteps, blockedSteps, pageErrors, consoleErrors, httpFailures }, null, 2));
console.log(`\nQ-02 status: ${status}; G-01 guest journey: ${guestJourneyStatus}; screens: ${shot}, failed steps: ${failures.length}, soft-failed steps: ${softFailures.length}, skipped steps: ${skippedSteps.length}, blocked steps: ${blockedSteps.length}, page errors: ${pageErrors.length}, console errors: ${consoleErrors.length}, HTTP 403 responses: ${httpFailures.length}`);
for (const f of failures) console.log(`FAIL ${f}`);
for (const f of softFailures) console.log(`SOFT FAIL ${f}`);
for (const s of skippedSteps) console.log(`SKIP ${s}`);
for (const b of blockedSteps) console.log(`BLOCKED ${b}`);
for (const e of pageErrors) console.log(`PAGEERROR ${e}`);
for (const e of consoleErrors) console.log(`CONSOLE ${e}`);
for (const e of httpFailures) console.log(`HTTP ${e.status} ${e.method} ${e.path} [${e.page} ${e.route}]`);
process.exit(status === 'PASS' ? 0 : 1);
