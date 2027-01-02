/** The club for the shot in front of the player: how it is worked out, what changes it, and what it says when it doesn't know. */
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

/** Metres short of the middle of a green, on the line the hole is played along. */
function short(course: string, number: number, metres: number): LngLat {
  const h = holeOf(course, number);
  const f = localFrame(h.green.centre);
  const line = h.line.map(f.toXY).reverse();
  const next = line.find((p) => Math.hypot(...p) >= metres)!;
  const d = Math.hypot(...next);
  return f.toLngLat([(next[0] * metres) / d, (next[1] * metres) / d]);
}
/** A round on any course, on one hole of it. */
function roundAt(course: string, number: number, more: Partial<Round> = {}): Round {
  const holes = packOf(course).holes.filter((h) => h.number !== null).sort((a, b) => a.number! - b.number!);
  const first = holes.findIndex((h) => h.number === number);
  const order = [...holes.slice(first), ...holes.slice(0, first)];
  return { ...roundOf('now', more), courseId: course, courseName: packOf(course).name, holes: more.holes ?? order.map((h) => ({ key: h.id, holeId: h.id, lap: 1, number: h.number! })), cards: [], players: [{ ...roundOf('now').players[0]!, cardId: null }] };
}
/** The shot is the second on the hole, so that it isn't from a tee. */
const teeShot = (course: string, number: number) => ({
  id: 'e1', roundId: 'now', n: 1, at: Date.now() - 60_000, kind: 'shot',
  shot: { id: 's1', hole: holeOf(course, number).id, from: holeOf(course, number).line[0]!, accuracyM: 5, lie: 'tee', clubId: 'driver', clubName: 'Driver', size: 'full', target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: Date.now() - 60_000 },
});
async function open(page: Page, course: string, number: number, { first = false, settings = {}, ...more }: Partial<Round> & { first?: boolean; settings?: object } = {}): Promise<void> {
  await putCourse(page, course, {
    photo: course === COURSE,
    records: { clubs: courseBag(), settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', ...settings }], rounds: [roundAt(course, number, more)], roundEvents: first ? [] : [teeShot(course, number)] },
  });
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
}
const board = (page: Page) => page.locator('.sign.advice');
const club = (page: Page) => board(page).locator('.sign-club');
const plays = async (page: Page) => Number(/plays (\d+)/.exec(await board(page).innerText())?.[1]);
const openSheet = async (page: Page) => {
  await board(page).locator('.advice-top button').tap();
  await settled(page);
  return page.getByRole('dialog');
};
const CLUB = /^(Driver|\d-(wood|hybrid|iron)|(Pitching|Gap|Sand) wedge)$/;

test('the club, what changes it, and the working', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 20, from: 200, tempC: 8 });
  const stop = await standAt(context, short(COURSE, 16, 130));
  await open(page, COURSE, 16);
  await expect(club(page)).toHaveText(CLUB);
  await expect(board(page)).toContainText(/swing\. Aim /);
  await expect(board(page)).toContainText(/1[23]\d\sm, plays \d+/);
  await expect(board(page).locator('.advice-near li')).toHaveCount(3);
  await expect(board(page).locator('.advice-near li').first()).toContainText(/\d+\sm short/);
  await expect(board(page).locator('.advice-near li').last()).toContainText(/\d+\sm past/);
  await expect(page.getByRole('button', { name: /^Mark shot/ })).toContainText((await club(page).innerText()).trim());
  await shot(page, `advice-approach-${test.info().project.name}`);

  // One tap for the lie.
  const before = await plays(page);
  await onLie(page, 'Heavy rough');
  await expect(board(page)).toContainText('from heavy rough');
  await expect(board(page).locator('.est')).toHaveText('est.');
  await expect.poll(() => plays(page)).toBeGreaterThan(before + 15);
  await expect(page.locator('.lie-now')).toContainText('In heavy rough');
  await shot(page, `advice-rough-${test.info().project.name}`);
  await page.reload();
  await drawn(page);
  await expect(board(page)).toContainText('from heavy rough');
  await onLie(page, 'Fairway');
  await expect.poll(() => plays(page)).toBeLessThan(before + 5);
  await expect(board(page).locator('.est')).toHaveCount(0);

  // The working adds up.
  let sheet = await openSheet(page);
  await expect(sheet.getByText('Bunkers and water ahead')).toBeVisible();
  const figure = async (label: RegExp) => Number((await sheet.locator('.row.fact').filter({ hasText: label }).first().locator('b').innerText()).replace('−', '-').replace(/[^\d-]/g, ''));
  expect((await figure(/^Distance/)) + (await figure(/^(Uphill|Downhill|Level)/)) + (await figure(/^Wind/)) + (await figure(/^Air/))).toBe(await figure(/^Plays like/));
  await shot(page, `advice-sheet-${test.info().project.name}`);
  await sheet.getByText('Bunkers and water ahead').scrollIntoViewIfNeeded();
  await shot(page, `advice-sheet-2-${test.info().project.name}`);

  // A laser distance, for this shot.
  await sheet.getByRole('textbox', { name: 'Laser distance' }).fill('151');
  await button(page, 'Done').tap();
  await expect(board(page)).toContainText('151 m, plays');
  await expect(board(page)).toContainText('Laser distance.');

  // Another wind: many taps, one change to the round, and back to the forecast.
  sheet = await openSheet(page);
  for (let i = 0; i < 4; i++) await button(page, 'More wind').tap();
  await button(page, 'Done').tap();
  await expect(board(page)).toContainText('Using the wind you set');
  await expect.poll(async () => (await eventsOf(page)).filter((e) => e.kind === 'wind')).toHaveLength(1);
  expect((await eventsOf(page)).at(-1)).toMatchObject({ kind: 'wind', wind: { kmh: 40, source: 'player' } });
  sheet = await openSheet(page);
  await sheet.getByRole('button', { name: /^Use the forecast, 20\skm\/h from the south/ }).tap();
  // And another club than the one suggested.
  await button(page, '5-iron').tap();
  await button(page, 'Done').tap();
  await expect(board(page)).not.toContainText('Using the wind you set');
  await expect(page.getByRole('button', { name: /^Mark shot/ })).toContainText('5-iron');
  await stop();
});

