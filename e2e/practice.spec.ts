/** Practising from a chair: a whole nine by tapping the big button, with no GPS at all. */
import type { Page } from '@playwright/test';
import { forecast } from './forecast.ts';
import { button, expect, test } from './golfer.ts';
import { CLUBS, savedRounds } from './golf-round.ts';
import { putCourse } from './on-course.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

test.use({ board: 'full' });
const NINE = 'frankton-golf-centre';
const big = (page: Page) => page.locator('.round-do .mark');
const bar = (page: Page) => page.getByRole('region', { name: 'Practice' });
/** What it says, without its button. */
const said = (page: Page) => bar(page).getByRole('paragraph');

async function startPractice(page: Page, id: string, extras: Parameters<typeof putCourse>[2] = {}): Promise<void> {
  page.setDefaultTimeout(10_000);
  await putCourse(page, id, { ...extras, records: { clubs: CLUBS, ...extras.records } });
  await page.goto(`./#play/practice/${id}`);
  await page.reload();
  await button(page, 'Start practising').tap();
  await expect(bar(page)).toContainText('On the tee');
}
/** What Undo would take back: it names the shot, so it changes with every one. */
const undoes = (page: Page) => page.locator('.round-do .side-btn').first().getAttribute('aria-label');
/** Taps the big button until the ball is in the hole. Gives how many times it was hit. */
async function playHole(page: Page): Promise<number> {
  let hits = 0;
  for (let i = 0; i < 30; i++) {
    await expect(big(page)).toBeEnabled({ timeout: 6000 });
    const says = await big(page).innerText();
    if (/^(Go to hole \d+|Finish the round)$/.test(says.trim())) return hits;
    // Two shots hit fat in a row go the same distance and read the same, so the words can't show that one was hit.
    const before = await undoes(page);
    await page.waitForTimeout(400); // nobody taps faster, and a bounce is ignored
    await big(page).tap();
    if (/^Hit it/.test(says)) hits++;
    await expect.poll(() => undoes(page)).not.toBe(before);
    await expect(big(page)).toBeEnabled({ timeout: 6000 });
  }
  throw new Error('The hole never ended');
}

test('nine holes from a chair, by tapping the big button', async ({ page, context, watch }) => {
  test.setTimeout(120_000);
  watch.expected.push(/GPU stall due to ReadPixels/);
  await forecast(context, watch);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startPractice(page, NINE);
  const phone = test.info().project.name;
  await shot(page, `practice-tee-${phone}`);

  // Being shown the hole first changes nothing.
  await button(page, 'Show hole').tap();
  await expect(bar(page)).toContainText('Walking the hole');
  await button(page, 'Stop').tap();
  await expect(bar(page)).toContainText('On the tee');

  await big(page).tap();
  await expect(bar(page)).toContainText(/went \d+\sm/);
  const lies = await said(page).innerText();
  await shot(page, `practice-hit-${phone}`);
  // The ball is still where it finished after a reload.
  await page.reload();
  await expect(said(page)).toHaveText(lies);
  // Undo puts it back on the tee, and putting it back gives the very same shot.
  await page.getByRole('button', { name: /^Undo shot 1/ }).tap();
  await expect(bar(page)).toContainText('On the tee');
  await button(page, 'Put back').tap();
  await expect(said(page)).toHaveText(lies);

  const hits = [1 + (await playHole(page))];
  await shot(page, `practice-holed-${phone}`);
  for (let n = 2; n <= 9; n++) {
    await page.waitForTimeout(400);
    await button(page, `Hole ${n}`).tap();
    await expect(bar(page)).toContainText('On the tee');
    hits.push(await playHole(page));
  }
  await page.waitForTimeout(400);
  await button(page, 'Finish the round').tap();
  await button(page, 'Finish the round').tap();
  await expect(page).toHaveURL(/\/summary$/);
  await expect(page.getByRole('main')).toContainText('Practice');
  await shot(page, `practice-summary-${phone}`);

  const { rounds: [round], events } = await savedRounds(page);
  expect(round).toMatchObject({ practice: true, competition: false });
  expect(round!.finishedAt).not.toBeNull();
  for (const [i, h] of round!.holes.entries()) {
    const scores = events.flatMap((e) => (e.kind === 'score' && e.hole === h.key ? [e.score!] : []));
    expect(scores).toHaveLength(1);
    const penalties = events.filter((e) => e.kind === 'penalty' && e.hole === h.key).length;
    expect(scores[0]).toMatchObject({ strokes: hits[i]! + scores[0]!.putts! + penalties, penalties });
  }
});

