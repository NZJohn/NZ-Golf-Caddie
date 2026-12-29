/** "Your game": the numbers from finished rounds, how they go over time, records, and a hole's past while playing it. */
import type { Page } from '@playwright/test';
import { sayFirst } from '../src/stats/first.ts';
import { courseRecords, topRecords } from '../src/stats/records.ts';
import { count, holeHistory, type Measure } from '../src/stats/summary.ts';
import { sayCount, sayHistory, sayHistoryShort, sayOver } from '../src/stats/statWords.ts';
import type { Round } from '../src/round/types.ts';
import { UNITS } from '../src/ui/units.ts';
import { madePlayer } from '../tests/madeRounds.ts';
import { forecast } from './forecast.ts';
import { button, choose, expect, heading, settled, test, turn } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { drawn, holeOf } from './on-course.ts';
import { openAt, putSeason, scoresOnly, season, type Season } from './season.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

const WANAKA = 'wanaka-golf-club';
const QUEENSTOWN = 'queenstown-golf-club';
let twelve: Season;
test.beforeAll(() => void (twelve = season(12, 'stats', { courses: [WANAKA, WANAKA, QUEENSTOWN], competitions: 0.3 })));

/** What Chromium says about any map, and a finished round has one. */
const MAP = /GPU stall due to ReadPixels/;
const project = () => test.info().project.name;
const row = (page: Page, name: string) => page.getByRole('main').getByRole('link', { name: new RegExp(`^${name}`) });
const board = (page: Page) => page.locator('.sign.first');
/** Every round has been worked out. */
const ready = async (page: Page, rounds: number) => expect(page.locator('.which')).toContainText(`${rounds} round`, { timeout: 30_000 });

test('from the Play screen: the numbers, one over time, a round behind it, and back', async ({ page, watch }) => {
  watch.expected.push(MAP);
  await putSeason(page, twelve);
  await openAt(page, 'play');
  await row(page, 'Your game').tap();
  await expect(heading(page, 'Your game')).toBeVisible();
  await ready(page, 12);
  for (const [m, name] of [['fairways', 'Fairways hit'], ['greens', 'Greens hit'], ['putts', 'Putts'], ['upAndDowns', 'Up and downs'], ['par4', 'Par 4s'], ['score', 'Score']] as [Measure, string][]) {
    await expect(row(page, name), name).toContainText(sayCount(m, count(m, twelve.facts)).big);
  }
  const first = sayFirst([...twelve.facts].reverse(), 18, UNITS.metres);
  await expect(board(page)).toHaveText(first.title + first.text);
  await settled(page);
  await shot(page, `stats-game-${project()}`);

  await row(page, 'Fairways hit').tap();
  await expect(heading(page, 'Fairways hit')).toBeVisible();
  await expect(board(page)).toContainText(sayCount('fairways', count('fairways', twelve.facts)).big);
  await expect(page.getByText('Which way you miss')).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Last 10 rounds');
  await settled(page);
  await shot(page, `stats-fairways-${project()}`);
  const last = twelve.facts.at(-1)!;
  const behind = page.locator('a.row.past');
  await expect(behind).toHaveCount(12);
  await expect(behind.first()).toContainText(sayCount('fairways', count('fairways', [last])).big);
  await behind.first().tap();
  await expect(heading(page, 'Round finished')).toBeVisible();
  await expect(page.getByRole('main')).toContainText(last.courseName);
  // Back to where they were, and not to the list of rounds.
  await button(page, 'Back').tap();
  await expect(heading(page, 'Fairways hit')).toBeVisible();
  await button(page, 'Back').tap();
  await expect(heading(page, 'Your game')).toBeVisible();
  await button(page, 'Back').tap();
  await expect(heading(page, 'Play')).toBeVisible();
});

test('where shots go comes first, once that is clear, and it opens the page about it', async ({ page }) => {
  const s = season(14, 'chipper', { courses: [WANAKA], player: madePlayer(18, { skill: { short: 54 } }) });
  const said = sayFirst([...s.facts].reverse(), 18, UNITS.metres);
  expect(said).toMatchObject({ lost: true, title: expect.stringContaining('round the green') });
  await putSeason(page, s);
  await openAt(page, 'play/stats');
  await ready(page, 14);
  await expect(board(page)).toHaveText(said.title + said.text);
  await settled(page);
  await shot(page, `stats-first-${project()}`);
  await board(page).tap();
  await expect(heading(page, 'Where you lose shots')).toBeVisible();
  await expect(board(page)).toHaveText(said.title + said.text);
});

