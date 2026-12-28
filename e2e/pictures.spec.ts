/** Temporary: pictures for the owner, and odd moments on small screens. */
import type { Page } from '@playwright/test';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import { makeRound, runs, tees } from '../src/round/setup.ts';
import type { EventBody, Player, Round, RoundEvent, Shot } from '../src/round/types.ts';
import { courseBag } from './bag.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test } from './golfer.ts';
import { courseOf } from './golf-round.ts';
import { standAt } from './gps/stand.ts';
import { drawn, packOf, putCourse } from './on-course.ts';
import { shot } from './shots.ts';
import { check } from './sizes.ts';

const WANAKA = 'wanaka-golf-club';
const course = courseOf(WANAKA);
const run = runs(course)[0]!;
const list = tees(course, run);
const white = list.find((t) => t.colour === 'white' && t.gender === 'men') ?? list[0]!;
const red = list.find((t) => t.gender === 'women') ?? white;
const person = (id: string, name: string, strokes: number, tee = white): Player => ({ id, name, me: id === 'me', gender: tee.gender ?? 'men', cardId: tee.id, handicapIndex: strokes, courseHandicap: strokes });
const FOUR = [person('me', 'Me', 16), person('hemi', 'Hemi', 9), person('mere', 'Mere', 22, red), person('jo', 'Jo', 28)];
const round = (players: Player[], over: Partial<Round> = {}): Round => ({
  ...makeRound({ course, run, start: run.holes[0]!.key, format: 'stableford', net: true, players, bagId: 'bag', competition: false, practice: false }, 'now', Date.now() - 3 * 3_600_000 - 12 * 60_000), ...over,
});
const map = (n: number) => packOf(WANAKA).holes.find((h) => h.number === n)!;
/** Metres short of the green, along the line of the hole. */
function short(n: number, metres: number, right = 0): LngLat {
  const h = map(n);
  const f = localFrame(h.green.centre);
  const line = h.line.map(f.toXY).reverse();
  const next = line.find((p) => Math.hypot(...p) >= metres) ?? line.at(-1)!;
  const d = Math.hypot(...next);
  return f.toLngLat([(next[0] * metres) / d + (next[1] / d) * right, (next[1] * metres) / d - (next[0] / d) * right]);
}
let nth = 0;
const numbered = (bodies: EventBody[]): RoundEvent[] => bodies.map((b, i) => ({ ...b, id: `e${nth}-${i + 1}`, roundId: `now${nth}`, n: i + 1, at: Date.now() - (bodies.length - i) * 60_000 }) as RoundEvent);
const hit = (n: number, id: string, from: LngLat, clubName: string, lie: Shot['lie']): EventBody => ({ kind: 'shot', shot: { id, hole: map(n).id, from, accuracyM: 4, lie, clubId: null, clubName, size: 'full', target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: Date.now() - 60_000 } });
/** Over the men's par. */
const PLAYED: Record<string, number[]> = {
  me: [1, 0, 1, 1, 0, 1, 2, 0, 1, 1, 0, 1, 0, 1, 1, -1, 1, 1],
  hemi: [0, 1, 0, 1, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, -1, 1, 0, 1],
  mere: [2, 1, 1, 1, 2, 1, 1, 2, 1, 1, 0, 2, 1, 1, 2, 1, 1, 2],
  jo: [2, 2, 1, 3, 1, 1, 2, 2, 1, 2, 2, 1, 1, 3, 0, 2, 1, 2],
};
const parOf = (i: number): number => white.card!.holes.find((x) => x.number === run.holes[i]!.number)!.par!;
const scores = (upTo: number): EventBody[] =>
  run.holes.slice(0, upTo).flatMap((h, i) => Object.entries(PLAYED).map(([player, s]): EventBody => ({ kind: 'score', hole: h.key, player, score: { strokes: parOf(i) + s[i]!, putts: player === 'me' ? (i % 4 === 1 ? 1 : 2) : null, penalties: 0, pickedUp: false } })));
