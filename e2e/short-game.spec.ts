/** Around the green: the club, where to land it and how far it runs. Never on the green, and never in a competition. */
import type { Page } from '@playwright/test';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import type { Round } from '../src/round/types.ts';
import { courseBag } from './bag.ts';
import { forecast } from './forecast.ts';
import { button, expect, onLie, settled, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { drawn, holeOf, packOf, putCourse } from './on-course.ts';
import { COURSE, eventsOf, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

test.use({ board: 'full' });
test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

/** Metres from the middle of a green, back along the hole, or `turn` degrees round from there. */
function near(course: string, number: number, metres: number, turn = 0): LngLat {
  const h = holeOf(course, number);
  const f = localFrame(h.green.centre);
  const next = h.line.map(f.toXY).findLast((p) => Math.hypot(...p) > 20)!;
  const way = Math.atan2(next[0], next[1]) + (turn * Math.PI) / 180;
  return f.toLngLat([metres * Math.sin(way), metres * Math.cos(way)]);
}
function roundAt(course: string, number: number, more: Partial<Round>): Round {
  const holes = packOf(course).holes.filter((h) => h.number !== null).sort((a, b) => a.number! - b.number!);
  const first = holes.findIndex((h) => h.number === number);
  return {
    ...roundOf('now', more), courseId: course, courseName: packOf(course).name, cards: [], players: [{ ...roundOf('now').players[0]!, cardId: null }],
    holes: [...holes.slice(first), ...holes.slice(0, first)].map((h) => ({ key: h.id, holeId: h.id, lap: 1, number: h.number! })),
  };
}
/** The drive is behind them. */
const drive = (course: string, number: number) => ({
  id: 'e1', roundId: 'now', n: 1, at: Date.now() - 60_000, kind: 'shot',
  shot: { id: 's1', hole: holeOf(course, number).id, from: holeOf(course, number).line[0]!, accuracyM: 5, lie: 'tee', clubId: 'driver', clubName: 'Driver', size: 'full', target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: Date.now() - 60_000 },
});
async function open(page: Page, course: string, number: number, { settings = {}, without = [], ...more }: Partial<Round> & { settings?: object; without?: string[] } = {}): Promise<void> {
  await putCourse(page, course, {
    photo: course === COURSE,
    records: {
      clubs: courseBag().filter((c) => !without.includes(c.id)), settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', ...settings }],
      rounds: [roundAt(course, number, more)], roundEvents: [drive(course, number)],
    },
  });
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
}
const board = (page: Page) => page.locator('.sign.advice');
const club = (page: Page) => board(page).locator('.sign-club');
const mark = (page: Page) => page.getByRole('button', { name: /^Mark shot/ });
const spot = (page: Page) => page.getByRole('img', { name: 'Where to land it' });

test('a chip or a pitch: the club, where to land it, how far it runs, and why', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 10 });
  const stop = await standAt(context, near(COURSE, 16, 27), 3);
  await open(page, COURSE, 16);
  await expect(club(page)).toHaveText(/^(\d-iron|(Pitching|Gap|Sand) wedge)$/);
  await expect(board(page)).toContainText(/(Chip|Pitch|Bump and run)\. Land it \d+\sm onto the green/);
  await expect(board(page)).toContainText(/2\d\sm, about \d+ in the air and \d+ along the ground\. \w/);
  await expect(board(page).locator('.est')).toHaveText('est.');
  await expect(board(page)).not.toContainText(/plays|swing/);
  await expect(spot(page)).toBeVisible();
  await expect(mark(page)).toContainText((await club(page).innerText()).trim());
  await shot(page, `short-${test.info().project.name}`);

  // The other way to play it, and back.
  const first = await board(page).innerText();
  await board(page).getByRole('button', { name: /^Or: / }).tap();
  await expect.poll(() => board(page).innerText()).not.toBe(first);
  await shot(page, `short-other-${test.info().project.name}`);
  await board(page).getByRole('button', { name: /^Or: / }).tap();
  await expect.poll(() => board(page).innerText()).toBe(first);

  // Sand, a tap away. It is a long way for a sand wedge.
  await onLie(page, 'Bunker');
  await expect(club(page)).toHaveText('Gap wedge');
  await expect(board(page)).toContainText(/Bunker shot\. Land it /);
  await shot(page, `short-sand-${test.info().project.name}`);

  // A chip says nothing about how far the club goes, so it is saved with no size of swing.
  await mark(page).tap();
  await expect.poll(async () => (await eventsOf(page)).at(-1)).toMatchObject({ kind: 'shot', shot: { clubId: 'gw', size: null, lie: 'greensideBunker' } });
  await stop();
});

