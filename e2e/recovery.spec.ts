/** No lost round data: reloads, a killed app, two tabs, a full phone and a lost phone, in the middle of a round. */
import type { Page } from '@playwright/test';
import type { RoundEvent } from '../src/round/types.ts';
import { forecast } from './forecast.ts';
import { button, expect, loadBackup, saveBackup, test, wipePhone } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { holeOf } from './on-course.ts';
import { COURSE, eventsOf, putRounds, roundOf, rows, theRound } from './play-steps.ts';
import { shot } from './shots.ts';

test.use({ board: 'full' });
test.beforeEach(async ({ watch, context }) => {
  watch.expected.push(/GPU stall due to ReadPixels/, /photo/);
  await forecast(context, watch);
});

const hole = (n: number) => holeOf(COURSE, n);
const mark = (page: Page) => page.getByRole('button', { name: /^Mark shot/ });
const playing = (page: Page, n: number) => expect(page.locator(`[data-hole="${hole(n).id}"]`)).toBeVisible({ timeout: 15_000 });
const shots = async (page: Page): Promise<(RoundEvent & { kind: 'shot' })[]> => (await eventsOf(page)).flatMap((e) => (e.kind === 'shot' ? [e] : []));
/** 1, 2, 3 with none missing and none twice, and every shot with its own name. */
async function expectWhole(page: Page): Promise<void> {
  const events = await eventsOf(page);
  expect(events.map((e) => e.n)).toEqual(events.map((_, i) => i + 1));
  const ids = (await shots(page)).map((e) => e.shot.id);
  expect(new Set(ids).size).toBe(ids.length);
}
/** Halfway along a hole. */
const along = (n: number, part: number): [number, number] => {
  const [a, b] = [hole(n).line[0]!, hole(n).green.centre];
  return [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part];
};
async function start(page: Page, at: [number, number] = hole(1).line[0]!): Promise<() => Promise<void>> {
  const stop = await standAt(page.context(), at);
  await putRounds(page, [roundOf('now', { startedAt: Date.now() - 60_000 })]);
  await page.goto('./#play/now');
  await page.reload();
  await playing(page, 1);
  return stop;
}
/** What a phone does to an app it wants the memory back from: everything stops at once, with no goodbye. */
async function kill(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  let gone = false;
  page.on('crash', () => (gone = true));
  // Asked once, and again only if nothing came of it: asking a page that is already gone can take the whole browser with it.
  for (let i = 0; i < 100 && !gone; i++) {
    if (i % 20 === 0) void cdp.send('Page.crash').catch(() => undefined);
    await new Promise((ok) => setTimeout(ok, 50));
  }
  expect(gone, 'the app was killed').toBe(true);
  await page.close();
}

test('opens where it was after a reload in the middle of a hole, with nothing lost or doubled', async ({ page, context }) => {
  let stop = await start(page);
  await mark(page).tap();
  await expect.poll(async () => (await shots(page)).length).toBe(1);
  await stop();
  stop = await standAt(context, along(1, 0.5));
  await page.waitForTimeout(12_000); // past the time a jump is doubted
  await mark(page).tap();
  await expect.poll(async () => (await shots(page)).length).toBe(2);
  const before = await eventsOf(page);
  const text = await page.locator('.hole-facts').innerText();
  for (const again of [() => page.reload(), () => page.goto('about:blank').then(() => page.goto('./'))]) {
    await again();
    await playing(page, 1);
    expect(await eventsOf(page)).toEqual(before);
    expect(await page.locator('.hole-facts').innerText()).toBe(text);
  }
  await shot(page, `recovered-${test.info().project.name}`);
  await expectWhole(page);
});

test('two quick taps mark one shot', async ({ page }) => {
  await start(page);
  const box = (await mark(page).boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.touchscreen.tap(...at);
  await page.touchscreen.tap(...at);
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(800);
  expect(await shots(page)).toHaveLength(1);
});

test('a tap on Undo that bounces takes back one shot, and one right after Mark shot takes back nothing older', async ({ page }) => {
  await standAt(page.context(), hole(1).line[0]!);
  const next = (n: number) => expect(mark(page)).toContainText(new RegExp(`^Mark shot\\s*${n}\\b`));
  const at = Date.now() - 30 * 60_000;
  const three = [0, 0.4, 0.7].map((part, i): RoundEvent => ({
    kind: 'shot', id: `e${i}`, roundId: 'now', n: i + 1, at: at + i * 60_000,
    shot: { id: `s${i}`, hole: hole(1).id, from: along(1, part), accuracyM: 4, lie: null, clubId: null, clubName: null, size: null, target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: at + i * 60_000 },
  }));
  await putRounds(page, [roundOf('now', { startedAt: at, updatedAt: at })], three);
  await page.goto('./#play/now');
  await page.reload();
  await next(4);
  const bounce = async (first: 'Undo' | 'Mark shot') => {
    const middle = async (name: RegExp) => {
      const box = (await page.locator('.round-do').getByRole('button', { name }).boundingBox())!;
      return [box.x + box.width / 2, box.y + box.height / 2] as const;
    };
    const [a, b] = [await middle(new RegExp(`^${first}`)), await middle(/^Undo/)];
    // By the clock, because a thumb doesn't wait for a busy phone to answer the first one.
    await Promise.all([page.touchscreen.tap(...a), page.waitForTimeout(first === 'Undo' ? 200 : 0).then(() => page.touchscreen.tap(...b))]);
    await page.waitForTimeout(1000);
  };
  await bounce('Undo');
  await next(3);
  await page.waitForTimeout(1500);
  await bounce('Mark shot');
  await next(4);
  // A second one meant as a second one does count.
  await page.getByRole('button', { name: /^Undo/ }).tap();
  await next(3);
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: /^Undo/ }).tap();
  await next(2);
  await expectWhole(page);
});

