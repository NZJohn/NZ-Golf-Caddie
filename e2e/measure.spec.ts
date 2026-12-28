import { setUp, test } from './golfer.ts';
test('measure', async ({ page, watch }) => {
  watch.expected.push(/clearwater.*photo|404/);
  await setUp(page);
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => (window as any).downloadCourse('clearwater-golf-club'));
  for (const rate of [1, 6]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const out = await page.evaluate(async () => {
      let last = performance.now(), worst = 0, on = true;
      const tick = () => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; if (on) setTimeout(tick, 0); };
      tick();
      const t0 = performance.now();
      const t = await (window as any).loadTerrain('clearwater-golf-club');
      const took = performance.now() - t0;
      await new Promise((r) => setTimeout(r, 100));
      on = false;
      return { took: Math.round(took), worst: Math.round(worst), cells: t.ground.length, trees: t.canopy.length, mid: t.ground[2000000] };
    });
    console.log(`MEASURE x${rate} ${JSON.stringify(out)}`);
    await page.evaluate(() => (window as any).loadTerrain('nothing'));
  }
});
