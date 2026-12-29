/** Entering scores, reading the card and finishing a round. */
import type { Locator, Page } from '@playwright/test';
import type { Scorecard } from '../src/course/mine.ts';
import type { EventBody, Player, Round, RoundEvent } from '../src/round/types.ts';
import { button, expect, heading, settled, test } from './golfer.ts';
import { drawn, packOf, putCourse } from './on-course.ts';
import { shot } from './shots.ts';

const WANAKA = 'wanaka-golf-club';
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 4];
const INDEX = [7, 1, 15, 11, 5, 3, 17, 9, 13, 8, 16, 2, 12, 6, 4, 18, 10, 14];
const pack = packOf(WANAKA);
const HOLES = Array.from({ length: 18 }, (_, i) => pack.holes.find((h) => h.number === i + 1)!);

const card = (over: Partial<Scorecard> = {}): Scorecard => ({
  id: 'white', courseId: WANAKA, loopId: 'all', tee: 'White', colour: 'white', gender: 'men', rating: 70.4, slope: 125, updatedAt: 1,
  holes: PARS.map((par, i) => ({ number: i + 1, par, strokeIndex: INDEX[i]!, lengthM: 300 + i })), ...over,
});
const player = (name: string, courseHandicap: number | null, over: Partial<Player> = {}): Player => ({ id: name.toLowerCase(), name, me: name === 'Me', gender: 'men', cardId: 'white', handicapIndex: null, courseHandicap, ...over });
const FOUR = [player('Me', 16), player('Hinemoa', 28, { gender: 'women', cardId: 'red' }), player('Bartholomew', 9), player('Jo', null)];
const RED = card({ id: 'red', tee: 'Red', colour: 'red', gender: 'women', holes: PARS.map((par, i) => ({ number: i + 1, par: i === 1 ? 5 : par, strokeIndex: 19 - INDEX[i]!, lengthM: 260 })) });

const GPU = /GPU stall due to ReadPixels/;
const DAY = 1_798_400_000_000;
const aRound = (over: Partial<Round> = {}): Round => ({
  id: 'r1', courseId: WANAKA, courseName: pack.name, holes: HOLES.map((h) => ({ key: h.id, holeId: h.id, lap: 1, number: h.number! })), players: FOUR, cards: [card(), RED],
  format: 'stableford', net: true, bagId: 'bag', competition: false, practice: false, startedAt: DAY, finishedAt: null, updatedAt: DAY, ...over,
});
type Entry = number | 'x' | null;
const scoresOf = (r: Round, all: Record<string, Entry[]>): EventBody[] =>
  Object.entries(all).flatMap(([who, list]) =>
    list.flatMap((v, i): EventBody[] => (v === null ? [] : [{ kind: 'score', hole: r.holes[i]!.key, player: who, score: { strokes: v === 'x' ? null : v, putts: who === 'me' ? 2 : null, penalties: 0, pickedUp: v === 'x' } }])));
const numbered = (bodies: EventBody[]): RoundEvent[] => bodies.map((b, i) => ({ ...b, id: `e${i + 1}`, roundId: 'r1', n: i + 1, at: DAY + i * 60_000 }) as RoundEvent);
/** Three shots down the line of a hole, marked. */
const shotsOn = (n: number): EventBody[] => {
  const { line, id } = HOLES[n - 1]!;
  const at = (f: number): [number, number] => [line[0]![0] + (line.at(-1)![0] - line[0]![0]) * f, line[0]![1] + (line.at(-1)![1] - line[0]![1]) * f];
  return [0, 0.55, 0.92].map((f, i) => ({
    kind: 'shot',
    shot: { id: `s${n}-${i}`, hole: id, from: at(f), accuracyM: 4, lie: i ? 'fairway' : 'tee', clubId: null, clubName: ['Driver', '7-iron', 'Sand wedge'][i]!, size: 'full', target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: DAY },
  }));
};
async function open(page: Page, round: Round, bodies: EventBody[], where: string, settings: Record<string, unknown> = {}): Promise<void> {
  await putCourse(page, WANAKA, { records: { rounds: [round], roundEvents: numbered(bodies), settings: [{ id: 'app', activeBagId: 'bag', ...settings }] }, photo: true });
  await page.goto(`./?again#play/r1/${where}`);
}
const events = (page: Page): Promise<RoundEvent[]> =>
  page.evaluate(
    () =>
      new Promise((ok, no) => {
        const r = indexedDB.open('golf-caddie');
        r.onerror = () => no(r.error);
        r.onsuccess = () => {
          const all = r.result.transaction('roundEvents').objectStore('roundEvents').getAll();
          all.onsuccess = () => {
            r.result.close();
            ok((all.result as RoundEvent[]).sort((a, b) => a.n - b.n));
          };
        };
      }),
  );