test('up a big hill, on a slope map the climb counts', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  await open(page, COURSE, 14, { first: true });
  await expect(board(page)).toContainText(/Uphill 1[23]\sm/);
  expect(await plays(page)).toBeGreaterThan(178);
  await shot(page, `advice-tee-${test.info().project.name}`);
});

test('on the green, beside it and in the sand there is no full swing', async ({ page, context, watch }) => {
  await forecast(context, watch);
  let stop = await standAt(context, holeOf(COURSE, 7).green.centre, 3);
  await open(page, COURSE, 7);
  await expect(club(page)).toHaveText('Putt');
  // Right by the flag, and "0 m" would look like a mistake.
  await expect(board(page)).toContainText(/(Under 1|[12])\sm To the flag\./);
  await shot(page, `advice-green-${test.info().project.name}`);
  await page.getByRole('button', { name: /^Mark putt/ }).tap();
  await expect.poll(async () => (await eventsOf(page)).at(-1)).toMatchObject({ kind: 'shot', shot: { lie: 'green', clubName: 'Putter' } });
  await stop();
  stop = await standAt(context, short(COURSE, 7, 30), 3);
  await expect(board(page)).toContainText(/(Chip|Pitch|Bump and run)\. Land it /, { timeout: 20_000 });
  await onLie(page, 'Bunker');
  await expect(board(page)).toContainText('Bunker shot. Land it ');
  await stop();
});

