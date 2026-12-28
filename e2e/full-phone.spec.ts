/** A phone with no room left, for real: the browser itself refuses to keep any more. */
import type { Page } from '@playwright/test';
import { startWithBag } from './course-steps.ts';
import { button, carryBox, choose, clubRow, editClub, editorCarry, expect, heading, KNOWN, openSettings, openTab, readBag, save, setUp, test } from './golfer.ts';

const ORIGIN = (page: Page): string => new URL(page.url()).origin;
/** `room` in bytes. Null puts it back to normal. */
async function fill(page: Page, room: number | null): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const { usage } = (await cdp.send('Storage.getUsageAndQuota', { origin: ORIGIN(page) })) as { usage: number };
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: ORIGIN(page), ...(room === null ? {} : { quotaSize: usage + room }) });
  await cdp.detach();
}
const noRoom = (page: Page) => page.getByText(/^That didn’t save\. .*out of room/);

test.beforeEach(({ watch }) => void watch.expected.push(/quota/i, /AbortError/));

test('a club that can’t be saved says so, keeps what was typed, and saves once there is room', async ({ page }) => {
  await setUp(page);
  const before = await readBag(page);
  await editClub(page, '9-iron');
  await editorCarry(page).fill('112');
  await fill(page, 0);
  await button(page, 'Save').tap();
  await expect(noRoom(page)).toBeVisible();
  await expect(editorCarry(page)).toHaveValue('112');
  await fill(page, null);
  await save(page);
  await expect(clubRow(page, '9-iron')).toContainText('112');
  expect((await readBag(page)).length).toBe(before.length);
});

test('a setting that can’t be saved says so and stays as it was', async ({ page }) => {
  await setUp(page);
  await openSettings(page);
  await fill(page, 0);
  await page.getByRole('group', { name: 'Distances in' }).getByText('Yards').tap();
  await expect(noRoom(page)).toBeVisible();
  await fill(page, null);
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Metres' })).toBeChecked();
  await choose(page, 'Distances in', 'Yards');
});

test('setting up on a full phone says so, and Done works once there is room, with one whole bag', async ({ page }) => {
  await page.goto('./');
  await button(page, 'Next').tap();
  for (const [club, metres] of Object.entries(KNOWN)) await carryBox(page, club).fill(String(metres));
  await fill(page, 0);
  await button(page, 'Done').tap();
  await expect(noRoom(page)).toBeVisible();
  await expect(carryBox(page, 'Driver')).toHaveValue('200');
  await fill(page, null);
  await button(page, 'Done').tap();
  await expect(heading(page, 'My bag')).toBeVisible();
  expect(await readBag(page)).toHaveLength(12);
  await expect(page.getByRole('combobox', { name: 'Bag in use' })).toHaveCount(0);
});

test('a course that runs out of room partway through being saved leaves nothing half there', async ({ page }) => {
  // As on phones that don’t say how much room there is, so it can’t be refused at the start.
  await page.addInitScript(() => void (navigator.storage.estimate = async () => ({})));
  await startWithBag(page, 'courses/wanaka-golf-club');
  await expect(heading(page, 'Wanaka Golf Club')).toBeVisible();
  await fill(page, 20_000);
  await page.getByRole('button', { name: /^Download/ }).tap();
  await expect(page.getByText('This phone has run out of room.')).toBeVisible();
  const counts = () => page.evaluate(() => new Promise<number[]>((ok) => {
    const open = indexedDB.open('golf-caddie');
    open.onsuccess = () => {
      const names = ['downloads', 'packs', 'packFiles'];
      const t = open.result.transaction(names);
      const asks = names.map((n) => t.objectStore(n).count());
      t.oncomplete = () => (open.result.close(), ok(asks.map((a) => a.result)));
    };
  }));
  expect(await counts()).toEqual([0, 0, 0]);
  // Room for the course but not for its photo.
  await fill(page, 900_000);
  await button(page, 'Try again').tap();
  await expect(page.getByText(/The course is on your phone, but its photo didn’t come\. This phone has run out of room/)).toBeVisible();
  await expect(page.getByRole('link', { name: /^Map/ }).first()).toBeVisible();
  expect(await counts()).toEqual([1, 1, 1]);
  await fill(page, null);
  await button(page, 'Try again').tap();
  await expect(button(page, 'Try again')).toHaveCount(0);
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  expect(await counts()).toEqual([1, 1, 2]);
});

// ---- Taps that land twice ----

/** A slow phone, and a golfer who taps again because nothing seemed to happen. */
async function tapTwice(page: Page, name: string | RegExp): Promise<void> {
  const target = page.getByRole('button', { name }).first();
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await target.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(120);
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(1500);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await cdp.detach();
}
const rows = (page: Page, table: string) => page.evaluate((name) => new Promise<{ name: string; bagId?: string }[]>((ok) => {
  const open = indexedDB.open('golf-caddie');
  open.onsuccess = () => {
    const ask = open.result.transaction(name).objectStore(name).getAll();
    ask.onsuccess = () => (open.result.close(), ok(ask.result));
  };
}), table);

test('tapping Done twice makes one bag with one set of clubs', async ({ page }) => {
  await page.goto('./');
  await button(page, 'Next').tap();
  for (const [club, metres] of Object.entries(KNOWN)) await carryBox(page, club).fill(String(metres));
  await tapTwice(page, 'Done');
  expect((await rows(page, 'bags')).length).toBe(1);
  expect((await rows(page, 'clubs')).length).toBe(12);
});
test('tapping a new club twice adds it once', async ({ page }) => {
  await setUp(page);
  await page.goto('./#bag/new');
  await expect(heading(page, 'Add a club')).toBeVisible();
  await tapTwice(page, /^5-wood/);
  expect((await rows(page, 'clubs')).filter((c) => c.name === '5-wood')).toHaveLength(1);
});
test('tapping Add another bag twice adds one', async ({ page }) => {
  await setUp(page);
  await openSettings(page, 'Player and bag');
  await tapTwice(page, 'Add another bag');
  expect((await rows(page, 'bags')).length).toBe(2);
});
