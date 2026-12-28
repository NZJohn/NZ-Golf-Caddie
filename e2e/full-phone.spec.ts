/** A phone with no room left. */
import type { CDPSession, Page } from '@playwright/test';
import { button, carryBox, choose, clubRow, editClub, editorCarry, expect, heading, KNOWN, openSettings, readBag, save, setUp, test } from './golfer.ts';
import { PORT } from './site.ts';

// What the app keeps for offline use comes out of the same room, and would make it a matter of luck which save fails.
test.use({ serviceWorkers: 'block' });
test.beforeEach(({ watch }) => void watch.expected.push(/^page error/, /quota/i, /Service Worker registration blocked/));

const noRoom = (page: Page) => page.getByText('That didn’t save. This phone is out of room.');

/**
 * The browser's own limit, in bytes. It lasts only as long as the session that set it, and has to be set before anything
 * is saved: Chrome then remembers for half a minute how much room there was.
 */
async function limit(page: Page): Promise<(bytes: number) => Promise<void>> {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  return async (quotaSize) => void (await cdp.send('Storage.overrideQuotaForOrigin', { origin: `http://localhost:${PORT}`, quotaSize }));
}

test('setting up on a full phone says so and keeps what was typed, then Done makes one whole bag', async ({ page }) => {
  const room = await limit(page);
  await room(2000);
  await page.goto('./');
  await button(page, 'Next').tap();
  for (const [club, metres] of Object.entries(KNOWN)) await carryBox(page, club).fill(String(metres));
  await button(page, 'Done').tap();
  await expect(noRoom(page)).toBeVisible();
  await expect(carryBox(page, 'Driver')).toHaveValue('200');
  await room(50e6);
  await button(page, 'Done').tap();
  await expect(heading(page, 'My bag')).toBeVisible();
  expect(await readBag(page)).toHaveLength(12);
  await expect(page.getByRole('combobox', { name: 'Bag in use' })).toHaveCount(0);
});

test('a course that runs out of room partway through being saved leaves nothing half there', async ({ page }) => {
  // As on phones that don’t say how much room there is, so it can’t be refused at the start.
  await page.addInitScript(() => void (navigator.storage.estimate = async () => ({})));
  const room = await limit(page);
  await room(100_000);
  await page.goto('./#courses/wanaka-golf-club');
  await page.getByRole('button', { name: /^Download/ }).tap();
  await expect(page.getByText('This phone has run out of room.')).toBeVisible();
  const kept = () => page.evaluate(() => new Promise<number[]>((ok) => {
    const open = indexedDB.open('golf-caddie');
    open.onsuccess = () => {
      const names = ['downloads', 'packs', 'packFiles'];
      const t = open.result.transaction(names);
      const asks = names.map((n) => t.objectStore(n).count());
      t.oncomplete = () => (open.result.close(), ok(asks.map((a) => a.result)));
    };
  }));
  expect(await kept()).toEqual([0, 0, 0]);
  // Room for the course but not for its photo.
  await room(2_500_000);
  await button(page, 'Try again').tap();
  await expect(page.getByText(/The course is on your phone, but its photo didn’t come\. This phone has run out of room/)).toBeVisible();
  await expect(page.getByRole('link', { name: /^Map/ }).first()).toBeVisible();
  expect(await kept()).toEqual([1, 1, 1]);
  await room(50e6);
  await button(page, 'Try again').tap();
  await expect(button(page, 'Try again')).toHaveCount(0);
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  expect(await kept()).toEqual([1, 1, 2]);
});

/** Turns away every save from now on, or only those to one table, or none. */
const fill = (page: Page, full: boolean | string): Promise<void> =>
  page.evaluate((what) => {
    const store = IDBObjectStore.prototype as IDBObjectStore & { real?: IDBObjectStore['put'] };
    const real = (store.real ??= store.put);
    store.put = function (this: IDBObjectStore, ...a) {
      if (what === true || what === this.name) throw new DOMException('No room', 'QuotaExceededError');
      return real.apply(this, a);
    };
  }, full);

test('running out of room between the bag and its clubs keeps what was typed, not an empty bag', async ({ page }) => {
  await page.goto('./');
  await button(page, 'Next').tap();
  for (const [club, metres] of Object.entries(KNOWN)) await carryBox(page, club).fill(String(metres));
  await fill(page, 'clubs');
  await button(page, 'Done').tap();
  await expect(noRoom(page)).toBeVisible();
  await expect(carryBox(page, 'Driver')).toHaveValue('200');
  await fill(page, false);
  await button(page, 'Done').tap();
  await expect(heading(page, 'My bag')).toBeVisible();
  expect(await readBag(page)).toHaveLength(12);
});

test('a club that can’t be saved says so, keeps what was typed, and saves once there is room', async ({ page }) => {
  await setUp(page);
  await editClub(page, '9-iron');
  await editorCarry(page).fill('112');
  await fill(page, true);
  await button(page, 'Save').tap();
  await expect(noRoom(page)).toBeVisible();
  await expect(editorCarry(page)).toHaveValue('112');
  await fill(page, false);
  await save(page);
  await expect(clubRow(page, '9-iron')).toContainText('112');
});

test('a setting and a bag’s name that can’t be saved say so and stay as they were', async ({ page }) => {
  await setUp(page);
  await openSettings(page, 'Player and bag');
  await fill(page, true);
  await page.getByRole('textbox', { name: 'Name' }).fill('Dry bag');
  await expect(noRoom(page)).toBeVisible();
  await expect(noRoom(page)).toHaveCount(0); // it goes by itself
  await fill(page, false);
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('My bag');
  await openSettings(page);
  await fill(page, true);
  await page.getByRole('radio', { name: 'Yards' }).tap();
  await expect(noRoom(page)).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Metres' })).toBeChecked();
  await fill(page, false);
  await choose(page, 'Distances in', 'Yards');
});