test('the drawing: by round and by month, and a tap reads one', async ({ page }) => {
  await putSeason(page, twelve);
  await openAt(page, 'play/stats/trends/score');
  await ready(page, 12);
  const chart = page.getByRole('img', { name: /^Score, 12 rounds, from \+[\d.]+ to \+[\d.]+\. Lower is better\.$/ });
  const box = (await chart.boundingBox())!;
  await chart.tap({ position: { x: box.width - 60, y: 90 } });
  await expect(page.locator('.picked')).toContainText(/over par on \w+, \d+ \w+ \d{4}, .+/);
  await settled(page);
  await shot(page, `stats-score-${project()}`);
  await choose(page, 'A dot for each', 'By month');
  await expect(page.getByRole('img', { name: /^Score, \d months, / })).toBeVisible();
  await page.getByRole('img', { name: /^Score, \d months, / }).tap({ position: { x: 30, y: 90 } });
  await expect(page.locator('.picked')).toContainText(/over par on average in \w+ \d{4}, over \d rounds?/);
});

test('rounds of nine holes: a dot says what was on the card, not twice that', async ({ page }) => {
  const s = season(6, 'nines', { holes: [1, 2, 3, 4, 5, 6, 7, 8, 9] });
  await putSeason(page, s);
  await openAt(page, 'play/stats/trends/putts');
  await ready(page, 6);
  const { sum } = count('putts', [s.facts.at(-1)!]);
  await expect(page.locator('a.row.past').first()).toContainText(`${sum}on 9 holes`);
  const chart = page.getByRole('img', { name: /^Putts, 6 rounds/ });
  await chart.scrollIntoViewIfNeeded();
  await chart.tap({ position: { x: (await chart.boundingBox())!.width - 50, y: 90 } });
  await expect(page.locator('.picked')).toContainText(`${sum} on 9 holes on `);
  await expect(page.locator('.picked')).toContainText(`Drawn as ${sum * 2} for 18.`);
  await settled(page);
  await shot(page, `stats-nines-${project()}`);
  await openAt(page, 'play/stats');
  await ready(page, 6);
  await settled(page);
  await shot(page, `stats-nines-game-${project()}`);
});

test('two rounds stopped early: it says how few holes there are, and doesn’t blame the card', async ({ page }) => {
  const s = season(2, 'stopped');
  const kept = new Set(s.rounds.flatMap((r) => r.holes.slice(0, 3).map((h) => `${r.id} ${h.key}`)));
  await putSeason(page, { ...s, events: s.events.filter((e) => e.kind !== 'score' || kept.has(`${e.roundId} ${e.hole}`)) });
  await openAt(page, 'play/stats');
  await ready(page, 2);
  await expect(board(page)).toContainText('on 6 holes');
  await expect(board(page)).toContainText('It takes 9 holes with a score');
  await expect(page.getByRole('main')).not.toContainText('have no par');
  await settled(page);
  await shot(page, `stats-early-${project()}`);
});

test('picking which rounds, and it holds from page to page', async ({ page }) => {
  await putSeason(page, twelve);
  await openAt(page, 'play/stats');
  await ready(page, 12);
  await page.locator('.which').tap();
  await settled(page);
  await shot(page, `stats-which-${project()}`);
  await page.getByRole('combobox', { name: 'Course' }).selectOption({ label: twelve.facts[2]!.courseName });
  const there = twelve.facts.filter((f) => f.courseId === QUEENSTOWN);
  await expect(page.getByRole('dialog')).toContainText(`${there.length} rounds of 12`);
  await button(page, 'Done').tap();
  await expect(row(page, 'Greens hit')).toContainText(sayCount('greens', count('greens', there)).big);
  await row(page, 'Greens hit').tap();
  await ready(page, there.length);
  await expect(page.locator('a.row.past')).toHaveCount(there.length);
  // Competition rounds count like any other once they are over.
  await page.locator('.which').tap();
  await turn(page, 'Competition rounds only', true);
  await page.getByRole('combobox', { name: 'Course' }).selectOption({ label: 'Every course' });
  const strict = twelve.facts.filter((f) => f.competition).length;
  expect(strict).toBeGreaterThan(0);
  await expect(page.getByRole('dialog')).toContainText(`${strict} round`);
  await choose(page, 'When', 'Last 3 months');
  await button(page, 'Done').tap();
  await expect(page.locator('.which')).toContainText('Last 3 months');
  await button(page, 'Back').tap();
  await expect(page.locator('.which')).toContainText('competition only');
});

