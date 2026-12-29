/** The map can take nearly all of the screen, with the club, how far and the big button still there under it. */
import type { Locator, Page } from '@playwright/test';
import type { Round } from '../src/round/types.ts';
import { courseBag } from './bag.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test } from './golfer.ts';
import { drawn, holeOf, packOf, putCourse } from './on-course.ts';
import { COURSE, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';
import { check, cutLines, SIZES } from './sizes.ts';

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

const main = (page: Page) => page.locator('.map-screen.round');
const panel = (page: Page) => page.locator('.hole-panel');
const mark = (page: Page) => page.locator('.round-do .mark');
const grab = (page: Page) => button(page, 'Hole details');
const box = async (l: Locator) => (await l.boundingBox())!;
const small = (page: Page, is = true) => expect(main(page)).toHaveAttribute('data-small', is ? 'true' : /never/);
const normal = (page: Page) => expect(main(page)).not.toHaveAttribute('data-small');

/** Opens a round on one of the course's holes. */
async function open(page: Page, number: number, { settings = {}, ...more }: Partial<Round> & { settings?: object } = {}): Promise<void> {
  const holes = packOf(COURSE).holes.filter((h) => h.number !== null).sort((a, b) => a.number! - b.number!);
  const first = holes.findIndex((h) => h.number === number);
  const round: Round = { ...roundOf('now', more), holes: [...holes.slice(first), ...holes.slice(0, first)].map((h) => ({ key: h.id, holeId: h.id, lap: 1, number: h.number! })) };
  await putCourse(page, COURSE, { photo: true, records: { clubs: courseBag(), settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', ...settings }], rounds: [round] } });
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
}
/** How much of the page is map with no board over it, in hundredths. */
const share = (page: Page) =>
  page.evaluate(() => {
    const p = document.querySelector('.hole-panel')!.getBoundingClientRect();
    const map = document.querySelector('.map-area')!.getBoundingClientRect();
    const under = Math.max(0, Math.min(map.right, p.right) - Math.max(map.left, p.left)) * Math.max(0, Math.min(map.bottom, p.bottom) - Math.max(map.top, p.top));
    return Math.round((100 * (map.width * map.height - under)) / (innerWidth * innerHeight));
  });

const EVERY = [...SIZES, [393, 800, 'the owner’s phone, installed'], [390, 664, 'an ordinary iPhone in Safari'], [412, 839, 'a big Android phone']] as const;

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test.skip(() => test.info().project.name !== 'pixel', 'The size is what counts here');
  for (const [i, [width, height, what]] of EVERY.entries()) {
    test(`${width}x${height}, ${what}: the map gets bigger, and the club, how far and the button stay`, async ({ page, context, watch }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height });
      await forecast(context, watch, { kmh: 10, from: 200 });
      for (const theme of [['light', 'dark', 'outdoor'][i % 3]!]) {
        await open(page, 1, { practice: true, settings: { theme } });
        await expect(page.locator('button.advice-chance')).toBeVisible();
        await settled(page);
        const before = await share(page);
        expect.soft(await cutLines(page), 'normal').toEqual([]);
        await shot(page, `big-normal-${width}x${height}`);
        await button(page, 'Bigger map').tap();
        await small(page);
        await page.waitForTimeout(500);
        const after = await share(page);
        console.log(`MAP ${width}x${height}: ${before}% before, ${after}% after`);
        expect.soft(after).toBeGreaterThanOrEqual(width >= 700 || height < 420 ? 65 : 69);
        for (const part of [page.locator('.sign-club'), page.locator('.sign-plays b'), page.locator('.sign-swing b'), page.locator('.reading dd').nth(1), mark(page)]) await expect.soft(part).toBeInViewport({ ratio: 1 });
        await check(page, `${theme}, small`);
        expect.soft(await cutLines(page), 'small').toEqual([]);
        await shot(page, `big-small-${width}x${height}`);
      }
    });
  }
});
void [holeOf, normal, panel, grab, box];
