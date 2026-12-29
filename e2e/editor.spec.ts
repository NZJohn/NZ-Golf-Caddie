import { middleOf } from '../src/course/draw.ts';
import { distanceM, type LngLat } from '../src/geo/geo.ts';
import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { aim, allHoles, beside, crossNow, dragBy, editsOf, onScreen, openEditor, placeAt, redo, said, tile, undo } from './drawing.ts';
import { button, expect, heading, test, wipePhone } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { drawn, holeOf, packOf } from './on-course.ts';
import { shot } from './shots.ts';

const WANAKA = 'wanaka-golf-club';
const CASTLE_HILL = 'castle-hill-golf-course-9-hole-rustic';

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

test('adds a bunker, takes it back and puts it in again', async ({ page }) => {
  await openEditor(page, WANAKA, 7, { photo: true });
  await shot(page, 'ed-hole');
  const hole = holeOf(WANAKA, 7);
  const spot = beside(hole.line[0]!, hole.line.at(-1)!, 15, hole.lineLengthM * 0.6);
  await tile(page, 'Bunkers').tap();
  await shot(page, 'ed-bunkers');
  await button(page, 'Round, 2 taps').tap();
  await page.waitForTimeout(500);
  await shot(page, 'ed-place-start');
  await placeAt(page, spot, 'Middle is here');
  await placeAt(page, beside(spot, hole.line.at(-1)!, 5, 0), 'Edge is here');
  await said(page, 'Bunker added.');
  await page.waitForTimeout(600);
  await shot(page, 'ed-bunker-added');
  const [edit] = await editsOf(page);
  expect(edit).toMatchObject({ field: 'shape', value: { kind: 'bunker' } });
  const ring = (edit!.value as { geometry: { coordinates: LngLat[][] } }).geometry.coordinates[0]!;
  for (const p of ring) expect(Math.abs(distanceM(spot, p) - 5)).toBeLessThan(1);

  await undo(page).tap();
  await expect.poll(async () => (await editsOf(page)).length).toBe(0);
  await redo(page).tap();
  await expect.poll(async () => (await editsOf(page)).length).toBe(1);
  await page.reload();
  await drawn(page);
  await undo(page).tap();
  await expect.poll(async () => (await editsOf(page)).length).toBe(0);
});

test('starts a course from nothing', async ({ page }) => {
  await openEditor(page, CASTLE_HILL);
  await expect(heading(page, 'No holes yet')).toBeVisible();
  await shot(page, 'ed-castle-empty');
  await button(page, 'Add hole 1').tap();
  await page.waitForTimeout(500);
  await shot(page, 'ed-castle-tee');
  const at = (await crossNow(page)).at;
  const north = beside(at, [at[0], at[1] + 0.001], 0, 1);
  const tee = beside(at, north, -40, -100);
  const green = beside(tee, north, 20, 220);
  await placeAt(page, tee, 'Tee is here');
  await page.waitForTimeout(500);
  await shot(page, 'ed-castle-green');
  await placeAt(page, green, 'Green is here');
  await expect(button(page, 'Hole 1. Show all holes')).toBeVisible();
  await expect(button(page, 'Add hole 2')).toBeVisible();
  await expect(tile(page, 'Bunkers')).toContainText('None mapped');
  await page.waitForTimeout(800);
  await shot(page, 'ed-castle-hole');
  const [edit] = await editsOf(page);
  const line = (edit!.value as { line: LngLat[] }).line;
  expect(distanceM(line[0]!, tee)).toBeLessThan(2.5);
  expect(distanceM(line[1]!, green)).toBeLessThan(1);
});

