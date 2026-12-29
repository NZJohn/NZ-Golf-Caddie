/** What to do when the app won't open, and nothing lost by any of it. And the backup file that is ready before the tap. */
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import type { RangeSession } from '../src/range/types.ts';
import type { Round, RoundEvent } from '../src/round/types.ts';
import { button, expect, heading, loadBackup, openSettings, test } from './golfer.ts';
import { holeOf } from './on-course.ts';
import { COURSE, putRounds, roundOf, rows } from './play-steps.ts';
import { session } from './range-steps.ts';
import { shot } from './shots.ts';
import { check } from './sizes.ts';

// The copy of the app that it keeps for playing with no signal would come up where these tests want a missing file.
test.use({ serviceWorkers: 'block' });
test.beforeEach(({ watch }) => void watch.expected.push(/Service Worker registration blocked/));

const DATABASE = 'golf-caddie';
const at = Date.now() - 7_200_000;
const hole = (n: number) => holeOf(COURSE, n).id;
const over = roundOf('over', { startedAt: at, finishedAt: at + 100, updatedAt: at + 100 });
const events: RoundEvent[] = [
  ...[5, 4, 6].map((strokes, i): RoundEvent => ({ kind: 'score', id: `s${i}`, roundId: 'over', n: i + 1, at: at + i, hole: hole(i + 1), player: 'me', score: { strokes, putts: 2, penalties: 0, pickedUp: false } })),
  { kind: 'finish', id: 'end', roundId: 'over', n: 4, at: at + 100 },
];
/** Tapped just as the phone died: a score, and a ball at the range. Neither is in the database yet. */
const waiting = {
  'golf-caddie-tap-late': { id: 'late', roundId: 'over', at: at + 50, seq: 0, body: { kind: 'note', hole: hole(1), text: 'Aim at the tall pine' } },
  'golf-caddie-range-tap-ball': { id: 'ball', sessionId: 'range', at: at + 60, seq: 0, change: { set: { note: 'New grip' } } },
};
async function phoneWithRounds(page: Page, more: Round[] = []): Promise<void> {
  await putRounds(page, [over, ...more], events, { ranges: [session('range')] });
}
const leaveTaps = (page: Page) => page.evaluate((all) => Object.entries(all).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))), waiting);

/** The storage won't open, as after a bad restart, until `mend`. The app's own way in and the crash screen's are the same one. */
async function breakStorage(page: Page): Promise<{ mend(): Promise<void> }> {
  await page.addInitScript((name) => {
    if (sessionStorage.getItem('mended')) return;
    const real = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (which: string, version?: number) {
      if (which !== name) return real.call(this, which, version);
      const ask = new EventTarget() as unknown as IDBOpenDBRequest;
      Object.defineProperty(ask, 'error', { value: new DOMException('Internal error opening backing store for indexedDB.open.', 'UnknownError') });
      const fail = () => {
        const e = new Event('error', { cancelable: true });
        ask.dispatchEvent(e);
        (ask as { onerror?: (e: Event) => void }).onerror?.(e);
      };
      setTimeout(fail, 5);
      return ask;
    };
  }, DATABASE);
  return { mend: () => page.evaluate(() => sessionStorage.setItem('mended', '1')) };
}
const screen = (page: Page) => page.getByRole('alertdialog', { name: 'The app didn’t open' });
const everything = async (page: Page) => ({ rounds: await rows<Round>(page, 'rounds'), events: await rows<RoundEvent>(page, 'roundEvents'), clubs: await rows(page, 'clubs'), ranges: await rows<RangeSession>(page, 'ranges') });

test('part of the app doesn’t come: it says so, gives a file with everything in it, and the file loads', async ({ page, watch }) => {
  watch.expected.push(/request failed|ERR_FAILED/);
  await phoneWithRounds(page);
  await page.goto('about:blank');
  await page.context().route(/assets\/index-.*\.js/, (route) => route.abort());
  await page.goto('./');
  await leaveTaps(page);
  await expect(screen(page)).toBeVisible({ timeout: 10_000 });
  await expect(screen(page)).toContainText('Your rounds and clubs are still saved on this phone');
  await expect(screen(page)).toContainText('A part of the app didn’t come.');
  await shot(page, `rescue-${test.info().project.name}`);
  // Made again after the taps were left there.
  await page.reload();
  await expect(screen(page)).toBeVisible({ timeout: 10_000 });
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Save a backup file').tap()]);
  expect(file.suggestedFilename()).toMatch(/^golf-caddie-rescue-\d{4}-\d\d-\d\d\.json$/);
  const path = (await file.path())!;
  const saved = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown[]>;
  expect(saved.clubs!.length).toBeGreaterThan(5);
  expect(saved.roundEvents).toHaveLength(events.length + 1);

  // A phone with nothing on it.
  await page.context().unroute(/assets\/index-.*\.js/);
  await page.evaluate(async (name) => {
    localStorage.clear();
    await new Promise((done) => (indexedDB.deleteDatabase(name).onsuccess = done));
  }, DATABASE);
  await page.goto('./#settings/backup');
  await page.reload();
  await loadBackup(page, path);
  await expect(page.getByText('Backup loaded.')).toBeVisible();
  const got = await everything(page);
  expect(got.rounds.map((r) => r.id)).toEqual(['over']);
  expect(got.events.map((e) => e.id).sort()).toEqual([...events.map((e) => e.id), 'late'].sort());
  expect(got.ranges[0]).toMatchObject({ id: 'range', note: 'New grip' });
});

