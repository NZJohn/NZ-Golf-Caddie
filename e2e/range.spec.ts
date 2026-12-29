/** Range mode: hitting balls, what they say about each club, and putting that in the bag. */
import type { Page } from '@playwright/test';
import { button, choose, clubRow, expect, heading, loadBackup, openTab, saveBackup, settled, setUp, test, wipePhone } from './golfer.ts';
import { rows } from './play-steps.ts';
import { hit, kept, key, pickClub, putRange, session, type, typed } from './range-steps.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

const far = async (page: Page) => (await kept(page))[0]!.shots.map((s) => s.carryM);
const on = () => test.info().project.name;

test('from My bag to a distance in the bag: pick a club, hit eight, finish, use it, undo it', async ({ page }) => {
  await setUp(page);
  await shot(page, `range-bag-${on()}`);
  await page.getByRole('link', { name: 'At the range' }).tap();
  await expect(heading(page, 'Range')).toBeVisible();
  await expect(page.getByText(/^Hit some balls and tap in how far/)).toBeVisible();
  await shot(page, `range-first-${on()}`);
  await button(page, 'Start a session').tap();
  await expect(page.locator('.range-club')).toContainText('7-iron');
  await expect(page.getByText('No balls yet with this one.')).toBeVisible();
  for (const side of ['Left', 'Straight', 'Right', 'Just save']) await expect(key(page, side)).toBeDisabled();
  // The keys stay where they are when there is more to say above them, or a thumb would hit the wrong one.
  const five = async () => (await key(page, '5').boundingBox())!.y;
  const at = await five();
  const eight = [110, 113, 115, 111, 112, 114, 109, 112];
  for (const [i, m] of eight.entries()) {
    if (i === 3) await hit(page, 0, 'Mishit');
    await hit(page, m, i % 3 === 0 ? 'Right' : i % 3 === 1 ? 'Straight' : 'Left');
    if (i === 2) await expect(page.getByText('3 good balls, 110 to 115 m. 2 more to show the middle one.').first()).toBeVisible();
  }
  await expect(page.locator('.range-story')).toHaveText(/^Middle 112\sm from 8 good balls\. Two in three within \d\sm\.$/);
  await expect(page.locator('.range-last')).toHaveText('Last ball 112 m, straight.');
  expect(Math.abs((await five()) - at), 'the keys moved').toBeLessThan(1);
  await pickClub(page, 'Sand wedge ¾');
  await hit(page, 48, 'Just save');
  expect(await page.evaluate(() => scrollY), 'ten balls without scrolling').toBe(0);
  await shot(page, `range-hitting-${on()}`);
  const [s] = await kept(page);
  expect(s!.shots.map((b) => [b.clubName, b.size, b.carryM, b.side, b.mishit])).toEqual([
    ...eight.slice(0, 3).map((m, i) => ['7-iron', 'full', m, ['right', 'straight', 'left'][i], false]),
    ['7-iron', 'full', 0, undefined, true],
    ...eight.slice(3).map((m, i) => ['7-iron', 'full', m, ['right', 'straight', 'left'][i % 3], false]),
    ['Sand wedge', 'threeQuarter', 48, undefined, false],
  ]);

  await page.evaluate(() => window.scrollTo(0, 400));
  await button(page, 'Finish').tap();
  await expect(heading(page, 'Today')).toBeVisible();
  expect(await page.evaluate(() => scrollY), 'it opens at the top').toBe(0);
  // 112 with a range ball that flies 5% short is 118 with a good one, and the bag says 130.
  await expect(page.getByRole('heading', { name: 'Your 7-iron carries 118, not 130' })).toBeVisible();
  await expect(page.getByText('7 more good balls to set a distance.')).toBeVisible();
  await settled(page);
  await shot(page, `range-results-${on()}`);
  const seven = async () => (await rows<{ name: string; carry: object }>(page, 'clubs')).find((c) => c.name === '7-iron')!.carry;
  await button(page, 'Use 118 m in My bag').tap();
  await expect(page.getByText('7-iron is now 118 m in your bag.')).toBeVisible();
  expect(await seven()).toEqual({ metres: 118, estimate: false });
  await expect(page.getByRole('heading', { name: 'Your bag is about right' })).toBeVisible();
  await button(page, 'Undo').tap();
  await expect(page.getByRole('heading', { name: 'Your 7-iron carries 118, not 130' })).toBeVisible();
  expect(await seven()).toEqual({ metres: 130, estimate: false });
  await button(page, 'Use 118 m for 7-iron').tap();
  await button(page, 'Range').tap();
  await expect(page.getByRole('link', { name: /^Today\s*7i, SW/ })).toContainText('10 balls');
  await button(page, 'My bag').tap();
  await expect(clubRow(page, '7-iron')).toContainText('118');
});

