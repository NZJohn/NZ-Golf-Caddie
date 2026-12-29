/** What a round costs the battery: how long the GPS is on, how often the map is drawn, and how much the caddie works. */
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import type { Page } from '@playwright/test';
import { forecast } from './forecast.ts';
import { meter, type Used } from './gps/meter.ts';
import { expect, test } from './golfer.ts';
import { drawn, holeOf } from './on-course.ts';
import { COURSE, putRounds, roundOf } from './play-steps.ts';

const HOLE = holeOf(COURSE, 1);
const FRAME = localFrame(HOLE.line[0]!);
const GREEN = FRAME.toXY(HOLE.green.centre);
const FAR = Math.hypot(...GREEN);
/** Metres from the tee, towards the green. */
const out = (m: number): LngLat => FRAME.toLngLat([(GREEN[0] * m) / FAR, (GREEN[1] * m) / FAR]);
const teeShot = () => ({
  id: 'e1', roundId: 'now', n: 1, at: Date.now() - 60_000, kind: 'shot' as const,
  shot: { id: 's1', hole: HOLE.id, from: out(0), accuracyM: 5, lie: 'tee' as const, clubId: 'driver', clubName: 'Driver', size: 'full' as const, target: out(200), advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: Date.now() - 60_000 },
});
const used = (page: Page): Promise<Used> => page.evaluate(() => window.meter.used());
const clear = (page: Page) => page.evaluate(() => window.meter.clear());

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

test('walking to the ball, and then standing at it', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel', 'It takes a while, and one phone is enough');
  test.setTimeout(240_000);
  await forecast(context, watch);
  await meter(page, out(2));
  await putRounds(page, [roundOf('now')], [teeShot()]);
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
  await expect(page.locator('.advice .sign-club')).toHaveText(/\w/);
  await page.waitForTimeout(3000);
  await clear(page);
  await page.evaluate((to) => window.meter.go(to, 1.4), out(170));
  await page.waitForTimeout(80_000);
  console.log('Walking 80 s from the tee:', JSON.stringify(await used(page)));
  await page.waitForTimeout(40_000);
  console.log('All the way, 120 s:', JSON.stringify(await used(page)));
  await page.waitForTimeout(12_000);
  await clear(page);
  await page.waitForTimeout(40_000);
  console.log('Standing at the ball, 40 s:', JSON.stringify(await used(page)));
  await clear(page);
  await page.waitForTimeout(30_000);
  console.log('And 30 s more:', JSON.stringify(await used(page)));
});
