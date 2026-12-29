/** Nothing on the round screen lies over anything else, and the lies are where a thumb can find them, however long the words get. */
import type { Locator, Page } from '@playwright/test';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import { daylight } from '../src/round/sun.ts';
import type { Round } from '../src/round/types.ts';
import { courseBag } from './bag.ts';
import { forecast } from './forecast.ts';
import { button, expect, onLie, settled, test } from './golfer.ts';
import { Outing } from './gps/outing.ts';
import { standAt } from './gps/stand.ts';
import { smartSays } from './made-up.ts';
import { drawn, holeOf, packOf, putCourse } from './on-course.ts';
import { COURSE, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';
import { check, cutLines, SIZES } from './sizes.ts';

test.use({ board: 'full' });
test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

const HOUR = 3_600_000;
const EVERY = [...SIZES, [390, 664, 'an ordinary iPhone in Safari'], [412, 839, 'a big Android phone']] as const;
/** One column: the map above the board. Side by side there is room for everything. */
const UPRIGHT = EVERY.filter(([w, h]) => w < 700 && h > w);

/** Metres back from the middle of a green, along the hole. */
function short(course: string, number: number, metres: number): LngLat {
  const h = holeOf(course, number);
  const f = localFrame(h.green.centre);
  const next = h.line.map(f.toXY).reverse().find((p) => Math.hypot(...p) >= metres)!;
  const d = Math.hypot(...next);
  return f.toLngLat([(next[0] / d) * metres, (next[1] / d) * metres]);
}
async function open(page: Page, course: string, number: number, { hit = false, settings = {}, ...more }: Partial<Round> & { hit?: boolean; settings?: object } = {}): Promise<void> {
  const holes = packOf(course).holes.filter((h) => h.number !== null).sort((a, b) => a.number! - b.number!);
  const first = holes.findIndex((h) => h.number === number);
  const round: Round = {
    ...roundOf('now', more), courseId: course, courseName: packOf(course).name, cards: [], players: [{ ...roundOf('now').players[0]!, cardId: null }],
    holes: [...holes.slice(first), ...holes.slice(0, first)].map((h) => ({ key: h.id, holeId: h.id, lap: 1, number: h.number! })),
  };
  const drive = {
    id: 'e1', roundId: 'now', n: 1, at: Date.now() - 60_000, kind: 'shot',
    shot: { id: 's1', hole: round.holes[0]!.key, from: holeOf(course, number).line[0]!, accuracyM: 5, lie: 'tee', clubId: 'driver', clubName: 'Driver', size: 'full', target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: Date.now() - 60_000 },
  };
  await putCourse(page, course, {
    photo: course === COURSE,
    records: { clubs: courseBag(), settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', ...settings }], rounds: [round], roundEvents: hit ? [drive] : [] },
  });
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
}
const board = (page: Page) => page.locator('.sign.advice');
const box = async (l: Locator) => (await l.boundingBox())!;
/** Which of these lie over another. */
async function over(page: Page, parts: string[]): Promise<string[]> {
  return page.evaluate((parts) => {
    const at = parts.flatMap((s) => [...document.querySelectorAll(s)].map((el) => [s, el.getBoundingClientRect()] as const)).filter(([, r]) => r.width > 1);
    return at.flatMap(([a, p], i) => at.slice(i + 1).flatMap(([b, q]) => (p.left < q.right - 0.5 && p.right > q.left + 0.5 && p.top < q.bottom - 0.5 && p.bottom > q.top + 0.5 ? [`${a} and ${b} by ${Math.round(Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top))}`] : [])));
  }, parts);
}
/** How much of the lies is below what shows without a scroll. */
const hidden = (page: Page) =>
  page.evaluate(() => {
    const scroller = document.querySelector('.hole-scroll')!;
    scroller.scrollTo(0, 0);
    return Math.max(0, Math.round(document.querySelector('.lie-now')!.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom));
  });
/** The last line of the big button, against the button less a little at each side. */
const spill = (page: Page) =>
  page.evaluate(() => {
    const button = document.querySelector('.round-do .mark')!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('.round-do .mark small')!);
    const words = [...range.getClientRects()];
    return { left: Math.min(...words.map((r) => r.left)) - button.left, right: button.right - Math.max(...words.map((r) => r.right)), bottom: button.bottom - Math.max(...words.map((r) => r.bottom)), cut: document.querySelector<HTMLElement>('.round-do .mark small')!.scrollWidth > document.querySelector<HTMLElement>('.round-do .mark small')!.clientWidth };
  });

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test.skip(() => test.info().project.name !== 'pixel', 'The size is what counts here');

  for (const [width, height, what] of EVERY) {
    test(`${width}x${height}, ${what}: practice, its plan and the map’s buttons keep out of each other’s way`, async ({ page, context, watch }) => {
      await page.setViewportSize({ width, height });
      await forecast(context, watch, { kmh: 0 });
      await open(page, COURSE, 5, { practice: true });
      const card = page.getByRole('group', { name: 'Plan for this hole' });
      await expect(card).toBeVisible();
      const PARTS = ['.map-top .back', '.practice-bar', '.plan-card', '.map-tools', '.map-size', '.hole-panel'];
      await check(page, 'on the tee');
      expect.soft(await over(page, PARTS), 'on the tee').toEqual([]);
      await shot(page, `clear-practice-${width}x${height}`);
      await page.waitForTimeout(600);
      await page.locator('.round-do .mark').tap();
      await expect(card).toHaveCount(0);
      await expect(page.locator('.practice-bar')).toContainText(/went \d+\sm/);
      // Where the ball goes is up to chance. This is about the longest thing there is to say about it.
      await page.locator('.practice-bar p span').evaluate((el) => (el.textContent = 'Pitching wedge went 102 m, 12 m right, off a tree, into water. 1 penalty stroke'));
      expect.soft(await over(page, PARTS), 'with the most to say').toEqual([]);
      if (width === 320 || width === 390) await shot(page, `clear-practice-long-${width}x${height}`);
    });
  }

  for (const [width, height, what] of UPRIGHT) {
    test(`${width}x${height}, ${what}: the lies show without a scroll, and the button holds its words`, async ({ page, context, watch }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height });
      await forecast(context, watch, { kmh: 25, from: 200 });
      await smartSays(page, { club: 'pw', name: 'Pitching wedge', aimM: 14 });
      let stop = await standAt(context, short(COURSE, 16, 130), 4);
      await open(page, COURSE, 16, { hit: true });
      await expect(board(page).locator('button.advice-chance')).toBeVisible();
      const facts = await page.locator('.hole-board header > div').evaluate((el) => el.scrollHeight - el.clientHeight);
      expect.soft(facts, 'the length of the hole is cut off').toBeLessThanOrEqual(1);
      for (const lie of ['Fairway', 'Heavy rough', 'Bunker']) {
        await onLie(page, lie);
        await expect(board(page).locator('button.advice-chance')).toBeVisible();
        await page.waitForTimeout(300);
        expect.soft(await hidden(page), `${lie}, a full shot`).toBe(0);
        const s = await spill(page);
        expect.soft(Math.min(s.left, s.right), `${lie}, a full shot: ${JSON.stringify(s)}`).toBeGreaterThanOrEqual(6);
        expect.soft(s.bottom, `${lie}, a full shot: ${JSON.stringify(s)}`).toBeGreaterThanOrEqual(1);
        expect.soft(s.cut, `${lie}, a full shot`).toBe(false);
        expect.soft(await cutLines(page), `${lie}, a full shot`).toEqual([]);
      }
      await stop();

      stop = await standAt(context, short(COURSE, 16, 27), 3);
      await open(page, COURSE, 16, { hit: true });
      for (const lie of ['Fairway', 'Heavy rough', 'Bunker']) {
        await onLie(page, lie);
        await expect(board(page)).toContainText('Land it ');
        await page.waitForTimeout(300);
        expect.soft(await hidden(page), `${lie}, a short one`).toBe(0);
        const s = await spill(page);
        expect.soft(Math.min(s.left, s.right), `${lie}, a short one: ${JSON.stringify(s)}`).toBeGreaterThanOrEqual(6);
        expect.soft(s.cut, `${lie}, a short one`).toBe(false);
        expect.soft(await cutLines(page), `${lie}, a short one`).toEqual([]);
      }
      await shot(page, `clear-short-${width}x${height}`);
      // And with something to say about the shot they just marked, which has a button of its own.
      await page.waitForTimeout(600);
      await page.locator('.round-do .mark').tap();
      await expect(page.locator('.round-strip')).toContainText('saved');
      // The smallest phone hasn't room for the lies as well then. How far it is comes first.
      if (width > 340) expect.soft(await hidden(page), 'just after a mark').toBe(0);
      const far = await page.evaluate(() => {
        const r = document.querySelector('.short-run b')!.getBoundingClientRect();
        const on = document.elementFromPoint(r.left + 4, r.bottom - 4);
        return !!on?.closest('.short-run') && r.bottom <= document.querySelector('.hole-scroll')!.getBoundingClientRect().bottom;
      });
      expect.soft(far, 'how far, just after a mark').toBe(true);
      await shot(page, `clear-short-marked-${width}x${height}`);
      await stop();
    });
  }
});

