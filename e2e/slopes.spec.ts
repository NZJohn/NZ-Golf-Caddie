import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { greenView, type Space } from '../src/course/measure.ts';
import type { Course } from '../src/course/mine.ts';
import { approach, arrows, bandOf, slopeOfHole, slopeWords, summary, type GreenSlope } from '../src/course/slope.ts';
import { decodeTerrain } from '../src/course/terrain.ts';
import { dist, localFrame, nearestOnLine, type LngLat, type XY } from '../src/geo/geo.ts';
import { fromNZTM, toNZTM } from '../src/geo/nztm.ts';
import { button, expect, settled, test } from './golfer.ts';
import { holeOf, openMap, packOf } from './on-course.ts';
import { shot } from './shots.ts';

// Greens with every kind of slope on them, facing different ways.
const QUEENSTOWN = 'queenstown-golf-club';
const COLOURS = ['#fdfaf0', '#f9d24a', '#f08c22', '#c93024', '#560d2e'].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

const look = (theme: string, courseLook: string, units = 'metres') => ({ settings: [{ id: 'app', units, theme, activeBagId: 'bag', courseLook }] });
const key = (page: Page): Locator => page.locator('.hole-panel .slope-key');
const closeUp = (page: Page): Locator => page.locator('.green-close');

function slopes(id: string, number: number): { g: GreenSlope; facing: number } {
  const pack = packOf(id);
  const terrain = decodeTerrain(new Uint8Array(gunzipSync(readFileSync(new URL(`../data/courses/${pack.terrain!.file}`, import.meta.url)))), pack.terrain!);
  const h = holeOf(id, number);
  return { g: slopeOfHole({ pack } as Course, terrain, h) as GreenSlope, facing: approach(h) };
}
async function turnOn(page: Page): Promise<void> {
  await button(page, 'Slopes').tap();
  await expect(button(page, 'Slopes')).toHaveAttribute('aria-pressed', 'true');
  await expect(key(page)).toBeVisible();
  await page.waitForTimeout(1200); // the map moves in on the green
}

