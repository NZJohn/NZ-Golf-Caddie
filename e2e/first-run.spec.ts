import type { Page } from '@playwright/test';
import { button, carryBox, clubRow, expect, firstScreen, HITTERS, KNOWN, pastFirst, pastRest, readBag, save, setUp, test, turn, USUAL } from './golfer.ts';

/** The app on an empty phone, as far as the clubs. */
async function open(page: Page): Promise<void> {
  await page.goto('./');
  await pastFirst(page);
}

test('three known distances are kept and every other club is an estimate', async ({ page }) => {
  await setUp(page);
  const bag = await readBag(page);
  expect(bag.map((c) => c.name)).toEqual(USUAL);
  for (const [club, metres] of Object.entries(KNOWN)) expect(bag.find((c) => c.name === club)).toMatchObject({ carry: metres, estimate: false });
  for (const c of bag.filter((c) => !(c.name in KNOWN) && c.name !== 'Putter')) expect(c, c.name).toMatchObject({ estimate: true, carry: expect.any(Number) });
  expect(bag.find((c) => c.name === 'Putter')).toMatchObject({ carry: null, estimate: false });
  // Longest first, with no two clubs the same.
  const carries = bag.flatMap((c) => c.carry ?? []);
  expect(carries).toEqual([...new Set(carries)].sort((a, b) => b - a));
  await expect(page.getByText(`${HITTERS.length - 3} distances are estimates`)).toBeVisible();
  // And it is still so after closing and opening the app.
  await page.reload();
  expect(await readBag(page)).toEqual(bag);
});

test('it guesses the others while you type, and waits for two distances', async ({ page }) => {
  await open(page);
  await button(page, 'Next').tap();
  await expect(button(page, 'Done')).toBeDisabled();
  await carryBox(page, 'Driver').fill('200');
  await expect(button(page, 'Done')).toBeDisabled();
  await expect(carryBox(page, '9-iron')).toHaveAttribute('placeholder', '');
  await carryBox(page, '7-iron').fill('130');
  await expect(button(page, 'Done')).toBeEnabled();
  await expect(carryBox(page, '9-iron')).toHaveAttribute('placeholder', /^~1[01]\d$/);
});

test('going back to change clubs keeps the distances typed so far', async ({ page }) => {
  await open(page);
  await button(page, 'Next').tap();
  await carryBox(page, 'Driver').fill('200');
  await button(page, 'Back').tap();
  await button(page, '5-wood').tap();
  await button(page, 'Next').tap();
  await expect(carryBox(page, 'Driver')).toHaveValue('200');
  await expect(carryBox(page, '5-wood')).toBeVisible();
});

test('more than 14 clubs warns, but does not stop you', async ({ page }) => {
  await open(page);
  const count = page.getByRole('status').filter({ hasText: /clubs\./ });
  await expect(count).toHaveText('12 clubs.');
  await button(page, '5-wood').tap();
  await button(page, '4-iron').tap();
  await expect(count).toHaveText('14 clubs.');
  await button(page, 'Lob wedge').tap();
  await expect(count).toContainText('15 clubs. The rules allow 14');
  await button(page, 'Next').tap();
  await carryBox(page, 'Driver').fill('200');
  await carryBox(page, '7-iron').fill('130');
  await button(page, 'Done').tap();
  await pastRest(page);
  await expect(page.getByRole('alert')).toContainText('15 clubs in the bag');
  await expect(page.getByRole('alert')).toContainText('Turn off 1');
  // Turning one off clears the warning.
  await clubRow(page, 'Lob wedge').tap();
  await turn(page, 'In the bag', false);
  await save(page);
  await expect(page.getByText('14 of 14 clubs')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('one club is not enough to go on', async ({ page }) => {
  await open(page);
  for (const club of HITTERS.slice(1)) await page.getByRole('button', { name: club }).tap();
  await expect(button(page, 'Next')).toBeDisabled();
});

test('only an iPhone is told to add the app to the Home Screen first', async ({ page }, info) => {
  await page.goto('./');
  await expect(firstScreen(page)).toBeVisible();
  await expect(page.getByText('Add this to your Home Screen first')).toHaveCount(info.project.name.startsWith('iphone') ? 1 : 0);
});

test('a distance no club could reach is questioned before you can go on', async ({ page }) => {
  await open(page);
  await button(page, 'Next').tap();
  await carryBox(page, 'Driver').fill('200');
  await carryBox(page, 'Sand wedge').fill('300');
  await expect(page.getByRole('alert')).toContainText('Sand wedge');
  await expect(button(page, 'Done')).toBeDisabled();
  await carryBox(page, 'Sand wedge').fill('75');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(button(page, 'Done')).toBeEnabled();
});
