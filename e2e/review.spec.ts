import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import { button, expect, settled, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { drawn, holeOf, openMap } from './on-course.ts';

const settings = (t: string, look: string, units = 'metres') => ({ records: { settings: [{ id: 'app', units, theme: t, activeBagId: 'bag', courseLook: look }] }, photo: look === 'photo' });
test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

const SIZES = [[320, 568], [360, 640], [390, 844], [412, 839], [382, 600], [466, 678], [669, 902], [951, 620], [852, 393], [640, 360]] as const;
const THEMES = ['light', 'dark', 'outdoor'] as const;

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
const snap = (page: Page) => page.screenshot({ scale: 'css' });

async function check(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push(`scrolls sideways: ${document.documentElement.scrollWidth}`);
    const seen = [...document.querySelectorAll('button, a')].flatMap((el) => {
      const r = el.getBoundingClientRect();
      const clip = el.closest('.hole-scroll')?.getBoundingClientRect();
      if (!r.width || el.closest('dialog') || (clip && (r.top > clip.bottom - 8 || r.bottom < clip.top + 8))) return [];
      return [{ what: el.getAttribute('aria-label') ?? el.textContent!.trim(), scrolls: !!clip, r, clip }];
    });
    for (const { what, scrolls, r } of seen) {
      if (r.left < 0 || r.right > innerWidth + 0.5 || (!scrolls && (r.top < 0 || r.bottom > innerHeight + 0.5))) out.push(`off the screen: ${what}`);
      if (r.width < 44 || r.height < 44) out.push(`small: ${what} ${r.width}x${r.height}`);
      if (innerWidth >= 700 && r.left < innerWidth / 2 + 8 && r.right > innerWidth / 2 - 8) out.push(`on the fold: ${what}`);
    }
    seen.forEach((a, i) => seen.slice(i + 1).forEach((b) => {
      const bottom = (x: typeof a) => Math.min(x.r.bottom, x.clip?.bottom ?? Infinity);
      if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < bottom(b) - 1 && b.r.top < bottom(a) - 1) out.push(`${a.what} overlaps ${b.what}`);
    }));
    for (const el of document.querySelectorAll('.hole-board *, .map-credit, .map-hint, .hole-nav *, .slope-key *')) if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth && getComputedStyle(el).textOverflow !== 'ellipsis' && !el.closest('.sr') && !el.closest('svg')) out.push(`cut off: ${el.className || el.textContent}`);
    const s = document.querySelector('.hole-scroll');
    if (s && s.scrollHeight > s.clientHeight + 1) out.push(`(hole panel scrolls ${s.scrollHeight - s.clientHeight})`);
    return out;
  });
}

for (const [width, height] of SIZES) {
  test(`every state at ${width}x${height}`, async ({ page, context }) => {
    test.setTimeout(180_000);
    const name = `${width}x${height}`;
    const found: string[] = [];
    let pics: Buffer[] = [];
    const take = async (what: string) => {
      await page.waitForTimeout(700);
      found.push(...(await check(page)).map((p) => `${what}: ${p}`));
      pics.push(await snap(page));
    };
    await page.setViewportSize({ width, height });
    const h = holeOf('queenstown-golf-club', 5);
    const f = localFrame(h.line[0]!);
    const [gx, gy] = f.toXY(h.green.centre);
    const me: LngLat = f.toLngLat([gx * 0.45, gy * 0.45]);
    const stop = await standAt(context, me, 12);
    for (const t of THEMES) {
      await openMap(page, 'queenstown-golf-club', 5, settings(t, 'photo', t === 'dark' ? 'yards' : 'metres'));
      await take(`${t} hole`);
      await button(page, 'Show where I am').tap();
      await expect(page.locator('.reading')).toContainText('From you', { timeout: 15_000 });
      await take(`${t} me`);
      const box = (await page.locator('.map').boundingBox())!;
      await page.touchscreen.tap(box.x + box.width * 0.4, box.y + Math.min(box.height, height) * 0.3);
      await expect(page.locator('.reading')).toContainText('On to the green');
      await take(`${t} measured`);
      await button(page, 'Clear').tap();
      await button(page, 'Slopes').tap();
      await page.waitForTimeout(1200);
      await take(`${t} slopes`);
      await page.goto('./#courses/queenstown-golf-club/map');
      await drawn(page);
      await take(`${t} whole`);
      await sheet(`all-${name}-${t}`, pics, width > height ? 2 : 5);
      pics = [];
    }
    await stop();
    console.log(`CHECK ${name} ${JSON.stringify(found)}`);
  });
}

test('details, all themes', async ({ page }) => {
  test.setTimeout(120_000);
  const pics: Buffer[] = [];
  for (const t of THEMES) {
    await page.setViewportSize({ width: 390, height: 844 });
    await openMap(page, 'queenstown-golf-club', 5, settings(t, 'photo'));
    await button(page, 'More about this hole').tap();
    await settled(page);
    await page.waitForTimeout(500);
    pics.push(await snap(page));
    await page.locator('dialog[open] .green-close').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    pics.push(await snap(page));
  }
  await sheet('details', pics, 6);
});

test('odd courses, drawn', async ({ page }) => {
  test.setTimeout(180_000);
  const pics: Buffer[] = [];
  await page.setViewportSize({ width: 390, height: 844 });
  let part = 0;
  for (const [id, n] of [['tokarahi-golf-club', 10], ['tokarahi-golf-club', 0], ['te-anau-golf-club', 0], ['te-anau-golf-club', 13], ['clearwater-golf-club', 13], ['clearwater-golf-club', 0], ['cromwell-golf-club', 4], ['otago-golf-club', 14], ['chateris-bay-golf-club', 15], ['castle-hill-golf-course-9-hole-rustic', 0], ['jacks-point-golf-course', 5], ['port-chalmers-golf-club', 1]] as const) {
    await openMap(page, id, n || undefined, settings(['light', 'dark', 'outdoor'][pics.length % 3]!, 'drawn', 'yards'));
    await page.waitForTimeout(400);
    pics.push(await snap(page));
    if (pics.length === 6) await sheet(`odd-${++part}`, pics.splice(0), 6);
  }
});

test('wanaka photo, holes', async ({ page }) => {
  test.setTimeout(180_000);
  const pics: Buffer[] = [];
  await page.setViewportSize({ width: 390, height: 844 });
  for (const n of [1, 3, 5, 6, 10, 13, 16, 18]) {
    await openMap(page, 'wanaka-golf-club', n, settings(['light', 'dark', 'outdoor'][pics.length % 3]!, 'photo'));
    await page.waitForTimeout(500);
    pics.push(await snap(page));
  }
  await sheet('wanaka-photo', pics, 4);
});
