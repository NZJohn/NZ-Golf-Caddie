/** Nothing on the round screen lies over anything else, and the lies are where a thumb can find them, however long the words get. */
import type { Page } from '@playwright/test';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import type { Round } from '../src/round/types.ts';
import { courseBag } from './bag.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { drawn, holeOf, packOf, putCourse } from './on-course.ts';
import { COURSE, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));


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

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test('looking', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel');
  test.setTimeout(200_000);
  await forecast(context, watch, { kmh: 25, from: 200 });
  let stop = await standAt(context, short(COURSE, 16, 130), 4);
  for (const [w, h, theme] of [[320, 568, 'light'], [390, 844, 'dark'], [390, 844, 'outdoor'], [951, 620, 'light'], [852, 393, 'outdoor']] as const) {
    await page.setViewportSize({ width: w, height: h });
    await open(page, COURSE, 16, { hit: true, settings: { theme } });
    await expect(board(page).locator('button.advice-chance')).toBeVisible();
    await settled(page);
    await shot(page, `look-round-${w}-${theme}`);
    if (w === 390 && theme === 'dark') console.log('ARIA-ROUND\n' + (await page.locator('main').ariaSnapshot()));
    await board(page).locator('button.advice-chance').tap();
    await settled(page);
    await page.waitForTimeout(500);
    await shot(page, `look-why-${w}-${theme}`);
    if (w === 390 && theme === 'dark') console.log('ARIA-WHY\n' + (await page.getByRole('dialog').ariaSnapshot()));
    await button(page, 'Done').tap();
    await page.goto('./#settings/caddie');
    await page.waitForTimeout(700);
    await shot(page, `look-caddie-${w}-${theme}`);
    await page.goto('./#settings');
    await page.waitForTimeout(700);
    await shot(page, `look-settings-${w}-${theme}`);
    await page.goto('./#settings/lies');
    await page.waitForTimeout(700);
    await shot(page, `look-lies-${w}-${theme}`);
  }
  await stop();
  stop = await standAt(context, short(COURSE, 16, 27), 3);
  for (const [w, h, theme] of [[320, 568, 'dark'], [390, 664, 'outdoor'], [852, 393, 'light']] as const) {
    await page.setViewportSize({ width: w, height: h });
    await open(page, COURSE, 16, { hit: true, settings: { theme } });
    await expect(board(page)).toContainText('Land it ');
    await settled(page);
    await shot(page, `look-short-${w}-${theme}`);
    if (w === 320) console.log('ARIA-SHORT\n' + (await page.locator('main').ariaSnapshot()));
  }
  await stop();
  stop = await standAt(context, holeOf(COURSE, 12).line[0]!, 4);
  for (const [w, h, theme] of [[320, 568, 'outdoor'], [360, 640, 'light'], [390, 664, 'dark']] as const) {
    await page.setViewportSize({ width: w, height: h });
    await open(page, COURSE, 12, { settings: { theme } });
    await expect(page.locator('.plan-card')).toBeVisible();
    await settled(page);
    await shot(page, `look-plan-${w}-${theme}`);
    if (w === 320) console.log('ARIA-PLAN\n' + (await page.locator('main').ariaSnapshot()));
    await page.locator('.plan-card').getByRole('button').first().tap();
    await settled(page);
    await page.waitForTimeout(500);
    await shot(page, `look-plan-sheet-${w}-${theme}`);
    await button(page, 'Done').tap();
  }
  await stop();
});
