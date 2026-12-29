import { button, setUp, test } from './golfer.ts';
import { hit, key, type } from './range-steps.ts';
import { shot } from './shots.ts';

test('look', async ({ page }) => {
  await setUp(page);
  const say = async (what: string) => console.log('LOOK', test.info().project.name, what, JSON.stringify(await page.evaluate(() => ({
    y: scrollY, vv: [visualViewport!.offsetTop, visualViewport!.pageTop, visualViewport!.scale, visualViewport!.height], inner: innerHeight, doc: document.documentElement.scrollHeight, wide: document.documentElement.scrollWidth,
    side: [...document.querySelectorAll('.range-side button')].map((b) => Math.round(b.getBoundingClientRect().bottom)), five: document.querySelector('.k5')?.getBoundingClientRect().y, board: document.querySelector('.range-board')?.getBoundingClientRect().height, top: document.querySelector('.range-hit')?.getBoundingClientRect().y,
    keyh: document.querySelector('.k5')?.getBoundingClientRect().height, on: document.activeElement?.outerHTML.slice(0, 60),
  })))));
  await page.getByRole('link', { name: 'At the range' }).tap();
  await button(page, 'Start a session').tap();
  await page.locator('.range-hit').waitFor();
  await say('start');
  await page.waitForTimeout(800);
  await say('later');
  await shot(page, `look-${test.info().project.name}`);
  await type(page, 110);
  await say('typed');
  await hit(page, 0, 'Right');
  await say('hit');
  for (const m of [113, 115, 120]) {
    await type(page, m);
    await say(`typed ${m}`);
    await key(page, 'Straight').tap();
    await page.waitForTimeout(800);
    await say(`hit ${m}`);
  }
  await shot(page, `look-end-${test.info().project.name}`);
});