test('deletes a hole, takes that back, and puts a hole back how the map had it', async ({ page }) => {
  await openEditor(page, WANAKA, 3, { photo: true });
  await button(page, 'Delete this hole').tap();
  await said(page, 'Hole 3 deleted.');
  await expect(page.getByRole('button', { name: /^Hole 3\./ })).toHaveCount(0);
  await expect(button(page, 'Add hole 3')).toBeVisible();
  await undo(page).tap();
  await expect(button(page, 'Hole 3. Show all holes')).toBeVisible();
  // A bunker drawn on this hole and beside another one says where it went.
  const other = holeOf(WANAKA, 14);
  await page.goto(`./#courses/${WANAKA}/edit/${encodeURIComponent(other.id)}`);
  // A bunker can be tapped on the photo itself. Work out where it is with the help of the cross.
  await tile(page, 'Bunkers').tap();
  await button(page, 'Round, 2 taps').tap();
  await page.waitForTimeout(700);
  const shape = packOf(WANAKA).features.find((x) => x.id === other.bunkerIds[0])!.geometry as { coordinates: LngLat[][] };
  const on = await onScreen(page, middleOf(shape.coordinates[0]!));
  await button(page, 'Cancel').tap();
  await page.waitForTimeout(500);
  await page.touchscreen.tap(on.x, on.y);
  await expect(heading(page, 'Bunker')).toBeVisible();
  await button(page, 'Delete it').tap();
  await said(page, 'Bunker deleted.');
  await expect(page.getByText('Removed by you')).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, 'ed-removed');
  await button(page, 'Back to hole 14').tap();
  await expect(tile(page, 'Bunkers')).toContainText('You changed this');
  await button(page, 'Put this hole back how the map had it').tap();
  await said(page, 'Hole 14 put back.');
  expect(await editsOf(page)).toEqual([]);
});

for (const theme of ['dark', 'outdoor']) {
  test(`in ${theme} colours`, async ({ page }) => {
    await openEditor(page, WANAKA, 14, { photo: true, records: { settings: [{ id: 'app', theme, activeBagId: 'bag' }] } });
    await shot(page, `ed-${theme}`);
    await tile(page, 'Bunkers').tap();
    await button(page, 'Round, 2 taps').tap();
    await page.waitForTimeout(500);
    await shot(page, `ed-${theme}-place`);
  });
}

test('shows every hole, and swaps two numbers', async ({ page }) => {
  await openEditor(page, WANAKA, undefined, { photo: true });
  await shot(page, 'ed-course');
  await page.getByRole('button', { name: /^Hole 7\./ }).tap();
  await tile(page, 'Number').tap();
  await shot(page, 'ed-number');
  await button(page, '8, used by another hole').tap();
  await shot(page, 'ed-swap');
  await button(page, 'Swap').tap();
  await expect(button(page, '8')).toHaveAttribute('aria-pressed', 'true');
  expect((await editsOf(page)).map((e) => e.value).sort()).toEqual([7, 8]);
});

test('looks right part by part', async ({ page }) => {
  await openEditor(page, WANAKA, 2, { photo: true });
  await tile(page, 'Tees').tap();
  await shot(page, 'ed-tees');
  await button(page, 'Back to hole 2').tap();
  await tile(page, 'Green').tap();
  await shot(page, 'ed-green');
  await button(page, 'Change the green’s outline').tap();
  await page.waitForTimeout(600);
  await shot(page, 'ed-reshape');
  await button(page, 'First dot').tap();
  await page.waitForTimeout(600);
  await shot(page, 'ed-reshape-picked');
  await button(page, 'Done').tap();
  await button(page, 'Back to hole 2').tap();
  await tile(page, 'Hole line').tap();
  await page.waitForTimeout(600);
  await shot(page, 'ed-line');
  await aim(page, beside(holeOf(WANAKA, 2).line[0]!, holeOf(WANAKA, 2).line[1]!, 12, 100));
  await button(page, 'Add a bend here').tap();
  await said(page, 'Bend added.');
  await shot(page, 'ed-line-bent');
});