const row = (page: Page, n: number): Locator => page.getByRole('button', { name: new RegExp(`^Hole ${n}\\. `) });
const keys = (page: Page, who: string): Locator => page.getByRole('group', { name: `Score for ${who}`, exact: true });
const pick = (page: Page, who: string, n: number) => keys(page, who).getByRole('button', { name: new RegExp(`^${n}( par)?$`) }).tap();
const board = (page: Page): Locator => page.getByRole('region', { name: 'Scores' });

const EIGHTY_EIGHT = [5, 6, 3, 6, 5, 4, 4, 5, 6, 5, 4, 5, 6, 5, 6, 3, 4, 6];

test('five taps score a hole for four players, and each one is saved as it is tapped', async ({ page }) => {
  await open(page, aRound(), shotsOn(1), 'card');
  await row(page, 1).tap();
  const sheet = page.getByRole('dialog', { name: 'Hole 1' });
  // Nobody marked a putt, so it asks, and has nothing filled in as if it knew.
  await expect(sheet).toContainText('3 shots marked.');
  await expect(sheet.locator('[aria-pressed="true"]')).toHaveCount(0);
  await settled(page);
  await shot(page, `score-entry-${test.info().project.name}`);
  await sheet.getByRole('group', { name: 'Putts for You' }).getByRole('button', { name: '2', exact: true }).tap();
  await expect(sheet).toContainText('3 shots to the green and 2 putts: 5.');
  await pick(page, 'Hinemoa', 6);
  await expect(sheet).toContainText('double bogey');
  await pick(page, 'Bartholomew', 4);
  await pick(page, 'Jo', 5);
  const scored = async () => (await events(page)).flatMap((e) => (e.kind === 'score' ? [[e.player, e.score!.strokes, e.score!.putts]] : []));
  expect(await scored()).toEqual([['me', 5, 2], ['hinemoa', 6, null], ['bartholomew', 4, null], ['jo', 5, null]]);
  await sheet.getByRole('button', { name: 'Done', exact: true }).tap();
  await expect(sheet).toHaveCount(0);
  expect(await scored()).toHaveLength(4);
  await expect(row(page, 1)).toHaveAccessibleName('Hole 1. par 4. stroke index 7 or 12. You 5, bogey, 2 points. Hinemoa 6, double bogey, 1 point. Bartholomew 4, par, 3 points. Jo 5, bogey, 1 point');

  // All there after closing the app and opening it again.
  await page.reload();
  await expect(row(page, 1)).toContainText('5');
  await expect(board(page)).toContainText('3 points');
});

test('putts, penalties, a big score, picking up and taking a score off', async ({ page }) => {
  await open(page, aRound({ players: FOUR.slice(0, 2) }), [], 'card');
  await row(page, 2).tap();
  const mine = page.getByRole('region', { name: 'You', exact: true });
  const putts = mine.getByRole('group', { name: 'Putts for You' });
  await expect(putts.getByRole('button', { name: '1', exact: true })).toBeDisabled();
  await mine.getByRole('button', { name: 'More scores for You' }).tap();
  await settled(page);
  await shot(page, `score-more-${test.info().project.name}`);
  await pick(page, 'You', 11);
  await expect(keys(page, 'You').getByRole('button', { name: 'More scores for You' })).toHaveText('11');
  // As fast as a thumb goes: five putts, two penalties.
  await putts.getByRole('button', { name: 'More putts for You' }).tap();
  await putts.getByRole('button', { name: 'More putts for You' }).tap();
  await mine.getByRole('group', { name: 'Penalties for You' }).getByRole('button', { name: '2', exact: true }).tap();
  await expect(mine.getByRole('button', { name: '5', exact: true }).last()).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await events(page)).at(-1)).toMatchObject({ kind: 'score', player: 'me', score: { strokes: 11, putts: 5, penalties: 2, pickedUp: false } });

  await page.getByRole('button', { name: 'More scores for Hinemoa' }).tap();
  await button(page, 'Picked up').tap();
  await expect(page.getByRole('region', { name: 'Hinemoa' })).toContainText('picked up, 0 points');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();
  await expect(row(page, 2)).toHaveAccessibleName(/You 11, 7 strokes over, 0 points\. Hinemoa picked up, 0 points$/);

  await row(page, 2).tap();
  await page.getByRole('button', { name: 'More scores for You' }).tap();
  await button(page, 'No score').tap();
  await expect(page.getByRole('region', { name: 'You', exact: true })).toContainText('Par 4, gets 1');
  await page.keyboard.press('Escape');
  await expect(row(page, 2)).toHaveAccessibleName(/You no score/);
});

