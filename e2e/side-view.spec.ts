/** The shot from the side, behind the club: what is drawn, the same in words, and that it fits everywhere. */
import type { Page } from '@playwright/test';
import type { LngLat } from '../src/geo/geo.ts';
import type { Round } from '../src/round/types.ts';
import { courseBag } from './bag.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { drawn, holeOf, packOf, putCourse } from './on-course.ts';
import { roundOf } from './play-steps.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

test.use({ board: 'full' });
test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

const QUEENSTOWN = 'queenstown-golf-club';
const WANAKA = 'wanaka-golf-club';
const TAPANUI = 'tapanui-golf-club';
/** In the rough left of Queenstown 5, with a row of trees about 40 m ahead. */
const BEHIND_TREES: LngLat = [168.6731, -45.04579];

/** On a hole, second shot. */
async function open(page: Page, course: string, number: number, settings: object = {}): Promise<void> {
  const holes = packOf(course).holes.filter((h) => h.number !== null).sort((a, b) => a.number! - b.number!);
  const i = holes.findIndex((h) => h.number === number);
  const hole = holeOf(course, number);
  const round: Round = {
    ...roundOf('now'), courseId: course, courseName: packOf(course).name, cards: [],
    holes: [...holes.slice(i), ...holes.slice(0, i)].map((h) => ({ key: h.id, holeId: h.id, lap: 1, number: h.number! })),
    players: [{ ...roundOf('now').players[0]!, cardId: null }],
  };
  const at = Date.now() - 60_000;
  const teeShot = {
    id: 'e1', roundId: 'now', n: 1, at, kind: 'shot',
    shot: { id: 's1', hole: hole.id, from: hole.line[0]!, accuracyM: 5, lie: 'tee', clubId: 'driver', clubName: 'Driver', size: 'full', target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at },
  };
  await putCourse(page, course, {
    photo: course === QUEENSTOWN || course === WANAKA,
    records: { clubs: courseBag(), settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', ...settings }], rounds: [round], roundEvents: [teeShot] },
  });
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
}
const why = (page: Page) => page.getByRole('dialog', { name: 'Why this club' });
const picture = (page: Page) => why(page).getByRole('img', { name: /from the side/ });
async function look(page: Page): Promise<void> {
  await page.locator('.sign.advice button.advice-chance').tap();
  await settled(page);
  await expect(picture(page)).toBeVisible();
}
const name = (what: string) => `side-${what}-${test.info().project.name}`;

test('trees in the way: drawn, in words, with the year and the ways past', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  const stop = await standAt(context, BEHIND_TREES, 4);
  await open(page, QUEENSTOWN, 5);
  await look(page);
  await expect(picture(page).locator('.side-tree')).toHaveCount(1);
  await expect(picture(page)).toHaveAttribute('aria-label', /^(Driver|[\w-]+( wedge)?) from the side\. It climbs to \d+\sm, \d+\sm away, and lands \d+\sm away at \d\d degrees\..*trees/i);
  await expect(why(page).locator('.side-trees')).toContainText(/trees .*\d+\sm away/i);
  await expect(why(page)).toContainText(/Trees are from a laser survey in 20\d\d.*\. They grow, and some get felled\./);
  await expect(why(page)).toContainText(/Drawn to scale\.|Heights are drawn twice as tall/);
  await expect(why(page).locator('.row.fact', { hasText: 'Comes down' })).toContainText(/\d+\sm away, at \d\d°/);
  await expect(why(page).getByRole('heading', { name: 'Past the trees' })).toBeVisible();
  await expect(why(page)).toContainText(/Over\. [\w -]+ clears them, and stops about \d+\sm short\./);
  await expect(why(page).getByRole('heading', { name: 'Your stance' })).toBeVisible();
  await expect(why(page)).toContainText(/side slope, about \d+%\. The ball is above your feet if you’re right-handed, and tends to go left\./i);
  await shot(page, name('trees'));
  await why(page).getByRole('heading', { name: 'Your stance' }).scrollIntoViewIfNeeded();
  await shot(page, name('trees-words'));
  await stop();
});

test('the flight on the drawing is the one in the words', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 20, from: 270 });
  const stop = await standAt(context, BEHIND_TREES, 4);
  await open(page, QUEENSTOWN, 5, { units: 'yards' });
  await look(page);
  const words = await why(page).innerText();
  expect(words).toMatch(/Highest point\s*\d+\syd up/);
  expect(words).not.toMatch(/\d\sm\b/);
  // The ball starts on the ground, comes down on it, and the picture stays inside its box.
  const off = await picture(page).evaluate((svg) => {
    const box = svg.getBoundingClientRect();
    const out: string[] = [];
    for (const el of svg.querySelectorAll('path, text, circle')) {
      if (el.closest('defs')) continue;
      const r = el.getBoundingClientRect();
      if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) out.push(`${el.getAttribute('class')} ${el.textContent}`);
    }
    return out;
  });
  expect(off).toEqual([]);
  await stop();
});

test('a course with no laser says so, and guesses at nothing', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  const stop = await standAt(context, [169.26081, -45.9373], 4);
  await open(page, TAPANUI, 3);
  await look(page);
  await expect(why(page)).toContainText('There are no laser heights here, so the ground is drawn level.');
  await expect(why(page)).toContainText('Trees are from the map, which doesn’t say how tall they are.');
  await expect(picture(page).locator('.side-tree')).toHaveCount(0);
  await expect(why(page)).not.toContainText(/ m tall|by about/);
  await expect(why(page).getByRole('heading', { name: 'Your stance' })).toHaveCount(0);
  await expect(why(page).locator('.row.fact', { hasText: 'Flag' })).toHaveCount(0);
  await shot(page, name('no-laser'));
  await stop();
});

test('it fits every screen, in every theme', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel');
  test.setTimeout(120_000);
  await forecast(context, watch, { kmh: 10, from: 200 });
  const stop = await standAt(context, BEHIND_TREES, 4);
  await open(page, QUEENSTOWN, 5);
  await look(page);
  for (const [width, height, what] of [...SIZES, [412, 839, 'a Pixel'] as const]) {
    await page.setViewportSize({ width, height });
    await expect(picture(page)).toBeVisible();
    await check(page, what);
    await picture(page).scrollIntoViewIfNeeded();
    const [box, room] = await picture(page).evaluate((svg) => [svg.getBoundingClientRect(), svg.closest('.group')!.getBoundingClientRect()].map((r) => ({ w: r.width, h: r.height })));
    expect(Math.abs(box!.w - room!.w), what).toBeLessThan(14);
    expect(box!.h, what).toBeGreaterThan(110);
    if (width === 320 || width === 951 || width === 852) await shot(page, `side-${width}`);
  }
  await page.setViewportSize({ width: 412, height: 839 });
  for (const theme of ['dark', 'outdoor'] as const) {
    await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
    await picture(page).scrollIntoViewIfNeeded();
    await shot(page, `side-${theme}`);
  }
  await button(page, 'Done').tap();
  await stop();
});
