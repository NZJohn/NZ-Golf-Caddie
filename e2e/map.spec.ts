import { expect, test } from './golfer.ts';
import { openMap } from './on-course.ts';
import { shot } from './shots.ts';

const WANAKA = 'wanaka-golf-club';

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

test('shows a hole and the whole course', async ({ page }) => {
  await openMap(page, WANAKA, 7);
  await shot(page, 'first-hole');
  await openMap(page, WANAKA);
  await shot(page, 'first-course');
  await expect(page.locator('.map[data-ready]')).toBeVisible();
});
