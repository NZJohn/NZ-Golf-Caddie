import { mkdirSync } from 'node:fs';
import { test } from './golfer.ts';
import { drawn, openMap } from './on-course.ts';

const settings = (t: string, look: string, units = 'metres') => ({ records: { settings: [{ id: 'app', units, theme: t, activeBagId: 'bag', courseLook: look }] }, photo: look === 'photo' });
test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));
async function sheet(name: string, pics: Buffer[], cols: number): Promise<void> {
  if (!process.env.SHOTS) return;
  const sharp = (await import('sharp')).default;
  const { width = 0, height = 0 } = await sharp(pics[0]!).metadata();
  mkdirSync('shots', { recursive: true });
  await sharp({ create: { width: (width + 8) * cols, height: (height + 8) * Math.ceil(pics.length / cols), channels: 3, background: '#ff00ff' } })
    .composite(pics.map((input, i) => ({ input, left: (i % cols) * (width + 8), top: Math.floor(i / cols) * (height + 8) })))
    .jpeg({ quality: 52 })
    .toFile(`shots/${name}.jpg`);
}
test('whole courses after a hole', async ({ page }) => {
  test.setTimeout(120_000);
  const pics: Buffer[] = [];
  for (const [width, height, id, n] of [[320, 568, 'queenstown-golf-club', 5], [320, 568, 'wanaka-golf-club', 4], [320, 568, 'wanaka-golf-club', 11]] as const) {
    await page.setViewportSize({ width, height });
    await openMap(page, id, n, settings('light', 'photo'));
    await page.goto(`./#courses/${id}/map`);
    await drawn(page);
    await page.waitForTimeout(800);
    pics.push(await page.screenshot({ scale: 'css' }));
  }
  for (const look of ['drawn', 'photo']) {
    await openMap(page, 'queenstown-golf-club', undefined, settings('dark', look));
    await page.waitForTimeout(800);
    pics.push(await page.screenshot({ scale: 'css' }));
  }
  await sheet('after', pics, 5);
});