test('draws an outline, refuses one that crosses itself, and keeps it through a reload and a fold', async ({ page }) => {
  await openEditor(page, WANAKA, 7, { photo: true });
  const hole = holeOf(WANAKA, 7);
  const end = hole.line.at(-1)!;
  const spot = beside(hole.line[0]!, end, 20, hole.lineLengthM * 0.5);
  const corner = (right: number, on: number) => beside(spot, end, right, on);
  await tile(page, 'Bunkers').tap();
  await button(page, 'Draw its outline').tap();
  await placeAt(page, corner(0, 0), 'Place point 1');
  await placeAt(page, corner(12, 0), 'Place point 2');
  await placeAt(page, corner(12, 9), 'Place point 3');
  await shot(page, 'ed-outline-3');
  await aim(page, corner(6, -6));
  await shot(page, 'ed-outline-crossing');
  await button(page, 'Place point 4').tap();
  await expect(page.getByRole('alert')).toContainText('cross over itself');
  // A half-drawn shape is still there after the phone reloads the app, or is unfolded.
  await page.reload();
  await drawn(page);
  await expect(button(page, 'Place point 4')).toBeVisible();
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 951, height: 620 });
  await expect(button(page, 'Place point 4')).toBeVisible();
  await page.setViewportSize(size);
  await undo(page).tap();
  await expect(button(page, 'Place point 3')).toBeVisible();
  await redo(page).tap();
  await page.waitForTimeout(400);
  await placeAt(page, corner(6, 4.4), 'Place point 4');
  await placeAt(page, corner(0, 9), 'Place point 5');
  await button(page, 'Finish').tap();
  await said(page, 'Bunker added.');
  const [edit] = await editsOf(page);
  const ring = (edit!.value as { geometry: { coordinates: LngLat[][] } }).geometry.coordinates[0]!;
  expect(ring).toHaveLength(6);
  await expect(page.getByRole('button', { name: /^Bunker.*Yours/ })).toBeVisible();
  await page.getByRole('button', { name: /^Bunker.*Yours/ }).tap();
  await page.waitForTimeout(500);
  await shot(page, 'ed-shape');
  await button(page, 'Delete it').tap();
  await said(page, 'Bunker deleted.');
  expect(await editsOf(page)).toEqual([]);
});