test('a bunker beside another hole’s green isn’t a greenside one', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  // 112 m from this green and 15 m from another.
  const sand = packOf('otago-golf-club').features.find((f) => f.id === 'osm:w789749672')!.geometry;
  if (sand.type !== 'Polygon') throw new Error('It has gone from the map');
  const ring = sand.coordinates[0]!;
  const stop = await standAt(context, [0, 1].map((i) => ring.reduce((sum, p) => sum + p[i]!, 0) / ring.length) as LngLat, 3);
  await open(page, 'otago-golf-club', 15);
  const mark = page.getByRole('button', { name: /^Mark shot/ });
  await expect(mark).toContainText('fairway bunker');
  const before = await club(page).innerText();
  await onLie(page, 'Fairway');
  await expect(mark).not.toContainText('bunker');
  await onLie(page, 'Bunker');
  await expect(mark).toContainText('fairway bunker');
  await expect(club(page)).toHaveText(before);
  await expect(board(page)).not.toContainText('Out of reach');
  await stop();
});

test('the club for one hole isn’t kept for the next when that one isn’t on the map', async ({ page, context, watch }) => {
  await forecast(context, watch);
  const stop = await standAt(context, short(COURSE, 16, 130));
  const round = roundAt(COURSE, 16);
  round.holes[1] = { key: 'card:17', holeId: 'card:17', lap: 1, number: 17 };
  await open(page, COURSE, 16, { holes: round.holes });
  const mark = page.getByRole('button', { name: /^Mark shot/ });
  await expect(club(page)).toHaveText(CLUB);
  await expect(mark).toContainText((await club(page).innerText()).trim());
  await page.getByRole('button', { name: /Choose another hole/ }).tap();
  await settled(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Hole 17, no score' }).tap();
  await expect(page.locator('.round-strip')).toContainText('Hole 17 isn’t on the map');
  await expect(mark).not.toContainText(/wood|hybrid|iron|wedge|Driver/);
  await mark.tap();
  await expect.poll(async () => (await eventsOf(page)).at(-1)).toMatchObject({ kind: 'shot', shot: { hole: 'card:17', clubId: null, advised: null } });
  await stop();
});

test('when the phone shuts the calculator down without a word, the club still follows the player', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  await page.addInitScript(() => {
    const Real = Worker;
    const all: { hushed: boolean }[] = [];
    Object.assign(window, { hush: () => all.forEach((w) => (w.hushed = true)) });
    window.Worker = class extends Real {
      hushed = false;
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        all.push(this);
        const post = this.postMessage.bind(this);
        this.postMessage = ((...m: [unknown]) => this.hushed || post(...m)) as Worker['postMessage'];
      }
    };
  });
  let stop = await standAt(context, short(COURSE, 16, 130));
  await open(page, COURSE, 16);
  await expect(board(page)).toContainText(/1[23]\d\sm, plays/);
  await page.evaluate(() => (window as unknown as { hush(): void }).hush());
  await stop();
  stop = await standAt(context, short(COURSE, 16, 90));
  // Until it is found out, the old club is up with the old distance beside it.
  await expect(board(page)).toContainText(/(8|9)\d\sm, plays/, { timeout: 25_000 });
  await stop();
});

test('with no forecast and no laser heights it says what isn’t counted', async ({ page, context, watch }) => {
  await forecast(context, watch, 'down');
  await open(page, 'cromwell-golf-club', 2, { first: true });
  await expect(club(page)).toHaveText(CLUB);
  await expect(board(page)).toContainText('No laser heights here, so hills aren’t counted. No forecast, so wind isn’t counted.');
  await expect(board(page)).not.toContainText(/hill \d|Level/);
  await shot(page, `advice-unknown-${test.info().project.name}`);
});

test('in a competition: how far, the forecast, and a club to write down', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 24, from: 225 });
  const stop = await standAt(context, short(COURSE, 5, 130));
  await open(page, COURSE, 5, { competition: true });
  await expect(club(page)).toHaveText(/^1[23]\d\sm$/);
  await expect(board(page)).toContainText('Forecast wind 24 km/h from the south-west, just now.');
  await expect(board(page)).not.toContainText(/plays|Aim|hill|swing/i);
  await expect(page.locator('.lie-now')).toHaveCount(0);
  await shot(page, `advice-competition-${test.info().project.name}`);
  const sheet = await openSheet(page);
  await expect(sheet).not.toContainText(/plays|Aim|hill|rough/i);
  await button(page, '6-iron').tap();
  await expect(button(page, '6-iron')).toHaveAttribute('aria-pressed', 'true');
  await shot(page, `advice-competition-sheet-${test.info().project.name}`);
  await button(page, 'Done').tap();
  await expect(page.getByRole('button', { name: /^Mark shot/ })).toContainText('6-iron');
  await stop();
});

