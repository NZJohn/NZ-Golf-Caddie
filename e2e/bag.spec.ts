import {
  addClubLink, bestClub, button, cancelEdit, carryBox, choose, clubRow, editClub, editorCarry, expect, heading, HITTERS, KNOWN, notSaved, openTab,
  optionRow, playsLine, readBag, removeClub, save, setUp, startMoving, stopMoving, tab, test, turn, typeDistance, USUAL,
} from './golfer.ts';

test.beforeEach(async ({ page }) => setUp(page));

const names = (bag: { name: string }[]) => bag.map((c) => c.name);

test('a new carry is saved, survives a reload and reaches the calculator', async ({ page }) => {
  await editClub(page, '7-iron');
  await expect(button(page, 'Save')).toBeDisabled();
  await editorCarry(page).fill('138');
  await save(page);
  await expect(clubRow(page, '7-iron')).toContainText('138');
  await page.reload();
  await expect(clubRow(page, '7-iron')).toContainText('138');
  await expect(clubRow(page, '7-iron')).not.toContainText('Estimate');
  await openTab(page, 'Shot');
  await typeDistance(page, 142);
  await expect(bestClub(page)).toHaveText('7-iron');
});

test('confirming an estimate drops the mark and keeps the number', async ({ page }) => {
  const before = (await readBag(page)).find((c) => c.name === '8-iron')!;
  await editClub(page, '8-iron');
  await button(page, 'That’s right').tap();
  await expect(button(page, 'That’s right')).toHaveCount(0);
  await save(page);
  await expect(clubRow(page, '8-iron')).not.toContainText('Estimate');
  expect((await readBag(page)).find((c) => c.name === '8-iron')).toEqual({ ...before, estimate: false });
  await expect(page.getByText(`${HITTERS.length - 4} distances are estimates`)).toBeVisible();
});

test('a new confirmed distance moves the other estimates but never a confirmed one', async ({ page }) => {
  const before = await readBag(page);
  await editClub(page, '9-iron');
  await editorCarry(page).fill('118');
  await save(page);
  await expect(clubRow(page, '9-iron')).toContainText('118');
  const after = await readBag(page);
  for (const [i, c] of after.entries()) {
    if (c.name in KNOWN || c.name === 'Putter') expect(c).toEqual(before[i]);
  }
  expect(after.find((c) => c.name === '9-iron')).toMatchObject({ carry: 118, estimate: false });
  const eight = (bag: typeof after) => bag.find((c) => c.name === '8-iron')!;
  expect(eight(after).estimate).toBe(true);
  expect(eight(after).carry).toBeGreaterThan(eight(before).carry!);
});

test('clearing a carry turns it back into an estimate', async ({ page }) => {
  await editClub(page, '7-iron');
  await editorCarry(page).fill('');
  await save(page);
  await expect(clubRow(page, '7-iron')).toContainText('Estimate');
  await expect(clubRow(page, '7-iron')).toContainText(/1[23]\d\s*m/);
});

test('clubs can be put in another order', async ({ page }) => {
  await startMoving(page);
  await expect(button(page, 'Move Driver up')).toBeDisabled();
  await expect(button(page, 'Move Putter down')).toBeDisabled();
  await button(page, 'Move Putter up').tap();
  await button(page, 'Move Putter up').tap();
  await button(page, 'Move Driver down').tap();
  await stopMoving(page);
  const order = ['3-wood', 'Driver', ...USUAL.slice(2, 9), 'Putter', 'Gap wedge', 'Sand wedge'];
  await expect.poll(async () => names(await readBag(page))).toEqual(order);
  await page.reload();
  await expect.poll(async () => names(await readBag(page))).toEqual(order);
});

test('a club that is turned off is not recommended, and comes back when turned on', async ({ page }) => {
  await openTab(page, 'Shot');
  await typeDistance(page, 134);
  await expect(bestClub(page)).toHaveText('7-iron');
  await openTab(page, 'My bag');
  await editClub(page, '7-iron');
  await turn(page, 'In the bag', false);
  await save(page);
  await expect(clubRow(page, '7-iron')).toContainText('Not in the bag');
  await expect(page.getByText('11 of 14 clubs')).toBeVisible();
  await openTab(page, 'Shot');
  await typeDistance(page, 134);
  await expect(bestClub(page)).toHaveText(/^[68]-iron$/);
  await expect(optionRow(page, '7-iron')).toHaveCount(0);
  await openTab(page, 'My bag');
  await editClub(page, '7-iron');
  await turn(page, 'In the bag', true);
  await save(page);
  await openTab(page, 'Shot');
  await expect(bestClub(page)).toHaveText('7-iron');
});

test('a removed club can be brought back with Undo, exactly as it was', async ({ page }) => {
  const before = await readBag(page);
  await removeClub(page, '7-iron');
  await expect(page.getByText('7-iron removed.')).toBeVisible();
  expect(names(await readBag(page))).toEqual(USUAL.filter((c) => c !== '7-iron'));
  await button(page, 'Undo').tap();
  await expect(clubRow(page, '7-iron')).toBeVisible();
  expect(await readBag(page)).toEqual(before);
});

