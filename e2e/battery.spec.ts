/** What a round costs the battery: how long the GPS is on, how often the map is drawn, and how much the caddie works. And what the round says about it. */
import type { Page } from '@playwright/test';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import { forecast } from './forecast.ts';
import { meter, type Used } from './gps/meter.ts';
import { button, choose, expect, settled, test } from './golfer.ts';
import { drawn, holeOf } from './on-course.ts';
import { COURSE, eventsOf, putRounds, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';

const HOLE = holeOf(COURSE, 1);
const FRAME = localFrame(HOLE.line[0]!);
const GREEN = FRAME.toXY(HOLE.green.centre);
const FAR = Math.hypot(...GREEN);
const HOUR = 3_600_000;
/** Metres from the tee, towards the green. */
const out = (m: number): LngLat => FRAME.toLngLat([(GREEN[0] * m) / FAR, (GREEN[1] * m) / FAR]);
const teeShot = () => ({
  id: 'e1', roundId: 'now', n: 1, at: Date.now() - 60_000, kind: 'shot' as const,
  shot: { id: 's1', hole: HOLE.id, from: out(0), accuracyM: 5, lie: 'tee' as const, clubId: 'driver', clubName: 'Driver', size: 'full' as const, target: out(200), advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: Date.now() - 60_000 },
});
const used = (page: Page): Promise<Used> => page.evaluate(() => window.meter.used());
const clear = (page: Page) => page.evaluate(() => window.meter.clear());
const map = (page: Page) => page.locator('.map-area');
const club = (page: Page) => page.locator('.advice .sign-club');

/** A phone that says how full it is, as Chrome on Android does, or one that doesn't. */
async function battery(page: Page, percent: number | null): Promise<void> {
  await page.addInitScript((percent) => {
    if (percent === null) return void Reflect.deleteProperty(Navigator.prototype, 'getBattery');
    const b = Object.assign(new EventTarget(), { level: percent / 100, charging: false });
    Object.defineProperty(Navigator.prototype, 'getBattery', { configurable: true, value: async () => b });
    Object.assign(window, { drain: (to: number) => ((b.level = to / 100), b.dispatchEvent(new Event('levelchange'))) });
  }, percent);
}
const drain = (page: Page, to: number) => page.evaluate((to) => (window as unknown as { drain: (n: number) => void }).drain(to), to);
async function onHole(page: Page, saveBattery: 'auto' | 'on' = 'auto'): Promise<void> {
  await putRounds(page, [roundOf('now')], [teeShot()], { settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', saveBattery }] });
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
  await expect(club(page)).toHaveText(/\w/);
}

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

for (const saving of [false, true]) {
  test(`walking to the ball${saving ? ' while saving battery' : ''}, and then standing at it`, async ({ page, context, watch }) => {
    test.skip(test.info().project.name !== 'pixel', 'It takes a while, and one phone is enough');
    test.setTimeout(240_000);
    await forecast(context, watch);
    await battery(page, 80);
    await meter(page, out(2));
    await onHole(page, saving ? 'on' : 'auto');
    await page.waitForTimeout(16_000); // nobody has touched it for a while
    await clear(page);
    await page.evaluate((to) => window.meter.go(to, 1.4), out(170));
    await page.waitForTimeout(60_000);
    if (saving) {
      await expect(map(page)).toHaveAttribute('data-dim', 'true');
      await shot(page, 'battery-dim');
    }
    await page.waitForTimeout(60_000);
    const walk = await used(page);
    console.log(`Walking 120 s${saving ? ', saving' : ''}:`, JSON.stringify(walk));
    await page.waitForTimeout(12_000);
    await clear(page);
    await page.waitForTimeout(40_000);
    const stand = await used(page);
    console.log(`Standing at the ball, 40 s${saving ? ', saving' : ''}:`, JSON.stringify(stand));
    // Before this was counted, 102 smart answers on the way and the GPS never off. Where the phone thinks it is differs with every run,
    // so these leave room: 41 and 25 answers, 70 seconds with the GPS on and 25 frames were usual.
    expect(walk.caddie).toBeLessThan(saving ? 45 : 65);
    if (saving) expect(walk.gpsOn).toBeLessThan(105);
    else expect(walk.gpsOn).toBeGreaterThanOrEqual(walk.seconds - 1);
    expect(stand.gpsOn).toBeGreaterThanOrEqual(stand.seconds - 1); // near where the shot should be, whatever happens
    expect(stand.frames).toBeLessThan(60);
    // It comes back up at a touch, and says how far it is from right here.
    await page.locator('.hole-board').first().click({ position: { x: 5, y: 5 } });
    await expect(map(page)).not.toHaveAttribute('data-dim', 'true');
    await expect(club(page)).toHaveText(/\w/);
  });
}

test('with nothing changing, nothing is drawn or worked out', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel', 'One phone is enough');
  test.setTimeout(90_000);
  await forecast(context, watch);
  await meter(page, out(150), { noise: 0 });
  await onHole(page);
  await page.waitForTimeout(12_000);
  await clear(page);
  await page.waitForTimeout(15_000);
  const u = await used(page);
  console.log('Standing dead still, 15 s:', JSON.stringify(u));
  expect(u.readings).toBeGreaterThan(u.seconds * 0.6); // the phone did speak
  expect(u.frames).toBeLessThanOrEqual(1);
  expect(u.asked).toBe(0);
});

test('a phone that says how full it is: the round keeps it, and the summary says what it used', async ({ page, context, watch }) => {
  await forecast(context, watch);
  await battery(page, 90);
  await meter(page, out(150));
  await onHole(page);
  const levels = async () => (await eventsOf(page)).flatMap((e) => (e.kind === 'battery' ? [e.percent] : []));
  await expect.poll(levels).toEqual([90]);
  await drain(page, 88);
  await drain(page, 84);
  await expect.poll(levels).toEqual([90, 84]);
  // Undo is for what the player did.
  await expect(page.getByRole('button', { name: /^Undo shot 1/ })).toBeVisible();
  await page.goto('./#play/now/summary');
  await drain(page, 83);
  await expect.poll(levels).toEqual([90, 84, 83]);
  expect((await eventsOf(page)).filter((e) => e.kind === 'battery').every((e) => e.kind === 'battery' && e.by === 'phone')).toBe(true);
});

test('Used 38% in 4 h 10 min', async ({ page }) => {
  await battery(page, 52);
  const start = Date.now() - 4 * HOUR - 10 * 60_000;
  await putRounds(page, [roundOf('now', { startedAt: start })], [{ ...teeShot(), at: start + 1000 }, { id: 'e2', roundId: 'now', n: 2, at: start, kind: 'battery', percent: 90, by: 'phone', charging: false }]);
  await page.goto('./#play/now/summary');
  await page.reload();
  await button(page, 'Finish the round').click();
  await expect(page.getByText(/^Used 38% in 4\sh 10\smin\.$/)).toBeVisible();
  await page.getByText(/^Used 38%/).scrollIntoViewIfNeeded();
  await shot(page, `battery-used-${test.info().project.name}`);
});

test('a browser that doesn’t say: the player types it in at the start and the end', async ({ page, context, watch }) => {
  await forecast(context, watch);
  await battery(page, null);
  await meter(page, out(150));
  await onHole(page);
  await button(page, 'More').click();
  await page.getByRole('button', { name: /^Battery/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Battery' });
  await expect(sheet.getByText(/This browser doesn’t say how full the battery is/)).toBeVisible();
  await sheet.getByRole('textbox', { name: /Battery now/ }).fill('90');
  await settled(page);
  await shot(page, `battery-sheet-${test.info().project.name}`);
  await sheet.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sheet.getByText(/^90% at /)).toBeVisible();
  // Four hours later.
  await putRounds(page, [roundOf('now', { startedAt: Date.now() - 4 * HOUR })], [teeShot(), { id: 'e2', roundId: 'now', n: 9, at: Date.now() - 4 * HOUR, kind: 'battery', percent: 90, by: 'player' }]);
  await page.goto('./#play/now/summary');
  await page.reload();
  await button(page, 'Finish the round').click();
  await page.getByRole('textbox', { name: /Battery now/ }).fill('41');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(/^Used 49% in 4\sh\.$/)).toBeVisible();
});

test('Auto starts to save when the phone says that it is low', async ({ page, context, watch }) => {
  test.setTimeout(60_000);
  await forecast(context, watch);
  await battery(page, 34);
  await meter(page, out(150));
  await onHole(page);
  await page.waitForTimeout(16_000);
  await expect(map(page)).not.toHaveAttribute('data-dim', 'true');
  await drain(page, 30);
  await expect(map(page)).toHaveAttribute('data-dim', 'true');
  await page.goto('./#settings/battery');
  await expect(page.getByText('It’s on now, because the battery is low.')).toBeVisible();
  await settled(page);
  await shot(page, `battery-settings-${test.info().project.name}`);
  await choose(page, 'Save battery', 'Off');
  await page.goto('./#play/now');
  await drawn(page);
  await page.waitForTimeout(16_000);
  await expect(map(page)).not.toHaveAttribute('data-dim', 'true');
});

test('the check before a round says how full the battery is, or that this browser can’t', async ({ page, context, watch }) => {
  await forecast(context, watch);
  await meter(page, out(2));
  const line = page.locator('.checks');
  await battery(page, 45);
  await putRounds(page, []);
  await page.goto(`./#play/new/${COURSE}`);
  await page.reload();
  await expect(line).toContainText('45%. A round keeps the screen and GPS on for hours, so charge it or bring a power bank.');
  await drain(page, 80);
  await expect(line).toContainText(/80%\./);
  await expect(line).not.toContainText('power bank');
  await battery(page, null);
  await page.reload();
  await expect(line).toContainText('This browser doesn’t say how full it is');
});