test('records: the best anywhere, a course, its tees and nines, and one hole every time it was played', async ({ page, watch }) => {
  watch.expected.push(MAP);
  await putSeason(page, twelve);
  await openAt(page, 'play/stats');
  await ready(page, 12);
  await row(page, 'Records').tap();
  const top = topRecords(twelve.facts);
  await expect(board(page)).toContainText(`${top.round!.strokes}, ${sayOver(top.round!.over)}`);
  await expect(row(page, 'Longest drive')).toContainText(`About`);
  await expect(row(page, 'Longest drive')).toContainText(`${Math.round(top.drive!.metres)} m`);
  await expect(row(page, 'Fewest putts')).toContainText(String(top.putts!.putts));
  await settled(page);
  await shot(page, `stats-records-${project()}`);
  const course = courseRecords(twelve.facts).find((c) => c.courseId === WANAKA)!;
  await row(page, course.courseName).tap();
  await expect(heading(page, course.courseName)).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const best = course.tees[0]!.layouts[0]!.best!;
  await expect(board(page)).toContainText(`${best.strokes}, ${sayOver(best.strokes - best.par!)}`);
  await expect(row(page, 'Best front nine')).toContainText(String(course.tees[0]!.nines[0]!.strokes));
  // The average of a few scores, so it has to say so: nobody plays a hole in 0.1 over par.
  await expect(page.locator('.row.fact', { hasText: 'Your best hole' })).toContainText(/(level par|[\d.]+ (over|under) par) on averageHole \d+$/);
  await expect(page.locator('.row.fact', { hasText: 'Your hardest' })).toContainText(/(level par|[\d.]+ (over|under) par) on averageHole \d+$/);
  const third = course.holes[2]!;
  const line = page.getByRole('button', { name: /^Hole 3, par \d\. Average/ });
  await expect(line).toHaveAccessibleName(`Hole 3, par ${third.par}. Average ${third.average.toFixed(1)}, best ${third.best}, played 8 times`);
  await settled(page);
  await shot(page, `stats-course-${project()}`);
  await line.tap();
  const sheet = page.getByRole('dialog', { name: 'Hole 3' });
  await expect(sheet).toContainText(sayHistory(holeHistory(twelve.facts, WANAKA, third.holeId)!));
  await expect(sheet.getByRole('link')).toHaveCount(8);
  await settled(page);
  await shot(page, `stats-hole-${project()}`);
  await sheet.getByRole('link').first().tap();
  await expect(heading(page, 'Round finished')).toBeVisible();
});

test.describe('few rounds, and rounds that say little', () => {
  test('none: no row on the Play screen, and the page says what will come', async ({ page }) => {
    await putSeason(page, { rounds: [], events: [] });
    await openAt(page, 'play');
    await expect(page.getByRole('link', { name: 'Practise from a chair' })).toBeVisible();
    await expect(row(page, 'Your game')).toHaveCount(0);
    await openAt(page, 'play/stats');
    await expect(page.getByRole('main')).toContainText('This fills up as you finish rounds');
    await openAt(page, 'play/stats/records');
    await expect(page.getByRole('main')).toContainText('once you finish a round');
  });
  test('one: nothing is made of it', async ({ page }) => {
    const one = season(1, 'one');
    await putSeason(page, one);
    await openAt(page, 'play/stats');
    await ready(page, 1);
    await expect(board(page)).toContainText('One round so far');
    await expect(page.getByRole('main')).not.toContainText('%');
    await settled(page);
    await shot(page, `stats-one-${project()}`);
    await row(page, 'Greens hit').tap();
    await expect(board(page)).toContainText('9 more rounds and this can say whether it’s changing.');
    await expect(page.locator('.time-dot')).toHaveCount(0);
  });
  test('practice doesn’t count, and nor does an Ambrose', async ({ page }) => {
    const s = season(3, 'mixed');
    const rounds = s.rounds.map((r, i): Round => (i === 0 ? { ...r, practice: true } : i === 1 ? { ...r, format: 'ambrose' } : r));
    await putSeason(page, { ...s, rounds });
    await openAt(page, 'play/stats');
    await ready(page, 1);
  });
  test('no par on the card: scores aren’t compared with one, and it says why', async ({ page }) => {
    const s = season(2, 'no-par');
    // A course that isn't on the phone, so no par comes from the map either.
    const rounds = s.rounds.map((r) => ({ ...r, courseId: 'gone', courseName: 'Tarn Links', cards: r.cards.map((c) => ({ ...c, holes: c.holes.map((h) => ({ ...h, par: null })) })) }));
    await putSeason(page, { rounds, events: s.events });
    await openAt(page, 'play/stats');
    await ready(page, 2);
    await expect(board(page)).toContainText('The cards you played from have no par');
    await expect(row(page, 'Score')).toContainText('Needs a par on the card');
    await expect(row(page, 'Putts')).toContainText(/\d\s*a round/);
    await settled(page);
    await shot(page, `stats-no-par-${project()}`);
    await row(page, 'Score').tap();
    await expect(page.getByRole('main')).toContainText('None of your 2 rounds has this. It needs a par on the card.');
  });
});

