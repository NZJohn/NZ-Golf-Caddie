/** The plan for a hole: up by itself on the tee, starting with the club on the board, and out of the way at one tap. */
import type { Page } from '@playwright/test';
import type { LngLat } from '../src/geo/geo.ts';
import type { Round } from '../src/round/types.ts';
import { courseBag } from './bag.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { drawn, holeOf, packOf, putCourse } from './on-course.ts';
import { COURSE, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

test.use({ board: 'full' });
test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

const card = (page: Page) => page.getByRole('group', { name: 'Plan for this hole' });
/** All of what it says, whatever there is room for. */
const line = (page: Page, says: string | RegExp) => card(page).getByRole('button', { name: says });
const club = (page: Page) => page.locator('.advice .sign-club');
const labels = (page: Page) => page.locator('.map-label');
/** A round that starts on one hole of a course. */
function roundAt(course: string, number: number, more: Partial<Round> = {}): Round {
  const holes = packOf(course).holes.filter((h) => h.number !== null).sort((a, b) => a.number! - b.number!);
  const first = holes.findIndex((h) => h.number === number);
  return {
    ...roundOf('now', more), courseId: course, courseName: packOf(course).name, cards: [], players: [{ ...roundOf('now').players[0]!, cardId: null }],
    holes: [...holes.slice(first), ...holes.slice(0, first)].map((h) => ({ key: h.id, holeId: h.id, lap: 1, number: h.number! })),
  };
}
async function open(page: Page, course: string, number: number, { settings = {}, ...more }: Partial<Round> & { settings?: object } = {}): Promise<void> {
  await putCourse(page, course, {
    photo: course === COURSE,
    records: { clubs: courseBag(), settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', ...settings }], rounds: [roundAt(course, number, more)], roundEvents: [] },
  });
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
}
const more = async (page: Page, what: string | RegExp) => {
  await button(page, 'Menu').tap();
  await page.getByRole('dialog').getByRole('button', { name: what }).tap();
  await settled(page);
};
const tee = (course: string, number: number): LngLat => holeOf(course, number).line[0]!;

test('on the tee: the plan starts with the club on the board, and goes as soon as a shot is marked', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  const stop = await standAt(context, tee(COURSE, 5), 4);
  await open(page, COURSE, 5);
  await expect(line(page, /^\w.+, then .+/)).toBeVisible();
  const first = (await club(page).innerText()).trim();
  await expect(line(page, new RegExp(`^${first}, `))).toBeVisible();
  // The way on from there is on the map, with the next club and how far.
  await expect(labels(page).first()).toHaveText(/^[\w -]+ \d+$/);
  await shot(page, `plan-tee-${test.info().project.name}`);

  // The rest of it is a tap away.
  await card(page).getByRole('button', { name: /Show the whole plan/ }).tap();
  await settled(page);
  const sheet = page.getByRole('dialog');
  await expect(sheet.locator('.plan-shot').first()).toContainText(first);
  await expect(sheet.locator('.plan-shot').first()).toContainText(/leaves \d+\sm/i);
  await expect(sheet.locator('.plan-shot').last()).toContainText('To the flag');
  await expect(sheet).toContainText(/\d\.\d strokes/);
  await expect(sheet.getByText('Off the tee')).toBeVisible();
  await expect(sheet).toContainText(/Water left/);
  await shot(page, `plan-sheet-${test.info().project.name}`);
  await sheet.getByRole('button', { name: /Your note/ }).tap();
  await settled(page);
  await page.getByRole('textbox', { name: 'Note for hole 5' }).fill('Aim at the pine');
  await button(page, 'Done').tap();
  await more(page, /^Plan for this hole/);
  await expect(page.getByRole('dialog')).toContainText('Aim at the pine');
  await button(page, 'Done').tap();

  await expect(card(page)).toBeVisible();
  await page.locator('.round-do .mark').tap();
  await expect(card(page)).toHaveCount(0);
  await stop();
});

test('put away with one tap, for good, and still in the menu', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  const stop = await standAt(context, tee(COURSE, 12), 4);
  await open(page, COURSE, 12);
  await expect(card(page)).toBeVisible();
  // Three shots, so the map has a short name for each of the two to come.
  await expect(labels(page)).toHaveCount(2);
  await shot(page, `plan-par5-${test.info().project.name}`);
  await button(page, 'Hide the plan').tap();
  await expect(card(page)).toHaveCount(0);
  await page.reload();
  await drawn(page);
  await expect(labels(page)).toHaveCount(2);
  await expect(card(page)).toHaveCount(0);
  await more(page, /^Plan for this hole/);
  await expect(page.getByRole('dialog').locator('.plan-shot')).toHaveCount(3);
  await stop();
});