test('undo gives the number back, and any ball can be put right or taken out', async ({ page }) => {
  await putRange(page, [session('s', { finishedAt: null })]);
  await page.getByRole('link', { name: 'Carry on' }).tap();
  await expect(page.locator('.range-club')).toContainText('Driver');
  await hit(page, 201, 'Left');
  await expect(page.locator('.range-last')).toHaveText('Last ball 201 m, left.');
  await key(page, 'Undo').tap();
  await expect(typed(page)).toContainText('201');
  // The next digit starts a new number, and so it does after a round one.
  await key(page, '9').tap();
  await expect(typed(page)).toHaveText(/^9\sm$/);
  await key(page, 'Clear').tap();
  await page.locator('.near').first().tap();
  await type(page, 201);
  await expect(page.locator('.range-last')).toHaveText('Last ball 196 m, left.');
  await page.waitForTimeout(700);
  await key(page, 'Right').tap();
  await expect(page.locator('.range-last')).toHaveText('Last ball 201 m, right.');
  expect((await kept(page))[0]!.shots).toHaveLength(41);

  await page.getByRole('button', { name: /^Every ball/ }).tap();
  const sheet = page.getByRole('dialog');
  await page.waitForTimeout(600);
  await sheet.getByRole('button', { name: /^40\s*196\sm/ }).tap();
  await sheet.getByRole('textbox', { name: 'Landed at' }).fill('169');
  await choose(page, 'Which side', 'Right');
  await sheet.getByRole('textbox', { name: 'How far right' }).fill('12');
  await sheet.getByRole('button', { name: 'Save' }).tap();
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => far(page)).toEqual(expect.arrayContaining([169]));
  expect((await kept(page))[0]!.shots[39]).toMatchObject({ carryM: 169, rightM: 12, clubId: 'driver' });
  await button(page, 'Undo').last().tap();
  await expect.poll(async () => (await kept(page))[0]!.shots[39]).toMatchObject({ carryM: 196, rightM: null, side: 'left' });

  await page.waitForTimeout(700);
  await page.getByRole('button', { name: /^7-iron\. The middle one/ }).tap();
  await page.waitForTimeout(600);
  await shot(page, `range-club-${on()}`);
  await sheet.getByRole('button', { name: /Mishit, 60\sm/ }).tap();
  await sheet.getByRole('button', { name: 'Take this ball out' }).tap();
  await expect.poll(async () => (await kept(page))[0]!.shots.length).toBe(40);
  await button(page, 'Undo').last().tap();
  await expect.poll(async () => (await kept(page))[0]!.shots.length).toBe(41);
});

test('nothing is lost by a reload, by folding the phone, or by leaving and coming back', async ({ page }) => {
  await putRange(page, []);
  await button(page, 'Start a session').tap();
  await pickClub(page, 'Pitching wedge');
  await hit(page, 88, 'Straight');
  await pickClub(page, '8-iron');
  await type(page, 11);
  await page.reload();
  await expect(typed(page)).toContainText('11');
  await expect(page.locator('.range-club')).toContainText('8-iron');
  await page.setViewportSize({ width: 951, height: 620 });
  await expect(typed(page)).toContainText('11');
  await key(page, '4').tap();
  await page.setViewportSize({ width: 466, height: 678 });
  await expect(typed(page)).toContainText('114');
  await key(page, 'Left').tap();
  await expect.poll(() => far(page)).toEqual([88, 114]);
  await page.getByRole('textbox', { name: 'Note' }).fill('Into the breeze');
  await button(page, 'Back').tap();
  await expect(page.getByRole('heading', { name: '2 balls so far' })).toBeVisible();
  await page.getByRole('link', { name: 'Carry on' }).tap();
  await expect(page.getByRole('textbox', { name: 'Note' })).toHaveValue('Into the breeze');
  expect((await kept(page))[0]).toMatchObject({ note: 'Into the breeze', finishedAt: null });
});