const goto = (n: number): EventBody => ({ kind: 'goto', hole: map(n).id, why: 'player' });
async function open(page: Page, r: Round, bodies: EventBody[], where = '', settings: object = {}): Promise<void> {
  nth++;
  await putCourse(page, WANAKA, { photo: true, records: { clubs: courseBag(), rounds: [{ ...r, id: `now${nth}` }], roundEvents: numbered(bodies), settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', ...settings }] } });
  await page.goto(`./#play/now${nth}${where}`);
  await page.reload();
}
const final = async (page: Page, name: string) => {
  await settled(page);
  await page.waitForTimeout(700);
  if (process.env.SHOTS) await page.screenshot({ path: `shots/final-${name}.jpg`, type: 'jpeg', quality: 78 });
};
const markButton = (page: Page) => page.locator('.round-do .mark');

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

test.describe('for the owner', () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 412, height: 839 } });
  test('pictures', async ({ page, context, watch }) => {
    test.skip(test.info().project.name !== 'pixel');
    test.setTimeout(120_000);
    await forecast(context, watch, { kmh: 18, from: 290, tempC: 19 });
    let stop = await standAt(context, map(1).line[0]!, 4);
    // Starting
    await putCourse(page, WANAKA, { photo: true, records: { clubs: courseBag(), settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo' }], bags: [{ id: 'bag', name: 'My bag', handicap: 16, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 }] } });
    await page.goto(`./#play/new/${WANAKA}`);
    await page.reload();
    await expect(page.getByRole('button', { name: /^Start round/ })).toBeVisible();
    await final(page, 'starting-a-round');
    await stop();

    // On a hole, with advice
    const N = 3;
    stop = await standAt(context, short(N, 138, 4), 4);
    await open(page, round(FOUR), [...scores(N - 1), goto(N), hit(N, 'a', map(N).line[0]!, 'Driver', 'tee')]);
    await drawn(page);
    await expect(page.locator('.advice .sign-club')).toHaveText(/iron|hybrid|wedge/);
    await final(page, 'on-a-hole-with-advice');
    await markButton(page).tap();
    await expect(page.locator('.round-strip')).toContainText('Shot 2 saved');
    await final(page, 'shot-marked');
    await button(page, 'Score').tap();
    await settled(page);
    await page.getByRole('group', { name: 'Score for Hemi' }).getByRole('button', { name: /par/ }).tap();
    await page.getByRole('group', { name: 'Score for Mere' }).getByRole('button', { name: /^5/ }).tap();
    await final(page, 'score-for-four');
    await stop();

    stop = await standAt(context, short(14, 152, -3), 4);
    await open(page, round(FOUR), [...scores(13), goto(14), hit(14, 'a', map(14).line[0]!, 'Driver', 'tee')], '', { theme: 'outdoor' });
    await drawn(page);
    await expect(page.locator('.advice .sign-club')).toHaveText(/iron|hybrid|wedge|wood/);
    await final(page, 'bright-sun');
    await open(page, round(FOUR), scores(12), '/card');
    await expect(page.getByRole('heading', { name: 'Scorecard', level: 1 })).toBeVisible();
    await final(page, 'scorecard');
    await open(page, round(FOUR), [...scores(18), { kind: 'finish' }], '/summary');
    await expect(page.getByRole('heading', { name: 'Round finished', level: 1 })).toBeVisible();
    await final(page, 'summary');
    await stop();

    // Practice
    await putCourse(page, WANAKA, { photo: true, records: { clubs: courseBag(), settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo' }], rounds: [], roundEvents: [] } });
    await page.goto(`./#play/practice/${WANAKA}`);
    await page.reload();
    await button(page, 'Start practising').tap();
    const old = page.getByRole('alertdialog').getByRole('button', { name: 'Finish it' });
    await page.waitForTimeout(500);
    if (await old.isVisible()) await old.tap();
    await drawn(page);
    await expect(markButton(page)).toBeEnabled();
    await markButton(page).tap();
    await expect(page.getByRole('region', { name: 'Practice' })).toContainText(/went \d+ m/);
    await page.waitForTimeout(2500);
    await expect(markButton(page)).toBeEnabled();
    await final(page, 'practice-from-a-chair');
  });
});

test.describe('odd moments', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height] of [[320, 568], [640, 360], [293, 508], [390, 664], [951, 620]] as const) {
    test(`odd ${width}x${height}`, async ({ page, context, watch }) => {
      test.skip(test.info().project.name !== 'pixel');
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height });
      await forecast(context, watch, { kmh: 31, from: 330, tempC: 4 });
      const at = `${width}x${height}`;
      let stop = await standAt(context, short(9, 185, 20), 22);
      await open(page, round(FOUR), [...scores(8), goto(9), hit(9, 'a', map(9).line[0]!, 'Driver', 'tee'), { kind: 'note', hole: map(9).id, text: 'Two bunkers you can’t see from the tee' }]);
      await drawn(page);
      await expect(page.locator('.round-strip')).toContainText('GPS is rough');
      await page.waitForTimeout(400);
      await shot(page, `odd-rough-${at}`);
      await check(page, 'rough GPS');
      await stop();
      stop = await standAt(context, short(9, 0), 4);
      await expect(page.locator('.advice')).toContainText('Putt', { timeout: 20_000 });
      await shot(page, `odd-green-${at}`);
      await button(page, 'More').tap();
      await page.getByRole('dialog').getByRole('button', { name: /Hit a provisional/ }).tap();
      await page.waitForTimeout(800);
      await markButton(page).tap();
      await page.waitForTimeout(500);
      await button(page, 'More').tap();
      await page.getByRole('dialog').getByRole('button', { name: /Look for a ball/ }).tap();
      await page.waitForTimeout(300);
      await shot(page, `odd-provisional-${at}`);
      await check(page, 'looking for a ball');
      await page.getByRole('timer').getByRole('button', { name: 'Lost' }).tap();
      await button(page, 'Score').tap();
      await settled(page);
      await shot(page, `odd-score-${at}`);
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();
      await page.locator('.map-area').tap({ position: { x: 150, y: 90 } });
      await page.waitForTimeout(300);
      await shot(page, `odd-measure-${at}`);
      await check(page, 'measuring');
      await stop();
    });
  }
});
