import {
  bestClub, distanceBox, expect, more, openTab, playsLine, press, readout, setUp, swingLine, tapRing, test, typeDistance, windRing,
} from './golfer.ts';

test.beforeEach(async ({ page }) => {
  await setUp(page);
  await openTab(page, 'Shot');
});

test('the last shot and its answer are there after a reload, with no taps, within 3 seconds', async ({ page, context }) => {
  await typeDistance(page, 141);
  await press(more(page, 'height'), 6);
  await press(more(page, 'wind'), 3);
  await tapRing(page, 60);
  await expect(playsLine(page)).toContainText(/uphill 6\sm and into the wind from the right/i);
  await expect(swingLine(page)).toContainText('right.');
  const answer = async (p: typeof page) => (await Promise.all([bestClub(p), swingLine(p), playsLine(p)].map((l) => l.innerText()))).join('\n');
  const before = await answer(page);

  await page.reload();
  await expect.poll(() => answer(page), { timeout: 3000 }).toBe(before);
  await expect(distanceBox(page)).toHaveValue('141');
  await expect(readout(page, 'Height')).toHaveText(/^6\s*m up$/);
  await expect(readout(page, 'Wind')).toHaveText(/^15\s*km\/h$/);
  await expect(windRing(page)).toHaveAttribute('aria-valuenow', '60');

  // The same when the app was closed and is opened from its icon.
  await page.close();
  const again = await context.newPage();
  await again.goto('./');
  await expect.poll(() => answer(again), { timeout: 3000 }).toBe(before);
});

test('looking at another tab straight after a change does not lose the change', async ({ page }) => {
  await typeDistance(page, 141);
  await openTab(page, 'My bag');
  await openTab(page, 'Shot');
  await expect(distanceBox(page)).toHaveValue('141');
});

test('closing the app straight after a change does not lose the change', async ({ page, context }) => {
  await typeDistance(page, 141);
  await page.close();
  const again = await context.newPage();
  await again.goto('./');
  await expect(distanceBox(again)).toHaveValue('141');
});

test('reloading straight after a change does not lose the change', async ({ page }) => {
  // Pulling down to refresh, or taking a new version, straight after setting up a shot.
  await typeDistance(page, 141);
  await page.reload();
  await expect(distanceBox(page)).toHaveValue('141');
});

test('locking the phone straight after a change does not lose the change', async ({ page }) => {
  await typeDistance(page, 141);
  // The browser is told the page is hidden, and the phone may then clear it away at any time.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(100);
  await page.reload();
  await expect(distanceBox(page)).toHaveValue('141');
});

test('a slow phone still answers inside 3 seconds of opening', async ({ page }) => {
  await typeDistance(page, 141);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  // The quickest of three, so a hiccup on the machine running the tests can't fail the app. A slow app is slow every time.
  const times: number[] = [];
  for (let i = 0; i < 3; i++) {
    const start = Date.now();
    await page.reload();
    await expect(playsLine(page)).toContainText('141 m, plays 141', { timeout: 10_000 });
    times.push(Date.now() - start);
  }
  expect(Math.min(...times)).toBeLessThan(3000);
});