test('the app killed the moment a ball is tapped still has it, once', async ({ page, context, watch }) => {
  watch.expected.push(/^request failed: /);
  await putRange(page, []);
  await button(page, 'Start a session').tap();
  await hit(page, 120, 'Straight');
  await type(page, 125);
  const cdp = await context.newCDPSession(page);
  let gone = false;
  page.on('crash', () => (gone = true));
  await key(page, 'Left').evaluate((el: HTMLElement) => el.click());
  for (let i = 0; i < 100 && !gone; i++) {
    if (i % 20 === 0) void cdp.send('Page.crash').catch(() => undefined);
    await new Promise((ok) => setTimeout(ok, 50));
  }
  expect(gone, 'the app was killed').toBe(true);
  await page.close();
  const again = await context.newPage();
  await again.goto('./#bag/range');
  await expect(again.getByRole('heading', { name: '2 balls so far' })).toBeVisible();
  expect(await far(again)).toEqual([120, 125]);
});

test('two tabs at once both count', async ({ page, context }) => {
  await putRange(page, []);
  await button(page, 'Start a session').tap();
  await hit(page, 120, 'Straight');
  const other = await context.newPage();
  await other.goto(page.url());
  await hit(other, 130, 'Left');
  await page.bringToFront();
  await expect(page.locator('.range-last')).toHaveText('Last ball 130 m, left.');
  await hit(page, 125, 'Right');
  expect(await far(page)).toEqual([120, 130, 125]);
});

test('the balls and the day are allowed for', async ({ page }) => {
  await putRange(page, [session('s')]);
  await page.getByRole('link', { name: /^Today/ }).tap();
  await expect(page.getByRole('heading', { name: 'Your 7-iron carries 118, not 130' })).toBeVisible();
  await page.getByRole('button', { name: /^Balls and weather/ }).tap();
  const sheet = page.getByRole('dialog', { name: 'Balls and weather' });
  await page.waitForTimeout(600);
  for (let i = 0; i < 5; i++) await sheet.getByRole('button', { name: 'Less range balls fly short by' }).tap();
  await sheet.getByRole('button', { name: 'More wind' }).tap();
  await sheet.getByRole('button', { name: 'More wind' }).tap();
  await expect(sheet.getByText('Into the wind', { exact: true })).toBeVisible();
  await button(page, 'Done').tap();
  expect((await kept(page))[0]).toMatchObject({ ballShare: 0, wind: { helpKmh: expect.closeTo(-10, 5), acrossKmh: 0 } });
  await expect(page.getByRole('button', { name: /^Balls and weather/ })).toContainText('Own balls, into the wind');
  // 112 into a 10 km/h wind is a little more on a still day, and less than what 5% was adding.
  await expect(page.getByRole('heading', { name: /^Your 7-iron carries 11[5-7], not 130$/ })).toBeVisible();
});

test('sessions are in a backup, and a lost phone gets them back', async ({ page }) => {
  const two = [session('s', { note: 'Old grips' }), session('t', { startedAt: Date.now() - 9 * 86_400_000 })];
  await putRange(page, two);
  await openTab(page, 'Settings');
  const { path } = await saveBackup(page);
  await wipePhone(page);
  await page.getByRole('button', { name: /Load a backup|I have a backup/ }).waitFor();
  await loadBackup(page, path);
  await openTab(page, 'My bag');
  await page.getByRole('link', { name: 'At the range' }).tap();
  await expect(page.getByRole('link', { name: /balls$/ })).toHaveCount(2);
  expect((await kept(page)).sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual(two);
});

test('a session deleted can be put back', async ({ page }) => {
  const s = session('s');
  await putRange(page, [s]);
  await page.getByRole('link', { name: /^Today/ }).tap();
  await button(page, 'Delete this session').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).tap();
  await expect(button(page, 'Start a session')).toBeVisible();
  expect(await kept(page)).toEqual([]);
  await button(page, 'Undo').tap();
  await expect(page.getByRole('link', { name: /^Today/ })).toBeVisible();
  expect(await kept(page)).toEqual([s]);
});