test('a removed club stays removed after a reload', async ({ page }) => {
  await removeClub(page, 'Gap wedge');
  await page.reload();
  await expect(clubRow(page, 'Sand wedge')).toBeVisible();
  expect(names(await readBag(page))).toEqual(USUAL.filter((c) => c !== 'Gap wedge'));
});

test('Back after removing a club still shows the tabs', async ({ page }) => {
  await removeClub(page, 'Gap wedge');
  await page.goBack();
  await expect(tab(page, 'Shot')).toBeVisible();
});

test('an added club goes in by loft, with an estimate to confirm', async ({ page }) => {
  await addClubLink(page).tap();
  await expect(heading(page, 'Add a club')).toBeVisible();
  await page.getByRole('button', { name: /^5-wood/ }).tap();
  await expect(heading(page, '5-wood')).toBeVisible();
  await expect(button(page, 'That’s right')).toBeVisible();
  await editorCarry(page).fill('172');
  await save(page);
  await expect(clubRow(page, '5-wood')).toContainText('172');
  const bag = await readBag(page);
  expect(names(bag)).toEqual(['Driver', '3-wood', '5-wood', ...USUAL.slice(2)]);
  expect(bag[2]).toMatchObject({ carry: 172, estimate: false });
});

test('leaving the editor changes nothing, and offers back what was typed', async ({ page }) => {
  const before = await readBag(page);
  await editClub(page, '7-iron');
  await page.goBack();
  await expect(heading(page, 'My bag')).toBeVisible();
  await expect(notSaved(page, '7-iron')).toHaveCount(0);

  await editClub(page, '7-iron');
  await editorCarry(page).fill('150');
  await page.goBack();
  await expect(heading(page, 'My bag')).toBeVisible();
  await expect(notSaved(page, '7-iron')).toBeVisible();
  expect(await readBag(page)).toEqual(before);
  await button(page, 'Save it').tap();
  await expect(clubRow(page, '7-iron')).toContainText('150');

  await editClub(page, '7-iron');
  await expect(editorCarry(page)).toHaveValue('150');
  await editorCarry(page).fill('160');
  await cancelEdit(page);
  await expect(notSaved(page, '7-iron')).toHaveCount(0);
  await expect(clubRow(page, '7-iron')).toContainText('150');
});

test('a carry that does not fit the other clubs is questioned', async ({ page }) => {
  await editClub(page, '7-iron');
  await editorCarry(page).fill('190');
  await expect(page.getByText(/Your other clubs suggest about 1[23]\d\sm/)).toBeVisible();
  await editorCarry(page).fill('134');
  await expect(page.getByText('Your other clubs suggest')).toHaveCount(0);
});

test('a carry no club could reach is questioned and cannot be saved', async ({ page }) => {
  await editClub(page, 'Driver');
  // 410 used to be taken as 41, the digits typed before it went over the limit.
  for (const typed of ['410', '390']) {
    await editorCarry(page).tap();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(typed);
    await page.keyboard.press('Enter');
    await expect(page.getByText(/further than/)).toBeVisible();
    await expect(button(page, 'Save')).toBeDisabled();
  }
  await expect(editorCarry(page)).toHaveValue('390');
  await editorCarry(page).fill('210');
  await expect(page.getByText(/further than/)).toHaveCount(0);
  await save(page);
  await expect(clubRow(page, 'Driver')).toContainText('210');
});

test('part swings follow the full swing until they are typed in', async ({ page }) => {
  const threeQuarter = carryBox(page, '¾ swing');
  await editClub(page, 'Pitching wedge');
  await expect(threeQuarter).toHaveValue('82');
  await editorCarry(page).fill('110');
  await save(page);
  await editClub(page, 'Pitching wedge');
  await expect(threeQuarter).toHaveValue('95');
  await threeQuarter.fill('88');
  await save(page);
  await editClub(page, 'Pitching wedge');
  await editorCarry(page).fill('100');
  await save(page);
  await editClub(page, 'Pitching wedge');
  await expect(threeQuarter).toHaveValue('88');
});

test('every other setting on a club is kept', async ({ page }) => {
  await editClub(page, 'Driver');
  await choose(page, 'Height', 'High');
  await choose(page, 'Usual shape', 'Fade');
  await choose(page, 'Usual miss', 'Right');
  await turn(page, 'Off the ground', true);
  await page.getByRole('textbox', { name: 'Name' }).fill('Big Bertha');
  await save(page);
  await editClub(page, 'Big Bertha');
  for (const [group, option] of [['Height', 'High'], ['Usual shape', 'Fade'], ['Usual miss', 'Right']] as const)
    await expect(page.getByRole('group', { name: group }).getByRole('radio', { name: option, exact: true })).toBeChecked();
  await expect(page.getByRole('switch', { name: 'Off the ground' })).toBeChecked();
  await cancelEdit(page);
  // Willing to hit it off the ground, so now it is offered there.
  await openTab(page, 'Shot');
  await typeDistance(page, 215);
  await expect(playsLine(page)).toContainText('215 m');
  await expect(optionRow(page, 'Big Bertha')).toBeVisible();
});
