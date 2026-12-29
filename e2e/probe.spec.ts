/** TEMPORARY */
import { faint, textSize, tabbing } from './access.ts';
import { goTo } from './everywhere.ts';
import { forecast } from './forecast.ts';
import { test } from './golfer.ts';
import { keep } from './shots.ts';
import { wellUsed } from './well-used.ts';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ watch, context }) => {
  test.skip(test.info().project.name !== 'pixel');
  watch.expected.push(/./);
  await forecast(context, watch, { kmh: 25, from: 200 });
});
const read = (page: Page) =>
  page.evaluate(() => {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;width:calc(100px * env(preferred-text-scale, 0.5))';
    document.body.append(d);
    const w = d.getBoundingClientRect().width;
    d.remove();
    return [w, getComputedStyle(document.body).fontSize, CSS.supports('font: -apple-system-body'), getComputedStyle(document.documentElement).getPropertyValue('--px'), getComputedStyle(document.documentElement).fontSize].join(' ');
  });
test('text size', async ({ page }) => {
  await page.goto('./#settings');
  console.log('PROBE before', await read(page));
  await textSize(page, 2);
  console.log('PROBE set', await read(page));
  await page.reload();
  console.log('PROBE reloaded', await read(page));
  await page.evaluate(() => document.head.insertAdjacentHTML('beforeend', '<meta name="text-scale" content="scale">'));
  await page.waitForTimeout(300);
  console.log('PROBE meta', await read(page));
  await textSize(page, 1.5);
  console.log('PROBE meta 1.5', await read(page));
});
test('outdoor', async ({ page }) => {
  test.setTimeout(240_000);
  await wellUsed(page, { theme: 'outdoor' });
  for (const place of ['courses', 'settings/help', 'bag/new']) {
    await goTo(page, place);
    for (let i = 0; i < 12; i++) {
      const f = await faint(page);
      if (f.length) {
        console.log('PROBE', place, i, f.join(' ; '));
        keep(await page.screenshot({ type: 'jpeg', quality: 50, scale: 'css' }), `probe-${place.replace('/', '-')}-${i}`);
        break;
      }
      await page.evaluate(() => document.scrollingElement!.scrollBy(0, innerHeight * 0.7));
      await page.waitForTimeout(60);
    }
  }
  await goTo(page, 'play/now');
  console.log('PROBE tabs', (await tabbing(page)).join(' ; '));
});
