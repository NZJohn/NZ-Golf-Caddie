/**
 * Easy to see, hear and work, by numbers, on every screen: goes to every address and taps what there is to tap, and checks how
 * letters stand out, what a screen reader is told, the keyboard, and words that break or are cut off when the phone's text is large.
 */
import type { Page } from '@playwright/test';
import { cut, faint, heard, loose, sheets, tabbing, textSize } from './access.ts';
import { PLACES, walk } from './everywhere.ts';
import { forecast } from './forecast.ts';
import { expect, test } from './golfer.ts';
import { faults } from './sizes.ts';
import { wellUsed } from './well-used.ts';

/** Calls this at the top, and again a screen further down until there is no more. */
async function down(page: Page, look: () => Promise<void>): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await look();
    const more = await page.evaluate(() => {
      const parts = [...document.querySelectorAll('dialog[open]')].pop() ? [[...document.querySelectorAll('dialog[open]')].pop()!] : [document.scrollingElement!, ...document.querySelectorAll('.hole-scroll, .panes > div, .ed-body, .card-page')];
      let moved = false;
      for (const el of parts) {
        const was = el.scrollTop;
        el.scrollTop += el.clientHeight * 0.7;
        if (el.scrollTop > was + 8) moved = true;
      }
      return moved;
    });
    if (!more) return;
    await page.waitForTimeout(60);
  }
}

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.beforeEach(async ({ watch, context }) => {
  test.skip(test.info().project.name !== 'pixel', 'The same browser either way');
  watch.expected.push(/GPU stall due to ReadPixels/, /photo/, /404/);
  await forecast(context, watch, { kmh: 25, from: 200 });
});

/** Fails with every fault there is, and where each was first seen. */
const none = (kind: string, found: Map<string, string>) => expect.soft([...found].map(([fault, where]) => `${where || '(start)'}: ${fault}`), kind).toEqual([]);
for (const [area, places] of Object.entries(PLACES)) {
  for (const theme of ['light', 'dark', 'outdoor'] as const) {
    test(`${area}, ${theme}: letters and icons stand out`, async ({ page }) => {
      test.setTimeout(600_000);
      await wellUsed(page, { theme });
      const found = new Map<string, string>();
      const steps = await walk(page, places, false, (where) => down(page, async () => (await faint(page)).forEach((f) => found.has(f) || found.set(f, where))));
      none('faint', found);
      expect(steps.length).toBeGreaterThanOrEqual(places.length);
    });
  }
  test(`${area}: what a screen reader is told, and words that break`, async ({ page }) => {
    test.setTimeout(600_000);
    await wellUsed(page);
    const names = new Map<string, string>();
    const breaks = new Map<string, string>();
    await walk(page, places, true, async (where) => {
      const { faults } = await heard(page);
      faults.forEach((f) => names.has(f) || names.set(f, where));
      (await loose(page)).forEach((f) => breaks.has(f) || breaks.set(f, where));
    });
    none('names, roles and order', names);
    none('numbers that can lose their unit', breaks);
  });
  test(`${area}: the keyboard`, async ({ page }) => {
    test.setTimeout(600_000);
    await wellUsed(page);
    const found = new Map<string, string>();
    await walk(page, places, false, async (where) => (await tabbing(page)).forEach((f) => found.has(f) || found.set(f, where)));
    none('keyboard', found);
  });
  test(`${area}: sheets take the focus and give it back`, async ({ page }) => {
    test.setTimeout(600_000);
    await wellUsed(page);
    const found = new Map<string, string>();
    const done = new Set<string>();
    for (const place of places) (await sheets(page, place, done)).forEach((f) => found.has(f) || found.set(f, place));
    none('sheets', found);
  });
  test(`${area}: twice the text`, async ({ page }) => {
    test.setTimeout(600_000);
    await wellUsed(page);
    const found = new Map<string, string>();
    await textSize(page, 2);
    await expect(page.locator('body')).toHaveCSS('font-size', '34px');
    await walk(page, places, false, async (where) => [...(await cut(page)), ...(await faults(page))].forEach((f) => found.has(f) || found.set(f, where)));
    none('cut off, lying over each other, or too small', found);
  });
}

test('what a sheet has to say is said inside it, since everything behind it is silent', async ({ page }) => {
  await wellUsed(page);
  await page.getByRole('button', { name: 'Score', exact: true }).tap();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('group', { name: 'Score for Hana' }).getByRole('button', { name: '5', exact: true }).tap();
  await expect(sheet.getByRole('status').filter({ hasText: 'Hana 5' })).toBeAttached();
  await expect(page.getByRole('status').filter({ hasText: 'Hana 5' })).toHaveCount(1);
});
test('high contrast on a computer still shows what is chosen, and more contrast on a phone darkens the greys', async ({ page }) => {
  await wellUsed(page);
  const looks = (chosen: string, other: string) =>
    page.evaluate(([a, b]) => [a, b].map((s) => getComputedStyle(document.querySelector(s!)!).backgroundColor), [chosen, other] as const);
  await page.emulateMedia({ forcedColors: 'active' });
  await page.getByRole('button', { name: 'Score', exact: true }).tap();
  await page.getByRole('dialog').getByRole('group', { name: 'Score for Hana' }).getByRole('button', { name: '5', exact: true }).tap();
  const [on, off] = await looks('dialog .keys [aria-pressed="true"]', 'dialog .keys [aria-pressed="false"]');
  expect(on).not.toBe(off);
  await page.emulateMedia({ forcedColors: 'none', contrast: 'more' });
  await page.goto('./#settings');
  const label = page.locator('.label').first();
  await expect(label).toBeVisible();
  const soft = () => label.evaluate((el) => getComputedStyle(el).color);
  const more = await soft();
  await page.emulateMedia({ contrast: 'no-preference' });
  expect(await soft()).not.toBe(more);
});
