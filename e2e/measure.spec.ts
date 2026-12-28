import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { setUp, test } from './golfer.ts';

/** One-off: how long the biggest course's heights take on a slow phone. Not kept. */
test('measure', async ({ page }) => {
  test.setTimeout(120_000);
  await setUp(page);
  const code = stripTypeScriptTypes(readFileSync(new URL('../src/course/terrain.ts', import.meta.url), 'utf8')).replace(/^export /gm, '').replace(/^import .*$/gm, '');
  const cdp = await page.context().newCDPSession(page);
  for (const rate of [1, 6]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    for (let i = 0; i < 3; i++) {
      const out = await page.evaluate(async (src) => {
        const decode = new Function(`${src}; return decodeTerrain;`)() as (b: Uint8Array, m: unknown) => { ground: Float32Array };
        const pack = (await (await fetch('courses/clearwater-golf-club.json')).json()) as { terrain: { file: string } };
        const zip = await (await fetch(`courses/${pack.terrain.file}`)).blob();
        const t0 = performance.now();
        const raw = new Uint8Array(await new Response(zip.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
        const t1 = performance.now();
        const t = decode(raw, pack.terrain);
        const t2 = performance.now();
        return { unzip: Math.round(t1 - t0), decode: Math.round(t2 - t1), cells: t.ground.length };
      }, code);
      console.log(`MEASURE x${rate} ${JSON.stringify(out)}`);
    }
  }
});
