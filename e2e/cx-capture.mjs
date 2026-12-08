// WP-CX-CAP capture pass (pass-c). Captures the states listed under "Capture gaps" in
// docs/22-Oorva-Screen-by-Screen-CX-Review.md section 4. Every capture is soft: a failed step is
// recorded in the manifest as UNCAPTURED with the URL and page text, and the pass only fails on a
// crash or when nothing at all was captured.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { DEMO_IDS } from './all-services.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:8081';
const SHOTS = join(process.env.SHOTS_DIR ?? 'e2e-shots', 'pass-c');
const API = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const OTP = '123456';
const OTP_COOLDOWN_MS = 65_000;
const PHONES = {
  customer: process.env.E2E_CUSTOMER_PHONE ?? '919000001001',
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

const W_PHONE = 393;
const W_NARROW = 320;

async function resize(page, width) {
  await page.setViewportSize({ width, height: 844 });
  await page.waitForTimeout(500);
}

// Captures the current page at 393 px and (when narrow) 320 px, then in dark and 200 % text scale
// (web render: prefers-color-scheme emulation and root zoom 2) when those modes are requested.
async function shootVariants(page, name, { narrow = true, modes = [], note = '' } = {}) {
  await resize(page, W_PHONE);
  await shot(page, `${name}-393`, note);
  if (narrow) {
    await resize(page, W_NARROW);
    await shot(page, `${name}-320`, note);
    await resize(page, W_PHONE);
  }
  if (modes.includes('dark')) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(600);
    await shot(page, `${name}-dark-393`, `${note} dark`);
    await page.emulateMedia({ colorScheme: 'light' });
  }
  if (modes.includes('zoom')) {
    await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
    await page.waitForTimeout(600);
    await shot(page, `${name}-200text-393`, `${note} 200% text`);
    await page.evaluate(() => { document.documentElement.style.zoom = ''; });
  }
}

async function go(page, path, name, { ms = 1500, note = '', narrow = false, modes = [] } = {}) {
  await step(page, name, async () => {
    await resize(page, W_PHONE);
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(page, ms);
    if (narrow || modes.length) await shootVariants(page, name, { narrow, modes, note: note || `path ${path}` });
    else await shot(page, name, note || `path ${path}`);
  });
}

// Local-only fixtures: SQL through the disposable local Management API stand-in (psql superuser).
const MGMT = process.env.SUPABASE_MGMT_URL ?? 'http://127.0.0.1:54399';
const MGMT_PROJECT = process.env.PROJECT_REF ?? 'local';
const MGMT_TOKEN = process.env.SUPABASE_ACCESS_TOKEN ?? 'local';
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(MGMT) && /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(API);