test('the storage won’t open: start clean, play on, and then bring it all back', async ({ page, watch }) => {
  test.setTimeout(60_000);
  watch.expected.push(/./); // the app says what went wrong in as many words, and so does React
  await phoneWithRounds(page);
  const before = await everything(page);
  await leaveTaps(page);
  const { mend } = await breakStorage(page);
  await page.goto('about:blank');
  await page.goto('./#play');
  await expect(screen(page)).toBeVisible({ timeout: 15_000 });
  await button(page, 'Save a backup file').tap();
  await expect(screen(page)).toContainText('The phone can’t open what is saved. Turn it off and on, then try this again.');
  await button(page, 'Start clean').tap();
  await expect(screen(page)).toContainText('Tap once more to do it');
  await button(page, 'Yes, start clean').tap();
  await expect(heading(page, 'Backup')).toBeVisible({ timeout: 15_000 });
  await expect(screen(page)).toHaveCount(0);
  await expect(page.getByText(/^Put aside on /)).toBeVisible();
  await expect(page.getByText('Never', { exact: true })).toBeVisible();
  await shot(page, `aside-${test.info().project.name}`);

  // Still broken: it says so, and what was put aside stays.
  await button(page, 'Bring it back').tap();
  await expect(page.getByRole('alert')).toContainText('That didn’t work, and nothing was changed.');
  await expect(button(page, 'Bring it back')).toBeEnabled();

  // The phone has been off and on.
  await mend();
  await page.reload();
  await button(page, 'Bring it back').tap();
  await expect(page.getByText('It’s all back.')).toBeVisible();
  await page.goto('./#play');
  await expect(page.locator('a.row.past')).toHaveCount(1);
  const now = await page.evaluate(async () => {
    const name = localStorage.getItem('golf-caddie-database')!;
    const db = await new Promise<IDBDatabase>((ok) => (indexedDB.open(name).onsuccess = (e) => ok((e.target as IDBOpenDBRequest).result)));
    const all = (table: string) => new Promise<{ id: string; note?: string }[]>((ok) => (db.transaction(table).objectStore(table).getAll().onsuccess = (e) => ok((e.target as IDBRequest).result)));
    return { name, events: await all('roundEvents'), clubs: await all('clubs'), ranges: await all('ranges') };
  });
  expect(now.name).not.toBe(DATABASE);
  expect(now.events.map((e) => e.id).sort()).toEqual([...before.events.map((e) => e.id), 'late'].sort());
  expect(now.clubs).toHaveLength(before.clubs.length);
  expect(now.ranges[0]!.note).toBe('New grip');
  // The old one is untouched until they say so.
  expect((await everything(page)).events).toHaveLength(events.length);
  await openSettings(page, 'Backup');
  await button(page, 'Delete it').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).tap();
  await expect(page.getByText(/^Put aside on /)).toHaveCount(0);
  expect(await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).toEqual([now.name]);
});

test('one round the app can’t read: Backup opens past it, and the file from there has the others', async ({ page, watch }) => {
  watch.expected.push(/./);
  // Nothing in the app writes one like this. A phone that died half way through might.
  const bad = { ...roundOf('bad', { startedAt: Date.now(), updatedAt: Date.now() }), holes: null } as unknown as Round;
  await phoneWithRounds(page, [bad]);
  await page.goto('about:blank');
  await page.goto('./');
  const way = screen(page).getByRole('button', { name: 'Open it at Backup' });
  const inside = button(page, 'It keeps happening');
  await expect(way.or(inside)).toBeVisible({ timeout: 15_000 });
  if (await inside.isVisible()) {
    await inside.tap();
    await expect(screen(page)).toContainText('The app stopped working');
  }
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Save a backup file').tap()]);
  await way.tap();
  await expect(heading(page, 'Backup')).toBeVisible({ timeout: 15_000 });
  await loadBackup(page, (await file.path())!);
  await expect(page.getByText('You already have everything in that backup. One thing in it couldn’t be read.')).toBeVisible();
});

