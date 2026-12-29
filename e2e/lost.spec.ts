/** "Where you lose shots", and the caddie's club against the player's own, on seasons whose weak spot is known. */
import type { Page } from '@playwright/test';
import { caddieCheck, whereLost } from '../src/stats/lost.ts';
import { sayCaddieCheck, sayLoss, sayWhereLost } from '../src/stats/lostWords.ts';
import type { RoundFacts } from '../src/stats/types.ts';
import { UNITS } from '../src/ui/units.ts';
import { madePlayer } from '../tests/madeRounds.ts';
import { button, expect, heading, more, settled, test } from './golfer.ts';
import { openAt, putSeason, season, type Season } from './season.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

const COURSES = ['wanaka-golf-club', 'queenstown-golf-club'];
/** Plays off 18, and chips like someone off 54. */
let chipper: Season;
test.beforeAll(() => void (chipper = season(14, 'chipper', { courses: COURSES, marks: 'first', follows: 0.5, forgets: 0.03, player: madePlayer(18, { skill: { short: 54 } }) })));

const project = () => test.info().project.name;
const main = (page: Page) => page.getByRole('main');
const board = (page: Page) => page.locator('.sign.first');
const part = (page: Page, name: string) => page.locator('.row.lost', { hasText: name });
const newestFirst = (f: RoundFacts[]) => [...f].reverse();
const lostTo = (s: Season, target: number) => whereLost(newestFirst(s.facts), target, UNITS.metres)!;

test('someone who chips badly is told so, with the numbers behind it and what to do', async ({ page }) => {
  await putSeason(page, chipper);
  await openAt(page, 'play/stats');
  // The board on "Your game" says it first, and there is a row further down as well.
  await expect(board(page)).toContainText('You lose shots round the green', { timeout: 30_000 });
  await main(page).getByRole('link', { name: /^Where you lose shots/ }).tap();
  await expect(heading(page, 'Where you lose shots')).toBeVisible();
  const w = lostTo(chipper, 18);
  expect(w.worst).toContain('short');
  await expect(page.locator('.which').first()).toContainText('14 rounds', { timeout: 30_000 });
  await expect(board(page)).toContainText('round the green');
  await expect(board(page)).toHaveText(sayWhereLost(w).title + sayWhereLost(w).text);
  await expect(part(page, 'Round the green')).toContainText(sayLoss(w.parts[2]!.lost));
  await expect(part(page, 'Off the tee')).toContainText(sayLoss(w.parts[0]!.lost));
  await expect(main(page)).toContainText(`${w.holesUsed} of the ${w.holesPlayed} holes you played`);
  await expect(page.locator('.practise')).toHaveCount(w.practise.length);
  await expect(page.locator('.practise', { hasText: w.practise[0]!.title })).toContainText(w.practise[0]!.why);
  await settled(page);
  await shot(page, `lost-top-${project()}`);
  await page.getByText('What to practise').evaluate((el) => el.scrollIntoView());
  await settled(page);
  await shot(page, `lost-practise-${project()}`);
  await button(page, 'Back').tap();
  await expect(heading(page, 'Your game')).toBeVisible();
});

test('picking another handicap to compare with: it holds, and goes back to their own', async ({ page }) => {
  await putSeason(page, chipper);
  await openAt(page, 'play/stats/lost');
  const row = page.getByRole('button', { name: /^Against an? / });
  await expect(row).toContainText('Against an 18 handicapper');
  await expect(row).toContainText('Your own handicap');
  await row.tap();
  await page.getByRole('textbox', { name: 'Handicap' }).fill('4');
  await more(page, 'handicap').tap();
  await expect(page.getByRole('textbox', { name: 'Handicap' })).toHaveValue('5');
  await settled(page);
  await shot(page, `lost-target-${project()}`);
  await button(page, 'Done').tap();
  await expect(row).toContainText('Against a 5 handicapper');
  await expect(board(page)).toHaveText(sayWhereLost(lostTo(chipper, 5)).title + sayWhereLost(lostTo(chipper, 5)).text, { timeout: 30_000 });
  await page.reload();
  await expect(row).toContainText('Against a 5 handicapper');
  await expect(row).toContainText('The handicap you picked');
  await row.tap();
  await button(page, 'Use my own, 18').tap();
  await expect(button(page, 'Use my own, 18')).toHaveCount(0);
  await button(page, 'Done').tap();
  await expect(row).toContainText('Against an 18 handicapper');
});

