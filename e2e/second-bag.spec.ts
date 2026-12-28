import type { Page } from '@playwright/test';
import {
  askThenKeepThisBag, bestClub, button, clubRow, deleteThisBag, expect, fillSetup, heading, openSettings, openTab, readBag, setUp, test, typeDistance,
  useBag,
} from './golfer.ts';

/** A mate who hits it shorter borrows the phone. */
async function addMate(page: Page): Promise<void> {
  await openSettings(page, 'Player and bag');
  await button(page, 'Add another bag').tap();
  await expect(heading(page, 'Quick setup')).toBeVisible();
  await fillSetup(page, { Driver: 160, '7-iron': 100 });
}

test('a second bag can be added, switched to and deleted without touching the first', async ({ page }) => {
  await setUp(page);
  const mine = await readBag(page);
  await addMate(page);
  await expect(clubRow(page, '7-iron')).toContainText('100');
  const theirs = await readBag(page);
  expect(theirs).not.toEqual(mine);
  expect((await page.getByRole('combobox', { name: 'Bag in use' }).getByRole('option').allTextContents()).sort()).toEqual(['Bag 2', 'My bag']);

  // Same shot, different player, different club.
  await openTab(page, 'Shot');
  await typeDistance(page, 134);
  await expect(bestClub(page)).not.toHaveText('7-iron');
  await openTab(page, 'My bag');
  await useBag(page, 'My bag');
  await expect(clubRow(page, '7-iron')).toContainText('130');
  expect(await readBag(page)).toEqual(mine);
  await openTab(page, 'Shot');
  await expect(bestClub(page)).toHaveText('7-iron');

  // Deleting asks first.
  await openTab(page, 'My bag');
  await useBag(page, 'Bag 2');
  await expect(clubRow(page, '7-iron')).toContainText('100');
  await openSettings(page, 'Player and bag');
  await askThenKeepThisBag(page, 'Bag 2');
  await expect(button(page, 'Delete Bag 2')).toBeVisible();
  await deleteThisBag(page, 'Bag 2');
  await expect(button(page, 'Delete Bag 2')).toHaveCount(0);
  // The last bag cannot be deleted.
  await expect(page.getByRole('button', { name: /^Delete / })).toHaveCount(0);
  await openTab(page, 'My bag');
  await expect(page.getByRole('combobox', { name: 'Bag in use' })).toHaveCount(0);
  expect(await readBag(page)).toEqual(mine);
  await page.reload();
  await expect(clubRow(page, '7-iron')).toBeVisible();
  expect(await readBag(page)).toEqual(mine);
});

test('deleting my own bag leaves my mate’s alone', async ({ page }) => {
  await setUp(page);
  await addMate(page);
  const theirs = await readBag(page);
  await useBag(page, 'My bag');
  await openSettings(page, 'Player and bag');
  await deleteThisBag(page, 'My bag');
  await openTab(page, 'My bag');
  await expect(clubRow(page, '7-iron')).toContainText('100');
  expect(await readBag(page)).toEqual(theirs);
});

test('a new bag left empty can be set up later', async ({ page }) => {
  await setUp(page);
  await openSettings(page, 'Player and bag');
  await button(page, 'Add another bag').tap();
  await expect(heading(page, 'Quick setup')).toBeVisible();
  await button(page, 'My bag').tap();
  await openTab(page, 'Shot');
  await expect(page.getByText('No clubs to pick from')).toBeVisible();
  await page.getByRole('link', { name: 'Open My bag' }).tap();
  await page.getByRole('link', { name: 'Quick setup' }).tap();
  await fillSetup(page, { Driver: 160, '7-iron': 100 });
  await expect(clubRow(page, '7-iron')).toContainText('100');
});

test('a bag can be renamed, and a change made straight after is kept too', async ({ page }) => {
  await setUp(page);
  await openSettings(page, 'Player and bag');
  await page.getByRole('textbox', { name: 'Name' }).fill('Sunday bag');
  // No Enter: a thumb goes straight to the next button.
  await button(page, 'More temperature').tap();
  await expect(page.getByRole('group', { name: 'Temperature' }).getByRole('status')).toHaveText(/^16\s*°C$/);
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Sunday bag');
  await expect(page.getByRole('group', { name: 'Temperature' }).getByRole('status')).toHaveText(/^16\s*°C$/);
});

test('a bag name deleted letter by letter goes back to what it was', async ({ page }) => {
  await setUp(page);
  await openSettings(page, 'Player and bag');
  const name = page.getByRole('textbox', { name: 'Name' });
  const empty = async () => {
    await name.press('End');
    for (const _ of 'My bag') await name.press('Backspace');
    await expect(name).toHaveValue('');
  };
  await empty();
  await name.blur();
  await expect(name).toHaveValue('My bag');
  // The same when the phone's own Back leaves the screen with the box still empty.
  await empty();
  await page.goBack();
  await openSettings(page, 'Player and bag');
  await expect(name).toHaveValue('My bag');
});

test('a bag name typed just before leaving the screen is kept', async ({ page }) => {
  await setUp(page);
  await openSettings(page, 'Player and bag');
  const name = page.getByRole('textbox', { name: 'Name' });
  await name.fill('');
  await name.pressSequentially('Wet days ');
  await page.goBack();
  await openSettings(page, 'Player and bag');
  await expect(name).toHaveValue('Wet days');
});