test('marks a tee by standing on it', async ({ page, context }) => {
  const hole = holeOf(WANAKA, 2);
  const tee = beside(hole.line[0]!, hole.line[1]!, 6, -12);
  const stop = await standAt(context, tee, 4);
  await openEditor(page, WANAKA, 2, { photo: true });
  await tile(page, 'Tees').tap();
  await button(page, 'Red').tap();
  await button(page, 'I’m standing on it').tap();
  await expect(page.getByText(/^Within about \d+\sm so far$/)).toBeVisible({ timeout: 10_000 });
  await shot(page, 'ed-standing');
  await expect(button(page, 'Save this spot')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  await shot(page, 'ed-stood');
  await button(page, 'Save this spot').tap();
  await said(page, 'Red tee placed.');
  await shot(page, 'ed-tee-placed');
  const [edit] = await editsOf(page);
  const spot = edit!.value as { point: LngLat; accuracyM: number; colour: string };
  expect(spot.colour).toBe('red');
  expect(distanceM(spot.point, tee)).toBeLessThan(1);
  expect(spot.accuracyM).toBeGreaterThan(1);
  await stop();
  // Under trees the phone isn't sure, and says so.
  const stopRough = await standAt(context, tee, 25);
  await button(page, 'Move the red tee').tap();
  await button(page, 'I’m standing on it').tap();
  await expect(page.getByRole('alert')).toContainText(/\d+\sm out/, { timeout: 25_000 });
  await shot(page, 'ed-stood-rough');
  await stopRough();
});

test('works with a keyboard, and no signal', async ({ page, context }) => {
  await openEditor(page, WANAKA, 7, { photo: true });
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await context.setOffline(true);
  await page.reload();
  await drawn(page);
  await tile(page, 'Tees').press('Enter');
  await button(page, 'Purple').press('Enter');
  await expect(button(page, 'Place here')).toBeFocused();
  await page.waitForTimeout(500);
  const from = (await crossNow(page)).at;
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowUp');
  const to = (await crossNow(page)).at;
  expect(distanceM(from, to)).toBeGreaterThan(4.8);
  expect(distanceM(from, to)).toBeLessThan(5.3);
  await page.keyboard.press('Enter');
  await said(page, 'Purple tee placed.');
  const [edit] = await editsOf(page);
  expect(distanceM((edit!.value as { point: LngLat }).point, to)).toBeLessThan(0.05);
  await context.setOffline(false);
});

test('shares what was added, and another phone sees what would change before loading it', async ({ page }) => {
  await openEditor(page, WANAKA, 7, { photo: true });
  await tile(page, 'Number').tap();
  await button(page, '8, used by another hole').tap();
  await button(page, 'Swap').tap();
  await said(page, 'Holes 7 and 8 swapped.');
  await allHoles(page).tap();
  await button(page, 'Share this course, or load one').tap();
  await shot(page, 'ed-share');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Share just what you added/ }).tap();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe('wanaka-golf-club-my-changes.geojson');
  const path = await file.path();
  expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ type: 'FeatureCollection', golfCaddie: { what: 'mine' } });

  await wipePhone(page);
  await openEditor(page, WANAKA);
  await button(page, 'Share this course, or load one').tap();
  await page.getByLabel('Course file').setInputFiles({ name: 'from-a-mate.geojson', mimeType: 'application/geo+json', buffer: readFileSync(path) });
  await expect(heading(page, 'What would change')).toBeVisible();
  expect(await editsOf(page)).toEqual([]);
  await shot(page, 'ed-load');
  await button(page, 'Load it').tap();
  await expect(heading(page, 'Pick a hole to fix')).toBeVisible();
  expect(await editsOf(page)).toHaveLength(2);
  await undo(page).tap();
  await expect.poll(async () => (await editsOf(page)).length).toBe(0);
  await button(page, 'Share this course, or load one').tap();
  await page.getByLabel('Course file').setInputFiles({ name: 'rubbish.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  await expect(page.getByRole('alert')).toBeVisible();
});

test('asks about a change the map has moved on from', async ({ page }) => {
  const hole = holeOf(WANAKA, 7);
  const gone = { id: `${WANAKA}|green|osm:w1`, courseId: WANAKA, field: 'green', target: 'osm:w1', value: { centre: hole.green.centre, front: null, back: null }, updatedAt: 1, was: { map: '2020', hole: 7, at: hole.line[0], to: hole.green.centre, size: 300 } };
  await openEditor(page, WANAKA, undefined, { photo: true, records: { courseEdits: [gone] } });
  await shot(page, 'ed-changed');
  await page.getByRole('button', { name: /^The map has changed/ }).tap();
  await page.waitForTimeout(600);
  await shot(page, 'ed-question');
  await button(page, 'Use the map’s').tap();
  await expect(heading(page, 'Pick a hole to fix')).toBeVisible();
  expect(await editsOf(page)).toEqual([]);
});

