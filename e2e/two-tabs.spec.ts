/** The app open twice at once: an old tab left behind, or the installed app and the browser. */
import type { Page } from '@playwright/test';
import { button, clubRow, deleteThisBag, editClub, editorCarry, expect, fillSetup, heading, openSettings, openTab, readBag, save, setUp, test } from './golfer.ts';
import { drawn, openMap, packOf } from './on-course.ts';
import { shot } from './shots.ts';

const WANAKA = 'wanaka-golf-club';
const all = (page: Page, table: string) => page.evaluate((name) => new Promise<Record<string, unknown>[]>((ok) => {
  const open = indexedDB.open('golf-caddie');
  open.onsuccess = () => {
    const ask = open.result.transaction(name).objectStore(name).getAll();
    ask.onsuccess = () => (open.result.close(), ok(ask.result));
  };
}), table);

test('changes in one show in the other, and neither undoes the other', async ({ page, context }) => {
  await setUp(page);
  await editClub(page, '7-iron');
  await editorCarry(page).fill('136');
  const other = await context.newPage();
  await other.goto('./#bag');
  await editClub(other, '9-iron');
  await editorCarry(other).fill('112');
  await save(other);
  await expect(editorCarry(page)).toHaveValue('136');
  await save(page);
  for (const p of [page, other]) {
    await expect(clubRow(p, '7-iron')).toContainText('136');
    await expect(clubRow(p, '9-iron')).toContainText('112');
  }
  expect(await readBag(other)).toEqual(await readBag(page));
});

test('a bag deleted in one while a club in it is being changed in the other stays deleted, and the rest is fine', async ({ page, context }) => {
  await setUp(page);
  const mine = await readBag(page);
  await openSettings(page, 'Player and bag');
  await button(page, 'Add another bag').tap();
  await fillSetup(page, { Driver: 160, '7-iron': 100 });
  await editClub(page, '7-iron');
  await editorCarry(page).fill('105');
  const other = await context.newPage();
  await other.goto('./#settings/bag');
  await deleteThisBag(other, 'Bag 2');
  await expect(button(other, 'Delete Bag 2')).toHaveCount(0);
  // The club has gone from under the first one, which goes back to the bag that's left.
  await expect(heading(page, 'My bag')).toBeVisible();
  await expect(clubRow(page, '7-iron')).toContainText('130');
  const again = page.getByRole('button', { name: 'Save it' });
  if (await again.isVisible()) await again.tap();
  await page.waitForTimeout(300);
  expect(await readBag(page)).toEqual(mine);
  const bags = new Set((await all(page, 'bags')).map((b) => b.id));
  expect(bags.size).toBe(1);
  expect((await all(page, 'clubs')).filter((c) => !bags.has(c.bagId))).toEqual([]);
  await openTab(page, 'Shot');
  await expect(page.getByRole('main').first()).toContainText(/plays \d/);
});

test('a course updated, and then removed, while its map is open in the other', async ({ page, context, watch }) => {
  watch.expected.push(/GPU stall due to ReadPixels/);
  await openMap(page, WANAKA, 7);
  await expect(page.locator('.hole-facts')).toContainText('Par 4');
  await expect(page.locator('.map')).toHaveAttribute('data-look', 'drawn');
  const pack = packOf(WANAKA);
  const seven = pack.holes.find((h) => h.number === 7)!;
  const changed = { ...pack, holes: pack.holes.map((h) => (h === seven ? { ...h, name: 'Made up', par: { value: 5, source: 'osm' }, byTee: {} } : h)) };
  await context.route(`**/${WANAKA}.json`, (route) => route.fulfill({ json: changed }));
  const other = await context.newPage();
  await other.goto('./#settings/courses');
  await button(other, 'Update Wanaka Golf Club').tap();
  await expect(other.getByText('Everything is up to date.')).toBeVisible();
  await expect(page.locator('.hole-facts')).toContainText('Par 5');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Made up');
  // The photo came with it.
  await expect(page.locator('.map')).toHaveAttribute('data-look', 'photo');
  await drawn(page);
  await page.waitForTimeout(1500);
  await shot(page, 'two-tabs-updated-map');

  // The same again with the hole on the screen gone from the map.
  await context.unroute(`**/${WANAKA}.json`);
  await context.route(`**/${WANAKA}.json`, (route) => route.fulfill({ json: { ...pack, holes: pack.holes.filter((h) => h !== seven), loops: pack.loops.map((l) => ({ ...l, holeIds: l.holeIds.filter((h) => h !== seven.id) })) } }));
  await other.evaluate((id) => new Promise<void>((ok) => {
    const open = indexedDB.open('golf-caddie');
    open.onsuccess = () => {
      const t = open.result.transaction('downloads', 'readwrite');
      const ask = t.objectStore('downloads').get(id);
      ask.onsuccess = () => t.objectStore('downloads').put({ ...ask.result, version: 'old' });
      t.oncomplete = () => (open.result.close(), ok());
    };
  }), WANAKA);
  await other.reload();
  await button(other, 'Update Wanaka Golf Club').tap();
  await expect(other.getByText('Everything is up to date.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Wanaka Golf Club');

  await button(other, 'Remove Wanaka Golf Club').tap();
  await other.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).tap();
  await expect(heading(page, 'Not on this phone')).toBeVisible();
  expect(await all(page, 'packFiles')).toEqual([]);
});