test('closing the sheet doesn’t save a score that was only offered', async ({ page }) => {
  await open(page, aRound(), shotsOn(1), 'card');
  await row(page, 1).tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await events(page)).filter((e) => e.kind === 'score')).toEqual([]);
  // With marks to go by, one more putt is one more stroke.
  await row(page, 1).tap();
  await page.getByRole('group', { name: 'Putts for You' }).getByRole('button', { name: '3', exact: true }).tap();
  await expect.poll(async () => (await events(page)).at(-1)).toMatchObject({ score: { strokes: 6, putts: 3 } });
});

test('the strokes keep up with putts and penalties for as long as they come from the marks', async ({ page }) => {
  await open(page, aRound(), shotsOn(1), 'card');
  await row(page, 1).tap();
  const count = (what: string, n: string) => page.getByRole('group', { name: `${what} for You` }).getByRole('button', { name: n, exact: true });
  const last = () => expect.poll(async () => (await events(page)).at(-1));
  // Three shots marked and three putts, so 6. A penalty too makes 7, and a putt that was one too many goes back off.
  await count('Putts', '3').tap();
  await last().toMatchObject({ score: { strokes: 6, putts: 3, penalties: 0 } });
  await count('Penalties', '1').tap();
  await last().toMatchObject({ score: { strokes: 7, putts: 3, penalties: 1 } });
  await count('Putts', '2').tap();
  await last().toMatchObject({ score: { strokes: 6, putts: 2, penalties: 1 } });
  // Their own number stands, whatever the putts were.
  await pick(page, 'You', 5);
  await count('Putts', '1').tap();
  await last().toMatchObject({ score: { strokes: 5, putts: 1, penalties: 1 } });
});

test('a score that can’t be saved goes back, and says so', async ({ page }) => {
  await open(page, aRound(), [], 'card');
  await row(page, 3).tap();
  await page.evaluate(() => {
    // Nothing more can be written, to the database or beside it.
    const full = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    IDBObjectStore.prototype.add = full;
    IDBObjectStore.prototype.put = full;
    Storage.prototype.setItem = full;
  });
  await pick(page, 'Jo', 4);
  await expect(page.getByText('Jo’s score didn’t save. Try again.')).toBeVisible();
  await expect(keys(page, 'Jo').getByRole('button', { pressed: true })).toHaveCount(0);
});

test('a finished round: totals, best and worst, shots on the map, carry on, delete and undo', async ({ page, watch }) => {
  watch.expected.push(GPU);
  const r = aRound({ players: FOUR.slice(0, 1) });
  await open(page, r, [...shotsOn(1), ...shotsOn(2), ...scoresOf(r, { me: EIGHTY_EIGHT.slice(0, 17) })], 'summary');
  await expect(heading(page, 'Finish the round?')).toBeVisible();
  await expect(page.getByText('Hole 18 has no score yet')).toBeVisible();
  await row(page, 18).tap();
  await pick(page, 'You', 6);
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).tap();
  await expect(page.getByText('has no score yet')).toHaveCount(0);
  await button(page, 'Finish the round').tap();
  await expect(heading(page, 'Round finished')).toBeVisible();
  await expect(board(page)).toContainText('35 points');
  await expect(board(page)).toContainText('88 strokes, +17');
  await expect(page.getByText('Holes 3, 6, 16 and 17, par')).toBeVisible();
  await expect(page.getByText('Holes 2, 15 and 18, double bogey')).toBeVisible();
  await expect(page.getByText('34 on 17 holes')).toBeVisible();
  await shot(page, `summary-${test.info().project.name}`);

  const shots = page.getByRole('region', { name: 'Your shots' });
  await shots.scrollIntoViewIfNeeded();
  await drawn(page);
  await shot(page, `shots-all-${test.info().project.name}`);
  await shots.getByRole('button', { name: 'Next hole' }).tap();
  await expect(shots.getByRole('listitem')).toHaveCount(3);
  await expect(shots.getByRole('listitem').first()).toHaveText(/1Driver.*Tee\d+\sm/i);
  await page.waitForTimeout(900);
  await shot(page, `shots-hole-${test.info().project.name}`);

  await button(page, 'Finished by mistake? Carry on playing').tap();
  await expect(page).toHaveURL(/#play\/r1$/);
  await page.goto('./#play/r1/summary');
  await button(page, 'Finish the round').tap();
  await button(page, 'Delete this round').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).tap();
  await expect(page).toHaveURL(/#play$/);
  expect(await events(page)).toEqual([]);
  await button(page, 'Undo').tap();
  await expect.poll(async () => (await events(page)).length).toBe(6 + 18 + 3);
  await page.goto('./#play/r1/summary');
  await expect(board(page)).toContainText('35 points');
});

