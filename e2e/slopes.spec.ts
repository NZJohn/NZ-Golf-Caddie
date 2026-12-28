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
/** Real LINZ photo tiles around the 14th green (CC BY 4.0, credited in the file). */
const PHOTO = new URL('./slopes/queenstown-14.photo', import.meta.url);
const COLOURS = ['#fdfaf0', '#f9d24a', '#f08c22', '#c93024', '#560d2e'].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));

test.beforeEach(async ({ watch, context }) => {
  watch.expected.push(/GPU stall due to ReadPixels/);
  await context.route(`**/photos/${QUEENSTOWN}.photo`, (r) => r.fulfill({ body: readFileSync(PHOTO), contentType: 'application/octet-stream' }));
});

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

for (const number of [1, 5, 14, 16]) {
  test(`hole ${number}: each colour is on the right spot of the turned map, and each arrow points downhill`, async ({ page }) => {
    await openMap(page, QUEENSTOWN, number, { records: look('light', 'drawn') });
    await turnOn(page);
    const { g, facing } = slopes(QUEENSTOWN, number);
    const p = await picture(page, QUEENSTOWN, number);
    const net = arrows(g, p.zoom >= 19 ? 3 : p.zoom >= 18 ? 5 : 9, facing);
    const h = holeOf(QUEENSTOWN, number);
    const line = h.line.map(toNZTM);
    const seen = new Map<number, { right: number; wrong: number }>();
    for (let i = 0; i < g.inside.length; i++) {
      const spot: XY = [g.originE + ((i % g.width) + 0.5) * g.stepM, g.originN - (Math.floor(i / g.width) + 0.5) * g.stepM];
      const band = bandOf(g.slope[i]!);
      const same = [1, -1, 2, -2, g.width, -g.width, 2 * g.width, -2 * g.width].every((d) => g.inside[i + d] && bandOf(g.slope[i + d]!) === band);
      // Clear of the outline, the arrows, the hole's line and its middle.
      if (!g.inside[i] || !same || nearestOnLine(spot, g.outline[0]!).distance < 1.2 || nearestOnLine(spot, line).distance < 1.2) continue;
      if (dist(spot, toNZTM(h.green.centre)) < 1.5 || net.some((r) => dist(r.at, spot) * p.perMetre < 17)) continue;
      const rgb = p.colour(p.at(fromNZTM(spot)));
      const near = COLOURS.map((c) => Math.hypot(...c.map((x, k) => x - rgb[k]!)));
      const tally = seen.get(band) ?? { right: 0, wrong: 0 };
      if (near.indexOf(Math.min(...near)) === band && Math.min(...near) < 12) tally.right++;
      else tally.wrong++;
      seen.set(band, tally);
    }
    const all = [...seen.values()];
    const right = all.reduce((n, t) => n + t.right, 0);
    const wrong = all.reduce((n, t) => n + t.wrong, 0);
    expect(right, JSON.stringify([...seen])).toBeGreaterThan(60);
    expect(wrong / (right + wrong), JSON.stringify([...seen])).toBeLessThan(0.03);
    expect(all.filter((t) => t.right > 4).length).toBeGreaterThan(2);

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
/** As drawn: an arrow is 20 px at size 1, and grows a little as you zoom in. */
function arrowSize(band: number, zoom: number): number {
  const [from, to, end] = zoom >= 19 ? [19, 21, 1.8] : zoom >= 18 ? [18, 19, 1.15] : [17, 18, 1.15];
  return 20 * [0, 0.7, 0.85, 1, 1.15][band]! * (0.8 + ((end - 0.8) * (zoom - from)) / (to - from));
}

test('the key says what it means and which survey it is from, over a photo, in every theme', async ({ page }) => {
  for (const [theme, on] of [['light', 'photo'], ['dark', 'photo'], ['outdoor', 'photo'], ['outdoor', 'drawn'], ['dark', 'drawn']] as const) {
    await openMap(page, QUEENSTOWN, 14, { records: look(theme, on), photo: true });
    await turnOn(page);
    await expect(key(page)).toContainText('Shows the general tilt, not the break of a putt. From a laser survey in 2021.');
    await expect(key(page)).toContainText('Arrows point downhill.');
    for (const words of ['Near flat', 'under 1.5%', 'Gentle', 'Very steep', 'over 7%']) await expect(key(page)).toContainText(words);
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
  await expect(c).toContainText(/\d+ m front to back, \d+ m across\./);
  await expect(c).toContainText('not the break of a putt. From a laser survey in 2021.');
  await shot(page, 'closeup-14-light');
});

test('in yards, small heights are in feet', async ({ page }) => {
  await openMap(page, QUEENSTOWN, 14, { records: look('dark', 'drawn', 'yards') });
  const c = await openCloseUp(page);
  await expect(c).toContainText(/Falls 5\.\d ft from back to front\./);
  await expect(c).toContainText(/\d+ yd front to back, \d+ yd across\./);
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
