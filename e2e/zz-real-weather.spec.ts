// TEMPORARY: one real request, to see that the forecast service answers as its documents say. Taken out again.
import { test } from '@playwright/test';
import { weatherUrl } from '../src/round/weather.ts';
test('a real forecast', async ({ page }, info) => {
  test.skip(info.project.name !== 'pixel');
  await page.goto('./');
  const url = weatherUrl([169.12, -44.7]);
  const got = await page.evaluate(async (u) => {
    const r = await fetch(u, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    return { status: r.status, text: await r.text() };
  }, url);
  console.log('REAL', url, got.status, Date.now(), got.text.slice(0, 1200));
  const h = JSON.parse(got.text).hourly;
  for (const k of Object.keys(h)) console.log('REAL', k, h[k].length, JSON.stringify(h[k].slice(0, 6)), JSON.stringify(h[k].slice(-3)));
});