test('two hundred rounds: quick to open once they are worked out, and nothing sticks', async ({ page }) => {
  test.setTimeout(120_000);
  const like = twelve.rounds[0]!;
  await putSeason(page, scoresOnly(200, like));
  await openAt(page, 'play/stats');
  await expect(page.locator('.which')).toBeVisible();
  await page.locator('.which').tap();
  await choose(page, 'When', 'All rounds');
  await button(page, 'Done').tap();
  await expect(page.locator('.which')).toContainText('200 rounds', { timeout: 60_000 });
  // The quickest of three, so a hiccup on the machine can't fail the app. A slow screen is slow every time.
  const took: number[] = [];
  for (let i = 0; i < 3; i++) {
    await openAt(page, 'play');
    await expect(row(page, 'Your game')).toBeVisible();
    took.push(await page.evaluate(async () => {
      const from = performance.now();
      location.hash = 'play/stats';
      while (!document.querySelector('.sign.first')) await new Promise((f) => requestAnimationFrame(f));
      return performance.now() - from;
    }));
  }
  console.log(`Your game with 200 rounds opened in ${took.map(Math.round).join(', ')} ms`);
  expect(Math.min(...took)).toBeLessThan(1000);
  await page.locator('.which').tap();
  await choose(page, 'When', 'All rounds');
  await button(page, 'Done').tap();
  await row(page, 'Putts').tap();
  await expect(page.locator('.time-dot')).toHaveCount(200);
  await expect(page.locator('a.row.past')).toHaveCount(12);
  await settled(page);
  await shot(page, `stats-200-${project()}`);
  await button(page, 'Show all 200').tap();
  await expect(page.locator('a.row.past')).toHaveCount(200);
});

test('on the tee: how the hole has gone before, on the card and in the sheet', async ({ page, context, watch }) => {
  watch.expected.push(MAP);
  await forecast(context, watch, { kmh: 0 });
  const hole = holeOf(WANAKA, 4);
  const stop = await standAt(context, hole.line[0]!, 4);
  const before = twelve.rounds.filter((r) => r.courseId === WANAKA);
  const like = before[0]!;
  const at = Date.now() - 60_000;
  const first = like.holes.findIndex((h) => h.number === 4);
  const now: Round = { ...like, id: 'now', competition: false, holes: [...like.holes.slice(first), ...like.holes.slice(0, first)], startedAt: at, finishedAt: null, updatedAt: at };
  await putSeason(page, { ...twelve, rounds: [...twelve.rounds, now] });
  await openAt(page, 'play/now');
  await drawn(page);
  const history = holeHistory(twelve.facts, WANAKA, hole.id)!;
  expect(history.times).toBe(before.length);
  const card = page.getByRole('group', { name: 'Plan for this hole' });
  await expect(card).toContainText(sayHistoryShort(history)!, { timeout: 30_000 });
  await settled(page);
  await shot(page, `stats-plan-${project()}`);
  await card.getByRole('button', { name: /Show the whole plan/ }).tap();
  await expect(page.getByRole('dialog')).toContainText(sayHistory(history));
  await settled(page);
  await page.getByText('You here before').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, `stats-plan-sheet-${project()}`);
  await stop();
});

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height, what] of [...SIZES, [412, 839, 'a big Android phone'] as const]) {
    test(`${width}x${height}, ${what}: nothing cut off, covered or too small`, async ({ page }) => {
      test.skip(project() !== 'pixel');
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height });
      for (const theme of ['light', 'dark', 'outdoor']) {
        await putSeason(page, twelve, { theme, ...(theme === 'dark' && { units: 'yards' }) });
        for (const [name, address] of [['game', 'play/stats'], ['trend', 'play/stats/trends/fairways'], ['records', 'play/stats/records'], ['course', `play/stats/records/${WANAKA}`]] as const) {
          await openAt(page, address);
          await expect(board(page)).toBeVisible({ timeout: 30_000 });
          if (name === 'game' || name === 'trend') await ready(page, 12);
          await check(page, `${theme}, ${name}`);
          if (theme === { game: 'dark', trend: 'outdoor', records: 'light', course: 'light' }[name] && [320, 951, 852].includes(width)) await shot(page, `stats-${name}-${width}x${height}-${theme}`);
        }
        await openAt(page, 'play/stats/trends/score');
        await ready(page, 12);
        await check(page, `${theme}, the score`);
        await page.locator('.which').tap();
        await settled(page);
        await check(page, `${theme}, which rounds`);
      }
    });
  }
});