test('moving the target plans the rest again from there', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  const stop = await standAt(context, tee(COURSE, 5), 4);
  await open(page, COURSE, 5);
  await expect(card(page)).toBeVisible();
  const before = (await line(page, /whole plan/).getAttribute('aria-label'))!;
  const pin = page.getByRole('img', { name: /Where to aim/ });
  const flag = page.getByRole('img', { name: 'Flag' });
  const [a, b] = [(await pin.boundingBox())!, (await flag.boundingBox())!];
  const [x, y] = [a.x + a.width / 2, a.y + a.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  // Back down the hole, away from the flag.
  await page.mouse.move(x + (x - b.x) * 0.2, y + (y - b.y) * 0.35, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => line(page, /whole plan/).getAttribute('aria-label')).not.toBe(before);
  // Both settle on the same club, once the smart caddie has answered for the new spot.
  await expect
    .poll(async () => {
      const [says, first] = [await line(page, /whole plan/).getAttribute('aria-label'), (await club(page).innerText()).trim()];
      return says!.startsWith(`${first}, `) || `${first} on the board, and the plan says: ${says}`;
    })
    .toBe(true);
  await shot(page, `plan-moved-${test.info().project.name}`);
  await stop();
});

test('a competition has no plan', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  const stop = await standAt(context, tee(COURSE, 5), 4);
  await open(page, COURSE, 5, { competition: true });
  await expect(page.locator('.advice')).toContainText('To the flag');
  await page.waitForTimeout(2500);
  await expect(card(page)).toHaveCount(0);
  await expect(labels(page)).toHaveCount(0);
  await button(page, 'Menu').tap();
  await expect(page.getByRole('dialog')).toContainText('About this hole');
  await expect(page.getByRole('button', { name: /Plan for this hole/ })).toHaveCount(0);
  await stop();
});

test('where nothing but the hole is mapped, it says so', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  const [id, hole] = ['kaituna-golf-club', packOf('kaituna-golf-club').holes.find((h) => h.lineLengthM > 330 && h.number)!];
  const stop = await standAt(context, hole.line[0]!, 4);
  await open(page, id, hole.number!);
  await expect(line(page, /, then /)).toBeVisible();
  await more(page, /^Plan for this hole/);
  await expect(page.getByRole('dialog')).toContainText(/Not mapped here: .*bunkers.* and water/);
  await expect(page.getByRole('dialog')).not.toContainText(/no bunkers/i);
  await shot(page, `plan-bare-${test.info().project.name}`);
  await stop();
});

test('in practice it goes under the words about the ball', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  await open(page, COURSE, 5, { practice: true });
  await expect(card(page)).toBeVisible();
  await shot(page, `plan-practice-${test.info().project.name}`);
  await page.locator('.round-do .mark').tap();
  await expect(card(page)).toHaveCount(0);
  // With no plan either, those words stay beside Back and off the Flag button.
  const [bar, flag] = [(await page.locator('.practice-bar').boundingBox())!, (await page.locator('.map-tools .tool').first().boundingBox())!];
  expect(bar.y).toBeLessThan(20);
  expect(bar.y + bar.height <= flag.y || bar.x + bar.width <= flag.x).toBe(true);
});

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height, what] of [...SIZES, [412, 839, 'a big Android phone'] as const]) {
    test(`${width}x${height}, ${what}: nothing cut off, covered or too small`, async ({ page, context, watch }) => {
      test.skip(test.info().project.name !== 'pixel');
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height });
      await forecast(context, watch, { kmh: 0 });
      const stop = await standAt(context, tee(COURSE, 12), 4);
      for (const theme of ['light', 'dark', 'outdoor']) {
        await open(page, COURSE, 12, { settings: { theme, ...(theme === 'dark' && { units: 'yards' }) } });
        await expect(card(page)).toBeVisible();
        await check(page, `${theme}, the tee`);
        // It is over the map and not the club, the way back or the tools.
        const over = await page.evaluate(() => {
          const c = document.querySelector('.plan-card')!.getBoundingClientRect();
          return ['.advice .sign-club', '.map-top .back', '.map-tools'].filter((s) => {
            const r = document.querySelector(s)!.getBoundingClientRect();
            return r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top;
          });
        });
        expect(over).toEqual([]);
        if (theme === (width % 2 ? 'dark' : 'light')) await shot(page, `plan-${width}x${height}`);
        await card(page).getByRole('button', { name: /Show the whole plan/ }).tap();
        await settled(page);
        await check(page, `${theme}, the sheet`);
        if (theme === 'outdoor' && width === 390) await shot(page, `plan-sheet-${width}x${height}-${theme}`);
        await button(page, 'Done').tap();
      }
      await stop();
    });
  }
});
