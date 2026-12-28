import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { button, test } from './golfer.ts';
import { drawn, holeOf, openMap } from './on-course.ts';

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
for (const [width, height] of [[320, 568], [640, 360], [669, 902], [412, 839], [382, 600]] as const)
  test(`bad gps at ${width}x${height}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.addInitScript(() => {
      const w = window as unknown as { ok: PositionCallback; no: PositionErrorCallback; later: (ms: number) => void };
      Object.defineProperty(navigator, 'geolocation', { value: { watchPosition: (ok: PositionCallback, no: PositionErrorCallback) => ((w.ok = ok), (w.no = no), 1), clearWatch: () => {} } });
      w.later = (ms) => { const now = Date.now; Date.now = () => now() + ms; };
    });
    const pics: Buffer[] = [];
    const snap = async (p: Page) => (await p.waitForTimeout(500), pics.push(await p.screenshot({ scale: 'css' })));
    await page.setViewportSize({ width, height });
    const h = holeOf('wanaka-golf-club', 6);
    const say = (lng: number, lat: number, accuracy: number) => page.evaluate(([a, b, c]) => (window as unknown as { ok: (p: unknown) => void }).ok({ coords: { longitude: a, latitude: b, accuracy: c, speed: null }, timestamp: Date.now() }), [lng, lat, accuracy] as const);
    const later = (ms: number) => page.evaluate((x) => (window as unknown as { later: (n: number) => void }).later(x), ms);
    await openMap(page, 'wanaka-golf-club', 6, settings('light', 'photo', 'yards'));
    await button(page, 'Show where I am').tap();
    await snap(page);
    await page.evaluate(() => (window as unknown as { no: (e: unknown) => void }).no({ code: 1, PERMISSION_DENIED: 1 }));
    await snap(page);
    await button(page, 'Show where I am').tap();
    await button(page, 'Show where I am').tap();
    await say(h.line[0]![0], h.line[0]![1], 65);
    await snap(page);
    await later(40_000);
    await page.waitForTimeout(1500);
    await snap(page);
    await later(15 * 60_000);
    await say(h.line[0]![0] + 0.02, h.line[0]![1], 10);
    await snap(page);
    await page.goto('./#courses/wanaka-golf-club/map');
    await drawn(page);
    await snap(page);
    await sheet(`gps-${width}x${height}`, pics, width > height ? 3 : 6);
  });
