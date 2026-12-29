/** What the player's own shots say: a change to the bag that waits for a yes, how a club scatters, and the caddie going by it. */
import type { Page } from '@playwright/test';
import type { Club } from '../src/bag/model.ts';
import { learn, type Learned } from '../src/stats/learn.ts';
import { madePlayer } from '../tests/madeRounds.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test, workingFigure } from './golfer.ts';
import { roundOf, rows } from './play-steps.ts';
import { put } from './range-steps.ts';
import { openAt, putSeason, season, type Season } from './season.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

/** Their 3-wood and 7-iron go a good deal less far than they think, and the 7-iron leaks right. */
const me = madePlayer(18, { really: { '3w': { carryM: 158 }, '7i': { carryM: 113, rightM: 12 } } });
const BAG = { ...me.bag, id: 'bag', name: 'My bag' };
const clubs = me.clubs.map((c): Club => ({ ...c, bagId: 'bag' }));
let played: Season;
/** What the app should come to from the same shots. */
let says: Learned;
test.beforeAll(() => {
  played = season(24, 'learn-1', { player: me, marks: 'none' });
  says = learn(BAG, clubs, played.facts, []);
});
const project = () => test.info().project.name;
const to = (id: string) => Math.round(says.suggestions.find((s) => s.clubId === id)!.toM);
const row = (page: Page) => page.getByRole('main').getByRole('button', { name: /^Your (shots say|.* is averaging)/ });
const inBag = async (page: Page, id: string): Promise<Club> => (await rows<Club>(page, 'clubs')).find((c) => c.id === id)!;
/** The rounds are worked out first, and then the clubs, both behind the scenes. */
const SOON = { timeout: 45_000 };

async function start(page: Page, address = 'bag', settings: object = {}, records: Record<string, object[]> = {}): Promise<void> {
  await putSeason(page, played, settings, { bags: [BAG], clubs, ...records });
  await openAt(page, address);
}

test('a quiet row in My bag, and a sheet to take them one by one, leave them, or undo', async ({ page }) => {
  test.setTimeout(90_000);
  expect(says.suggestions.map((s) => s.clubId).sort()).toEqual(['3w', '7i']);
  await start(page);
  await expect(row(page)).toContainText('Your shots say 2 distances are out', SOON);
  // From the next time on, it is at the top.
  await openAt(page, 'bag');
  await expect(page.getByRole('link', { name: /7-iron/ })).toContainText('135');
  await shot(page, `learn-bag-${project()}`);
  await row(page).tap();
  const sheet = page.getByRole('dialog', { name: 'From your shots' });
  await expect(sheet).toContainText(`Your 7-iron is averaging ${to('7i')}, not 135.`);
  await expect(sheet).toContainText(`Your 3-wood is averaging ${to('3w')}, not 180.`);
  await settled(page);
  await shot(page, `learn-sheet-${project()}`);

  await sheet.getByRole('button', { name: `Use ${to('7i')} m, 7-iron` }).tap();
  await expect(sheet).toContainText(`Changed to ${to('7i')} m.`);
  expect((await inBag(page, '7i')).carry).toEqual({ metres: to('7i'), estimate: false });
  await sheet.getByRole('button', { name: 'Undo, 7-iron' }).tap();
  await expect(sheet.getByRole('button', { name: `Use ${to('7i')} m, 7-iron` })).toBeVisible();
  expect((await inBag(page, '7i')).carry).toEqual({ metres: 135, estimate: false });

  await sheet.getByRole('button', { name: 'Keep 180 m, 3-wood' }).tap();
  await expect(sheet).toContainText('Kept at 180 m.');
  await shot(page, `learn-kept-${project()}`);
  await sheet.getByRole('button', { name: 'Done' }).tap();
  // Only the other one is left to say, and a no holds when the app is opened again.
  await expect(row(page)).toContainText(`Your 7-iron is averaging ${to('7i')}, not 135.`, SOON);
  await page.reload();
  await expect(row(page)).toContainText('Your 7-iron');
  expect((await inBag(page, '3w')).carry).toEqual({ metres: 180, estimate: false });
});