test('Finish with nothing hit leaves nothing behind', async ({ page }) => {
  await putRange(page, []);
  await button(page, 'Start a session').tap();
  await button(page, 'Finish').tap();
  await expect(heading(page, 'Range')).toBeVisible();
  expect(await kept(page)).toEqual([]);
});

test.describe('sizes', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test.beforeEach(() => void test.skip(on() !== 'pixel', 'it sets its own sizes'));
  for (const [width, height, what] of [...SIZES, [390, 664, 'an ordinary iPhone in Safari'], [412, 839, 'an ordinary Android phone']] as const) {
    for (const theme of ['light', 'dark', 'outdoor']) {
      test(`${width}x${height}, ${what}, ${theme}: a ball needs no scrolling, and nothing is cut off, small or covered`, async ({ page }) => {
        test.setTimeout(60_000);
        await page.setViewportSize({ width, height });
        await putRange(page, [session('now', { finishedAt: null }), session('old', { startedAt: Date.now() - 9 * 86_400_000, note: 'New grips. Ball too far forward at first.' })], { theme });
        await expect(page.getByRole('link', { name: 'Carry on' })).toBeVisible();
        await check(page, 'the list');
        if (width === 390 && theme === 'dark') await shot(page, 'range-list');
        await page.goto('./#bag/range/now');
        await expect(page.locator('.range-hit')).toBeVisible();
        for (const name of ['1', '0', 'Left', 'Straight', 'Right', 'Mishit', 'Just save', 'Undo']) await expect(key(page, name), name).toBeInViewport({ ratio: 1 });
        await expect(page.locator('.range-last')).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => scrollY), 'it opens at the top').toBe(0);
        const tight = await page.locator('.range-side button').evaluateAll((all) =>
          all.filter((b) => {
            const words = document.createRange();
            words.selectNodeContents(b);
            const [a, z] = [words.getBoundingClientRect(), b.getBoundingClientRect()];
            return a.left < z.left + 4 || a.right > z.right - 4;
          }).map((b) => b.textContent),
        );
        expect(tight, 'words touching the edge of their button').toEqual([]);
        await type(page, 12);
        if (theme === 'light' && [320, 360, 640, 390].includes(width)) await shot(page, `range-${width}x${height}-${theme}`);
        await check(page, 'hitting');
        await page.getByRole('button', { name: /Change club$/ }).tap();
        await check(page, 'which club');
        if (width === 390 && theme === 'outdoor') await shot(page, `range-clubs-${theme}`);
        await button(page, 'Close').tap();
        await page.getByRole('button', { name: /^7-iron\. / }).tap();
        await check(page, 'one club');
        await page.waitForTimeout(600);
        await page.getByRole('dialog').getByRole('button', { name: /Mishit, 60\sm/ }).tap();
        await expect(page.getByRole('dialog', { name: 'Ball 32' })).toBeVisible();
        await check(page, 'one ball');
        await button(page, 'Cancel').tap();
        await page.waitForTimeout(600);
        await page.getByRole('button', { name: /^Balls and weather/ }).tap();
        await check(page, 'balls and weather');
        if (width === 390) await shot(page, `range-day-${theme}`);
        await button(page, 'Done').tap();
        await page.goto('./#bag/range/old');
        await expect(page.getByRole('heading', { name: /^Your 7-iron carries/ })).toBeVisible();
        await check(page, 'what it came to');
        await page.evaluate(() => window.scrollTo(0, 0));
        if ([320, 390, 951].includes(width) && (theme === 'light' || width === 390)) await shot(page, `range-old-${width}-${theme}`);
      });
    }
  }
});
