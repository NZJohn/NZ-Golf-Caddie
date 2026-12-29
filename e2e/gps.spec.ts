import type { Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import type { Gps } from '../src/ui/gps.ts';
import { button, expect, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { drawn, holeOf, openMap } from './on-course.ts';
import { shot } from './shots.ts';

/** The probe page, built once for each worker. The app has no screen that shows all of this. */
let probe = '';
test.beforeAll(async () => {
  const made = await build({
    configFile: false,
    logLevel: 'error',
    esbuild: { jsx: 'automatic' },
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { write: false, minify: false, lib: { entry: fileURLToPath(new URL('./gps/probe.tsx', import.meta.url)), formats: ['iife'], name: 'probe' } },
  } as Parameters<typeof build>[0]);
  const [first] = [made].flat();
  probe = (first as { output: { code: string }[] }).output[0]!.code;
});

interface FakeReading {
  lat?: number;
  lng?: number;
  accuracy?: number;
  speed?: number | null;
  /** How old it is when it arrives. */
  age?: number;
}
declare global {
  interface Window {
    phone: { say: (r: FakeReading) => void; fail: (code: 1 | 2 | 3) => void; watching: () => number; began: () => number; hide: (hidden: boolean) => void; later: (ms: number) => void };
  }
}
/** A phone whose GPS says only what the test tells it to. */
async function fakePhone(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const watches = new Map<number, { ok: PositionCallback; no?: PositionErrorCallback | null }>();
    let next = 1;
    const geolocation = {
      watchPosition: (ok: PositionCallback, no?: PositionErrorCallback | null) => (watches.set(next, { ok, no: no ?? null }), next++),
      clearWatch: (id: number) => void watches.delete(id),
    };
    Object.defineProperty(navigator, 'geolocation', { value: geolocation });
    let hidden = false;
    Object.defineProperty(document, 'hidden', { get: () => hidden });
    const everyone = () => [...watches.values()];
    window.phone = {
      say: ({ lat = -44.69, lng = 169.14, accuracy = 5, speed = null, age = 0 }) => {
        const p = { coords: { latitude: lat, longitude: lng, accuracy, speed, altitude: 9999, altitudeAccuracy: 1, heading: null }, timestamp: Date.now() - age };
        for (const w of everyone()) w.ok(p as unknown as GeolocationPosition);
      },
      fail: (code) => {
        for (const w of everyone()) w.no?.({ code, message: '', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
      },
      watching: () => watches.size,
      // Moves the date on and leaves the timers alone, since the map needs them.
      later: (ms) => {
        const now = Date.now;
        Date.now = () => now() + ms;
      },
      began: () => next - 1,
      hide: (h) => {
        hidden = h;
        document.dispatchEvent(new Event('visibilitychange'));
      },
    };
  });
}
async function openProbe(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('#root > *').first()).toBeAttached();
  await page.addScriptTag({ content: probe });
  await expect(button(page, 'One')).toBeVisible();
}
const gps = async (page: Page, name = 'One'): Promise<Gps> => JSON.parse(await page.getByRole('region', { name, exact: true }).locator('pre').innerText()) as Gps;
const marked = (page: Page) => page.getByRole('region', { name: 'Mark' }).locator('pre').first();
const say = (page: Page, r: FakeReading = {}) => page.evaluate((x) => window.phone.say(x), r);
/** Let time pass with a reading every second, as a phone gives them. */
async function stand(page: Page, seconds: number, r: FakeReading = {}): Promise<void> {
  for (let i = 0; i < seconds; i++) {
    await say(page, r);
    await page.clock.runFor(1000);
  }
}
/** Metres north of the usual spot. */
const north = (m: number): number => -44.69 + m / 111_130;

test.describe('with a pretend phone', () => {
  test.beforeEach(async ({ page }) => {
    await fakePhone(page);
    await page.clock.install();
    await openProbe(page);
  });

  test('screens share one watch, and it stops when the last one lets go', async ({ page }) => {
    const watching = () => page.evaluate(() => window.phone.watching());
    expect(await watching()).toBe(0);
    expect(await gps(page)).toMatchObject({ fix: null, finding: false, problem: null });
    await button(page, 'One').tap();
    expect(await gps(page)).toMatchObject({ fix: null, finding: true });
    await button(page, 'Two').tap();
    expect(await watching()).toBe(1);
    await say(page);
    expect((await gps(page, 'One')).fix).toEqual((await gps(page, 'Two')).fix);
    expect(await gps(page)).toMatchObject({ fix: { at: [expect.closeTo(169.14, 6), expect.closeTo(-44.69, 6)], accuracyM: 5 }, finding: false, old: false });
    await button(page, 'One').tap();
    await page.clock.runFor(3000);
    expect(await watching()).toBe(1);
    await button(page, 'Two').tap();
    await page.clock.runFor(3000);
    expect(await watching()).toBe(0);
    expect(await gps(page)).toMatchObject({ fix: null });
  });

  test('it stops while the app is hidden, carries on after, and calls a stale position old', async ({ page }) => {
    await button(page, 'One').tap();
    await stand(page, 3);
    await page.evaluate(() => window.phone.hide(true));
    expect(await page.evaluate(() => window.phone.watching())).toBe(0);
    await page.clock.runFor(60_000);
    await page.evaluate(() => window.phone.hide(false));
    expect(await page.evaluate(() => window.phone.watching())).toBe(1);
    expect(await gps(page)).toMatchObject({ old: true, fix: { accuracyM: expect.any(Number) } });
    await say(page, { lat: north(80) });
    const now = await gps(page);
    expect(now.old).toBe(false);
    expect(now.fix!.at[1]).toBeCloseTo(north(80), 5);
    // After longer, the last place says nothing about this one.
    await page.evaluate(() => window.phone.hide(true));
    await page.clock.runFor(10 * 60_000);
    await page.evaluate(() => window.phone.hide(false));
    expect(await gps(page)).toMatchObject({ fix: null, finding: true });
  });

  test('a phone that wakes up with an old place is not believed', async ({ page }) => {
    await button(page, 'One').tap();
    await say(page, { lat: -45.9, lng: 170.5, age: 40 * 60_000 });
    expect(await gps(page)).toMatchObject({ fix: null, finding: true });
    await page.clock.runFor(3000);
    await say(page);
    expect((await gps(page)).fix!.at[1]).toBeCloseTo(-44.69, 5);
  });

  test('it asks again when the phone goes quiet, then says the position is old', async ({ page }) => {
    await button(page, 'One').tap();
    await say(page);
    await page.clock.runFor(12_000);
    expect(await page.evaluate(() => [window.phone.began(), window.phone.watching()])).toEqual([2, 1]);
    expect((await gps(page)).old).toBe(false);
    await page.clock.runFor(20_000);
    expect((await gps(page)).old).toBe(true);
    await say(page);
    expect((await gps(page)).old).toBe(false);
  });

  test('no signal is explained, and it keeps trying', async ({ page }) => {
    await button(page, 'One').tap();
    // However long they take over the phone's own question, that isn't a lack of signal.
    await page.clock.runFor(60_000);
    expect(await gps(page)).toMatchObject({ problem: null, finding: true });
    expect(await page.evaluate(() => window.phone.began())).toBe(1);
    await page.evaluate(() => window.phone.fail(3));
    const none = await gps(page);
    expect(none.problem).toMatch(/No position yet.*view of the sky/);
    expect(none.finding).toBe(true);
    expect(none.blocked).toBe(false);
    await say(page);
    expect(await gps(page)).toMatchObject({ problem: null, finding: false, fix: { accuracyM: 5 } });
    // Losing it later is a matter of age, not an error.
    await page.evaluate(() => window.phone.fail(3));
    expect((await gps(page)).problem).toBeNull();
  });

  test('a refusal stops it, says what to do, and is not asked again', async ({ page }, info) => {
    await button(page, 'One').tap();
    await page.waitForTimeout(300); // the browser is asked what it knows, which this pretend phone doesn't answer
    await page.evaluate(() => window.phone.fail(1));
    const no = await gps(page);
    expect(no).toMatchObject({ fix: null, blocked: true, finding: false });
    expect(no.problem).toMatch(info.project.name === 'pixel' ? /icon beside the web address/ : /Privacy & Security, Location Services/);
    await expect(page.getByText('Allowed: no')).toBeVisible();
    expect(await page.evaluate(() => window.phone.watching())).toBe(0);
    await page.evaluate(() => window.phone.hide(true));
    await page.evaluate(() => window.phone.hide(false));
    await page.clock.runFor(5000);
    expect(await page.evaluate(() => window.phone.began())).toBe(1);
    // Off and on again is the player asking.
    await button(page, 'One').tap();
    await page.clock.runFor(2000);
    await button(page, 'One').tap();
    await say(page);
    expect(await gps(page)).toMatchObject({ blocked: false, problem: null, fix: { accuracyM: 5 } });
  });

  test('small wobbles do not redraw anything', async ({ page }) => {
    await button(page, 'One').tap();
    await stand(page, 3);
    const before = JSON.stringify(await gps(page));
    for (let i = 0; i < 6; i++) await stand(page, 1, { lat: north(i % 2 ? 0.3 : -0.3) });
    expect(JSON.stringify(await gps(page))).toBe(before);
    // Later only its age is brought up to date, and the place stays exactly the same.
    await stand(page, 8, { lat: north(0.2) });
    const after = await gps(page);
    expect(after.fix!.at).toEqual((JSON.parse(before) as Gps).fix!.at);
    expect(after.fix!.time).toBeGreaterThan((JSON.parse(before) as Gps).fix!.time);
  });

  test('marking a spot takes about nine seconds and averages', async ({ page }) => {
    await button(page, 'Mark').tap();
    await stand(page, 5, { lat: north(2), accuracy: 6 });
    await expect(marked(page)).toHaveText('marking');
    await stand(page, 6, { lat: north(-2), accuracy: 6 });
    const spot = JSON.parse(await marked(page).innerText()) as { at: [number, number]; accuracyM: number; warning: string | null };
    expect(Math.abs(spot.at[1] + 44.69) * 111_130).toBeLessThan(1);
    expect(spot.accuracyM).toBeGreaterThan(4);
    expect(spot.accuracyM).toBeLessThan(6);
    expect(spot.warning).toBeNull();
    const progress = (await page.getByRole('region', { name: 'Mark' }).locator('pre').last().innerText()).split(', ');
    expect(progress.at(-1)).toMatch(/^1\.00 \d/);
    expect(progress.length).toBeGreaterThan(20);
    await page.clock.runFor(3000);
    expect(await page.evaluate(() => window.phone.watching())).toBe(0);
  });

  test('marking warns about a poor signal, notices walking and can be stopped', async ({ page }) => {
    await button(page, 'Mark').tap();
    await stand(page, 11, { accuracy: 14 });
    expect(await marked(page).innerText()).toMatch(/could be 1\d\sm out. Wait for a better signal, or place it on the photo/);
    await button(page, 'Mark').tap();
    for (let i = 0; i < 11; i++) await stand(page, 1, { lat: north(1.4 * i), speed: 1.4 });
    await expect(marked(page)).toHaveText('Error: You were moving. Stand still on the spot and try again.');
    await button(page, 'Mark').tap();
    await stand(page, 3);
    await button(page, 'Stop marking').tap();
    await expect(marked(page)).toHaveText(/^AbortError/);
    // Put away halfway: it starts again rather than mixing two places.
    await button(page, 'Mark').tap();
    await stand(page, 5);
    await page.evaluate(() => window.phone.hide(true));
    await page.clock.runFor(60_000);
    await page.evaluate(() => window.phone.hide(false));
    await stand(page, 5, { lat: north(200) });
    await expect(marked(page)).toHaveText('marking');
    await stand(page, 6, { lat: north(200) });
    expect((JSON.parse(await marked(page).innerText()) as { at: [number, number] }).at[1]).toBeCloseTo(north(200), 5);
    await button(page, 'Mark').tap();
    await page.clock.runFor(21_000);
    await expect(marked(page)).toHaveText(/^Error: No position yet/);
    await button(page, 'Mark').tap();
    await page.evaluate(() => window.phone.fail(1));
    await expect(marked(page)).toHaveText(/^Error: Location is turned off/);
  });
});

test.describe('with the browser’s own location service', () => {
  test('knows whether it is allowed without asking', async ({ page, context }) => {
    await context.clearPermissions();
    await openProbe(page);
    await expect(page.getByText(/Allowed: (ask|no)/)).toBeVisible();
    await context.grantPermissions(['geolocation']);
    await expect(page.getByText('Allowed: yes')).toBeVisible();
  });

  test('finds the position and marks a spot', async ({ page, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: -44.7, longitude: 169.1, accuracy: 7 });
    await openProbe(page);
    await button(page, 'One').tap();
    await expect.poll(async () => (await gps(page)).fix?.accuracyM).toBe(7);
    const walkOff = await standAt(context, [169.1, -44.7001], 9);
    await button(page, 'Mark').tap();
    await expect(marked(page)).toHaveText(/"accuracyM":(8|9).*could be (8|9)\sm out/, { timeout: 15_000 });
    await walkOff();
  });

  // Chromium keeps the time a pretend position was set. A test that needs one has to set it just before.
  test('a position from long before is not shown', async ({ page, context }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: -44.7, longitude: 169.1, accuracy: 7 });
    await openProbe(page);
    await page.waitForTimeout(11_000);
    await button(page, 'One').tap();
    await page.waitForTimeout(1500);
    expect(await gps(page)).toMatchObject({ fix: null, finding: true });
    await context.setGeolocation({ latitude: -44.7, longitude: 169.1, accuracy: 6 });
    await expect.poll(async () => (await gps(page)).fix?.accuracyM).toBe(6);
  });
});