test('the lies and the other clubs stay put when the smart answer lands', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 10, from: 200 });
  await smartSays(page, { afterMs: 2500 });
  // Bunkers and water aren't mapped here, which only the smart caddie minds.
  const course = 'kaituna-golf-club';
  const hole = packOf(course).holes.find((h) => h.lineLengthM > 330 && h.number)!;
  const stop = await standAt(context, short(course, hole.number!, 130), 4);
  await open(page, course, hole.number!, { hit: true });
  await expect(board(page)).toContainText('Checking the hazards…');
  await page.waitForTimeout(700);
  await expect(board(page)).toContainText('Checking the hazards…');
  const lies = await box(page.locator('.lie-now'));
  await shot(page, `clear-before-${test.info().project.name}`);
  await expect(board(page).locator('button.advice-chance')).toBeVisible();
  await expect(board(page)).toContainText(/Not mapped here: .*bunkers/);
  expect((await box(page.locator('.lie-now'))).y).toBeCloseTo(lies.y, 0);
  await shot(page, `clear-after-${test.info().project.name}`);
  await stop();
});

// Which of the two there is goes by the time of day, so the phone's clock is set for each. A round begun in the evening is told when the sun goes down.
for (const [when, words] of [['in the morning', /screen may turn off/i], ['an hour before sunset', /The sun sets at/]] as const) {
  test(`the first tee ${when}: the club, why and the clubs either side all show, with a word of warning as well`, async ({ page, context, watch }) => {
    await forecast(context, watch, { kmh: 0 });
    const tee = holeOf(COURSE, 5).line[0]!;
    const { sunrise, sunset } = daylight(tee, Date.now())!;
    const time = when === 'in the morning' ? sunrise + 3 * HOUR : sunset - HOUR;
    const now = time > Date.now() ? time - 24 * HOUR : time;
    await Outing.begin(page, tee, now, { accuracyM: 4 });
    await open(page, COURSE, 5, { startedAt: now - HOUR / 6, updatedAt: now - HOUR / 6 });
    await expect(page.locator('.round-strip')).toContainText(words);
    await expect(board(page).locator('button.advice-chance')).toBeVisible();
    await settled(page);
    const under = await page.evaluate(() => Math.round(document.querySelector('.advice-near li')!.getBoundingClientRect().bottom - document.querySelector('.hole-scroll')!.getBoundingClientRect().bottom));
    await shot(page, `clear-tee-${when === 'in the morning' ? '' : 'late-'}${test.info().project.name}`);
    expect(under).toBeLessThanOrEqual(0);
  });
}