async function sql(query) {
  if (!LOCAL) throw new Error('fixtures are restricted to the disposable local backend');
  const response = await fetch(`${MGMT}/v1/projects/${MGMT_PROJECT}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${MGMT_TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'quickserve-cx-capture' },
    body: JSON.stringify({ query }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`sql failed (${response.status}): ${text.slice(0, 200)}`);
  const parsed = text.trim() ? JSON.parse(text) : [];
  if (parsed?.error) throw new Error(`sql error: ${JSON.stringify(parsed.error).slice(0, 200)}`);
  return parsed;
}

async function uidOf(page) {
  return page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('auth-token')) return JSON.parse(localStorage.getItem(key))?.user?.id ?? null;
    }
    return null;
  });
}

// Fixed ids so every fixture can be removed in the finally block.
const FX = {
  thread: 'c11c0001-0000-4000-8000-000000000001',
  payFailed: 'c11c0002-0000-4000-8000-000000000002',
  payCreated: 'c11c0003-0000-4000-8000-000000000003',
  sportsBooking: 'c11c0004-0000-4000-8000-000000000004',
  payout: 'c11c0005-0000-4000-8000-000000000005',
  transfer: 'c11c0006-0000-4000-8000-000000000006',
  payPaid: 'c11c0007-0000-4000-8000-000000000007',
  refund: 'c11c0008-0000-4000-8000-000000000008',
  enquiry: 'c11c0009-0000-4000-8000-000000000009',
  rfq: 'c11c000a-0000-4000-8000-00000000000a',
};
const fixtureLog = [];
const originals = { venueOwner: null, shopOwner: null };

async function fixture(name, query) {
  try {
    await sql(query);
    fixtureLog.push(`${name}: ok`);
    return true;
  } catch (error) {
    fixtureLog.push(`${name}: FAILED ${String(error.message).slice(0, 160)}`);
    record({ status: 'FIXTURE-FAILED', name, note: String(error.message).slice(0, 200) });
    return false;
  }
}

async function cleanup() {
  const statements = [
    `delete from public.admin_audit_log where action = 'cx11_capture'`,
    `delete from public.payout_transfers where id = '${FX.transfer}'`,
    `delete from public.payouts where id = '${FX.payout}'`,
    `delete from public.refunds where id = '${FX.refund}'`,
    `delete from public.payments where id in ('${FX.payFailed}', '${FX.payCreated}', '${FX.payPaid}')`,
    `delete from public.support_threads where id = '${FX.thread}'`,
    `delete from public.sports_bookings where id = '${FX.sportsBooking}'`,
    `delete from public.product_enquiries where id = '${FX.enquiry}'`,
    `delete from public.rfqs where id = '${FX.rfq}'`,
  ];
  if (originals.receiptFlag !== undefined) statements.push(`update public.feature_flags set enabled = ${originals.receiptFlag}, updated_at = now() where key = 'payment_receipts'`);
  if (originals.venueOwner) statements.push(`update public.sports_venues set owner_id = '${originals.venueOwner}' where id = '${DEMO_IDS.sportsVenue}'`);
  if (originals.shopOwner) statements.push(`update public.shops set owner_id = '${originals.shopOwner}' where id = '${DEMO_IDS.tileShop}'`);
  for (const statement of statements) {
    try { await sql(statement); } catch (error) { console.log(`cx-capture: cleanup failed: ${statement.slice(0, 70)} :: ${String(error.message).slice(0, 120)}`); }
  }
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

  const customerId = await uidOf(customer);
  const fixtureBooking = (await sql(
    `select id, provider_id from public.bookings where customer_id = '${customerId}' and not exists (select 1 from public.payouts p where p.booking_id = bookings.id) order by created_at desc limit 1`,
  ).catch(() => []))[0];
  const bk = fixtureBooking?.id;
  await fixture('support thread', `insert into public.support_threads (id, user_id, subject, last_message) values ('${FX.thread}', '${customerId}', 'CX11 capture: payment question', 'Thanks, we are checking this.');
    insert into public.support_messages (thread_id, sender_id, from_admin, body) values ('${FX.thread}', '${customerId}', false, 'My payment failed but I was charged.');
    insert into public.support_messages (thread_id, sender_id, from_admin, body) select '${FX.thread}', id, true, 'Thanks, we are checking this.' from public.profiles where id <> '${customerId}' limit 1`);
  if (bk) {
    await fixture('payments failed/created/paid', `insert into public.payments (id, booking_id, purpose, amount, status) values
      ('${FX.payFailed}', '${bk}', 'visit_fee', 4900, 'failed'),
      ('${FX.payCreated}', '${bk}', 'balance', 9900, 'created'),
      ('${FX.payPaid}', '${bk}', 'fixed', 14900, 'paid')`);
    await fixture('failed payout and transfer', `insert into public.payouts (id, booking_id, provider_id, gross, commission, gst_on_commission, amount, status, release_after) values ('${FX.payout}', '${bk}', '${fixtureBooking.provider_id}', 14900, 1490, 268, 13142, 'failed', now() - interval '1 day');
      insert into public.payout_transfers (id, payout_id, source_payment_id, amount, status, attempts, last_error, release_after) values ('${FX.transfer}', '${FX.payout}', '${FX.payPaid}', 13142, 'failed', 3, 'Beneficiary account closed (CX11 capture fixture)', now() - interval '1 day')`);
    await fixture('failed refund', `insert into public.refunds (id, payment_id, amount, reason, status, attempts, last_error) values ('${FX.refund}', '${FX.payPaid}', 5000, 'CX11 capture fixture', 'failed', 2, 'Gateway rejected the refund (CX11 capture fixture)')`);
  } else {
    record({ status: 'FIXTURE-FAILED', name: 'booking-based fixtures', note: 'customer has no booking without a payout' });
  }
  await fixture('customer sports booking', `insert into public.sports_bookings (id, customer_id, venue_id, resource_id, starts_at, ends_at, status, price_paise, total_paise, expires_at, note)
    select '${FX.sportsBooking}', '${customerId}', '${DEMO_IDS.sportsVenue}', r.id, now() + interval '3 days', now() + interval '3 days 1 hour', 'requested', 40000, 40000, now() + interval '2 days', 'CX11 capture fixture'
    from public.sports_resources r where r.venue_id = '${DEMO_IDS.sportsVenue}' limit 1`);

  await go(customer, `/support/${FX.thread}`, 'support-thread', { note: 'fixture thread with customer and admin messages', narrow: true });
  // The smoke pins payment_receipts OFF; turn it on locally for the receipt captures and restore it in cleanup().
  const [receiptFlag] = await sql(`select enabled from public.feature_flags where key = 'payment_receipts'`).catch(() => []);
  if (receiptFlag) {
    originals.receiptFlag = receiptFlag.enabled;
    await fixture('payment_receipts on', `update public.feature_flags set enabled = true, updated_at = now() where key = 'payment_receipts'`);
    await customer.reload({ waitUntil: 'domcontentloaded' });
    await settle(customer, 2000);
  }
  await go(customer, `/receipt/${FX.payFailed}`, 'receipt-failed', { note: 'fixture failed payment', narrow: true, modes: ['zoom'] });
  await go(customer, `/receipt/${FX.payCreated}`, 'receipt-created', { note: 'fixture created payment', narrow: true });
  await go(customer, `/receipt/${FX.payPaid}`, 'receipt-paid', { note: 'fixture paid payment', narrow: true });

  await step(customer, 'chat-booking', async () => {
    const [booking] = await rows(customer, 'bookings', 'select=id&order=created_at.desc&limit=1');
    if (!booking) throw new Error('no bookings row visible to customer');
    await go(customer, `/chat/${booking.id}`, 'chat-thread', { note: `booking ${booking.id}; empty if no messages` });
  });

  await go(customer, '/sports/bookings', 'sports-bookings-list', { note: 'customer sports bookings', narrow: true });
  await go(customer, `/sports-booking/${FX.sportsBooking}`, 'sports-booking-detail', { note: 'fixture requested booking, customer view', narrow: true, modes: ['dark'] });
  await go(customer, `/sports/${DEMO_IDS.sportsVenue}`, 'sports-venue-slots', { note: 'venue slots footer at 320 (D-03)', narrow: true });
  await go(customer, `/recurring/${DEMO_IDS.recurringPlan}`, 'recurring-plan', { note: 'recurring plan footer at 320 (D-03)', narrow: true });
  await go(customer, `/book-fixed/${DEMO_IDS.fixedService}`, 'book-fixed', { note: 'fixed-price booking (CX5)', narrow: true, modes: ['zoom'] });
  await go(customer, '/merchant-work', 'merchant-work-no-access', { note: 'customer is not a business member', narrow: true });

  await step(customer, 'product-ask-shop-sheet', async () => {
    await resize(customer, W_PHONE);
    await customer.goto(`${BASE}/product/${DEMO_IDS.tileProduct}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(customer, 1500);
    await customer.getByRole('button', { name: /Ask shop/i }).first().click({ timeout: 10_000 });
    await settle(customer, 1000);
    await shootVariants(customer, 'product-ask-shop-sheet', { narrow: true, note: 'Ask shop sheet open' });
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
  const providerId = await uidOf(provider);
  await go(provider, '/dashboard', 'provider-dashboard', { note: 'provider dashboard' });
  await go(provider, '/jobs', 'provider-jobs', { note: 'provider jobs' });
  await go(provider, '/earnings', 'provider-earnings', { note: 'provider earnings' });
  await go(provider, '/provider-reviews', 'provider-reviews', { note: 'provider reviews' });

  // The new provider owns no shop or venue; borrow the demo ones for the captures and hand them back in cleanup().
  const ownShop = (await sql(`select id from public.shops where owner_id = '${providerId}' limit 1`).catch(() => []))[0];
  let shopId = ownShop?.id ?? null;
  if (!shopId) {
    const [tile] = await sql(`select owner_id from public.shops where id = '${DEMO_IDS.tileShop}'`).catch(() => []);
    if (tile) {
      originals.shopOwner = tile.owner_id;
      if (await fixture('shop owner swap', `update public.shops set owner_id = '${providerId}' where id = '${DEMO_IDS.tileShop}'`)) shopId = DEMO_IDS.tileShop;
    }
  }
  if (shopId) {
    await fixture('open enquiry', `insert into public.product_enquiries (id, shop_id, product_id, customer_id, shop_unread) values ('${FX.enquiry}', '${shopId}', '${DEMO_IDS.tileProduct}', '${customerId}', 1);
      insert into public.product_enquiry_messages (enquiry_id, sender_id, from_shop, body) values ('${FX.enquiry}', '${customerId}', false, 'Is this tile in stock for 200 sq ft?')`);
    await fixture('open rfq', `insert into public.rfqs (id, customer_id, category_id, title, city, area, lat, lng, needed_by)
      select '${FX.rfq}', '${customerId}', id, 'CX11 capture: floor tiles', 'Vijayawada', 'Benz Circle', 16.5, 80.65, current_date + 10 from public.product_categories limit 1;
      insert into public.rfq_items (rfq_id, seq, description, quantity, unit) values ('${FX.rfq}', 1, 'Anti-skid floor tile 2x2', 200, 'sqft');
      insert into public.rfq_recipients (rfq_id, shop_id) values ('${FX.rfq}', '${shopId}')`);
  }
  await go(provider, '/merchant-work', 'merchant-work', { note: 'merchant work as shop owner', narrow: true });
  await go(provider, '/merchant-enquiries', 'merchant-enquiries', { note: 'merchant enquiries queue', narrow: true, modes: ['zoom'] });
  await go(provider, '/merchant-rfqs', 'merchant-rfqs', { note: 'merchant RFQ queue', narrow: true });
  await go(provider, '/merchant-shop', 'merchant-shop', { note: 'merchant shop workspace', narrow: true });
  await go(provider, '/merchant-staff', 'merchant-staff', { note: 'merchant staff (E-07 phone)', narrow: true });
  await go(provider, '/merchant-calendar', 'merchant-calendar', { note: 'merchant calendar', narrow: true });

  const venue = (await sql(`select owner_id from public.sports_venues where id = '${DEMO_IDS.sportsVenue}'`).catch(() => []))[0];
  if (venue) {
    originals.venueOwner = venue.owner_id;
    await fixture('venue owner swap', `update public.sports_venues set owner_id = '${providerId}' where id = '${DEMO_IDS.sportsVenue}'`);
  }
  await go(provider, '/sports/manage', 'sports-owner-list', { note: 'sports owner venues with a requested booking (D-04, D-06)', narrow: true });
  await go(provider, `/sports-booking/${FX.sportsBooking}`, 'sports-owner-booking-detail', { note: 'owner view of requested booking (D-04)', narrow: true });

  await step(provider, 'venue-owner-hours', async () => {
    await resize(provider, W_PHONE);
    await provider.goto(`${BASE}/sports/manage`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(provider, 1500);
    await provider.getByRole('button', { name: /^Select venue / }).locator('visible=true').first().click({ timeout: 8000 });
    const edit = provider.getByRole('button', { name: /^Edit .+ resource .+, \d+ minute slot$/ }).locator('visible=true').first();
    await edit.scrollIntoViewIfNeeded({ timeout: 20_000 });
    await edit.click();
    const closed = provider.getByText('Closed — tap to set hours', { exact: true }).locator('visible=true').first();
    if (await closed.count()) await closed.click();
    const opens = provider.getByRole('button', { name: /^Opens, / }).locator('visible=true').first();
    await opens.scrollIntoViewIfNeeded();
    await opens.waitFor({ timeout: 10_000 });
    await settle(provider, 800);
    await shootVariants(provider, 'venue-owner-hours', { narrow: true, note: 'venue editor with weekday chips and Opens/Closes (D-07, 219/220)' });
  });

  await step(provider, 'create-venue-form', async () => {
    await resize(provider, W_PHONE);
    await provider.goto(`${BASE}/sports/manage`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(provider, 1000);
    const createTitle = provider.getByText('Create a venue', { exact: true }).first();
    if (!(await createTitle.isVisible().catch(() => false))) {
      await provider.getByRole('button', { name: /create another venue|add venue|new venue|create a venue/i }).first().click({ timeout: 8000 });
      await settle(provider, 1500);
    }
    await shootVariants(provider, 'create-venue-form', { narrow: true, note: 'create-venue form' });
  });
  await providerSession.context.close();

  // Admin screens.
  const adminSession = await signIn(browser, 'admin');
  const admin = adminSession.page;
  const adminId = await uidOf(admin);
  await fixture('audit rows', `insert into public.admin_audit_log (admin_id, action, details) select '${adminId}', 'cx11_capture', jsonb_build_object('n', g) from generate_series(1, 430) g`);
  const adminPaths = [
    ['/admin', 'admin-index', ['dark']],
    ['/admin/payouts', 'admin-payouts', []],
    ['/admin/refunds', 'admin-refunds', []],
    ['/admin/fees', 'admin-fees', []],
    ['/admin/commission', 'admin-commission', []],
    ['/admin/coins', 'admin-coins', []],
    ['/admin/features', 'admin-features', ['dark', 'zoom']],
    ['/admin/shops', 'admin-shops', []],
    ['/admin/rfqs', 'admin-rfqs', []],
    ['/admin/bookings', 'admin-bookings', []],
    ['/admin/sports', 'admin-sports', []],
    ['/admin/people', 'admin-people', []],
    ['/admin/documents', 'admin-documents', []],
  ];
  for (const [path, name, modes] of adminPaths) {
    await go(admin, path, name, { note: `admin ${path}`, narrow: true, modes });
  }
  await step(admin, 'admin-booking-detail', async () => {
    const [booking] = await sql('select id from public.bookings order by created_at desc limit 1');
    if (!booking) throw new Error('no bookings row');
    await go(admin, `/admin/booking/${booking.id}`, 'admin-booking-detail', { note: `booking ${booking.id}`, narrow: true });
  });

  // H-01: retry-payout confirm dialog, cancelled so nothing is sent.
  await step(admin, 'admin-payout-retry-confirm', async () => {
    await resize(admin, W_PHONE);
    await admin.goto(`${BASE}/admin/payouts`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(admin, 2000);
    await admin.getByLabel('Retry note (required)').first().fill('CX11 capture: dialog check only');
    await admin.getByRole('button', { name: 'Retry payout', exact: true }).first().click({ timeout: 8000 });
    await admin.getByText('Retry this payout?').waitFor({ timeout: 8000 });
    await shootVariants(admin, 'admin-payout-retry-confirm', { narrow: true, note: 'H-01 confirm dialog' });
    await admin.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  });
  await step(admin, 'admin-refund-retry-confirm', async () => {
    await resize(admin, W_PHONE);
    await admin.goto(`${BASE}/admin/refunds`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(admin, 2000);
    await admin.getByRole('button', { name: /^Retry refund$/ }).first().click({ timeout: 8000 });
    await admin.getByText('Retry this refund?').waitFor({ timeout: 8000 });
    await shot(admin, 'admin-refund-retry-confirm', 'H-01 refund confirm dialog');
    await admin.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  });

  // H-02: fees save confirm with a diff, cancelled.
  await step(admin, 'admin-fees-save-confirm', async () => {
    await resize(admin, W_PHONE);
    await admin.goto(`${BASE}/admin/fees`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(admin, 2000);
    const field = admin.locator('input').first();
    const current = await field.inputValue();
    await field.fill(String(Number(current || '0') + 1));
    await admin.getByRole('button', { name: 'Save fee settings' }).click({ timeout: 8000 });
    await admin.getByText('Save platform fees?').waitFor({ timeout: 8000 });
    await shootVariants(admin, 'admin-fees-save-confirm', { narrow: true, note: 'H-02 confirm dialog with diff' });
    await admin.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  });

  // H-03: a high-impact switch confirms; a low-impact switch shows an Undo toast.
  await step(admin, 'admin-feature-high-impact-confirm', async () => {
    await resize(admin, W_PHONE);
    await admin.goto(`${BASE}/admin/features`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(admin, 2000);
    const row = admin.getByText(/platform fee|payment|commission|coins|refund|payout|brand/i).first()
      .locator('xpath=ancestor::*[.//*[@role="switch"]][1]');
    await row.getByRole('switch').first().click({ timeout: 8000 });
    await admin.getByRole('button', { name: /^(Turn on|Turn off)$/ }).first().waitFor({ timeout: 8000 });
    await shot(admin, 'admin-feature-high-impact-confirm', 'H-03 confirm for a money, payment or brand switch');
    await admin.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  });

  // H-04 / H-08: audit log paging. 430 fixture rows, so 25 -> Load more -> ... -> cap notice at 400.
  await step(admin, 'admin-audit-load-more', async () => {
    await resize(admin, W_PHONE);
    await admin.goto(`${BASE}/admin/audit`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(admin, 2000);
    const more = admin.getByRole('button', { name: 'Load more', exact: true });
    await more.first().waitFor({ timeout: 10_000 });
    await more.first().scrollIntoViewIfNeeded();
    await shootVariants(admin, 'admin-audit-load-more', { narrow: false, note: 'first page with Load more (H-04)' });
    for (let i = 0; i < 20; i += 1) {
      if (!(await more.first().isVisible().catch(() => false))) break;
      await more.first().click();
      await admin.waitForTimeout(700);
    }
    const capNotice = admin.getByText(/Older entries are not listed here/);
    await capNotice.waitFor({ timeout: 10_000 });
    await capNotice.scrollIntoViewIfNeeded();
    await shootVariants(admin, 'admin-audit-cap-notice', { narrow: false, note: 'cap notice after paging to the limit (H-04)' });
  });
  await adminSession.context.close();
} finally {
  await cleanup().catch(() => {});
  await writeFile(join(SHOTS, 'manifest.json'), JSON.stringify({ fixtures: fixtureLog, entries: manifest }, null, 2));
  await browser.close();
}

const captured = manifest.filter((m) => m.status === 'CAPTURED').length;
const uncap = manifest.filter((m) => m.status === 'UNCAPTURED').length;
console.log(`cx-capture: captured=${captured} uncaptured=${uncap}`);
assert.ok(captured > 0, `cx-capture: zero screenshots captured (uncaptured=${uncap})`);
