import type { Locator, Page } from '@playwright/test';
import {
  bestClub, button, cancelEdit, clubRow, distanceBox, editClub, editorCarry, expect, fact, half, heading, notSaved, openSettings, openTab, playsLine,
  readBag, setUp, showView, test, typeDistance, windRing,
} from './golfer.ts';

/** An iPhone Duo open and turned sideways: two halves, with the fold down the middle. */
const OPEN = { width: 951, height: 620 };
const CLOSED = { width: 382, height: 600 };
const FOLD = OPEN.width / 2;

const sides = async (target: Locator) => {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  return { left: box.x, right: box.x + box.width };
};
const onLeft = async (target: Locator) => expect((await sides(target)).right).toBeLessThanOrEqual(FOLD);
const onRight = async (target: Locator) => expect((await sides(target)).left).toBeGreaterThanOrEqual(FOLD);
const h1 = (page: Page, side: 'left' | 'right') => half(page, side).getByRole('heading', { level: 1 });

test.describe('open', () => {
  test.use({ viewport: OPEN });
  test.beforeEach(async ({ page }) => setUp(page));

  test('Shot has the answer on the left and the controls on the right', async ({ page }) => {
    await openTab(page, 'Shot');
    await typeDistance(page, 134);
    await expect(bestClub(page)).toHaveText('7-iron');
    for (const part of [bestClub(page), playsLine(page), page.getByRole('img', { name: /^Side view of a/ })]) await onLeft(part);
    for (const part of [distanceBox(page), button(page, 'More distance'), button(page, 'More wind'), windRing(page), button(page, 'Clear wind and height')])
      await onRight(part);
    // Both at once, without scrolling.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(bestClub(page)).toBeInViewport({ ratio: 1 });
    await expect(windRing(page)).toBeInViewport({ ratio: 1 });
  });

  test('My bag has the clubs on the left, with the distances and then the editor on the right', async ({ page }) => {
    await expect(h1(page, 'left')).toHaveText('My bag');
    await expect(h1(page, 'right')).toHaveText('Distances');
    await onLeft(clubRow(page, 'Driver'));
    await onRight(fact(page, 'Carry'));
    await showView(page, 'Flights');
    await onRight(page.getByRole('img', { name: 'Side view of every full swing' }));

    await editClub(page, '7-iron');
    await expect(h1(page, 'right')).toHaveText('7-iron');
    await expect(h1(page, 'left')).toHaveText('My bag');
    await onRight(editorCarry(page));
    await onLeft(clubRow(page, 'Driver'));
    await editorCarry(page).fill('136');
    await button(page, 'Save').tap();
    // The list beside it is up to date, and the editor has closed.
    await expect(clubRow(page, '7-iron')).toContainText('136');
    await expect(h1(page, 'right')).toHaveText('Distances');

    await editClub(page, 'Driver');
    await cancelEdit(page);
    await expect(h1(page, 'right')).toHaveText('Distances');
  });

  test('going to another club offers back the one that was not saved', async ({ page }) => {
    await editClub(page, '7-iron');
    await editorCarry(page).fill('137');
    await editClub(page, '8-iron');
    await expect(notSaved(page, '7-iron')).toBeVisible();
    await expect(clubRow(page, '7-iron')).toContainText('130');
    await button(page, 'Save it').tap();
    await expect(clubRow(page, '7-iron')).toContainText('137');
    await expect(clubRow(page, '7-iron')).not.toContainText('Estimate');
    // The club that is open is left as it was.
    await expect(heading(page, '8-iron')).toBeVisible();
    // Cancel means cancel.
    await editorCarry(page).fill('127');
    await cancelEdit(page);
    await expect(page.getByText('wasn’t saved.')).toHaveCount(0);
  });

  test('Settings keeps its list beside the open page, with no back buttons', async ({ page }) => {
    await openTab(page, 'Settings');
    await expect(h1(page, 'left')).toHaveText('Settings');
    await expect(h1(page, 'right')).toHaveText('Player and bag');
    for (const part of ['Wind', 'Backup', 'Phone check', 'About the numbers', 'Player and bag'] as const) {
      await openSettings(page, part);
      await expect(h1(page, 'right')).toHaveText(part);
      await expect(h1(page, 'left')).toHaveText('Settings');
      await expect(button(page, 'Settings')).toBeHidden();
      await onRight(h1(page, 'right'));
    }
  });
});

test('opening and closing the phone keeps a carry that is typed but not saved', async ({ page }) => {
  await page.setViewportSize(CLOSED);
  await setUp(page);
  const before = await readBag(page);
  await editClub(page, '7-iron');
  await editorCarry(page).fill('137');
  await page.setViewportSize(OPEN);
  await expect(h1(page, 'left')).toHaveText('My bag');
  await expect(editorCarry(page)).toHaveValue('137');
  await expect(clubRow(page, '7-iron')).toContainText('130');
  await page.setViewportSize(CLOSED);
  await expect(clubRow(page, '7-iron')).toHaveCount(0);
  await expect(editorCarry(page)).toHaveValue('137');
  await expect(button(page, 'Save')).toBeEnabled();
  await expect(notSaved(page, '7-iron')).toHaveCount(0);
  await cancelEdit(page);
  expect(await readBag(page)).toEqual(before);
});

test('opening the phone keeps the shot', async ({ page }) => {
  await page.setViewportSize(CLOSED);
  await setUp(page);
  await openTab(page, 'Shot');
  await typeDistance(page, 134);
  await expect(bestClub(page)).toHaveText('7-iron');
  await page.setViewportSize(OPEN);
  await expect(distanceBox(page)).toHaveValue('134');
  await expect(bestClub(page)).toHaveText('7-iron');
  await page.setViewportSize(CLOSED);
  await expect(distanceBox(page)).toHaveValue('134');
});

test('after folding, the phone’s own Back and then Cancel ends at the list, not at a club opened before', async ({ page }) => {
  await page.setViewportSize(OPEN);
  await setUp(page);
  for (const club of ['7-iron', '8-iron', '9-iron'] as const) {
    await clubRow(page, club).click();
    await expect(h1(page, 'right')).toHaveText(club);
  }
  await page.setViewportSize(CLOSED);
  await expect(heading(page, '9-iron')).toBeVisible();
  await page.goBack();
  await expect(heading(page, '8-iron')).toBeVisible();
  await button(page, 'Cancel').tap();
  await expect(heading(page, 'My bag')).toBeVisible();
});

test('“Save it” keeps a club’s new place in the list', async ({ page }) => {
  await page.setViewportSize(OPEN);
  await setUp(page);
  await clubRow(page, '7-iron').click();
  await editorCarry(page).fill('137');
  await clubRow(page, '9-iron').click();
  await expect(page.getByText('7-iron wasn’t saved.')).toBeVisible();
  await button(page, 'Edit').click();
  await button(page, 'Move 7-iron up').click();
  await button(page, 'Move 7-iron up').click();
  const order = () => page.getByRole('button', { name: / up$/ }).evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')));
  await expect.poll(async () => (await order()).indexOf('Move 7-iron up') < (await order()).indexOf('Move 5-iron up')).toBe(true);
  const moved = await order();
  await button(page, 'Save it').click();
  await button(page, 'Done').click();
  await expect(clubRow(page, '7-iron')).toContainText('137');
  await page.reload();
  await expect(clubRow(page, '7-iron')).toContainText('137');
  await button(page, 'Edit').click();
  expect(await order()).toEqual(moved);
});
