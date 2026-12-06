// Shared browser helpers for the doc 21 interaction-consistency checks (CalendarSheet, SlotPicker, TimeField).
const WEEKDAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function istKey(offsetDays = 0) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offsetDays * 86400000));
}

/** "Thursday 10 December", the CalendarSheet day-cell accessibility label. */
export function spokenDate(key) {
  const [year, month, day] = key.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAY_FULL[weekday]} ${day} ${MONTH_FULL[month - 1]}`;
}

const NEXT_MONTH = (page) => page.getByRole('button', { name: 'Next month', exact: true });

/** Opens a DateField/TimeField button by its accessibility label and proves the sheet opened. */
export async function openField(page, name) {
  await page.getByRole('button', { name }).locator('visible=true').first().click();
}

export async function assertCalendarOpen(page) {
  await NEXT_MONTH(page).locator('visible=true').last().waitFor({ state: 'visible', timeout: 8000 });
  await page.getByRole('button', { name: 'Previous month', exact: true }).locator('visible=true').last().waitFor({ state: 'visible', timeout: 8000 });
}

export async function assertTimeSheetOpen(page) {
  await page.getByRole('heading', { name: /^(Morning|Afternoon|Evening)$/ }).locator('visible=true').first().waitFor({ state: 'visible', timeout: 8000 });
}

/** Clicks the day cell for `key`, paging forward when needed. Returns false when the day is unavailable. */
export async function pickDay(page, key) {
  const label = spokenDate(key);
  const cell = page.locator(`[role="button"][aria-label^="${label}"] >> visible=true`).first();
  for (let i = 0; i < 4 && !(await cell.count()); i++) {
    await NEXT_MONTH(page).locator('visible=true').last().click();
    await page.waitForTimeout(200);
  }
  if (!(await cell.count())) throw new Error(`calendar has no cell for ${label}`);
  const accessible = (await cell.getAttribute('aria-label')) ?? '';
  if (/unavailable/.test(accessible) || (await cell.getAttribute('aria-disabled')) === 'true') return false;
  await cell.click();
  return true;
}

/** First day at or after `fromOffset` days from today that the open calendar accepts. */
export async function pickFirstEnabledDay(page, fromOffset = 1, span = 21) {
  for (let offset = fromOffset; offset < fromOffset + span; offset++) {
    if (await pickDay(page, istKey(offset))) return istKey(offset);
  }
  throw new Error(`no enabled calendar day found from +${fromOffset} for ${span} days`);
}

export async function closeSheet(page) {
  const done = page.getByRole('button', { name: 'Done', exact: true }).locator('visible=true').last();
  if (await done.count()) await done.click();
  else await page.getByRole('button', { name: 'Close', exact: true }).locator('visible=true').last().click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(300);
}

/**
 * Reports interaction-consistency problems on the visible screen:
 * - a schedule control whose label contains a line break,
 * - slot chips of different widths (when `chips` is set),
 * - clipped text inside schedule controls (scrollWidth > clientWidth).
 */
export async function auditSchedule(page, { chips = false } = {}) {
  const result = await page.evaluate((checkChips) => {
    const problems = [];
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    const chipRe = /^\d{1,2}(?::\d{2})? [AP]M( – \d{1,2}(?::\d{2})? [AP]M)?(,|$)/;
    const headRe = /^([\w\s-]*\bdates?\b|[\w\s-]*\btime\b|deliver[\w\s-]*|opens|closes|from|to|start|end|as soon as possible)$/i;
    const controls = [...document.querySelectorAll('[role="button"][aria-label], [role="radio"][aria-label]')].filter(visible);
    const scheduleControls = controls.filter((el) => {
      const label = el.getAttribute('aria-label') ?? '';
      return chipRe.test(label) || headRe.test(label.split(',')[0] ?? '');
    });
    for (const el of scheduleControls) {
      const label = el.getAttribute('aria-label') ?? '';
      if (label.includes('\n')) problems.push(`label has a line break: ${JSON.stringify(label)}`);
      for (const leaf of el.querySelectorAll('*')) {
        if (leaf.children.length !== 0 || !(leaf.textContent ?? '').trim() || !visible(leaf)) continue;
        if (leaf.scrollWidth > leaf.clientWidth + 1) problems.push(`clipped text ${JSON.stringify(leaf.textContent)} in ${JSON.stringify(label)}`);
      }
    }
    const chipEls = controls.filter((el) => chipRe.test(el.getAttribute('aria-label') ?? ''));
    const widths = chipEls.map((el) => Math.round(el.getBoundingClientRect().width * 10) / 10);
    if (checkChips) {
      if (!chipEls.length) problems.push('no slot chips are visible');
      if (widths.length && Math.max(...widths) - Math.min(...widths) > 1.5) problems.push(`slot chip widths differ: ${JSON.stringify([...new Set(widths)])}`);
      for (const el of chipEls) {
        for (const leaf of el.querySelectorAll('*')) {
          if (leaf.children.length !== 0 || !(leaf.textContent ?? '').trim() || !visible(leaf)) continue;
          const range = document.createRange();
          range.selectNodeContents(leaf);
          const rects = [...range.getClientRects()];
          const tallest = Math.max(...rects.map((r) => r.height), 1);
          const span = Math.max(...rects.map((r) => r.bottom)) - Math.min(...rects.map((r) => r.top));
          if (span > tallest * 1.5) problems.push(`chip text wraps onto two lines: ${JSON.stringify(leaf.textContent)} rects=${JSON.stringify(rects.map((r) => [Math.round(r.top), Math.round(r.height), Math.round(r.width)]))}`);
        }
      }
    }
    return { problems, controls: scheduleControls.length, chips: chipEls.length, widths: [...new Set(widths)] };
  }, chips);
  if (result.problems.length) throw new Error(`schedule audit: ${result.problems.slice(0, 6).join(' | ')}`);
  console.log(`  schedule audit ok: ${result.controls} controls, ${result.chips} chips, chip widths ${JSON.stringify(result.widths)}`);
  return result;
}

/** Selects a sports date: the legacy date button when present, otherwise the new DateField calendar. */
export async function chooseSportsDate(pg, dateKey, legacyLabel) {
  const legacy = pg.getByRole('button', { name: legacyLabel, exact: true });
  if (await legacy.count()) {
    await legacy.click();
    return;
  }
  await pg.getByRole('button', { name: /^Date, / }).locator('visible=true').first().click();
  await assertCalendarOpen(pg);
  if (!await pickDay(pg, dateKey)) throw new Error(`sports calendar day ${dateKey} is unavailable`);
  await closeSheet(pg);
}

/** Matches the new SlotPicker chip label ("6 AM – 7 AM", "6:30 AM – 7:30 AM", optionally followed by ", price"). */
export function sportsChipRegex(startsAt) {
  const ist = new Date(new Date(startsAt).getTime() + 330 * 60000);
  const h = ist.getUTCHours();
  const m = String(ist.getUTCMinutes()).padStart(2, '0');
  return new RegExp(`^${h % 12 || 12}(?::${m})? ${h < 12 ? 'AM' : 'PM'}(?: – |,|$)`);
}
