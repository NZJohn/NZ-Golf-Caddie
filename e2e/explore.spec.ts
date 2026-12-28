import type { Page } from '@playwright/test';
import { button, choose, expect, heading, settled, test } from './golfer.ts';
import { courseLinks, download, startWithBag } from './course-steps.ts';
import { shot } from './shots.ts';

test.beforeEach(({ watch }) => {
  watch.expected.push(/404.*\/photos\//, /Failed to load resource.*404/, /GPU stall/);
});
const key = (page: Page, name: string) => page.locator('.pad').getByRole('button', { name, exact: true });

test('te anau card', async ({ page }) => {
  await startWithBag(page, 'courses/te-anau-golf-club');
  await download(page);
  await page.getByRole('link', { name: /^Scorecards/ }).tap();
  await page.getByRole('link', { name: 'Add a scorecard' }).tap();
  await button(page, 'White').tap();
  await choose(page, 'For', 'Men');
  await settled(page);
  await shot(page, 'x-teanau-new');
  await button(page, 'Start typing').tap();
  await expect(page.getByText(/came from the map/)).toBeVisible();
  await shot(page, 'x-teanau-ask');
  await button(page, 'Yes, all the same').tap();
  await settled(page);
  await shot(page, 'x-teanau-next');
  await button(page, 'Done').tap();
  await settled(page);
  await shot(page, 'x-teanau-list');
  // Back twice, by the phone.
  await page.goBack();
  await expect(heading(page, 'Te Anau Golf Club')).toBeVisible();
  await settled(page);
  await page.getByText('What’s known').scrollIntoViewIfNeeded();
  await shot(page, 'x-teanau-course');
  await page.goBack();
  await expect(courseLinks(page).first()).toBeVisible();
});

test('typed at speed, with the course open on a wide screen, then folded', async ({ page }) => {
  await page.setViewportSize({ width: 951, height: 620 });
  await startWithBag(page, 'courses/castle-hill-golf-course-9-hole-rustic');
  await download(page);
  await page.getByRole('link', { name: /^Scorecards/ }).click();
  await page.getByRole('link', { name: 'Add a scorecard' }).click();
  await button(page, 'Red').click();
  await choose(page, 'For', 'Women');
  await choose(page, 'Holes on the card', '9');
  await settled(page);
  await shot(page, 'x-wide-new');
  await button(page, 'Start typing').click();
  // As fast as the page can take them, with no waiting between.
  await page.locator('.pad').waitFor();
  await page.evaluate(async () => {
    const tap = async (label: string) => {
      const b = [...document.querySelectorAll<HTMLButtonElement>('.pad button')].find((x) => (x.getAttribute('aria-label') ?? x.textContent) === label);
      if (!b) throw new Error(`no ${label}`);
      b.click();
      await new Promise((r) => setTimeout(r, 0));
    };
    for (const p of [4, 4, 3, 5, 4, 4, 3, 4, 5]) await tap(`Par ${p}`);
    for (const p of [1, 2, 3, 4, 5, 6, 7, 8, 9]) await tap(String(p));
    for (const n of [301, 302, 133, 404, 305, 306, 107, 308, 409]) for (const d of String(n)) await tap(d);
  });
  await expect(page.getByRole('row', { name: /^Total/ })).toHaveText(/Total\s*36\s*2575/);
  await shot(page, 'x-wide-full');
  await page.setViewportSize({ width: 382, height: 600 });
  await expect(page.getByRole('button', { name: 'Rating, empty' })).toHaveAttribute('aria-current', 'true');
  await key(page, '3').tap();
  await key(page, '4').tap();
  await key(page, '1').tap();
  await key(page, '9').tap();
  await key(page, '8').tap();
  await expect(page.getByText('The card is full')).toBeVisible();
  await settled(page);
  await shot(page, 'x-folded-full');
  await button(page, 'Card details').tap();
  await button(page, 'Copy for another tee').tap();
  await expect(heading(page, 'Copy a card')).toBeVisible();
  await settled(page);
  await shot(page, 'x-copy');
  await button(page, 'Cancel').tap();
  await expect(heading(page, 'Scorecards')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Red, women/ })).toContainText('Par 36, 2575 m, 9 holes');
  await page.getByRole('button', { name: 'Back' }).tap();
  await expect(heading(page, 'Castle Hill Golf Course (9-hole rustic)')).toBeVisible();
  await settled(page);
  await page.getByText('What’s known').scrollIntoViewIfNeeded();
  await shot(page, 'x-castle-card');
});