test('all at once, and then there is nothing more to say', async ({ page }) => {
  test.setTimeout(90_000);
  await start(page);
  await expect(row(page)).toBeVisible(SOON);
  await row(page).tap();
  const sheet = page.getByRole('dialog', { name: 'From your shots' });
  await sheet.getByRole('button', { name: 'Use both' }).tap();
  await expect(sheet.getByRole('button', { name: /^Undo/ })).toHaveCount(2);
  await sheet.getByRole('button', { name: 'Undo, 3-wood' }).tap();
  await expect(sheet.getByRole('button', { name: /^Undo/ })).toHaveCount(1);
  expect([(await inBag(page, '3w')).carry!.metres, (await inBag(page, '7i')).carry!.metres]).toEqual([180, to('7i')]);
  await sheet.getByRole('button', { name: /^Use .*3-wood/ }).tap();
  await expect.poll(async () => (await inBag(page, '3w')).carry!.metres).toBe(to('3w'));
  await sheet.getByRole('button', { name: 'Done' }).tap();
  await expect(row(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('link', { name: /7-iron/ })).toContainText(`${to('7i')}`);
  await page.waitForTimeout(2500);
  await expect(row(page)).toHaveCount(0);
});

test('on the club’s own page: how far, how it scatters from above, which way it misses and by lie', async ({ page }) => {
  test.setTimeout(90_000);
  await start(page, 'bag/club/7i');
  const main = page.getByRole('main').last();
  const seven = says.records.find((r) => r.clubId === '7i' && r.lie === null)!;
  await expect(main).toContainText(`From ${seven.shots} good shots.`, SOON);
  await expect(main).toContainText('Usually right');
  await expect(main).toContainText(`${seven.tally.right} right.`);
  await expect(page.getByRole('img', { name: /good shots with the 7-iron, from above/ })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'By lie' })).toBeVisible();
  await settled(page);
  await page.getByRole('heading', { name: 'From your shots' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot(page, `learn-club-${project()}`);

  // It goes in the box above, and only Save puts it in the bag.
  await button(page, `Use ${to('7i')} m`).tap();
  await expect(page.getByLabel('Carry', { exact: false }).first()).toHaveValue(String(to('7i')));
  await expect(main).toContainText('Tap Save to keep it.');
  expect((await inBag(page, '7i')).carry!.metres).toBe(135);
  await button(page, 'Save').tap();
  await expect.poll(async () => (await inBag(page, '7i')).carry!.metres).toBe(to('7i'));
  expect(await inBag(page, '7i')).not.toHaveProperty('scatter');
});

test('the caddie’s scatter comes from those shots, and says so', async ({ page }) => {
  test.setTimeout(90_000);
  await start(page);
  await expect(row(page)).toBeVisible(SOON);
  await page.goto('./#shot');
  await button(page, 'Show the working').tap();
  await expect(page.getByRole('dialog')).toContainText(/It comes from \d+ of your shots/);
  expect(await workingFigure(page, 'Scatter, sideways')).toBeGreaterThan(0);
  await settled(page);
  await page.getByText('Scatter, sideways').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, `learn-scatter-${project()}`);
});

test('no rounds: nothing in My bag, and a club’s page says what will come', async ({ page }) => {
  await putSeason(page, { rounds: [], events: [] }, {}, { bags: [BAG], clubs });
  await openAt(page, 'bag/club/7i');
  await expect(page.getByRole('main').last()).toContainText('Mark your shots in a round, and this shows how far it really goes.', SOON);
  await openAt(page, 'bag');
  await expect(page.getByRole('link', { name: /7-iron/ })).toBeVisible();
  await expect(row(page)).toHaveCount(0);
});