/** Thumbs are about this far out when they hide what they point at, in pixels. A cross in plain sight is only a pixel or two out. */
const HIDDEN = 9;
const SEEN = 2;
test('how close each way of placing gets', async ({ page }) => {
  test.setTimeout(240_000);
  await openEditor(page, WANAKA, 7, { photo: true });
  const hole = holeOf(WANAKA, 7);
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const miss = (sd: number): number => sd * Math.sqrt(-2 * Math.log(rnd() || 0.5)) * Math.cos(2 * Math.PI * rnd());
  const spots = [0.2, 0.45, 0.6, 0.85].map((t, i) => beside(hole.line[0]!, hole.line.at(-1)!, i % 2 ? 12 : -12, t * hole.lineLengthM));
  const out: Record<string, number[]> = { 'tap, whole hole in view': [], 'tap, close in': [], 'cross': [] };
  await tile(page, 'Tees').tap();
  for (const p of spots) {
    await button(page, 'Purple').tap();
    await page.waitForTimeout(500);
    // The same finger, on a map that shows the whole hole and on one close in.
    const whole = 0.95; // metres to a pixel for this hole on this screen
    out['tap, whole hole in view']!.push(Math.hypot(miss(HIDDEN), miss(HIDDEN)) * whole);
    await aim(page, beside(p, hole.line.at(-1)!, 8, 5));
    const s = await onScreen(page, p);
    await page.touchscreen.tap(s.x + miss(HIDDEN), s.y + miss(HIDDEN));
    await page.waitForTimeout(600);
    out['tap, close in']!.push(distanceM((await crossNow(page)).at, p));
    await aim(page, p);
    const cdp = await page.context().newCDPSession(page);
    await dragBy(page, cdp, miss(SEEN) + 6, miss(SEEN));
    await dragBy(page, cdp, -6, 0);
    await button(page, 'Place here').tap();
    await said(page, 'Purple tee placed.');
    const [edit] = await editsOf(page);
    out.cross!.push(distanceM((edit!.value as { point: LngLat }).point, p));
    await undo(page).tap();
    await expect.poll(async () => (await editsOf(page)).length).toBe(0);
  }
  for (const [how, m] of Object.entries(out)) {
    console.log(`PLACED ${how}: average ${(m.reduce((a, b) => a + b, 0) / m.length).toFixed(2)} m, worst ${Math.max(...m).toFixed(2)} m`);
  }
  expect(Math.max(...out.cross!)).toBeLessThan(1.5);
});

// ---- Every screen it has to fit ----

const inside = async (page: Page, what: Locator) => {
  const { width, height } = page.viewportSize()!;
  for (const el of await what.all()) {
    const b = await el.boundingBox();
    if (!b) continue;
    expect(b.x, `${await el.innerText()} left`).toBeGreaterThanOrEqual(-0.5);
    expect(b.x + b.width, `${await el.innerText()} right`).toBeLessThanOrEqual(width + 0.5);
    expect(b.height, `${await el.innerText()} height`).toBeGreaterThanOrEqual(44);
    expect(b.width, `${await el.innerText()} width`).toBeGreaterThanOrEqual(44);
    void height;
  }
};
const SIZES = [[320, 568], [360, 640], [390, 844], [412, 839], [382, 600], [466, 678], [669, 902], [951, 620], [852, 393], [640, 360]] as const;
for (const [width, height] of SIZES) {
  test.describe(`${width}x${height}`, () => {
    test.use({ viewport: { width, height } });
    test('fits', async ({ page }) => {
      await openEditor(page, WANAKA, 7, { photo: true });
      const all = page.locator('.edit button, .edit a.row');
      await inside(page, all);
      await expect(tile(page, 'Tees')).toBeInViewport({ ratio: 1 });
      await expect(undo(page)).toBeInViewport({ ratio: 0.95 });
      if ([320, 382, 669, 951, 640].includes(width)) await shot(page, `ed-${width}`);
      await tile(page, 'Bunkers').tap();
      await button(page, 'Draw its outline').tap();
      await page.waitForTimeout(500);
      const main = page.locator('.ed-main');
      await expect(main).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.cross')).toBeInViewport({ ratio: 1 });
      await inside(page, all);
      if (width === 951) for (const el of await all.all()) {
        const b = (await el.boundingBox())!;
        expect(b.x + b.width <= width / 2 || b.x >= width / 2, `${await el.innerText()} is clear of the fold`).toBe(true);
      }
      if ([320, 951, 640].includes(width)) await shot(page, `ed-${width}-place`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  });
}