test('a match: who won each hole, and when it was over', async ({ page }) => {
  const r = aRound({ format: 'match', players: [player('Me', 12), player('Ben', 17)] });
  const mine = [4, 4, 3, 5, 5, 4, 3, 4, 5, 4, 3, 5, 5, 4, 4, 3, 4, 4];
  const ben = [4, 5, 4, 5, 5, 5, 4, 5, 5, 5, 3, 5, 6, 4, 5];
  await open(page, r, scoresOf(r, { me: mine.slice(0, 15), ben }), 'card');
  await expect(board(page)).toContainText('You 3 up with 3 to play, dormie');
  await expect(row(page, 5)).toHaveAccessibleName(/Ben 5, bogey, won$/);
  await expect(row(page, 1)).toHaveAccessibleName(/halved$/);
  await shot(page, `card-match-${test.info().project.name}`);
  await row(page, 16).tap();
  await pick(page, 'You', 3);
  await pick(page, 'Ben', 3);
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).tap();
  await expect(board(page)).toContainText('You won 3 and 2');
});

test('a handicap and a name put right part way, and a player who joins', async ({ page }) => {
  const r = aRound({ format: 'stroke', players: [player('Me', 16), player('Bne', 10)] });
  await open(page, r, scoresOf(r, { me: [5, 6], bne: [4, 5] }), 'card');
  await expect(board(page)).toContainText('Bne leads by 2 strokes');
  await page.getByRole('link', { name: 'Change players, handicaps or format' }).tap();
  await expect(heading(page, 'Players and format')).toBeVisible();
  await expect(button(page, 'Save changes')).toBeDisabled();
  await page.getByRole('button', { name: /^Bne/ }).tap();
  await page.getByRole('textbox', { name: 'Name' }).fill('Ben');
  for (let i = 0; i < 10; i++) await page.getByRole('button', { name: 'Less strokes over 18 holes' }).tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).tap();
  await button(page, 'Add a player').tap();
  await page.getByRole('textbox', { name: 'Name' }).fill('Aroha');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await settled(page);
  await shot(page, `players-${test.info().project.name}`);
  // Nothing has changed until it is saved, and then it is one change to undo.
  expect((await events(page)).filter((e) => e.kind === 'setup')).toEqual([]);
  await button(page, 'Save changes').tap();
  await expect(heading(page, 'Scorecard')).toBeVisible();
  expect((await events(page)).filter((e) => e.kind === 'setup')).toHaveLength(1);
  // Off scratch, Ben's 4 and 5 stay as they are. Your 5 and 6 are a net 4 and 5.
  await expect(board(page)).toContainText('Ben');
  await expect(board(page)).toContainText('Aroha');
  await expect(row(page, 1)).toHaveAccessibleName(/You 5, bogey\. Ben 4, par\. Aroha no score$/);
  await expect(board(page)).toContainText('Net 9');
});

test('a round that isn’t there', async ({ page }) => {
  await putCourse(page, WANAKA);
  for (const where of ['card', 'summary']) {
    await page.goto(`./?again#play/gone/${where}`);
    await expect(heading(page, 'No such round')).toBeVisible();
  }
});

// ---- How it looks ----