test('no weak part: it says so, sends nobody off to practise, and owns up to it all being one course', async ({ page }) => {
  const level = season(5, 'level', { marks: 'first' });
  const w = lostTo(level, 18);
  expect(w).toMatchObject({ worst: [], practise: [], holesNeeded: 0 });
  await putSeason(page, level);
  await openAt(page, 'play/stats/lost');
  await expect(board(page)).toHaveText(`No part stands out${sayWhereLost(w).text}`, { timeout: 30_000 });
  await expect(page.locator('.row.lost')).toHaveCount(4);
  await expect(main(page)).toContainText('These rounds are all on one course');
  await expect(main(page)).toContainText('practise what you enjoy');
  await expect(page.locator('.practise')).toHaveCount(0);
  await page.getByText('What to practise').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settled(page);
  await shot(page, `lost-level-${project()}`);
});

test('two rounds are too few: it says how many holes are still to go, and nothing else', async ({ page }) => {
  const two = season(2, 'two', { marks: 'none' });
  const some = season(2, 'some', { marks: 'first' });
  await putSeason(page, some);
  await openAt(page, 'play/stats/lost');
  await expect(board(page)).toContainText(`${lostTo(some, 18).holesUsed} of 54 holes so far`, { timeout: 30_000 });
  await expect(page.locator('.row.lost')).toHaveCount(0);
  await expect(main(page)).not.toContainText('What to practise');
  await settled(page);
  await shot(page, `lost-few-${project()}`);
  // Nobody marked a putt, so no hole counts yet, and one more tap a hole would change that.
  await putSeason(page, two);
  await openAt(page, 'play/stats/lost');
  const w = lostTo(two, 18);
  expect(w.noPutt).toBeGreaterThan(20);
  await expect(main(page)).toContainText(`${w.noPutt} more holes would count if you had marked your first putt as well.`, { timeout: 30_000 });
});

test('no rounds yet', async ({ page }) => {
  await putSeason(page, { rounds: [], events: [] });
  await openAt(page, 'play/stats/lost');
  await expect(main(page)).toContainText('once you have finished a few rounds');
  await openAt(page, 'play/stats/caddie');
  await expect(board(page)).toContainText('No shots to go by yet');
});

test('the caddie’s club or theirs, in plain numbers', async ({ page }) => {
  await putSeason(page, chipper);
  await openAt(page, 'play/stats');
  await main(page).getByRole('link', { name: /^The caddie’s club or yours/ }).tap();
  await expect(heading(page, 'The caddie’s club or yours')).toBeVisible();
  const c = caddieCheck(newestFirst(chipper.facts), 18)!;
  await expect(board(page)).toHaveText(sayCaddieCheck(c).title + sayCaddieCheck(c).text, { timeout: 30_000 });
  await expect(page.locator('.worked')).toHaveText(c.parts.flatMap(({ followed, own }) => [`The caddie’s club${followed.well} of ${followed.shots}`, `A club you chose${own.shots ? `${own.well} of ${own.shots}` : 'None yet'}`]));
  await settled(page);
  await shot(page, `lost-caddie-${project()}`);
});

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height, what] of [...SIZES, [412, 839, 'a big Android phone'] as const]) {
    test(`${width}x${height}, ${what}: nothing cut off, covered or too small`, async ({ page }) => {
      test.skip(project() !== 'pixel');
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height });
      for (const theme of ['light', 'dark', 'outdoor']) {
        await putSeason(page, chipper, { theme, ...(theme === 'dark' && { units: 'yards', targetHandicap: 0 }) });
        await openAt(page, 'play/stats/lost');
        await expect(page.locator('.row.lost')).toHaveCount(4, { timeout: 30_000 });
        await expect(page.locator('.which').first()).toContainText('14 rounds', { timeout: 30_000 });
        await check(page, `${theme}, where shots are lost`);
        if ([320, 951, 852].includes(width)) await shot(page, `lost-${width}x${height}-${theme}`);
        await page.getByRole('button', { name: /^Against an? / }).tap();
        await settled(page);
        await check(page, `${theme}, the handicap to compare with`);
        await openAt(page, 'play/stats/caddie');
        await expect(page.locator('.worked')).toHaveCount(6, { timeout: 30_000 });
        await check(page, `${theme}, the caddie’s club`);
      }
    });
  }
});
