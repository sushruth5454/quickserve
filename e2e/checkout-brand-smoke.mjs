import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const checkoutDir = fileURLToPath(new URL('../web/checkout/', import.meta.url));
const assets = new Map(await Promise.all([
  ['index.html', 'text/html; charset=utf-8'],
  ['brand-display.js', 'text/javascript; charset=utf-8'],
  ['payment-status.js', 'text/javascript; charset=utf-8'],
].map(async ([name, type]) => [name, { body: await readFile(join(checkoutDir, name)), type }])));
const server = createServer((request, response) => {
  const name = new URL(request.url, 'http://localhost').pathname.replace(/^\/checkout\//, '');
  const asset = assets.get(name);
  if (!asset || !request.url.startsWith('/checkout/')) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': asset.type, 'Cache-Control': 'no-store' }).end(asset.body);
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
if (!address || typeof address === 'string') throw new Error('Checkout server did not start');
const origin = `http://127.0.0.1:${address.port}`;
const project = 'https://o35dlocal.supabase.co';
const verifyUrl = `${project}/functions/v1/verify-payment`;
const legacyHeading = 'QuickServe';
const oorvaHeading = 'Oorva — Your world, closer.';
const legacyDesc = 'Nearo · QS-FC000006 · Visit fee';
const oorvaDesc = 'Oorva · QS-FC000006 · Visit fee — Your world, closer.';
const on = { oorva_brand: true, oorva_external_brand: true };
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Cache-Control': 'no-store' };
function withTimeout(promise, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), 5000); }),
  ]).finally(() => clearTimeout(timer));
}
const sdk = `
window.__checkout = { opens: 0, gateway: null, options: null, errors: {} };
window.Razorpay = class {
  constructor(options) {
    window.__checkout.options = options;
    window.__checkout.gateway = {
      name: options.name, description: options.description, order_id: options.order_id,
      key: options.key, amount: options.amount, currency: options.currency
    };
  }
  on(name, handler) { window.__checkout.errors[name] = handler; }
  open() { window.__checkout.opens++; }
};`;

const scenarios = [
  { name: 'on', flags: on, enabled: true },
  { name: 'child-off', flags: { oorva_brand: true, oorva_external_brand: false } },
  { name: 'parent-off', flags: { oorva_brand: false, oorva_external_brand: true } },
  { name: 'both-off', flags: { oorva_brand: false, oorva_external_brand: false } },
  { name: 'missing-config', config: 'missing', warning: true, noFlag: true },
  { name: 'malformed-config', config: 'malformed', warning: true, noFlag: true },
  { name: 'mismatched-project', config: 'mismatch', warning: true, noFlag: true },
  { name: 'config-extra-field', config: 'extra', warning: true, noFlag: true },
  { name: 'flag-failure', flagStatus: 503, warning: true },
  { name: 'flag-malformed', flagBody: '{', warning: true },
  { name: 'flag-nonboolean', flags: { oorva_brand: true, oorva_external_brand: 'true' }, warning: true },
  { name: 'flag-timeout', flags: on, delayed: true, warning: true },
  { name: 'delayed-flag', flags: on, enabled: true, delayed: true },
  { name: 'missing-description-on', flags: on, enabled: true, missingDesc: true },
  { name: 'missing-description-off', flags: { oorva_brand: false, oorva_external_brand: false }, missingDesc: true },
  { name: 'arbitrary-description', flags: on, enabled: true, description: 'Customer QuickServe Nearo' },
  { name: 'invalid-link-on', flags: on, enabled: true, invalidLink: true },
  { name: 'invalid-link-off', flags: { oorva_brand: false, oorva_external_brand: false }, invalidLink: true },
  { name: 'refund-warning', flags: on, enabled: true, outcome: 'captured_refund_queued' },
  { name: 'review-warning', flags: on, enabled: true, outcome: 'review_required' },
  { name: 'verification-http-error', flags: on, enabled: true, verifyStatus: 500 },
  { name: 'verification-malformed', flags: on, enabled: true, verifyBody: '{' },
  { name: 'verification-network-error', flags: on, enabled: true, verifyNetworkError: true },
];

