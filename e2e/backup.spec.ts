import { readFile } from 'node:fs/promises';
import {
  bestClub, button, choose, clubRow, editClub, editorCarry, expect, fillSetup, KNOWN, loadBackup, openSettings, openTab, readBag, save, saveBackup,
  setUp, test, typeDistance, useBag, wipePhone,
} from './golfer.ts';

test.beforeEach(async ({ page }) => setUp(page));

const file = (text: string, name = 'backup.json') => ({ name, mimeType: 'application/json', buffer: Buffer.from(text) });

test('the backup is a dated file, and Settings says when it was saved', async ({ page }) => {
  const { name, path } = await saveBackup(page);
  expect(name).toMatch(/^golf-caddie-backup-\d{4}-\d\d-\d\d\.json$/);
  const data = JSON.parse(await readFile(path, 'utf8')) as { clubs: unknown[]; bags: unknown[] };
  expect(data.clubs).toHaveLength(12);
  expect(data.bags).toHaveLength(1);
  await expect(page.getByText('Never', { exact: true })).toHaveCount(0);
});

test('after losing everything, the backup can be loaded from the first screen and it is all back', async ({ page }) => {
  await editClub(page, '9-iron');
  await editorCarry(page).fill('112');
  await save(page);
  await openSettings(page);
  await choose(page, 'Distances in', 'Yards');
  await openTab(page, 'My bag');
  const before = await readBag(page);
  const { path } = await saveBackup(page);

  await wipePhone(page);
  await expect(button(page, 'Load a backup')).toBeVisible();
  await loadBackup(page, path);
  await openTab(page, 'My bag');
  await expect(clubRow(page, '9-iron')).toBeVisible();
  expect(await readBag(page)).toEqual(before);
  await openSettings(page);
  await expect(page.getByRole('radio', { name: 'Yards' })).toBeChecked();
});

test('after losing everything and setting up again, loading the backup brings the old bag back', async ({ page }) => {
  await editClub(page, '9-iron');
  await editorCarry(page).fill('112');
  await save(page);
  const before = await readBag(page);
  const { path } = await saveBackup(page);

  await wipePhone(page);
  await fillSetup(page, { Driver: 180, '7-iron': 115 });
  await openSettings(page, 'Backup');
  await loadBackup(page, path);
  await expect(page.getByText('Backup loaded.')).toBeVisible();
  await openTab(page, 'My bag');
  const bags = page.getByRole('combobox', { name: 'Bag in use' });
  await expect(bags.getByRole('option')).toHaveCount(2);
  // The old bag is the one that is not in use.
  const old = await bags.evaluate((el: HTMLSelectElement) => [...el.options].find((o) => !o.selected)!.value);
  await bags.selectOption(old);
  await expect(clubRow(page, '9-iron')).toContainText('112');
  expect(await readBag(page)).toEqual(before);
});

test('an old backup does not undo newer changes', async ({ page }) => {
  const { path } = await saveBackup(page);
  await openTab(page, 'My bag');
  await editClub(page, '7-iron');
  await editorCarry(page).fill('136');
  await save(page);
  const newer = await readBag(page);
  await openSettings(page, 'Backup');
  await loadBackup(page, path);
  await expect(page.getByText('You already have everything in that backup.')).toBeVisible();
  await openTab(page, 'My bag');
  expect(await readBag(page)).toEqual(newer);
});

test('a file that is not a good backup is refused with a message, and changes nothing', async ({ page }) => {
  const before = await readBag(page);
  const { path } = await saveBackup(page);
  const good = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown> & { clubs: Record<string, unknown>[] };
  const damaged = good.clubs.map((c, i) => (i === 3 ? { ...c, carry: 'far' } : { ...c, name: 'Wrong', updatedAt: Date.now() + 1e9 }));
  for (const [text, message] of [
    ['this is a photo of my dog', 'isn’t a backup from this app'],
    ['{"app":"something-else"}', 'isn’t a backup from this app'],
    ['', 'isn’t a backup from this app'],
    [JSON.stringify({ ...good, version: 99 }), 'newer version of the app'],
    [JSON.stringify({ ...good, clubs: damaged }), 'damaged'],
  ] as const) {
    await loadBackup(page, file(text));
    await expect(page.getByRole('alert')).toContainText(message);
  }
  await openTab(page, 'My bag');
  expect(await readBag(page)).toEqual(before);
  await openTab(page, 'Shot');
  await typeDistance(page, 134);
  await expect(bestClub(page)).toHaveText('7-iron');
  // A good file still loads after a bad one, and the message goes.
  await openSettings(page, 'Backup');
  await loadBackup(page, path);
  await expect(page.getByText('You already have everything in that backup.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a backup with settings this app does not know cannot break it', async ({ page }) => {
  const { path } = await saveBackup(page);
  const good = JSON.parse(await readFile(path, 'utf8')) as { settings: object };
  await wipePhone(page);
  await expect(button(page, 'Load a backup')).toBeVisible();
  await loadBackup(page, file(JSON.stringify({ ...good, settings: { ...good.settings, units: 'furlongs', theme: 7 } })));
  // Refused, or loaded with the usual settings: either way the app still opens.
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('That screen stopped working')).toHaveCount(0);
});

test('an iPhone is offered its share sheet, because installed iPhone apps cannot download', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('iphone'), 'iPhone wording and share sheet only');
  await page.evaluate(() => {
    const shared: string[] = [];
    Object.assign(window, { shared });
    navigator.canShare = () => true;
    navigator.share = async (d) => void shared.push(`${d!.files![0]!.name} ${await d!.files![0]!.text()}`);
  });
  await openSettings(page, 'Backup');
  await button(page, 'Save a backup').tap();
  await expect(page.getByText('Never', { exact: true })).toHaveCount(0);
  const [shared] = await page.evaluate(() => (window as unknown as { shared: string[] }).shared);
  expect(shared).toMatch(/^golf-caddie-backup-\S+\.json \{/);
  expect(shared).toContain('7-iron');
  expect(Object.keys(KNOWN).every((club) => shared!.includes(club))).toBe(true);
});