/** Works out where each spot on the ground should be on the screen, then reads the colour there. */
async function picture(page: Page, id: string, number: number) {
  const map = page.locator('.map');
  const s = await map.evaluate((el): Space => {
    const edge = (name: string) => parseFloat((el as HTMLElement).style.getPropertyValue(name));
    return { width: el.clientWidth, height: el.clientHeight, top: edge('--top'), right: edge('--right'), bottom: edge('--bottom'), left: edge('--left') };
  });
  const v = greenView(packOf(id), holeOf(id, number), s);
  const a = (v.bearing * Math.PI) / 180;
  const perMetre = (512 * 2 ** v.zoom) / (40075016.686 * Math.cos((v.center[1] * Math.PI) / 180));
  const f = localFrame(v.center);
  const { data, info } = await sharp(await map.screenshot({ scale: 'css' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (p: LngLat): XY => {
    const [e, n] = f.toXY(p);
    return [s.width / 2 + (e * Math.cos(a) - n * Math.sin(a)) * perMetre, s.height / 2 - (e * Math.sin(a) + n * Math.cos(a)) * perMetre];
  };
  const colour = ([x, y]: XY): number[] => [0, 1, 2].map((c) => data[(Math.round(y) * info.width + Math.round(x)) * 3 + c]!);
  return { at, colour, perMetre, zoom: v.zoom, bearing: v.bearing };
}

/** Reads the map at every spot on the green that is clear of outlines, arrows and the edge of a band. */
async function colours(page: Page, number: number) {
  const { g, facing } = slopes(QUEENSTOWN, number);
  const p = await picture(page, QUEENSTOWN, number);
  const net = arrows(g, netAt(p.zoom).metres, facing);
  const h = holeOf(QUEENSTOWN, number);
  const line = h.line.map(toNZTM);
  const bands = new Set<number>();
  let right = 0;
  let wrong = 0;
  for (let i = 0; i < g.inside.length; i++) {
    const spot: XY = [g.originE + ((i % g.width) + 0.5) * g.stepM, g.originN - (Math.floor(i / g.width) + 0.5) * g.stepM];
    const band = bandOf(g.slope[i]!);
    const same = [1, -1, 2, -2, g.width, -g.width, 2 * g.width, -2 * g.width].every((d) => g.inside[i + d] && bandOf(g.slope[i + d]!) === band);
    if (!g.inside[i] || !same || nearestOnLine(spot, g.outline[0]!).distance < 1.2 || nearestOnLine(spot, line).distance < 1.2) continue;
    if (dist(spot, toNZTM(h.green.centre)) < 1.5 || net.some((r) => dist(r.at, spot) * p.perMetre < arrowSize(4, p.zoom) / 2 + 3)) continue;
    const rgb = p.colour(p.at(fromNZTM(spot)));
    if (Math.hypot(...COLOURS[band]!.map((x, k) => x - rgb[k]!)) < 12) {
      right++;
      bands.add(band);
    } else wrong++;
  }
  return { g, p, net, line, right, wrong, bands: [...bands].sort() };
}

for (const number of [1, 5, 14, 16]) {
  test(`hole ${number}: each colour is on the right spot of the turned map, and each arrow points downhill`, async ({ page }) => {
    await openMap(page, QUEENSTOWN, number, { records: look('light', 'drawn') });
    await turnOn(page);
    const { p, net, line, right, wrong, bands } = await colours(page, number);
    expect(right).toBeGreaterThan(60);
    expect(wrong / right, `${wrong} wrong, ${right} right`).toBeLessThan(0.03);
    expect(bands.length, `bands ${bands}`).toBeGreaterThan(1);

    // Lay the arrow's own shape on each one at eight angles. The one that fits has to be downhill.
    let fits = 0;
    let tried = 0;
    for (const r of net) {
      if (!r.band || nearestOnLine(r.at, line).distance < 1.5) continue;
      const [cx, cy] = p.at(fromNZTM(r.at));
      const size = arrowSize(r.band, p.zoom);
      const score = [0, 45, 90, 135, 180, 225, 270, 315].map((off) => {
        const a = ((r.downhill - p.bearing + off) * Math.PI) / 180;
        let n = 0;
        for (let dy = -14; dy <= 14; dy++) {
          for (let dx = -14; dx <= 14; dx++) {
            const ink = Math.max(...p.colour([cx + dx, cy + dy])) < 60;
            const x = (dx * Math.cos(a) + dy * Math.sin(a)) / size;
            const y = (-dx * Math.sin(a) + dy * Math.cos(a)) / size;
            const arrow = (y > -0.5 && y < -0.04 && Math.abs(x) < 0.36 * ((y + 0.5) / 0.46)) || (y >= -0.04 && y < 0.5 && Math.abs(x) < 0.13);
            if (arrow) n += ink ? 1 : -1;
          }
        }
        return n;
      });
      tried++;
      if (score.indexOf(Math.max(...score)) === 0) fits++;
    }
    expect(tried).toBeGreaterThan(8);
    expect(fits / tried, `${fits} of ${tried} arrows`).toBeGreaterThan(0.95);
    if (number === 14) await shot(page, 'slopes-14-drawn-light');
  });
}
/** A copy of NETS in GreenSlopes.tsx, which can't be loaded here because of the map library. */
const netAt = (zoom: number) =>
  zoom >= 18.6 ? { from: 18.6, to: 21, metres: 3, sizes: [0.75, 1.8] as const } : zoom >= 17.5 ? { from: 17.5, to: 18.6, metres: 5, sizes: [0.7, 1.15] as const } : { from: 16.6, to: 17.5, metres: 9, sizes: [0.8, 1.1] as const };
/** An arrow is 20 px long at size 1. */
function arrowSize(band: number, zoom: number): number {
  const { from, to, sizes } = netAt(zoom);
  return 20 * [0, 0.7, 0.85, 1, 1.15][band]! * (sizes[0] + ((sizes[1] - sizes[0]) * (zoom - from)) / (to - from));
}

test('zoomed out, every green has its slopes and one arrow each', async ({ page }) => {
  await openMap(page, QUEENSTOWN, 14, { records: look('light', 'photo'), photo: true });
  await turnOn(page);
  await page.locator('.map canvas').focus();
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('-');
    await page.waitForTimeout(600);
  }
  await shot(page, 'slopes-zoomed-out');
});

test('the slopes come back when the phone drops the map', async ({ page, watch }) => {
  watch.expected.push(/context lost|CONTEXT_LOST/i);
  await openMap(page, QUEENSTOWN, 5, { records: look('light', 'drawn') });
  await turnOn(page);
  await page.locator('.map canvas').evaluate((c) => {
    c.setAttribute('data-first', '');
    (c as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
  });
  await expect(page.locator('.map canvas:not([data-first])')).toBeVisible();
  await page.waitForTimeout(1500);
  const tally = await colours(page, 5);
  expect(tally.right).toBeGreaterThan(60);
  expect(tally.wrong / tally.right).toBeLessThan(0.03);
});

test('the key says what it means and which survey it is from, over a photo, in every theme', async ({ page }) => {
  for (const [theme, on] of [['light', 'photo'], ['dark', 'photo'], ['outdoor', 'photo'], ['outdoor', 'drawn'], ['dark', 'drawn']] as const) {
    await openMap(page, QUEENSTOWN, 14, { records: look(theme, on), photo: true });
    await turnOn(page);
    await expect(key(page)).toContainText('Shows the general tilt, not the break of a putt. From a laser survey in 2021.');
    await expect(key(page)).toContainText('Arrows point downhill.');
    for (const words of ['Near flat', '0–1.5%', 'Gentle', 'Severe', '7%+']) await expect(key(page)).toContainText(words);
    await shot(page, `slopes-14-${on}-${theme}`);
  }
  await button(page, 'Slopes').tap();
  await expect(key(page)).toHaveCount(0);
});

test('slopes follow you to the next hole', async ({ page }) => {
  await openMap(page, QUEENSTOWN, 14, { records: look('light', 'drawn') });
  await turnOn(page);
  await button(page, 'Next hole').tap();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Hole 15');
  await expect(key(page)).toBeVisible();
  await page.waitForTimeout(1200);
  await shot(page, 'slopes-15-after-14');
});

async function openCloseUp(page: Page): Promise<Locator> {
  const more = button(page, 'More about this hole');
  if (await more.isVisible()) {
    await more.tap();
    await settled(page);
  }
  await expect(closeUp(page).locator('svg').first()).toBeAttached();
  await closeUp(page).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  return closeUp(page);
}

test('one green up close, with its slopes in words', async ({ page }) => {
  await openMap(page, QUEENSTOWN, 14, { records: look('light', 'drawn') });
  const c = await openCloseUp(page);
  const { g, facing } = slopes(QUEENSTOWN, 14);
  for (const line of slopeWords(summary(g, facing), (m) => `${m.toFixed(1)} m`)) await expect(c).toContainText(line);
  await expect(c).toContainText('Falls 1.8 m from back to front.');
  await expect(c).toContainText(/\d+\sm front to back, \d+\sm across\./);
  await expect(c).toContainText('not the break of a putt. From a laser survey in 2021.');
  await shot(page, 'closeup-14-light');
});

test('in yards, small heights are in feet', async ({ page }) => {
  await openMap(page, QUEENSTOWN, 14, { records: look('dark', 'drawn', 'yards') });
  const c = await openCloseUp(page);
  await expect(c).toContainText(/Falls 5\.\d\sft from back to front\./);
  await expect(c).toContainText(/\d+\syd front to back, \d+\syd across\./);
  await shot(page, 'closeup-14-dark-yards');
});

test('says why where there are no slopes', async ({ page }) => {
  await openMap(page, 'cromwell-golf-club', 1, { records: look('light', 'drawn') });
  await button(page, 'More about this hole').tap();
  await expect(page.getByRole('dialog')).toContainText('No laser survey here, so no slope map.');
  // Gibbston Valley was surveyed in 2016, when two of its greens were trees and rough ground.
  await openMap(page, 'gibbston-valley-golf-club', 1, { records: look('light', 'drawn') });
  await button(page, 'More about this hole').tap();
  await expect(page.getByRole('dialog')).toContainText('The laser survey looks older than this green, so its slopes can’t be shown.');
});

for (const [width, height] of [[320, 568], [360, 640], [390, 844], [412, 839], [382, 600], [466, 678], [669, 902], [951, 620], [852, 393], [640, 360]] as const) {
  test(`fits ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openMap(page, QUEENSTOWN, 16, { records: look(width === 951 ? 'outdoor' : 'light', 'drawn') });
    await turnOn(page);
    await expectTidy(page, key(page));
    // One line for each word and each figure, or the key takes room from the map.
    expect(await key(page).locator('li').evaluateAll((all) => Math.max(...all.map((x) => x.clientHeight)))).toBeLessThan(75);
    await key(page).evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
    if ([320, 951, 640, 382].includes(width)) await shot(page, `slopes-${width}x${height}`);
    const c = await openCloseUp(page);
    await expectTidy(page, c);
    const svg = c.locator('.green-picture svg');
    const [box, frame] = [(await svg.boundingBox())!, (await c.boundingBox())!];
    expect(box.x).toBeGreaterThanOrEqual(frame.x);
    expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width + 0.5);
    // All of the green fits on the screen at once.
    expect(box.height).toBeLessThan(height * 0.75);
    if ([320, 951, 640, 669].includes(width)) await shot(page, `closeup-${width}x${height}`);
  });
}
/** Nothing wider than its box, nothing pushing the page sideways. */
async function expectTidy(page: Page, part: Locator): Promise<void> {
  const wide = await part.evaluate((el) => [el, ...el.querySelectorAll('li, b, span, p, figcaption')].filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== 'inline').map((x) => x.textContent));
  expect(wide).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}