test('a tap on the map moves the player, and the ball stays where it is', async ({ page, context, watch }) => {
  watch.expected.push(/GPU stall due to ReadPixels/);
  await forecast(context, watch);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startPractice(page, 'wanaka-golf-club', { photo: true });
  await page.locator('.map[data-ready]').waitFor();
  const middle = page.locator('.hole-board dl').first();
  const before = await middle.innerText();
  // Halfway between the bar at the top and the board at the bottom.
  const top = (await bar(page).boundingBox())!;
  const board = (await page.locator('.hole-panel').boundingBox())!;
  await page.touchscreen.tap(board.x + board.width * 0.3, (top.y + top.height + board.y) / 2);
  await button(page, 'Stand there').tap();
  await expect(middle).not.toHaveText(before.replace(/\n/g, ' '));
  await expect(page.locator('.hole-board')).toContainText('From you');
  await expect(page.getByRole('img', { name: 'Your ball' })).toBeVisible();
  await expect(said(page)).toHaveText(/^Practice Your ball is \d+\sm away$/);
  await shot(page, `practice-moved-${test.info().project.name}`);
  await button(page, 'To my ball').tap();
  await expect(page.getByRole('img', { name: 'Your ball' })).toHaveCount(0);
  // Practice never asks the phone where it is.
  expect(await page.evaluate(async () => (await navigator.permissions.query({ name: 'geolocation' })).state)).not.toBe('granted');
});

const THEMES = ['light', 'dark', 'outdoor'];
for (const [i, [width, height, what]] of [...SIZES, [412, 839, 'an ordinary Android phone'] as const].entries()) {
  test(`practice fits ${width}x${height}, ${what}`, async ({ page, context, watch }) => {
    test.skip(test.info().project.name !== 'pixel', 'The size is what counts here');
    test.setTimeout(60_000);
    watch.expected.push(/GPU stall due to ReadPixels/);
    await page.setViewportSize({ width, height });
    await forecast(context, watch);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await startPractice(page, NINE, { records: { settings: [{ id: 'app', activeBagId: 'bag', theme: THEMES[i % 3], units: i % 2 ? 'yards' : 'metres' }] } });
    await check(page, 'on the tee');
    // Whoever made the map has to be named, and the bar mustn't be on top of that.
    const credit = (await page.locator('.map-credit').boundingBox())!;
    const over = (await bar(page).boundingBox())!;
    expect(credit.y >= over.y + over.height || credit.y + credit.height <= over.y || credit.x >= over.x + over.width || credit.x + credit.width <= over.x).toBe(true);
    if (width === 320 || width === 951 || width === 852) await shot(page, `practice-${width}`);
    await button(page, 'Show hole').tap();
    await expect(said(page)).toContainText('Walking the hole');
    await button(page, 'Stop').tap();
    for (let n = 0; n < 20 && !(await big(page).innerText()).includes('Putt out'); n++) {
      await page.waitForTimeout(400);
      await big(page).tap();
      await expect(big(page)).toBeEnabled();
      await check(page, `after shot ${n + 1}`);
    }
    if (width === 320) await shot(page, 'practice-320-green');
    await page.waitForTimeout(400);
    await big(page).tap();
    await expect(said(page)).toContainText('on this hole');
    await check(page, 'in the hole');
  });
}
