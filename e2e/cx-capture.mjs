// WP-CX-CAP capture pass (pass-c). Captures the states listed under "Capture gaps" in
// docs/22-Oorva-Screen-by-Screen-CX-Review.md section 4. Every capture is soft: a failed step is
// recorded in the manifest as UNCAPTURED with the URL and page text, and the pass only fails on a
// crash or when nothing at all was captured.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://localhost:8081';
const SHOTS = join(process.env.SHOTS_DIR ?? 'e2e-shots', 'pass-c');
const API = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const OTP = '123456';
const OTP_COOLDOWN_MS = 65_000;
const PHONES = {
  customer: process.env.E2E_CUSTOMER_PHONE ?? '9999999999',
  provider: process.env.NEW_PRO_PHONE ?? '9000000301',
  admin: process.env.ADMIN_E2E_PHONE ?? '9000000901',
};
const manifest = [];
let counter = 0;
let lastOtpSendAt = 0;

assert.ok(API && ANON, `cx-capture: SUPABASE_URL and SUPABASE_ANON_KEY are required (got url=${API ?? 'unset'})`);
await mkdir(SHOTS, { recursive: true });

function record(entry) {
  manifest.push(entry);
  console.log(`cx-capture: ${entry.status} ${entry.file ?? entry.name}: ${entry.note ?? ''}`);
}

async function shot(page, name, note = '') {
  counter += 1;
  const file = `${String(counter).padStart(2, '0')}-${name}.png`;
  await page.screenshot({ path: join(SHOTS, file), fullPage: true });
  record({ status: 'CAPTURED', file, name, url: page.url(), note });
}

async function uncaptured(page, name, reason) {
  let text = '';
  try {
    text = (await page.locator('body').innerText({ timeout: 2000 })).replace(/\s+/g, ' ').slice(0, 200);
  } catch {
    text = '(no body text)';
  }
  record({ status: 'UNCAPTURED', name, url: page.url(), note: `${reason}; body="${text}"` });
}

async function settle(page, ms = 1500) {
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(ms);
}

// Runs one capture; a thrown error becomes an UNCAPTURED manifest entry instead of failing the pass.
async function step(page, name, fn) {
  try {
    await fn();
  } catch (error) {
    await uncaptured(page, name, String(error?.message ?? error).split('\n')[0]);
  }
}

async function go(page, path, name, { ms = 1500, note = '' } = {}) {
  await step(page, name, async () => {
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(page, ms);
    await shot(page, name, note || `path ${path}`);
  });
}

// Opens the search screen, types the query into its input and waits for the expected outcome before
// capturing. The route is /search with no query parameter because SearchScreen reads the typed value only.
const SEARCH_EXPECT = {
  results: (page) => page.getByText('See all', { exact: true }).first(),
  'no-results': (page, q) => page.getByText(`No results for "${q}"`),
  error: (page) => page.getByText('Something went wrong. Please try again.').first(),
};

async function searchFor(page, name, query, { expect }) {
  await step(page, name, async () => {
    await page.goto(`${BASE}/search`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    const input = page.getByPlaceholder('What are you looking for?');
    await input.waitFor({ timeout: 20_000 });
    await input.fill(query);
    const outcome = SEARCH_EXPECT[expect](page, query);
    await outcome.waitFor({ timeout: 20_000 });
    await settle(page, 1000);
    await shot(page, name, `query "${query}", expect ${expect}`);
  });
}

// Each role gets its own browser context so a previous session's localStorage cannot redirect /login away.
async function signIn(browser, role) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const wait = lastOtpSendAt + OTP_COOLDOWN_MS - Date.now();
  if (wait > 0) await page.waitForTimeout(wait);
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.getByLabel('Mobile number, India plus 91').fill(PHONES[role].slice(-10));
  await page.getByText('Send OTP').click();
  lastOtpSendAt = Date.now();
  await page.getByText('Verify your number').waitFor({ timeout: 20_000 });
  await page.getByLabel('6-digit verification code').fill(OTP);
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 });
  await settle(page, 1000);
  return { context, page };
}