test('on the green it says putt, and nothing about where to hit it', async ({ page, context, watch }) => {
  await forecast(context, watch);
  const stop = await standAt(context, near(COURSE, 16, 3), 3);
  await open(page, COURSE, 16);
  await expect(board(page)).toContainText('Putt.');
  await expect(board(page)).not.toContainText(/Land|falls|hill|left|right|along the ground/);
  await expect(spot(page)).toHaveCount(0);
  await stop();
});

test('a long putt up a steep green: how far, and not how much it climbs, on the board or measured on the map', async ({ page, context, watch }) => {
  await forecast(context, watch);
  // The flag is more than a metre above this corner of the green.
  const stop = await standAt(context, near(COURSE, 16, 16, 30), 3);
  await open(page, COURSE, 16);
  await expect(board(page)).toContainText('Putt.');
  await expect(board(page)).toContainText('To the flag.');
  const map = (await page.locator('.map-gl').boundingBox())!;
  await page.touchscreen.tap(map.x + map.width / 2 - 20, map.y + 170);
  await expect(page.getByText('On to the flag')).toBeVisible();
  await expect(page.locator('.hole-board')).not.toContainText(/\d\s(m|yd) (up|down)|level/);
  await shot(page, `short-putt-${test.info().project.name}`);
  await stop();
});

test('in a competition there is no club, no landing spot and no slope', async ({ page, context, watch }) => {
  await forecast(context, watch);
  const stop = await standAt(context, near(COURSE, 16, 27), 3);
  await open(page, COURSE, 16, { competition: true });
  await expect(club(page)).toHaveText(/^2\d\sm$/);
  await expect(page.getByRole('main')).not.toContainText(/Land it|along the ground|Chip|Pitch|wedge|hill/);
  await expect(spot(page)).toHaveCount(0);
  await stop();
});

test('with no wedges, and with no laser heights, it still gives a sensible shot and says what is missing', async ({ page, context, watch }) => {
  await forecast(context, watch);
  const stop = await standAt(context, near('cromwell-golf-club', 2, 24), 3);
  await open(page, 'cromwell-golf-club', 2, { without: ['pw', 'gw', 'sw'] });
  await expect(club(page)).toHaveText(/^[6-9]-iron$/);
  await expect(board(page)).toContainText('No laser heights here, so the green’s slope isn’t counted.');
  await shot(page, `short-unknown-${test.info().project.name}`);
  await stop();
});

test('walking in from a full swing to a chip, the club never flashes to nothing', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel');
  await forecast(context, watch, { kmh: 0 });
  let stop = await standAt(context, near(COURSE, 16, 70), 3);
  await open(page, COURSE, 16);
  await expect(board(page)).toContainText(/\d+\sm, plays \d+/);
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => seen.push(document.querySelector('.sign-club')?.textContent ?? 'gone')).observe(document.querySelector('.hole-board')!, { subtree: true, childList: true, characterData: true });
  });
  for (const m of [56, 44, 32, 24]) {
    await stop();
    stop = await standAt(context, near(COURSE, 16, m), 3);
    await page.waitForTimeout(1800);
  }
  await expect(board(page)).toContainText('Land it ', { timeout: 15_000 });
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.filter((x) => !/iron|wedge/.test(x))).toEqual([]);
  await stop();
});

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height, what] of [...SIZES, [412, 839, 'a big Android phone'] as const]) {
    test(`${width}x${height}, ${what}: nothing cut off, covered or too small`, async ({ page, context, watch }) => {
      test.skip(test.info().project.name !== 'pixel');
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height });
      await forecast(context, watch, { kmh: 10 });
      const stop = await standAt(context, near(COURSE, 2, 31, 20), 4);
      for (const theme of ['light', 'dark', 'outdoor']) {
        await open(page, COURSE, 2, { settings: { theme } });
        await expect(board(page)).toContainText('Land it ');
        await settled(page);
        await check(page, `${theme}, the board`);
        if (theme === (width % 2 ? 'outdoor' : 'light') || width === 390) await shot(page, `short-${width}x${height}-${theme}`);
      }
      await stop();
    });
  }
});
