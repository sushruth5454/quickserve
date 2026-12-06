// Kill-switch fallback smoke: with oorva_brand OFF on the private local stack the app must still load,
// render login, home and a category page, and produce no console or page errors.
// Entry point: `E2E_MODE=fallback node e2e/web-smoke.mjs` (dispatched before the full journey run).
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, devices } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://localhost:8081';
const SHOTS = process.env.SHOTS_DIR ?? 'e2e-shots';
const PRIVATE_LOCAL_E2E = process.env.PROJECT_REF === 'local'
  && process.env.SUPABASE_MGMT_URL === 'http://127.0.0.1:54399';

export async function runFallbackSmoke() {
  mkdirSync(SHOTS, { recursive: true });
  const failures = [];
  const consoleErrors = [];
  const pageErrors = [];

  if (!PRIVATE_LOCAL_E2E) {
    failures.push('guard: fallback smoke runs only on the private local stack (PROJECT_REF=local, SUPABASE_MGMT_URL=http://127.0.0.1:54399)');
  }

  if (!failures.length) {
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext({ ...devices['iPhone 15'], timezoneId: 'Asia/Kolkata' });
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      page.on('pageerror', (e) => pageErrors.push(`[${page.url()}] ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(`[${page.url()}] ${m.text()}`);
      });

      const steps = [
        ['fallback-login', '/login', async () => {
          await page.locator('body').getByText(/QuickServe|Oorva/).first().waitFor({ state: 'visible' });
        }],
        ['fallback-home', '/', async () => {
          await page.locator('body').getByText(/Choose a category|Home services|Top rated/).first().waitFor({ state: 'visible' });
        }],
        ['fallback-category', '/category/ac-repair?name=AC%20Repair', async () => {
          await page.locator('body').getByText('AC Repair').first().waitFor({ state: 'visible' });
        }],
      ];

      for (const [name, path, assert] of steps) {
        console.log(`> ${name}`);
        try {
          await page.goto(BASE + path);
          await page.waitForLoadState('networkidle').catch(() => undefined);
          await assert();
          await page.screenshot({ path: `${SHOTS}/${name}.png` });
        } catch (e) {
          const body = await page.locator('body').innerText().catch(() => '<body unavailable>');
          failures.push(`${name}: ${String(e?.message ?? e).split('\n')[0]} | url=${page.url()} | body=${body.slice(0, 800)}`);
          await page.screenshot({ path: `${SHOTS}/${name}-FAILED.png` }).catch(() => undefined);
        }
      }
    } finally {
      await browser.close();
    }
  }

  if (consoleErrors.length) failures.push(`console errors: ${consoleErrors.length} (${consoleErrors.slice(0, 5).join(' | ')})`);
  if (pageErrors.length) failures.push(`page errors: ${pageErrors.length} (${pageErrors.slice(0, 5).join(' | ')})`);

  const status = failures.length ? 'FAILED' : 'PASS';
  writeFileSync(`${SHOTS}/report.json`, JSON.stringify({ mode: 'fallback', status, failures, consoleErrors, pageErrors }, null, 2));
  console.log(`\nFallback smoke status: ${status}; failures: ${failures.length}; console errors: ${consoleErrors.length}; page errors: ${pageErrors.length}`);
  for (const f of failures) console.log(`FAIL ${f}`);
  return status === 'PASS' ? 0 : 1;
}