test('while a competition is being played, none of it shows anywhere', async ({ page, context, watch }) => {
  test.setTimeout(90_000);
  await forecast(context, watch);
  await start(page);
  await expect(row(page)).toBeVisible(SOON);
  await put(page, { rounds: [roundOf('now', { competition: true })] });
  for (const address of ['bag', 'bag/club/7i']) {
    await openAt(page, address);
    await expect(page.getByRole('main').last()).toContainText('7-iron');
    await page.waitForTimeout(1200);
    await expect(page.locator('body')).not.toContainText(/your shots|averaging|usually/i);
  }
});

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height, what] of [...SIZES, [412, 839, 'a big Android phone'] as const]) {
    test(`${width}x${height}, ${what}: nothing cut off, covered or too small`, async ({ page }) => {
      test.skip(project() !== 'pixel');
      test.setTimeout(150_000);
      await page.setViewportSize({ width, height });
      await start(page);
      await expect(row(page)).toBeVisible(SOON);
      for (const theme of ['light', 'dark', 'outdoor']) {
        await put(page, { settings: [{ id: 'app', activeBagId: 'bag', theme, ...(theme === 'dark' && { units: 'yards' }) }] });
        await openAt(page, 'bag');
        await expect(row(page)).toBeVisible(SOON);
        await check(page, `${theme}, my bag`);
        await row(page).tap();
        await settled(page);
        await check(page, `${theme}, the sheet`);
        if (theme === 'outdoor' && width === 320) await shot(page, `learn-sheet-${width}x${height}-${theme}`);
        await page.getByRole('button', { name: /^Keep .*3-wood/ }).tap();
        await expect(page.getByRole('button', { name: 'Undo, 3-wood' })).toBeVisible();
        await check(page, `${theme}, the sheet with one kept`);
        await page.getByRole('button', { name: 'Undo, 3-wood' }).tap();
        await openAt(page, 'bag/club/7i');
        await expect(page.getByRole('img', { name: /from above/ })).toBeVisible(SOON);
        await check(page, `${theme}, the club`);
        if (theme === { 320: 'dark', 951: 'light', 852: 'outdoor' }[width as 320 | 951 | 852]) {
          await page.getByRole('heading', { name: 'From your shots' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
          await shot(page, `learn-club-${width}x${height}-${theme}`);
        }
      }
    });
  }
});

test('opening the app on a round starts none of this first, however long the last tap takes to put away', async ({ page, context, watch }) => {
  await forecast(context, watch);
  watch.expected.push(/GPU stall due to ReadPixels/);
  const now = played.rounds.at(-1)!;
  await putSeason(page, {
    ...played,
    rounds: played.rounds.map((r) => (r === now ? { ...r, finishedAt: null, updatedAt: Date.now() } : r)),
    events: played.events.filter((e) => e.roundId !== now.id),
  }, {}, { bags: [BAG], clubs });
  await page.goto('about:blank');
  // The app was closed just as something was tapped, and the phone is busy when it opens again.
  await page.addInitScript(({ roundId, hole }) => {
    if (!location.protocol.startsWith('http')) return;
    localStorage.setItem('golf-caddie-tap-t', JSON.stringify({ id: 't', roundId, at: Date.now(), seq: 0, body: { kind: 'note', hole, text: 'Aim left' } }));
    const open = indexedDB.open('golf-caddie');
    open.onsuccess = () => {
      const until = Date.now() + 2500;
      const table = open.result.transaction('roundEvents', 'readwrite').objectStore('roundEvents');
      const hold = () => void (Date.now() < until ? (table.count().onsuccess = hold) : open.result.close());
      hold();
    };
  }, { roundId: now.id, hole: now.holes[0]!.key });
  const started: string[] = [];
  page.on('worker', (w) => started.push(w.url()));
  const from = Date.now();
  await page.goto('./');
  await expect(page.locator('[data-hole]')).toBeVisible({ timeout: 20_000 });
  expect(Date.now() - from, 'milliseconds it was held up').toBeGreaterThan(2000);
  expect(started.filter((url) => /(stats|learn)\.worker/.test(url))).toEqual([]);
});
