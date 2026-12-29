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

test.use({ board: 'full' });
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

const log = (kind: string, found: Map<string, string>) => {
  for (const [fault, where] of found) console.log(`FAULT|${kind}|${where}|${fault}`);
  console.log(`COUNT|${kind}|${found.size}`);
};
for (const [area, places] of Object.entries(PLACES)) {
  for (const theme of ['light', 'dark', 'outdoor'] as const) {
    test(`${area}, ${theme}: letters and icons stand out`, async ({ page }) => {
      test.setTimeout(600_000);
      await wellUsed(page, { theme });
      const found = new Map<string, string>();
      const steps = await walk(page, places, false, (where) => down(page, async () => (await faint(page)).forEach((f) => found.has(f) || found.set(f, where))));
      log(`contrast ${theme} ${area}`, found);
      expect(steps.length).toBeGreaterThan(0);
    });
  }
  test(`${area}: what a screen reader is told, and words that break`, async ({ page }) => {
    test.setTimeout(600_000);
    await wellUsed(page);
    const names = new Map<string, string>();
    const breaks = new Map<string, string>();
    await walk(page, places, true, async (where) => {
      const { faults, order } = await heard(page);
      faults.forEach((f) => names.has(f) || names.set(f, where));
      if (!where.includes('>')) console.log(`HEARD|${where}|${order.join(' / ').slice(0, 6000)}`);
      (await loose(page)).forEach((f) => breaks.has(f) || breaks.set(f, where));
    });
    log(`names ${area}`, names);
    log(`breaks ${area}`, breaks);
  });
  test(`${area}: the keyboard`, async ({ page }) => {
    test.setTimeout(600_000);
    await wellUsed(page);
    const found = new Map<string, string>();
    await walk(page, places, false, async (where) => (await tabbing(page)).forEach((f) => found.has(f) || found.set(f, where)));
    log(`keyboard ${area}`, found);
  });
  test(`${area}: sheets take the focus and give it back`, async ({ page }) => {
    test.setTimeout(600_000);
    await wellUsed(page);
    const found = new Map<string, string>();
    const done = new Set<string>();
    for (const place of places) (await sheets(page, place, done)).forEach((f) => found.has(f) || found.set(f, place));
    log(`sheets ${area}`, found);
  });
  test(`${area}: twice the text`, async ({ page }) => {
    test.setTimeout(600_000);
    await wellUsed(page);
    const found = new Map<string, string>();
    await textSize(page, 2);
    await expect(page.locator('body')).toHaveCSS('font-size', '34px');
    await walk(page, places, false, async (where) => [...(await cut(page)), ...(await faults(page))].forEach((f) => found.has(f) || found.set(f, where)));
    log(`large ${area}`, found);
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
  const soft = () => page.evaluate(() => getComputedStyle(document.querySelector('.label, .note, small')!).color);
  const more = await soft();
  await page.emulateMedia({ contrast: 'no-preference' });
  expect(await soft()).not.toBe(more);
});