test('if a round’s screen fails every time it opens, there is still a way to a backup', async ({ page, watch }) => {
  watch.expected.push(/./); // whatever the browser says about it
  await putRounds(page, [roundOf('now', { players: [] })]);
  await page.goto('./');
  await page.reload();
  await expect(page.getByText('That screen stopped working')).toBeVisible();
  await shot(page, `stopped-${test.info().project.name}`);
  await button(page, 'Reload the app').tap();
  await expect(page.getByText('That screen stopped working')).toBeVisible();
  await page.getByRole('button', { name: 'Go to Backup' }).tap();
  await expect(button(page, 'Save a backup')).toBeVisible();
});

for (const ms of [0, 5, 30, 120]) {
  test(`the app killed ${ms} ms after a tap still has that shot, once`, async ({ page, context, watch }) => {
    watch.expected.push(/^request failed/);
    await start(page);
    await mark(page).tap({ noWaitAfter: true });
    await page.waitForTimeout(ms);
    await kill(page);
    const again = await context.newPage();
    await again.goto('./');
    await playing(again, 1);
    await expect.poll(async () => (await shots(again)).length).toBe(1);
    await expectWhole(again);
    expect(await again.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('golf-caddie-tap')))).toEqual([]);
  });
}

test('with the round open in two tabs, taps in both are kept in one order and show in both', async ({ page, context }) => {
  await start(page);
  const other = await context.newPage();
  await other.goto('./#play/now');
  await playing(other, 1);
  await page.waitForTimeout(1500);
  // Both at once, from code, because a finger can only be in one tab. Then again a while later.
  const tapBoth = () => Promise.all([page, other].map((p) => p.evaluate(() => [...document.querySelectorAll('button')].find((b) => /^Mark shot/.test(b.innerText))!.click())));
  await tapBoth();
  await page.waitForTimeout(4000);
  await tapBoth();
  await page.waitForTimeout(1500);
  await expectWhole(page);
  // Marked from one spot at one moment, so each pair is one shot.
  expect(await shots(page)).toHaveLength(2);
  expect(await eventsOf(other)).toEqual(await eventsOf(page));
  for (const p of [page, other]) await expect(mark(p)).toContainText('3');
});

/** Turns away every save to the database from now on, or lets them in again. The browser's small store still has room. */
const fill = (page: Page, full: boolean): Promise<void> =>
  page.evaluate((on) => {
    const store = IDBObjectStore.prototype as IDBObjectStore & { was?: [IDBObjectStore['put'], IDBObjectStore['add']] };
    const [put, add] = (store.was ??= [store.put, store.add]);
    const no = () => {
      throw new DOMException('No room', 'QuotaExceededError');
    };
    store.put = on ? no : put;
    store.add = on ? no : add;
  }, full);

test('with a full phone, shots still count and show, the app says so, and they are put away once there is room', async ({ page }) => {
  test.setTimeout(90_000);
  await start(page);
  await fill(page, true);
  await mark(page).tap();
  await expect(page.getByText(/Shot 1 saved/)).toBeVisible();
  await expect(mark(page)).toContainText('2');
  expect(await shots(page)).toHaveLength(0);
  // Once that has been read, the strip above the buttons says so, and so does every other screen.
  await expect(page.locator('.round-strip')).toContainText('This phone looks full.', { timeout: 50_000 });
  await shot(page, `full-${test.info().project.name}`);
  await page.goto('./#play');
  await expect(page.locator('.update')).toContainText('This phone looks full.');
  await shot(page, `full-home-${test.info().project.name}`);
  await page.goto('./#play/now');
  // Closed and opened again while still full. The new page starts with room, so it goes straight in.
  await page.reload();
  await playing(page, 1);
  await expect.poll(async () => (await shots(page)).length).toBe(1);
  await expect(page.getByText('This phone looks full.')).toHaveCount(0);
  await expectWhole(page);
});

test('a lost phone: the round comes back from a backup, and carries on where it was', async ({ page }) => {
  await start(page);
  await mark(page).tap();
  await expect.poll(async () => (await shots(page)).length).toBe(1);
  const before = [await eventsOf(page), await rows(page, 'rounds')];
  await page.goto('./#settings/backup');
  const { path } = await saveBackup(page);
  await wipePhone(page);
  await expect(button(page, 'Load a backup')).toBeVisible();
  await loadBackup(page, path);
  await expect.poll(async () => (await rows(page, 'rounds')).length).toBe(1);
  expect([await eventsOf(page), await rows(page, 'rounds')]).toEqual(before);
  // Downloaded courses aren't in a backup, so the round has to do without its map until it is fetched again.
  await page.goto('about:blank');
  await page.goto('./');
  await expect(page).toHaveURL(/#play\/now$/);
  await expect(page.getByText(/This course isn’t on this phone/)).toBeVisible();
  expect((await theRound(page)).finishedAt).toBeNull();
});