const SIZES = [[320, 568], [360, 640], [390, 844], [412, 839], [382, 600], [466, 678], [669, 902], [951, 620], [852, 393], [640, 360]] as const;

/** Anything cut off, too small, covered, scrolling sideways or on the fold. */
const faults = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const name = (el: Element) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`;
    const root: Element = document.querySelector('dialog[open]') ?? document.body;
    if (document.documentElement.scrollWidth > innerWidth) out.push(`the page is ${document.documentElement.scrollWidth} wide on a ${innerWidth} screen`);
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      if (el instanceof SVGElement || !el.checkVisibility({ visibilityProperty: true }) || el.closest('.map, .sr')) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1) continue;
      if (/auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1) out.push(`${name(el)} scrolls sideways`);
      if (r.right > innerWidth + 1 || r.left < -1) out.push(`${name(el)} runs off the side`);
      if (el.matches('button, a, h1, h2, h3, p, b, small, i, span:not(.card-name, .sr)') && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') out.push(`${name(el)} is cut off`);
      if (el.matches('.card-score') && el.previousElementSibling && r.left < el.previousElementSibling.getBoundingClientRect().right - 1) out.push(`${name(el)} overlaps`);
    }
    for (const el of root.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], select, input')) {
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      if (r.width < 43.5 || r.height < 43.5) out.push(`${name(el)} is ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (innerWidth >= 700 && !el.closest('dialog') && r.left < innerWidth / 2 && r.right > innerWidth / 2) out.push(`${name(el)} crosses the fold`);
      const on = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!on || !(el.contains(on) || on.contains(el))) out.push(`${name(el)} is covered by ${on ? name(on) : 'nothing, it is off screen'}`);
    }
    window.scrollTo(0, 0);
    return [...new Set(out)];
  });

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height] of SIZES) {
    test(`${width}x${height}: nothing is cut off, too small, covered or on the fold`, async ({ page, watch }, info) => {
      watch.expected.push(GPU);
      test.skip(info.project.name !== 'pixel', 'The size is set here, so once is enough.');
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height });
      const theme = height === 568 || height === 678 ? 'outdoor' : height === 844 || height === 902 ? 'dark' : 'light';
      const r = aRound();
      const longest = EIGHTY_EIGHT.map((v) => v + 5);
      const bodies = [...shotsOn(1), ...scoresOf(r, { me: EIGHTY_EIGHT.slice(0, 16), hinemoa: longest, bartholomew: ['x', ...EIGHTY_EIGHT.slice(1).map((v) => v - 2)], jo: [...EIGHTY_EIGHT.slice(0, 11)] })];
      await open(page, r, [...bodies, { kind: 'goto', hole: r.holes[17]!.key, why: 'player' }], 'card', { theme });
      const check = async (where: string, picture: boolean) => {
        await settled(page);
        if (picture) await shot(page, `score-${where}-${width}x${height}-${theme}`);
        expect.soft(await faults(page), where).toEqual([]);
      };
      const some = height === 568 || height === 844 || height === 620 || height === 393;
      await expect(row(page, 1)).toBeVisible();
      await check('card', some);
      await row(page, 17).tap();
      // On some screens the 5 comes up right where the row was, and sooner than this it's the same tap bouncing.
      await page.waitForTimeout(600);
      // With a score in, everything on the sheet can be tapped.
      await pick(page, 'You', 5);
      await expect(page.getByRole('group', { name: 'Putts for You' }).getByRole('button', { name: '2', exact: true })).toBeEnabled();
      await check('entry', some || height === 678 || height === 360);
      await page.getByRole('button', { name: 'Putts and penalties for Jo' }).tap();
      await page.getByRole('button', { name: 'More scores for Bartholomew' }).tap();
      await check('entry-open', height === 568);
      await page.keyboard.press('Escape');
      await page.goto('./#play/r1/card/players');
      await expect(heading(page, 'Players and format')).toBeVisible();
      await check('players', height === 568);
      await page.goto('./#play/gone/card');
      await expect(heading(page, 'No such round')).toBeVisible();
      await check('gone', false);
      await page.goto('./#play/r1/summary');
      await expect(button(page, 'Finish the round')).toBeVisible();
      await check('finish', height === 568 || height === 620);
      await button(page, 'Finish the round').tap();
      await expect(heading(page, 'Round finished')).toBeVisible();
      await drawn(page);
      await check('summary', height === 844 || height === 620);
    });
  }
});