let browser;
let passed = 0;
try {
  if (!scenarios.length) throw new Error('No checkout smoke scenarios selected');
  browser = await chromium.launch();
  for (const scenario of scenarios) {
    const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const unexpected = [];
    const errors = [];
    let configReads = 0;
    let flagReads = 0;
    let verifyPosts = 0;
    let postedBody;
    let releaseFlag;
    let flagArrived;
    const flagSeen = new Promise((resolve) => { flagArrived = resolve; });
    const flagGate = new Promise((resolve) => { releaseFlag = resolve; });
    let sawWarning;
    const warning = new Promise((resolve) => { sawWarning = resolve; });
    await page.addInitScript(() => {
      const property = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
      Object.defineProperty(Node.prototype, 'textContent', {
        ...property,
        set(value) {
          property.set.call(this, value);
          if (this.nodeType === 1 && this.id === 'brand-heading') window.__brandUpdates = (window.__brandUpdates || 0) + 1;
        },
      });
    });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'warning' && message.text() === 'Checkout display unavailable; using legacy identity.') sawWarning();
    });
    await context.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin && url.pathname === '/checkout/public-config.json') {
        configReads++;
        if (scenario.config === 'missing') return route.fulfill({ status: 404, body: '' });
        if (scenario.config === 'malformed') return route.fulfill({ status: 200, contentType: 'application/json', body: '{' });
        return route.fulfill({
          status: 200, contentType: 'application/json',
          body: JSON.stringify({
            supabaseOrigin: scenario.config === 'mismatch' ? 'https://otherlocal.supabase.co' : project,
            ...(scenario.config === 'extra' ? { unexpected: 'invalid' } : {}),
          }),
        });
      }
      if (url.origin === origin && ['/checkout/index.html', '/checkout/brand-display.js', '/checkout/payment-status.js'].includes(url.pathname)) {
        return route.continue();
      }
      if (request.url() === 'https://checkout.razorpay.com/v1/checkout.js' && request.method() === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/javascript', body: sdk });
      }
      if (url.origin === origin && ['/favicon.ico', '/checkout/favicon.ico'].includes(url.pathname)) {
        return route.fulfill({ status: 204 });
      }
      if (url.origin === project && url.pathname === '/functions/v1/verify-payment') {
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
        if (request.method() === 'GET') {
          flagReads++;
          flagArrived();
          if (scenario.delayed) await flagGate;
          return route.fulfill({
            status: scenario.flagStatus ?? 200,
            headers: { ...cors, 'Content-Type': 'application/json' },
            body: scenario.flagBody ?? JSON.stringify(scenario.flags ?? on),
          }).catch(() => {});
        }
        if (request.method() === 'POST') {
          verifyPosts++;
          postedBody = request.postDataJSON();
          if (scenario.verifyNetworkError) return route.abort('failed');
          return route.fulfill({
            status: scenario.verifyStatus ?? 200,
            headers: { ...cors, 'Content-Type': 'application/json' },
            body: scenario.verifyBody ?? JSON.stringify({ ok: true, outcome: scenario.outcome ?? 'captured_applied' }),
          });
        }
      }
      unexpected.push(`${request.method()} ${url.origin}${url.pathname}`);
      return route.abort('blockedbyclient');
    });
    try {
      const incomingDesc = scenario.description ?? legacyDesc;
      const params = new URLSearchParams({ o: scenario.invalidLink ? 'invalid' : 'order_test123', k: 'rzp_test_fixture', a: '54321', d: incomingDesc, v: verifyUrl });
      if (scenario.missingDesc) params.delete('d');
      const response = await page.goto(`${origin}/checkout/index.html?${params}`, { waitUntil: 'domcontentloaded' });
      assert.equal(response?.status(), 200, `${scenario.name}: checkout page missing`);
      if (!scenario.invalidLink) {
        await page.waitForFunction(() => window.__checkout?.opens === 1);
        assert.deepEqual(await page.evaluate(() => window.__checkout.gateway), {
          name: 'QuickServe', description: scenario.missingDesc ? 'QuickServe payment' : incomingDesc, order_id: 'order_test123',
          key: 'rzp_test_fixture', amount: 54321, currency: 'INR',
        }, `${scenario.name}: gateway payload changed`);
      }
      if (scenario.delayed) {
        await withTimeout(flagSeen, 'Delayed flag GET was not requested');
        assert.equal(await page.locator('#brand-heading').textContent(), legacyHeading);
        assert.equal(await page.evaluate(() => window.__checkout.opens), 1);
        if (scenario.warning) await withTimeout(warning, `${scenario.name}: timeout did not fail closed`);
        releaseFlag();
      } else if (scenario.warning) {
        await withTimeout(warning, `${scenario.name}: missing fail-closed warning`);
      } else {
        await withTimeout(flagSeen, `${scenario.name}: flag GET missing`);
      }
      await page.waitForFunction(() => window.__brandUpdates > 0);
      assert.equal(await page.locator('#brand-heading').textContent(), scenario.enabled ? oorvaHeading : legacyHeading, scenario.name);
      assert.equal(await page.title(), scenario.enabled ? 'Oorva · Secure payment · Your world, closer.' : 'QuickServe · Secure payment', scenario.name);
      assert.equal(await page.locator('#brand-badge').textContent(), scenario.enabled
        ? 'Payments are processed by Razorpay. Oorva never sees your card or UPI PIN. Your world, closer.'
        : 'Payments are processed by Razorpay. QuickServe never sees your card or UPI PIN.', scenario.name);
      if (scenario.invalidLink) {
        assert.equal(await page.locator('#status').textContent(), scenario.enabled
          ? 'This payment link is invalid. Go back to Oorva and tap Pay again. Your world, closer.'
          : 'This payment link is invalid. Go back to QuickServe and tap Pay again.', scenario.name);
        assert.equal(await page.evaluate(() => window.__checkout.opens), 0);
      } else {
        const displayedDesc = scenario.missingDesc
          ? (scenario.enabled ? 'Oorva payment — Your world, closer.' : 'QuickServe payment')
          : scenario.description ?? (scenario.enabled ? oorvaDesc : legacyDesc);
        assert.equal(await page.locator('#desc').textContent(), `${displayedDesc} · test mode`, scenario.name);
      }
      assert.equal(configReads, 1, `${scenario.name}: config was not read exactly once`);
      assert.equal(flagReads, scenario.noFlag ? 0 : 1, `${scenario.name}: unexpected flag GET`);

      if (!scenario.invalidLink) {
        await page.evaluate(() => window.__checkout.options.handler({
          razorpay_order_id: 'order_test123', razorpay_payment_id: 'pay_test123', razorpay_signature: 'synthetic',
        }));
        const pending = scenario.verifyStatus || scenario.verifyBody || scenario.verifyNetworkError;
        const expected = pending ? 'Confirmation pending; return to your booking to check status.'
          : scenario.outcome === 'captured_refund_queued' ? 'Payment was captured; a refund is queued. Return to your booking to check status.'
          : scenario.outcome === 'review_required' ? 'Payment was captured, but needs review. Return to your booking to check status.'
          : scenario.enabled ? 'Payment confirmed. You can close this page and return to Oorva. Your world, closer.'
          : 'Payment confirmed. You can close this page and return to QuickServe.';
        await page.waitForFunction((message) => document.querySelector('#status')?.textContent === message, expected);
        const statusClass = await page.locator('#status').getAttribute('class');
        assert.equal(statusClass?.includes('ok'), !pending && !scenario.outcome, `${scenario.name}: success styling`);
        assert.equal(statusClass?.includes('warning'), !!scenario.outcome, `${scenario.name}: warning styling`);
        assert.equal(verifyPosts, 1, `${scenario.name}: verification POST count`);
        assert.deepEqual(postedBody, { razorpay_order_id: 'order_test123', razorpay_payment_id: 'pay_test123', razorpay_signature: 'synthetic' });
      } else {
        assert.equal(verifyPosts, 0);
      }
      assert.deepEqual(unexpected, [], `${scenario.name}: unexpected network requests`);
      assert.deepEqual(errors, [], `${scenario.name}: page errors`);
      if (process.env.SHOTS_DIR && (scenario.name === 'on' || scenario.name === 'both-off')) {
        await mkdir(process.env.SHOTS_DIR, { recursive: true });
        await page.screenshot({ path: join(process.env.SHOTS_DIR, `checkout-brand-${scenario.name}.png`) });
      }
      passed++;
      console.log(`PASS ${scenario.name}`);
    } finally {
      releaseFlag();
      await context.close();
    }
  }
  if (!passed || passed !== scenarios.length) throw new Error(`Checkout smoke incomplete: ${passed}/${scenarios.length}`);
  console.log(`Checkout smoke: ${passed}/${scenarios.length} scenarios passed`);
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