// Reads rows through PostgREST as the signed-in user (session token from localStorage).
async function rows(page, table, query) {
  const token = await page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('auth-token')) {
        return JSON.parse(localStorage.getItem(key))?.access_token ?? null;
      }
    }
    return null;
  });
  const headers = { apikey: ANON, Authorization: `Bearer ${token ?? ANON}` };
  const response = await fetch(`${API}/rest/v1/${table}?${query}`, { headers });
  if (!response.ok) throw new Error(`REST ${table} ${response.status}`);
  return response.json();
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });

try {
  // Signed-out states.
  const guest = await context.newPage();
  await go(guest, '/notifications', 'notifications-guest-signed-out', { note: 'signed-out notifications' });
  await go(guest, '/support', 'support-guest-signed-out', { note: 'signed-out support' });
  await searchFor(guest, 'search-results-guest', 'plumber', { expect: 'results' });
  await searchFor(guest, 'search-no-results', 'zzqxnothingmatches', { expect: 'no-results' });

  await step(guest, 'search-initial-suggestions', async () => {
    await guest.goto(`${BASE}/search`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await guest.getByPlaceholder('What are you looking for?').waitFor({ timeout: 20_000 });
    await settle(guest, 1500);
    await shot(guest, 'search-initial-suggestions', 'search screen, no query typed');
  });

  await step(guest, 'search-error', async () => {
    await guest.route('**/rest/v1/rpc/*', (route) => route.abort('failed'));
    await searchFor(guest, 'search-error', 'plumber', { expect: 'error' });
    await guest.unroute('**/rest/v1/rpc/*');
  });
  await guest.close();

  // Customer: notifications states, search states, support, chat, receipts, sports, shop.
  const customerSession = await signIn(browser, 'customer');
  const customer = customerSession.page;
  await go(customer, '/notifications', 'notifications-populated', { note: 'customer notifications as stored' });

  await step(customer, 'notifications-empty', async () => {
    await customer.route('**/rest/v1/rpc/list_my_notifications*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await customer.goto(`${BASE}/notifications`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(customer, 1500);
    await shot(customer, 'notifications-empty', 'list_my_notifications stubbed to []');
    await customer.unroute('**/rest/v1/rpc/list_my_notifications*');
  });

  await step(customer, 'notifications-never-settles', async () => {
    // The handler neither fulfils nor continues, so the request stays pending for the whole capture.
    await customer.route('**/rest/v1/rpc/list_my_notifications*', () => {});
    await customer.goto(`${BASE}/notifications`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(customer, 4000);
    await shot(customer, 'notifications-loading-never-settles', 'list_my_notifications request hangs');
    await customer.unroute('**/rest/v1/rpc/list_my_notifications*');
  });

  await go(customer, '/support', 'support-index', { note: 'customer support list' });
  await go(customer, '/support/new', 'support-new', { note: 'new support thread form' });

  await step(customer, 'support-thread', async () => {
    const [thread] = await rows(customer, 'support_threads', 'select=id&order=created_at.desc&limit=1');
    if (!thread) throw new Error('no support_threads row visible to customer');
    await go(customer, `/support/${thread.id}`, 'support-thread', { note: `thread ${thread.id}` });
  });

  await step(customer, 'chat-booking', async () => {
    const [booking] = await rows(customer, 'bookings', 'select=id&order=created_at.desc&limit=1');
    if (!booking) throw new Error('no bookings row visible to customer');
    await go(customer, `/chat/${booking.id}`, 'chat-thread', { note: `booking ${booking.id}; empty if no messages` });
  });

  for (const status of ['paid', 'failed', 'created']) {
    await step(customer, `receipt-${status}`, async () => {
      const [payment] = await rows(customer, 'payments', `select=id&status=eq.${status}&limit=1`);
      if (!payment) throw new Error(`no payments row with status=${status} visible to customer`);
      await go(customer, `/receipt/${payment.id}`, `receipt-${status}`, { note: `payment ${payment.id} status=${status}` });
    });
  }

  await go(customer, '/sports/bookings', 'sports-bookings-list', { note: 'customer sports bookings' });
  await step(customer, 'sports-booking-detail', async () => {
    const [booking] = await rows(customer, 'sports_bookings', 'select=id&order=starts_at.desc&limit=1');
    if (!booking) throw new Error('no sports_bookings row visible to customer');
    await go(customer, `/sports-booking/${booking.id}`, 'sports-booking-detail', { note: `sports booking ${booking.id}` });
  });

  await go(customer, '/shop', 'shop-index', { note: 'shop index' });
  await step(customer, 'shop-product-search', async () => {
    await customer.goto(`${BASE}/shop`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(customer, 1000);
    const box = customer.getByRole('textbox').first();
    await box.fill('a', { timeout: 5000 });
    await settle(customer, 2000);
    await shot(customer, 'shop-product-search', 'shop index with query "a"');
  });
  await customerSession.context.close();

  // Provider: dashboard, jobs, earnings, reviews, merchant workspace, sports manage, create venue.
  const providerSession = await signIn(browser, 'provider');
  const provider = providerSession.page;
  await go(provider, '/dashboard', 'provider-dashboard', { note: 'provider dashboard' });
  await go(provider, '/jobs', 'provider-jobs', { note: 'provider jobs' });
  await go(provider, '/earnings', 'provider-earnings', { note: 'provider earnings' });
  await go(provider, '/provider-reviews', 'provider-reviews', { note: 'provider reviews' });
  await go(provider, '/merchant-shop', 'merchant-workspace-shop', { note: 'merchant shop workspace' });
  await go(provider, '/merchant-rfqs', 'merchant-rfqs', { note: 'merchant RFQs' });
  await go(provider, '/sports/manage', 'sports-owner-list', { note: 'sports owner venues' });

  await step(provider, 'create-venue-form', async () => {
    await provider.goto(`${BASE}/sports/manage`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(provider, 1000);
    await provider.getByText(/add venue|create venue|new venue/i).first().click({ timeout: 8000 });
    await settle(provider, 1500);
    await shot(provider, 'create-venue-form', 'create-venue form opened');
  });

  await step(provider, 'sports-owner-booking-detail', async () => {
    const [booking] = await rows(provider, 'sports_bookings', 'select=id&order=starts_at.desc&limit=1');
    if (!booking) throw new Error('no sports_bookings row visible to owner');
    await go(provider, `/sports-booking/${booking.id}`, 'sports-owner-booking-detail', { note: `owner view ${booking.id}` });
  });
  await providerSession.context.close();

  // Admin screens.
  const adminSession = await signIn(browser, 'admin');
  const admin = adminSession.page;
  const adminPaths = [
    ['/admin', 'admin-index'],
    ['/admin/payouts', 'admin-payouts'],
    ['/admin/refunds', 'admin-refunds'],
    ['/admin/fees', 'admin-fees'],
    ['/admin/commission', 'admin-commission'],
    ['/admin/coins', 'admin-coins'],
    ['/admin/features', 'admin-features'],
    ['/admin/shops', 'admin-shops'],
    ['/admin/rfqs', 'admin-rfqs'],
    ['/admin/bookings', 'admin-bookings'],
    ['/admin/sports', 'admin-sports'],
  ];
  for (const [path, name] of adminPaths) {
    await go(admin, path, name, { note: `admin ${path}` });
  }
  await step(admin, 'admin-booking-detail', async () => {
    const [booking] = await rows(admin, 'bookings', 'select=id&order=created_at.desc&limit=1');
    if (!booking) throw new Error('no bookings row visible to admin');
    await go(admin, `/admin/booking/${booking.id}`, 'admin-booking-detail', { note: `booking ${booking.id}` });
  });
  await adminSession.context.close();
} finally {
  await writeFile(join(SHOTS, 'manifest.json'), JSON.stringify(manifest, null, 2));
  await browser.close();
}

const captured = manifest.filter((m) => m.status === 'CAPTURED').length;
const uncap = manifest.filter((m) => m.status === 'UNCAPTURED').length;
console.log(`cx-capture: captured=${captured} uncaptured=${uncap}`);
assert.ok(captured > 0, `cx-capture: zero screenshots captured (uncaptured=${uncap})`);
