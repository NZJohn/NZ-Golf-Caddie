import { distanceM, type LngLat } from '../src/geo/geo.ts';
import { aim, beside, crossNow, editsOf, openEditor, placeAt, redo, said, tile, undo } from './drawing.ts';
import { button, expect, heading, test } from './golfer.ts';
import { drawn, holeOf } from './on-course.ts';
import { shot } from './shots.ts';

const WANAKA = 'wanaka-golf-club';
const CASTLE_HILL = 'castle-hill-golf-course-9-hole-rustic';

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

test('adds a bunker, takes it back and puts it in again', async ({ page }) => {
  await openEditor(page, WANAKA, 7);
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
  await page.waitForTimeout(800);
  await shot(page, 'ed-castle-hole');
  const [edit] = await editsOf(page);
  const line = (edit!.value as { line: LngLat[] }).line;
  expect(distanceM(line[0]!, tee)).toBeLessThan(2.5);
  expect(distanceM(line[1]!, green)).toBeLessThan(1);
});

test('shows every hole, and swaps two numbers', async ({ page }) => {
  await openEditor(page, WANAKA);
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
  await openEditor(page, WANAKA, 2);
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

test.describe('open Duo', () => {
  test.use({ viewport: { width: 951, height: 620 } });
  test('puts the map on one half and the tools on the other', async ({ page }) => {
    await openEditor(page, WANAKA, 7);
    await shot(page, 'ed-951');
    await tile(page, 'Bunkers').tap();
    await button(page, 'Draw its outline').tap();
    await page.waitForTimeout(500);
    await shot(page, 'ed-951-place');
  });
});
test.describe('small phone on its side', () => {
  test.use({ viewport: { width: 640, height: 360 } });
  test('fits', async ({ page }) => {
    await openEditor(page, WANAKA, 7);
    await shot(page, 'ed-640');
    await tile(page, 'Bunkers').tap();
    await button(page, 'Draw its outline').tap();
    await page.waitForTimeout(500);
    await shot(page, 'ed-640-place');
  });
});
test.describe('smallest phone', () => {
  test.use({ viewport: { width: 320, height: 568 } });
  test('fits', async ({ page }) => {
    await openEditor(page, WANAKA, 7);
    await shot(page, 'ed-320');
    await tile(page, 'Bunkers').tap();
    await button(page, 'Round, 2 taps').tap();
    await page.waitForTimeout(500);
    await shot(page, 'ed-320-place');
  });
});