test('the first answer takes well under a second on a slow phone', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel');
  await forecast(context, watch, { kmh: 30, from: 100 });
  await page.addInitScript(() => {
    const Real = Worker;
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        const post = this.postMessage.bind(this);
        this.postMessage = ((m: { ask?: { kind: string } }) => {
          if (m.ask?.kind === 'shot') Object.assign(window, { asked: { url: String(url), m } });
          post(m);
        }) as Worker['postMessage'];
      }
    };
  });
  await open(page, COURSE, 9, { first: true, settings: { windGrowsWithHeight: true } });
  await expect(club(page)).toHaveText(CLUB);
  // The same question to a worker that has only just started, once the map has stopped keeping the test machine busy.
  const ms = await page.evaluate(async () => {
    const { url, m } = (window as unknown as { asked: { url: string; m: object } }).asked;
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      const began = performance.now();
      const w = new Worker(url, { type: 'module' });
      await new Promise((ok) => {
        w.onmessage = ok;
        w.postMessage(m);
      });
      times.push(Math.round(performance.now() - began));
      w.terminate();
    }
    return times;
  });
  console.log(`First answers with starting the worker, ms: ${ms.join(', ')}`);
  // Slowing the browser down doesn't reach a worker, so a phone six times slower is allowed for here.
  expect(Math.min(...ms) * 6).toBeLessThan(1000);
});

test('the estimates for lies can be changed, and put back', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  const stop = await standAt(context, short(COURSE, 16, 130));
  await open(page, COURSE, 16);
  await onLie(page, 'Light rough');
  await expect(board(page)).toContainText('from light rough');
  const before = await plays(page);
  await page.goto('./#settings/lies');
  await expect(page.getByRole('heading', { name: 'Lies', level: 1 })).toBeVisible();
  await shot(page, `advice-lies-${test.info().project.name}`);
  for (let i = 0; i < 4; i++) await button(page, 'Less distance, light rough').tap();
  await page.goto('./#play/now');
  await drawn(page);
  await expect(board(page)).toContainText('from light rough');
  await expect.poll(() => plays(page)).toBeGreaterThan(before + 20);
  await page.goto('./#settings/lies');
  await button(page, 'Put our estimates back').tap();
  await expect(button(page, 'Put our estimates back')).toHaveCount(0);
  await stop();
});

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height, what] of [...SIZES, [412, 839, 'a big Android phone'] as const]) {
    test(`${width}x${height}, ${what}: nothing cut off, covered or too small`, async ({ page, context, watch }) => {
      test.skip(test.info().project.name !== 'pixel');
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height });
      // The longest name, and something it can't count.
      await forecast(context, watch, 'down');
      const stop = await standAt(context, short(COURSE, 2, 98), 4);
      for (const theme of ['light', 'dark', 'outdoor']) {
        await open(page, COURSE, 2, { settings: { theme } });
        await expect(club(page)).toHaveText('Pitching wedge');
        await check(page, `${theme}, the board`);
        if (theme === (width % 2 ? 'dark' : 'light') || width === 390 || width === 320) await shot(page, `advice-${width}x${height}-${theme}`);
        await openSheet(page);
        await check(page, `${theme}, the sheet`);
        await button(page, 'Done').tap();
        await page.goto('./#settings/lies');
        await expect(page.getByRole('heading', { name: 'Lies', level: 1 })).toBeVisible();
        await check(page, `${theme}, lies`);
      }
      await stop();
    });
  }
});
