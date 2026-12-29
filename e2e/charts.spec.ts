import type { Page } from '@playwright/test';
import {
  button, choose, clubRow, editClub, expect, fact, HITTERS, openSettings, openTable, openTab, openWorking, readBag, setUp, showView, tapRing, test,
  turn, workingFigure, yards,
} from './golfer.ts';

test.beforeEach(async ({ page }) => setUp(page));

const SHORT = ['D', '3w', '4h', '5i', '6i', '7i', '8i', '9i', 'PW', 'GW', 'SW'];
/** One row of the gaps chart, read out as "7i 130". */
const gapRow = (page: Page, short: string) => page.getByRole('button', { name: new RegExp(`^${short}\\s*\\d+$`) });
const pickedName = (page: Page) => page.getByRole('link', { name: /^Edit / });

test('Gaps shows every club at its own carry, and picking one updates the figures', async ({ page }) => {
  const bag = (await readBag(page)).filter((c) => c.carry);
  await showView(page, 'Gaps');
  for (const [i, short] of SHORT.entries()) await expect(gapRow(page, short)).toHaveAccessibleName(new RegExp(`${bag[i]!.carry}$`));
  await expect(gapRow(page, '7i')).toHaveAttribute('aria-pressed', 'true');
  await expect(fact(page, 'Carry')).toHaveText('130 m');
  await gapRow(page, 'D').tap();
  await expect(gapRow(page, 'D')).toHaveAttribute('aria-pressed', 'true');
  await expect(gapRow(page, '7i')).toHaveAttribute('aria-pressed', 'false');
  await expect(fact(page, 'Carry')).toHaveText('200 m');
  await expect(fact(page, 'Total')).toHaveText(/^2[01]\d\sm$/);
  await expect(fact(page, 'High point')).toHaveText(/^\d+\sm$/);
  await expect(fact(page, 'Comes down at')).toHaveText(/^\d+°$/);
  await expect(pickedName(page)).toHaveText('Edit Driver');
});

test('Flights draws every full swing, and picks by name or by touching a flight', async ({ page }) => {
  await showView(page, 'Flights');
  const chart = page.getByRole('img', { name: 'Side view of every full swing' });
  await expect(chart).toBeVisible();
  const box = (await chart.boundingBox())!;
  expect(box.width).toBeGreaterThan(250);
  expect(box.height).toBeGreaterThan(80);
  for (const [club, carry] of [['Driver', '200 m'], ['Pitching wedge', '95 m'], ['7-iron', '130 m']] as const) {
    await page.getByRole('group', { name: 'Pick a club' }).getByRole('button', { name: club }).tap();
    await expect(fact(page, 'Carry')).toHaveText(carry);
    await expect(pickedName(page)).toHaveText(`Edit ${club}`);
    await expect(chart).toContainText(club);
  }
  // The far right of the ground is where the driver lands.
  await chart.scrollIntoViewIfNeeded();
  await chart.tap({ position: { x: box.width - 20, y: box.height - 28 } });
  await expect(pickedName(page)).toHaveText('Edit Driver');
});

test('the table matches the clubs', async ({ page }) => {
  const bag = (await readBag(page)).filter((c) => c.carry);
  await showView(page, 'Gaps');
  const rows = (await openTable(page)).getByRole('row');
  await expect(rows).toHaveCount(HITTERS.length + 1);
  for (const [i, club] of bag.entries()) {
    const row = rows.nth(i + 1);
    await expect(row.getByRole('rowheader')).toHaveText(`${club.name}${club.estimate ? ' (est.)' : ''}`);
    await expect(row.getByRole('cell').first()).toHaveText(String(club.carry));
    const next = bag[i + 1];
    await expect(row.getByRole('cell').nth(2)).toHaveText(next ? String(club.carry! - next.carry!) : '');
  }
});

for (const unit of ['metres', 'yards'] as const) {
  test(`a gap that is pointed out is the difference between the two numbers beside it, in ${unit}`, async ({ page }) => {
    // Two clubs nearly the same, and one far from its neighbours.
    for (const [club, carry] of [['8-iron', '127'], ['4-hybrid', '165']] as const) {
      await editClub(page, club);
      await page.getByRole('textbox', { name: /^Carry/ }).fill(carry);
      await button(page, 'Save').tap();
      await expect(clubRow(page, club)).toContainText(carry);
    }
    if (unit === 'yards') {
      await openSettings(page);
      await choose(page, 'Distances in', 'Yards');
      await openTab(page, 'My bag');
    }
    const bag = (await readBag(page)).filter((c) => c.carry);
    await showView(page, 'Gaps');
    await expect(gapRow(page, 'D')).toBeVisible();
    const shown = (await page.getByRole('main').innerText()).split('\n').map((l) => l.trim());
    let checked = 0;
    for (const [i, club] of bag.entries()) {
      const at = shown.indexOf(SHORT[i]!);
      const nextAt = i + 1 < bag.length ? shown.indexOf(SHORT[i + 1]!) : -1;
      const note = nextAt < 0 ? null : /(\d+)\s(?:m|yd)\s*(?:gap|apart)/.exec(shown.slice(at, nextAt).join(' '));
      if (!note) continue;
      checked++;
      expect(Number(note[1]), `${club.name} to ${bag[i + 1]!.name}`).toBe(club.carry! - bag[i + 1]!.carry!);
    }
    expect(checked).toBeGreaterThan(0);
  });
}

test('a club that is turned off leaves the charts', async ({ page }) => {
  await editClub(page, '4-hybrid');
  await turn(page, 'In the bag', false);
  await button(page, 'Save').tap();
  await showView(page, 'Gaps');
  await expect(gapRow(page, '5i')).toBeVisible();
  await expect(gapRow(page, '4h')).toHaveCount(0);
});

test('a better handicap means less scatter, here and in the working', async ({ page }) => {
  await showView(page, 'Gaps');
  const scatter = async () => Number(/±(\d+)/.exec(await fact(page, 'Usual scatter, sideways').innerText())![1]);
  const before = await scatter();
  await openSettings(page, 'Player and bag');
  const handicap = page.getByRole('textbox', { name: /^Handicap/ });
  await handicap.fill('4.5');
  // Once you leave the box it shows what is saved. A test can reload quicker than any thumb.
  await handicap.blur();
  await expect(handicap).toHaveValue('4.5');
  await page.reload();
  await expect(page.getByRole('textbox', { name: /^Handicap/ })).toHaveValue('4.5');
  await openTab(page, 'My bag');
  await showView(page, 'Gaps');
  await expect(fact(page, 'Carry')).toHaveText('130 m');
  await expect.poll(scatter).toBeLessThan(before);
  await openTab(page, 'Shot');
  await tapRing(page, 0);
  await openWorking(page);
  expect(await workingFigure(page, 'Scatter, sideways')).toBeLessThan(before);
  expect(yards(100)).toBe(109);
});