test.describe('the dot on the map', () => {
  const WANAKA = 'wanaka-golf-club';
  const tee = holeOf(WANAKA, 7).line[0]!;
  /** `up` metres north of the tee. */
  const at = (up: number, more: FakeReading = {}): FakeReading => ({ lng: tee[0], lat: tee[1] + up / 111_130, ...more });
  const dot = (page: Page) => page.locator('.me');
  /** How many times the map has drawn anything. */
  const strokes = (page: Page) => page.evaluate(() => (window as unknown as { strokes: number }).strokes);

  test.beforeEach(async ({ page, watch }) => {
    watch.expected.push(/GPU stall due to ReadPixels/);
    await fakePhone(page);
    await page.addInitScript(() => {
      const w = window as unknown as { strokes: number };
      w.strokes = 0;
      const draw = WebGL2RenderingContext.prototype.drawElements;
      WebGL2RenderingContext.prototype.drawElements = function (...a) {
        w.strokes++;
        return draw.apply(this, a);
      };
    });
    await openMap(page, WANAKA, 7);
    await button(page, 'Me: show where I am').tap();
  });

  test('is in the right place, and says when it is rough or old', async ({ page }) => {
    await expect(dot(page)).toHaveCount(0);
    await say(page, at(0, { accuracy: 5 }));
    await expect(dot(page)).toHaveAccessibleName('You are here, to within 5 m');
    await expect(dot(page)).toHaveText('');
    await drawn(page);
    await shot(page, `me-good-${test.info().project.name}`);

    // So long after that the good readings no longer count.
    await page.evaluate(() => window.phone.later(15 * 60_000));
    await say(page, at(0, { accuracy: 25 }));
    await expect(dot(page)).toHaveText('±25 m');
    await expect(dot(page)).toHaveAccessibleName('You are here, to within 25 m');
    await drawn(page);
    await shot(page, `me-rough-${test.info().project.name}`);

    await page.evaluate(() => window.phone.later(32_000));
    await expect(dot(page)).toHaveText('Old position');
    await expect(dot(page)).toHaveAccessibleName(/^Where you were/);
    await drawn(page);
    const note = (await dot(page).locator('span').boundingBox())!;
    const credits = (await page.getByText(/OpenStreetMap contributors/).first().boundingBox())!;
    expect(note.y + note.height, 'clear of the credits').toBeLessThanOrEqual(credits.y + 1);
    await shot(page, `me-old-${test.info().project.name}`);
    await button(page, 'Me: show where I am').tap();
    await expect(dot(page)).toHaveCount(0);
  });

  test('follows the player, but draws nothing while they stand still', async ({ page }) => {
    await say(page, at(0));
    await drawn(page);
    const start = (await dot(page).boundingBox())!;
    const before = await strokes(page);
    expect(before).toBeGreaterThan(0);
    for (let i = 1; i <= 6; i++) {
      await page.waitForTimeout(500);
      await say(page, at(i % 2 ? 0.3 : -0.3));
    }
    await page.waitForTimeout(500);
    expect(await strokes(page), 'the map drew nothing').toBe(before);
    for (let i = 1; i <= 5; i++) {
      await page.waitForTimeout(1000);
      await say(page, at(12 * i, { speed: 5.5 }));
    }
    await page.waitForTimeout(500);
    const end = (await dot(page).boundingBox())!;
    expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeGreaterThan(20);
    expect(await strokes(page)).toBeGreaterThan(before);
  });

  test('lets a tap through to the map', async ({ page }) => {
    await say(page, at(60));
    await drawn(page);
    const box = (await dot(page).boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('.reading')).toContainText('On to the green');
  });

  test('shows up on an aerial photo', async ({ page }) => {
    const QUEENSTOWN = 'queenstown-golf-club';
    await openMap(page, QUEENSTOWN, 1, { photo: true, records: { settings: [{ id: 'app', units: 'yards', theme: 'outdoor', activeBagId: 'bag', courseLook: 'photo' }] } });
    await button(page, 'Me: show where I am').tap();
    const [lng, lat] = holeOf(QUEENSTOWN, 1).green.centre;
    await say(page, { lng, lat, accuracy: 18 });
    await expect(dot(page)).toHaveText('±20 yd');
    await drawn(page);
    await shot(page, `me-photo-${test.info().project.name}`);
  });

  test('explains itself when location is turned off', async ({ page }) => {
    await page.evaluate(() => window.phone.fail(1));
    await expect(page.getByText(/^Location is turned off/).first()).toBeVisible();
    await shot(page, `me-blocked-${test.info().project.name}`);
  });
});

test('a pretend position reaches practice screens only, and never starts the real GPS', async ({ page }) => {
  await fakePhone(page);
  await openProbe(page);
  await button(page, 'Practice').tap();
  await button(page, 'Pretend').tap();
  await expect.poll(async () => (await gps(page, 'Practice')).fix?.at).toEqual([170, -45]);
  expect(await page.evaluate(() => window.phone.watching())).toBe(0);

  // A real round takes no notice of one that was left on.
  await button(page, 'One').tap();
  await say(page, { lat: -44.69, lng: 169.14 });
  await expect.poll(async () => (await gps(page)).fix?.at).toEqual([169.14, -44.69]);
  expect((await gps(page, 'Practice')).fix?.at).toEqual([170, -45]);

  await button(page, 'Stop pretending').tap();
  await expect.poll(async () => (await gps(page, 'Practice')).fix).toBeNull();
  expect((await gps(page)).fix?.at).toEqual([169.14, -44.69]);
});
