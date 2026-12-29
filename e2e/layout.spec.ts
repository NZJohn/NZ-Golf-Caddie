import { courseLinks, download, groupOf, searchBox, standAt, star, startWithBag, WANAKA } from './course-steps.ts';
import {
  addClubLink, bestClub, button, cancelEdit, choose, closeSheet, distanceBox, editClub, expect, fact, fillSetup, firstScreen, heading, KNOWN, more, openGroundAndAir,
  openSettings, openTab, openTable, openWorking, pastFirst, playsLine, press, setUp, showView, startMoving, stopMoving, swingLine, tapRing, test, typeDistance,
} from './golfer.ts';
import { check, SIZES, WIDE } from './sizes.ts';

test.use({ contextOptions: { reducedMotion: 'reduce' } });

for (const [width, height, what] of SIZES) {
  test.describe(`${width}x${height}, ${what}`, () => {
    test.use({ viewport: { width, height } });

    test('the answer is on screen without scrolling or tapping', async ({ page }) => {
      await setUp(page);
      await openTab(page, 'Shot');
      await typeDistance(page, 128);
      await press(more(page, 'height'), 6);
      await press(more(page, 'wind'), 3);
      await tapRing(page, 60);
      await expect(swingLine(page)).toContainText('right.');
      await page.reload();
      const tabs = (await page.getByRole('navigation').boundingBox())!;
      for (const line of [bestClub(page), swingLine(page), playsLine(page)]) {
        await expect(line).toBeInViewport({ ratio: 1 });
        const box = (await line.boundingBox())!;
        expect(box.y + box.height, `${await line.innerText()} is above the tabs`).toBeLessThanOrEqual(tabs.y);
      }
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    });

    for (const screen of ['Light', 'Dark', 'Bright sun']) {
      test(`${screen}: nothing runs off the side, is too small, or is covered`, async ({ page }) => {
        test.setTimeout(60_000);
        await page.emulateMedia({ colorScheme: screen === 'Dark' ? 'dark' : 'light' });
        await page.goto('./');
        await expect(firstScreen(page)).toBeVisible();
        await check(page, 'First screen');
        await pastFirst(page);
        await expect(heading(page, 'What’s in your bag?')).toBeVisible();
        await check(page, 'First clubs');
        await button(page, 'Next').tap();
        await check(page, 'First distances');
        await button(page, 'Back').tap();
        await fillSetup(page, KNOWN);
        await openSettings(page);
        await choose(page, 'Screen', screen);

        await check(page, 'Settings');
        for (const part of ['Player and bag', 'Wind', 'Backup', 'Phone check', 'About the numbers'] as const) {
          await openSettings(page, part);
          await check(page, part);
        }

        await openTab(page, 'Shot');
        await expect(bestClub(page)).toBeVisible();
        await check(page, 'Shot, calm');
        await typeDistance(page, 88);
        await press(more(page, 'wind'), 5);
        await tapRing(page, 60);
        await press(more(page, 'height'), 3);
        await check(page, 'Shot, windy');
        await openGroundAndAir(page);
        await check(page, 'Ground and air');
        await closeSheet(page);
        await openWorking(page);
        await check(page, 'Show the working');
        await closeSheet(page);

        await openTab(page, 'My bag');
        await check(page, 'My bag');
        await startMoving(page);
        await check(page, 'My bag, moving clubs');
        await stopMoving(page);
        for (const view of ['Gaps', 'Flights'] as const) {
          await showView(page, view);
          await expect(fact(page, 'Carry')).toBeVisible();
          await openTable(page);
          await check(page, view);
        }
        if (width < WIDE) await showView(page, 'Clubs');
        await editClub(page, 'Gap wedge');
        await page.getByText('Launch monitor numbers').tap();
        await check(page, 'Club editor');
        await cancelEdit(page);
        await addClubLink(page).tap();
        await expect(heading(page, 'Add a club')).toBeVisible();
        await check(page, 'Add a club');
      });

      test(`${screen}, courses: nothing runs off the side, is too small, or is covered`, async ({ page, context, watch }) => {
        test.setTimeout(90_000);
        // Most courses' photos aren't in the tests. They still download, and say so.
        watch.expected.push(/404.*\/photos\//, /Failed to load resource.*404/);
        const theme = { Light: 'light', Dark: 'dark', 'Bright sun': 'outdoor' }[screen];
        await startWithBag(page, 'courses', { theme });
        await expect(courseLinks(page)).toHaveCount(164);
        await check(page, 'Courses, nothing picked');
        await star(page, 'Millbrook - Remarkables 18 Course').tap();
        await standAt(context, WANAKA);
        await expect(courseLinks(groupOf(page, 'Closest to you'))).toHaveCount(5);
        await check(page, 'Courses');
        for (const typed of ['queenstown', 'otago', 'nowhere at all']) {
          await searchBox(page).fill(typed);
          await check(page, `Courses, searching for ${typed}`);
        }
        await searchBox(page).fill('');
        // The longest name, one with a split round and split pars, and one with nothing but an outline.
        for (const name of ['JTee’s', 'Te Anau', 'Wanaka', 'Castle Hill']) {
          await searchBox(page).fill(name);
          await courseLinks(page).first().tap();
          await expect(page.getByRole('main').last().getByRole('button', { name: /^Download/ })).toBeVisible();
          await check(page, `${name}, not downloaded`);
          await download(page);
          const missing = page.locator('details').last();
          if (!(await missing.evaluate((el: HTMLDetailsElement) => el.open))) await missing.locator('summary').tap();
          await check(page, `${name}, downloaded`);
          if (width < WIDE) await button(page, 'Courses').tap();
        }
        if (width < WIDE) await courseLinks(page).first().tap();
        await button(page, 'How the score works').tap();
        await check(page, 'How the score works');
        await closeSheet(page);
        await page.getByRole('button', { name: /^Remove from this phone/ }).tap();
        await check(page, 'Remove from this phone');
      });
    }
  });
}

test('a long bag name and a long club name still fit', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await setUp(page);
  await editClub(page, '7-iron');
  await page.getByRole('textbox', { name: 'Name' }).fill('Grandad’s old seven iron');
  await button(page, 'Save').tap();
  await expect(heading(page, 'My bag')).toBeVisible();
  await check(page, 'My bag');
  await openTab(page, 'Shot');
  await typeDistance(page, 134);
  await expect(page.getByRole('main')).toContainText('Grandad’s old seven iron');
  await expect(distanceBox(page)).toHaveValue('134');
  await check(page, 'Shot');
  await openSettings(page, 'Player and bag');
  await page.getByRole('textbox', { name: 'Name' }).fill('Wednesday mixed foursome');
  await page.getByRole('textbox', { name: 'Name' }).blur();
  await openSettings(page);
  await check(page, 'Settings');
});

for (const [width, height, what] of SIZES) {
  test(`${width}x${height}, ${what}: the buttons don’t jump when the first answer arrives`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await setUp(page);
    // Note where the Distance box is in every frame from the moment it appears.
    await page.addInitScript(() => {
      const seen = ((window as unknown as { seen: string[] }).seen = [] as string[]);
      const look = () => {
        const box = document.querySelector('input[aria-label="Distance"], [role="group"][aria-label="Distance"]');
        if (box) {
          const at = `${document.querySelector('.sign')?.getAttribute('aria-busy') ? 'waiting' : 'answered'} ${Math.round(box.getBoundingClientRect().top + scrollY)}`;
          if (seen.at(-1) !== at) seen.push(at);
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    // Slowed down, so that the wait for the first answer is long enough to be seen.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await page.goto('./?slow#shot');
    await expect(bestClub(page)).toHaveText(/\w/);
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
    expect(seen.some((s) => s.startsWith('waiting')), `the wait was seen: ${seen}`).toBe(true);
    expect(new Set(seen.map((s) => s.split(' ')[1])).size, seen.join(', ')).toBe(1);
  });
}