test('it is readable on every size of phone, light and dark', async ({ page, watch }) => {
  test.skip(test.info().project.name !== 'pixel', 'One phone is enough');
  watch.expected.push(/request failed|ERR_FAILED/);
  await page.context().route(/assets\/index-.*\.js/, (route) => route.abort());
  for (const [width, height, colorScheme] of [[320, 568, 'light'], [393, 700, 'dark'], [844, 390, 'dark'], [951, 780, 'light']] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await page.goto('about:blank');
    await page.goto('./');
    await expect(screen(page)).toBeVisible({ timeout: 10_000 });
    await expect(heading(page, 'The app didn’t open')).toBeFocused();
    for (const name of ['Open it again', 'Save a backup file', 'Open it at Backup', 'Start clean']) {
      await button(page, name).scrollIntoViewIfNeeded();
      const box = (await button(page, name).boundingBox())!;
      expect(box.height, name).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width, name).toBeLessThanOrEqual(width);
    }
    expect(await page.evaluate(() => document.querySelector('#rescue')!.scrollWidth <= innerWidth)).toBe(true);
    await shot(page, `rescue-${width}-${colorScheme}`);
  }
});

test('an app that opens slowly takes the screen away again', async ({ page }) => {
  test.setTimeout(60_000);
  await phoneWithRounds(page);
  await page.goto('about:blank');
  await page.context().route(/assets\/index-.*\.js/, async (route) => {
    await new Promise((done) => setTimeout(done, 14_000));
    await route.continue();
  });
  await page.goto('./#play', { waitUntil: 'commit' });
  await expect(heading(page, 'This is taking a while')).toBeVisible({ timeout: 14_000 });
  await expect(page.locator('a.row.past')).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator('#rescue')).toHaveCount(0);
});

test('on an iPhone the file is ready before the tap, even with 200 rounds', async ({ page }) => {
  test.skip(test.info().project.name !== 'iphone-size', 'Only an iPhone needs it');
  const many = Array.from({ length: 200 }, (_, i) => roundOf(`r${i}`, { startedAt: at - i * 86_400_000, finishedAt: at - i * 86_400_000 + 9, updatedAt: at }));
  await page.addInitScript(() => {
    const w = window as unknown as { shared: { name: string; ms: number; read: number; rounds: number; active: boolean }[] };
    w.shared = [];
    let tapped = 0;
    let read = 0;
    addEventListener('click', () => ([tapped, read] = [performance.now(), 0]), true);
    for (const how of ['getAll', 'openCursor'] as const) {
      const real = IDBObjectStore.prototype[how] as (...a: unknown[]) => IDBRequest;
      (IDBObjectStore.prototype as unknown as Record<string, unknown>)[how] = function (this: IDBObjectStore, ...a: unknown[]) {
        if (/^round/.test(this.name)) read++;
        return real.apply(this, a);
      };
    }
    navigator.canShare = () => true;
    navigator.share = async ({ files }: ShareData) => {
      const now = { name: files![0]!.name, ms: performance.now() - tapped, read, active: navigator.userActivation.isActive };
      w.shared.push({ ...now, rounds: (JSON.parse(await files![0]!.text()) as { rounds: unknown[] }).rounds.length });
    };
  });
  const shared = () => page.evaluate(() => (window as unknown as { shared: { name: string; ms: number; read: number; rounds: number; active: boolean }[] }).shared);
  await putRounds(page, many, many.map((r, i) => ({ kind: 'finish', id: `f${i}`, roundId: r.id, n: 1, at: r.finishedAt! })));
  await page.goto('about:blank');
  await page.goto('./#settings/backup');
  for (const [i, name] of ['Save a backup', 'Save all rounds to a file'].entries()) {
    await page.waitForTimeout(2500);
    await button(page, name).tap();
    await expect.poll(async () => (await shared()).length).toBe(i + 1);
    const { ms, read, rounds, active } = (await shared())[i]!;
    console.log(`${name}: the file was given ${Math.round(ms)} ms after the tap`);
    expect(rounds).toBe(200);
    expect(active).toBe(true);
    // No reading of the rounds between the tap and the share sheet. That took most of a second here before.
    expect(read, 'times the rounds were read').toBe(0);
    expect(ms).toBeLessThan(1000);
  }
});

test('Settings says whether the phone will keep what is saved', async ({ page }) => {
  test.skip(test.info().project.name !== 'pixel', 'One phone is enough');
  let yes = false;
  await page.exposeFunction('saysYes', () => yes);
  await page.addInitScript(() => {
    const ask = () => (window as unknown as { saysYes(): Promise<boolean> }).saysYes();
    if (!navigator.storage) return; // the empty page in between
    let kept = false;
    navigator.storage.persisted = async () => kept;
    navigator.storage.persist = async () => (kept = await ask());
  });
  await phoneWithRounds(page);
  await page.goto('about:blank');
  await page.goto('./#settings/backup');
  await expect(page.getByText('The phone may clear it if space runs short')).toBeVisible();
  await button(page, 'Ask the phone to keep it').tap();
  await expect(page.getByText('Not this time. The phone decides.')).toBeVisible();
  yes = true;
  await button(page, 'Ask the phone to keep it').tap();
  await expect(page.getByText('The phone has promised to keep it all')).toBeVisible();
  await expect(button(page, 'Ask the phone to keep it')).toHaveCount(0);
  await check(page, 'Backup');
  await shot(page, 'kept');
});
