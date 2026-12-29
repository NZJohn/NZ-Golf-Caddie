import type { Locator, Page } from '@playwright/test';
import { DEFAULT_SETTINGS } from '../src/bag/model.ts';
import { courseView, holeView, type Space, type View } from '../src/course/measure.ts';
import { editId, type Change } from '../src/course/mine.ts';
import { distanceM, localFrame, type LngLat } from '../src/geo/geo.ts';
import { BACKUP_APP, BACKUP_VERSION, type Backup } from '../src/store/backup.ts';
import { button, expect, loadBackup, openSettings, settled, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { drawn, holeOf, openMap, packOf } from './on-course.ts';
import { shot } from './shots.ts';

const WANAKA = 'wanaka-golf-club';
const AUCKLAND_AIRPORT: LngLat = [174.79, -37.01];

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

const title = (page: Page): Locator => page.getByRole('heading', { level: 1 });
const reading = (page: Page): Locator => page.locator('.reading');
const map = (page: Page): Locator => page.locator('.map');
const canvas = (page: Page): Locator => page.locator('.map canvas');
const figure = async (page: Page, label: string): Promise<number> => parseInt(await reading(page).locator('div', { has: page.getByText(label, { exact: true }) }).last().locator('dd').innerText(), 10);
const theme = (t: string, more: object = {}) => ({ settings: [{ id: 'app', units: 'metres', theme: t, activeBagId: 'bag', courseLook: 'drawn', ...more }] });

/** How much of the map is clear of buttons, as the app has it. */
const space = (page: Page): Promise<Space> =>
  map(page).evaluate((el) => {
    const edge = (name: string) => parseFloat((el as HTMLElement).style.getPropertyValue(name));
    return { width: el.clientWidth, height: el.clientHeight, top: edge('--top'), right: edge('--right'), bottom: edge('--bottom'), left: edge('--left') };
  });
/** Where a spot on the ground should be on the screen, if the map is turned and fitted the way it should be. */
async function onScreen(page: Page, id: string, number: number | null, p: LngLat): Promise<[x: number, y: number]> {
  const s = await space(page);
  const v: View = number === null ? courseView(packOf(id), s) : holeView(packOf(id), holeOf(id, number), s);
  const [e, n] = localFrame(v.center).toXY(p);
  const a = (v.bearing * Math.PI) / 180;
  const scale = (512 * 2 ** v.zoom) / (40075016.686 * Math.cos((v.center[1] * Math.PI) / 180));
  const box = (await map(page).boundingBox())!;
  return [box.x + s.width / 2 + (e * Math.cos(a) - n * Math.sin(a)) * scale, box.y + s.height / 2 - (e * Math.sin(a) + n * Math.cos(a)) * scale];
}
async function tapGround(page: Page, id: string, number: number, p: LngLat): Promise<void> {
  const [x, y] = await onScreen(page, id, number, p);
  await page.touchscreen.tap(x, y);
}

test('a hole: what it is, how far to the green, and on to the next', async ({ page }) => {
  await openMap(page, WANAKA, 7);
  const h = holeOf(WANAKA, 7);
  await expect(title(page)).toContainText('Hole 7');
  await expect(page.locator('.hole-facts')).toContainText('Par 4');
  await expect(page.locator('.hole-facts')).toContainText(`${Math.round(h.lineLengthM)} m From map`);
  await expect(reading(page)).toContainText(/From the tee, green \d+\sm down/);
  expect(await figure(page, 'Middle')).toBe(Math.round(distanceM(h.line[0]!, h.green.centre)));
  expect(await figure(page, 'Front')).toBeLessThan(await figure(page, 'Middle'));
  expect(await figure(page, 'Back')).toBeGreaterThan(await figure(page, 'Middle'));
  await shot(page, 'hole7-light');

  await button(page, 'Next hole').tap();
  await expect(title(page)).toContainText('Hole 8');
  expect(decodeURIComponent(page.url())).toContain(holeOf(WANAKA, 8).id);
  await button(page, 'Previous hole').dblclick(); // two quick taps are two holes
  await expect(title(page)).toContainText('Hole 6');
  await page.getByRole('button', { name: /^Hole 6/ }).tap();
  await settled(page);
  await shot(page, 'picker');
  await page.getByRole('dialog').getByRole('button', { name: 'Hole 18, par 5' }).or(page.getByRole('dialog').getByRole('button', { name: /^Hole 18/ })).first().tap();
  await expect(title(page)).toContainText('Hole 18');
  await button(page, 'Next hole').tap();
  await expect(title(page)).toContainText('Hole 1');
  // Moving between holes isn't going deeper: Back leaves the map.
  await button(page, 'Back').tap();
  await expect(page.locator('.map')).toHaveCount(0);
});

test('the whole course, and a tap on a number opens that hole', async ({ page }) => {
  await openMap(page, WANAKA);
  await expect(title(page)).toHaveText('Wanaka Golf Club');
  await shot(page, 'whole-light');
  await page.getByRole('button', { name: /^Hole 12/ }).tap();
  await expect(title(page)).toContainText('Hole 12');
  await page.getByRole('button', { name: /^Hole 12/ }).tap();
  await button(page, 'Whole course').tap();
  await expect(title(page)).toHaveText('Wanaka Golf Club');
  await drawn(page);
  // Find the numbers by their colours, then tap one.
  const box = (await map(page).boundingBox())!;
  const spot = await numberOnMap(page);
  await page.touchscreen.tap(box.x + spot.x, box.y + spot.y);
  await expect(title(page)).toContainText(/Hole \d+/);
});
/** The middle of one of the dark green number plates in a screenshot of the map. */
async function numberOnMap(page: Page): Promise<{ x: number; y: number }> {
  const png = await map(page).screenshot({ scale: 'css' });
  const { bottom } = await space(page);
  return page.evaluate(async ([data, below]) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const g = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
    g.drawImage(img, 0, 0);
    const { data: px } = g.getImageData(0, 0, img.width, img.height);
    const plate = (x: number, y: number) => {
      const i = (y * img.width + x) * 4;
      return Math.abs(px[i]! - 15) + Math.abs(px[i + 1]! - 74) + Math.abs(px[i + 2]! - 44) < 12;
    };
    let best = { x: 0, y: 0, n: 0 };
    for (let y = 80; y < img.height - below; y += 2)
      for (let x = 10; x < img.width - 80; x += 2) {
        let n = 0;
        for (let dy = -10; dy <= 10; dy += 2) for (let dx = -10; dx <= 10; dx += 2) if (plate(x + dx, y + dy)) n++;
        if (n > best.n) best = { x, y, n };
      }
    if (best.n < 30) throw new Error('No hole numbers on the map');
    return best;
  }, [png.toString('base64'), bottom] as const);
}

test('a tap measures to that spot and on to the green, in the right place', async ({ page }) => {
  await openMap(page, WANAKA, 7);
  const h = holeOf(WANAKA, 7);
  const [tee, green] = [h.line[0]!, h.green.centre];
  // A tap where the green's middle should be on the screen has to be on the middle of the green.
  await tapGround(page, WANAKA, 7, green);
  await expect(reading(page)).toContainText('On to the green');
  expect(await figure(page, 'On to the green')).toBeLessThanOrEqual(3);
  const corner = h.line[1]!;
  await tapGround(page, WANAKA, 7, corner);
  await expect.poll(() => figure(page, 'From the tee')).toBeGreaterThan(distanceM(tee, corner) - 4);
  expect(Math.abs((await figure(page, 'From the tee')) - distanceM(tee, corner))).toBeLessThan(4);
  expect(Math.abs((await figure(page, 'On to the green')) - distanceM(corner, green))).toBeLessThan(4);
  await expect(reading(page)).toContainText(/(up|down|level)/);
  await expect(page.getByRole('status').filter({ hasText: /from the tee\. Then \d+\sm to the middle of the green/ })).toBeAttached();
  await page.waitForTimeout(400);
  await shot(page, 'measured-light');
  await button(page, 'Clear').tap();
  await expect(reading(page)).toContainText('Middle');
  // Another hole starts clean.
  await tapGround(page, WANAKA, 7, corner);
  await expect(reading(page)).toContainText('On to the green');
  await button(page, 'Next hole').tap();
  await expect(reading(page)).toContainText('Middle');
});

test('no climb where heights are rough, and yards when set', async ({ page }) => {
  await openMap(page, 'cromwell-golf-club', 1, { records: theme('light', { units: 'yards' }) });
  const h = holeOf('cromwell-golf-club', 1);
  await expect(page.locator('.hole-facts')).toContainText('Rough heights');
  await expect(page.locator('.hole-facts')).toContainText(`${Math.round(h.lineLengthM / 0.9144)} yd`);
  await tapGround(page, 'cromwell-golf-club', 1, h.green.centre);
  await expect(reading(page)).toContainText('On to the green');
  await expect(reading(page)).not.toContainText(/up|down|level/);
  await button(page, 'Slopes').tap({ force: true }); // it says it is off, but still says why
  await expect(page.locator('.map-hint')).toContainText('No laser survey here, so no slope map.');
  await button(page, 'More about this hole').tap();
  await expect(page.getByRole('dialog')).toContainText('Only rough heights');
});

test('where am I: from the player on the course, from the tee anywhere else', async ({ page, context }) => {
  const h = holeOf(WANAKA, 3);
  const f = localFrame(h.line[0]!);
  const [gx, gy] = f.toXY(h.green.centre);
  const me = f.toLngLat([gx * 0.5, gy * 0.5]);
  const stop = await standAt(context, me, 5);
  await openMap(page, WANAKA, 3);
  await button(page, 'Me: show where I am').tap();
  await expect(reading(page)).toContainText('From you (±5 m)', { timeout: 15_000 });
  expect(Math.abs((await figure(page, 'Middle')) - distanceM(me, h.green.centre))).toBeLessThan(4);
  await shot(page, 'me-light');
  await button(page, 'Next hole').tap();
  const mine = page.getByRole('button', { name: 'You look to be on hole 3. Go there' });
  await expect(mine).toBeVisible();
  await page.waitForTimeout(900);
  await shot(page, 'elsewhere');
  await mine.tap();
  await expect(title(page)).toContainText('Hole 3');
  await button(page, 'Me: show where I am').tap();
  await expect(reading(page)).toContainText('From the tee');
  await stop();
  const stopAgain = await standAt(context, AUCKLAND_AIRPORT, 5);
  await button(page, 'Me: show where I am').tap();
  await expect(page.locator('.map-hint')).toContainText(/You’re \d+\skm from the course/, { timeout: 15_000 });
  await expect(reading(page)).toContainText('From the tee');
  await stopAgain();
});

test('where am I, with the whole course showing', async ({ page, context }) => {
  const h = holeOf(WANAKA, 3);
  const stop = await standAt(context, h.line[0]!, 5);
  await openMap(page, WANAKA);
  await button(page, 'Me: show where I am').tap();
  await expect(page.getByRole('img', { name: 'You are here, to within 5 m' })).toBeVisible({ timeout: 15_000 });
  await expect(title(page)).toHaveText('Wanaka Golf Club');
  await shot(page, 'me-whole');
  await page.getByRole('button', { name: 'You look to be on hole 3. Go there' }).tap();
  await expect(title(page)).toContainText('Hole 3');
  await expect(reading(page)).toContainText('From you');
  // And from a hole back out to all of it.
  await page.getByRole('button', { name: /^Hole 3/ }).tap();
  await button(page, 'Whole course').tap();
  await expect(title(page)).toHaveText('Wanaka Golf Club');
  await stop();
});

// The panel changes height with what is in it, while the map is still turning to its new view.
for (const [width, height] of [[320, 568], [390, 664]] as const) {
  test(`going from hole to hole and out to the whole course, everything lands in the clear, ${width} by ${height}`, async ({ page, context }) => {
    const me = holeOf(WANAKA, 4).line[0]!;
    const stop = await standAt(context, me, 5);
    await page.setViewportSize({ width, height });
    await openMap(page, WANAKA, 4, { photo: true, records: theme('light', { courseLook: 'photo' }) });
    await button(page, 'Me: show where I am').tap();
    const dot = page.getByRole('img', { name: 'You are here, to within 5 m' });
    await expect(dot).toBeVisible({ timeout: 15_000 });
    const landed = async (hole: number | null, how: string) => {
      await page.waitForTimeout(1200);
      const box = (await dot.boundingBox())!;
      const [x, y] = await onScreen(page, WANAKA, hole, me);
      expect.soft(Math.round(Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y)), how).toBeLessThan(5);
    };
    await landed(4, 'hole 4');
    await page.locator('.pick').tap();
    await page.getByRole('dialog').getByRole('button', { name: 'Whole course' }).tap();
    await landed(null, 'whole course, picked');
    await page.getByRole('button', { name: /^Hole 4/ }).tap();
    await landed(4, 'back to hole 4');
    await button(page, 'Next hole').tap();
    await landed(5, 'hole 5');
    await page.goto(`./#courses/${WANAKA}/map`);
    await landed(null, 'whole course, from a link');
    await stop();
  });
}

test('on a nine played twice, the 10th isn’t taken for the 1st', async ({ page, context }) => {
  const [first, tenth] = [holeOf('tokarahi-golf-club', 1), holeOf('tokarahi-golf-club', 10)];
  const stop = await standAt(context, tenth.line[0]!, 5);
  await openMap(page, 'tokarahi-golf-club', 10);
  await button(page, 'Me: show where I am').tap();
  await expect(reading(page)).toContainText('From you (±5 m)', { timeout: 15_000 });
  await expect(page.getByRole('button', { name: /^You look to be on/ })).toHaveCount(0);
  expect(distanceM(first.line[0]!, tenth.line[0]!)).toBeLessThan(15);
  await button(page, 'Next hole').tap();
  await expect(page.getByRole('button', { name: /^You look to be on hole (1|10)\. Go there/ })).toBeVisible();
  await stop();
});

test('changing look, theme and hole never builds a second map', async ({ page }) => {
  await openMap(page, WANAKA, 2);
  await canvas(page).evaluate((c) => c.setAttribute('data-first', ''));
  await button(page, 'Next hole').tap();
  await page.setViewportSize({ width: 951, height: 620 });
  await page.evaluate(() => (document.documentElement.dataset.theme = 'outdoor'));
  await page.waitForTimeout(500);
  await expect(page.locator('.map canvas[data-first]')).toHaveCount(1);
  await expect(title(page)).toContainText('Hole 3');
});

test('with the keyboard', async ({ page }) => {
  await openMap(page, WANAKA, 4);
  await page.keyboard.press('ArrowRight');
  await expect(title(page)).toContainText('Hole 5');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(title(page)).toContainText('Hole 3');
  await page.waitForTimeout(800);
  await canvas(page).focus();
  await page.keyboard.press('Enter');
  await expect(reading(page)).toContainText('On to the green');
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await expect(title(page)).toContainText('Hole 3');
  await expect(page.getByRole('region', { name: /^Map of hole 3/ })).toBeVisible();
});

test('the map comes back when the phone drops its graphics', async ({ page, watch }) => {
  watch.expected.push(/context lost|CONTEXT_LOST/i);
  await openMap(page, WANAKA, 7);
  const drop = () =>
    canvas(page).evaluate((c) => {
      c.setAttribute('data-first', '');
      (c as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
    });
  await drop();
  await expect(page.locator('.map canvas:not([data-first])')).toBeVisible();
  await drawn(page);
  // Same view as before, and it still works.
  await tapGround(page, WANAKA, 7, holeOf(WANAKA, 7).green.centre);
  await expect.poll(() => figure(page, 'On to the green')).toBeLessThanOrEqual(3);
  await shot(page, 'after-drop');
  // A phone that can't keep a map going gets told, not a map that flickers for ever.
  for (let i = 0; i < 3; i++) {
    await drop();
    await page.waitForTimeout(1200);
  }
  await expect(page.getByRole('alert')).toContainText('The map can’t be drawn right now');
  await button(page, 'Try again').tap();
  await drawn(page);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a browser that can’t draw maps still gives the distances', async ({ page, watch }) => {
  watch.expected.push(/WebGL|GPU/i);
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind.startsWith('webgl') ? null : (real as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof real;
  });
  await openMap(page, WANAKA, 7, { waitForMap: false });
  await expect(page.getByRole('alert')).toContainText('The map can’t be drawn right now');
  expect(await figure(page, 'Middle')).toBeGreaterThan(200);
  await shot(page, 'no-webgl');
});

test('nothing is drawn while nothing changes', async ({ page }) => {
  await page.addInitScript(() => {
    const g = WebGL2RenderingContext.prototype;
    const real = g.drawElements;
    const w = window as unknown as { draws: number };
    w.draws = 0;
    g.drawElements = function (...a) {
      w.draws++;
      return real.apply(this, a);
    };
  });
  await openMap(page, WANAKA, 7);
  await page.waitForTimeout(1000);
  const draws = () => page.evaluate(() => (window as unknown as { draws: number }).draws);
  const before = await draws();
  expect(before).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  expect(await draws()).toBe(before);
});

test('courses with no holes, two loops, or a spare hole', async ({ page }) => {
  await openMap(page, 'castle-hill-golf-course-9-hole-rustic');
  await expect(page.getByText('Only the outline of this course is mapped.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add holes' })).toHaveAttribute('href', /\/edit$/);
  await shot(page, 'castle-hill');
  await openMap(page, 'te-anau-golf-club');
  expect(await page.locator('.hole-grid').count()).toBeGreaterThan(1);
  await shot(page, 'te-anau');
  await openMap(page, 'otago-golf-club', 19);
  await expect(page.getByRole('button', { name: /^Hole 19/ })).toContainText('19 of 19');
});

const SIZES = { '320x568': [320, 568], '360x640': [360, 640], '382x600': [382, 600], '466x678': [466, 678], '669x902': [669, 902], '951x620': [951, 620], '852x393': [852, 393], '640x360': [640, 360] } as const;
test('fits every phone, with nothing cut off, overlapping or on the fold', async ({ page }) => {
  test.setTimeout(90_000);
  await openMap(page, WANAKA, 3, { records: theme('auto') });
  for (const [name, [width, height]] of Object.entries(SIZES)) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);
    await check(page, name);
    await shot(page, `hole3-${name}`);
  }
  // Folding and unfolding keeps what was measured.
  await canvas(page).tap({ position: { x: 150, y: 150 } });
  await expect(reading(page)).toContainText('On to the green');
  await page.setViewportSize({ width: 382, height: 600 });
  await expect(reading(page)).toContainText('On to the green');
  await page.waitForTimeout(400);
  await check(page, 'measured, 382x600');
  await page.goto('./#courses/wanaka-golf-club/map');
  for (const name of ['320x568', '951x620', '640x360'] as const) {
    await page.setViewportSize({ width: SIZES[name][0], height: SIZES[name][1] });
    await page.waitForTimeout(500);
    await check(page, `whole course, ${name}`);
    await shot(page, `whole-${name}`);
  }
});
/** Everything tappable is on the screen or in something that scrolls, is big enough, and doesn't cover anything else tappable. */
async function check(page: Page, name: string): Promise<void> {
  const problems = await page.evaluate(() => {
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
    seen.forEach((a, i) =>
      seen.slice(i + 1).forEach((b) => {
        const bottom = (x: typeof a) => Math.min(x.r.bottom, x.clip?.bottom ?? Infinity);
        if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < bottom(b) - 1 && b.r.top < bottom(a) - 1) out.push(`${a.what} overlaps ${b.what}`);
      }),
    );
    for (const el of document.querySelectorAll('.hole-board *, .map-credit, .hole-nav *')) if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth && getComputedStyle(el).textOverflow !== 'ellipsis' && !el.closest('.sr')) out.push(`cut off: ${el.className || el.textContent}`);
    return out;
  });
  expect(problems, name).toEqual([]);
}

test('slopes on the green, close up', async ({ page }) => {
  await openMap(page, WANAKA, 7, { records: theme('light') });
  await button(page, 'Slopes').tap();
  await expect(button(page, 'Slopes')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.slope-box')).toBeVisible();
  await page.waitForTimeout(1500);
  await shot(page, 'slopes-light');
  await page.setViewportSize({ width: 320, height: 568 });
  await page.waitForTimeout(500);
  await shot(page, 'slopes-320x568');
  await check(page, 'slopes, 320x568');
  await page.setViewportSize({ width: 951, height: 620 });
  await page.waitForTimeout(500);
  await check(page, 'slopes, 951x620');
  await shot(page, 'slopes-951x620');
  await button(page, 'Slopes').tap();
  await expect(page.locator('.slope-box')).toHaveCount(0);
});

test('the map stays with the course, however hard it is pushed', async ({ page }) => {
  await openMap(page, WANAKA, 7, { records: theme('light') });
  const box = (await map(page).boundingBox())!;
  await page.mouse.move(box.x + 150, box.y + 200);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 600);
  await page.waitForTimeout(800);
  for (let i = 0; i < 6; i++) {
    await page.mouse.move(box.x + 60, box.y + 120);
    await page.mouse.down();
    await page.mouse.move(box.x + 330, box.y + 480, { steps: 4 });
    await page.mouse.up();
  }
  await page.waitForTimeout(1200);
  await shot(page, 'pushed-away');
  expect(await share(page, [127, 163, 98]), 'still some of the course in view').toBeGreaterThan(0.005);
});

test('dark and bright sun', async ({ page }) => {
  await openMap(page, WANAKA, 7, { records: theme('dark') });
  await shot(page, 'hole7-dark');
  for (const t of ['outdoor'] as const) {
    await page.evaluate((x) => (document.documentElement.dataset.theme = x), t);
    await page.waitForTimeout(500);
    await shot(page, `hole7-${t}`);
  }
});

test('details in words, everything the map shows', async ({ page }) => {
  await openMap(page, WANAKA, 7);
  await button(page, 'More about this hole').tap();
  await settled(page);
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText('Bends left');
  await expect(sheet).toContainText('Tee to green');
  await expect(sheet).toContainText('Water not mapped');
  await expect(sheet).toContainText('© OpenStreetMap contributors, ODbL');
  await expect(sheet.getByRole('link', { name: 'Fix this hole' })).toHaveAttribute('href', new RegExp('/edit/'));
  await shot(page, 'details');
});

test('water is only across the hole where you have to hit over it', async ({ page }) => {
  await openMap(page, 'clearwater-golf-club', 13);
  await button(page, 'More about this hole').tap();
  const water = page.getByRole('dialog').locator('.fact', { hasText: /^Water/ });
  // The lake comes over the hole after the tee, and a creek runs all down the right and round behind.
  await expect(water).toContainText('Across the hole, 41 to 124 m from the tee');
  await expect(water).toContainText('Right, 0 to 395 m from the tee');
});

test('how smoothly it moves on a slow phone', async ({ page }, info) => {
  test.skip(info.project.name !== 'pixel');
  await openMap(page, WANAKA, 7);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Performance.enable');
  const busy = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ScriptDuration')!.value * 1000;
  await page.evaluate(() => {
    const w = window as unknown as { frames: number[] };
    w.frames = [];
    let last = performance.now();
    const tick = (t: number) => {
      w.frames.push(t - last);
      last = t;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const before = await busy();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 150, y: 200 }] });
  for (let i = 0; i < 60; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 150 + 100 * Math.sin(i / 8), y: 200 + 100 * Math.sin(i / 11) }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const after = await busy();
  const frames = await page.evaluate(() => (window as unknown as { frames: number[] }).frames.slice(1));
  const sorted = [...frames].sort((a, b) => a - b);
  const at = (q: number) => Math.round(sorted[Math.floor(q * (sorted.length - 1))]!);
  console.log(`MAP FRAMES panning, 4x slower CPU, software graphics: ${frames.length} frames, middle ${at(0.5)} ms, 95% under ${at(0.95)} ms, worst ${at(1)} ms. Scripts alone: ${((after - before) / frames.length).toFixed(1)} ms a frame`);
});


/** One flat colour, as a tile. */
const flat = async (r: number, g: number, b: number): Promise<Buffer> => (await import('sharp')).default({ create: { width: 256, height: 256, channels: 3, background: { r, g, b } } }).webp().toBuffer();
/** The share of the map that is close to a colour. */
const share = async (page: Page, want: [number, number, number]): Promise<number> => {
  const { data, info } = await (await import('sharp')).default(await map(page).screenshot({ scale: 'css' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  for (let i = 0; i < data.length; i += 3) if (Math.abs(data[i]! - want[0]) + Math.abs(data[i + 1]! - want[1]) + Math.abs(data[i + 2]! - want[2]) < 40) n++;
  return n / (info.width * info.height);
};

test('sharper photos with the player’s own LINZ key, and no fuss when the key has run out', async ({ page, watch, context }) => {
  watch.expected.push(/basemaps\.linz\.govt\.nz/, /status of 400/);
  const key = 'c01FAKE0FAKE0FAKE0FAKE0FAK';
  let answer: 'photo' | 'expired' = 'photo';
  const asked: URL[] = [];
  const tile = await flat(200, 40, 160);
  await page.route('https://basemaps.linz.govt.nz/**', (route) => {
    asked.push(new URL(route.request().url()));
    return answer === 'photo' ? route.fulfill({ contentType: 'image/webp', body: tile, headers: { 'access-control-allow-origin': '*' } }) : route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' } });
  });
  const extras = { records: theme('light', { courseLook: 'photo', linzKey: key }) };
  await openMap(page, WANAKA, 7, extras);
  await expect.poll(() => share(page, [200, 40, 160])).toBeGreaterThan(0.2);
  expect(asked.length).toBeGreaterThan(0);
  for (const u of asked) {
    expect(u.pathname).toMatch(/^\/v1\/tiles\/aerial\/WebMercatorQuad\/\d+\/\d+\/\d+\.webp$/);
    expect(u.searchParams.get('api')).toBe(key);
  }
  await expect(page.locator('.map-credit')).toContainText('LINZ, CC BY 4.0');
  // No signal: back to what is on the phone, with nothing asked for.
  await context.setOffline(true);
  await expect.poll(() => share(page, [200, 40, 160])).toBeLessThan(0.01);
  await context.setOffline(false);

  answer = 'expired';
  asked.length = 0;
  await openMap(page, WANAKA, 8, extras);
  await expect(title(page)).toContainText('Hole 8');
  await page.waitForTimeout(1500);
  const before = asked.length;
  await button(page, 'Next hole').tap();
  await page.waitForTimeout(1200);
  expect(asked.length - before, 'stops asking with a dead key').toBeLessThan(10);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('works with no signal, letters and all', async ({ page, context }) => {
  await openMap(page, WANAKA);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await drawn(page);
  await context.setOffline(true);
  await page.reload();
  await drawn(page);
  await numberOnMap(page);
  // Yellow figures on the plates: the phone drew them itself.
  expect(await share(page, [255, 214, 10])).toBeGreaterThan(0.0003);
  await shot(page, 'offline');
  await page.getByRole('button', { name: /^Hole 5/ }).tap();
  await expect(title(page)).toContainText('Hole 5');
  await context.setOffline(false);
});

/** The share of the map with no photo on it: the exact plain colour behind it, in solid blocks. Dark trees come close, but not to every pixel. */
const bare = async (page: Page): Promise<number> => {
  const { data, info } = await (await import('sharp')).default(await map(page).screenshot({ scale: 'css' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const plain = (x: number, y: number) => [58, 62, 58].every((c, i) => Math.abs(data[(y * info.width + x) * 3 + i]! - c) <= 1);
  let n = 0;
  for (let y = 0; y + 6 < info.height; y += 6) for (let x = 0; x + 6 < info.width; x += 6) if (plain(x, y) && plain(x + 5, y) && plain(x, y + 5) && plain(x + 5, y + 5)) n++;
  return (n * 36) / (info.width * info.height);
};
test('the aerial photo: outlines, credits, and swapping looks with no gap', async ({ page }) => {
  const records = { records: theme('light', { courseLook: 'photo' }), photo: true };
  await openMap(page, 'queenstown-golf-club', 3, records);
  await expect(page.locator('.map-credit')).toContainText('© OpenStreetMap contributors, ODbL');
  await expect(page.locator('.map-credit')).toContainText(/· Photo 20\d\d: LINZ, .*CC BY 4\.0$/);
  expect(await bare(page), 'photo everywhere').toBeLessThan(0.12);
  await shot(page, 'photo-queenstown3');
  const swap = async (name: string) => {
    await button(page, name).tap();
    for (let i = 0; i < 4; i++) expect(await bare(page), `${name}, moment ${i}`).toBeLessThan(0.14);
    await page.waitForTimeout(500);
  };
  await swap('Show the drawn map');
  expect(await share(page, [127, 163, 98])).toBeGreaterThan(0.2);
  await expect(page.locator('.map-credit')).not.toContainText('LINZ');
  await swap('Show the aerial photo');
  expect(await share(page, [127, 163, 98])).toBeLessThan(0.1);
  await page.reload();
  await drawn(page);
  await expect(page.locator('.map-credit')).toContainText('LINZ'); // remembered

  // Closest photos are only near greens and tees. In between, the ones above stretch with no blank squares.
  const [x, y] = await onScreen(page, 'queenstown-golf-club', 3, holeOf('queenstown-golf-club', 3).line[1]!);
  await page.mouse.move(x, y);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -500);
  await page.waitForTimeout(1500);
  expect(await bare(page), 'no blank squares').toBeLessThan(0.01);
  await shot(page, 'photo-closest');
});

test('photos of the other two courses', async ({ page }) => {
  await openMap(page, WANAKA, 7, { records: theme('auto', { courseLook: 'photo' }), photo: true });
  await shot(page, 'photo-wanaka7');
  await tapGround(page, WANAKA, 7, holeOf(WANAKA, 7).line[1]!);
  await page.waitForTimeout(400);
  await shot(page, 'photo-measured');
  await button(page, 'Clear').tap();
  await button(page, 'Slopes').tap();
  await page.waitForTimeout(1800);
  await shot(page, 'photo-slopes');
  await page.setViewportSize({ width: 951, height: 620 });
  await page.goto('./#courses/wanaka-golf-club/map');
  await page.waitForTimeout(1200);
  await shot(page, 'photo-whole-951');
});

test('a long course on a small phone still has its photo', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openMap(page, WANAKA, undefined, { records: theme('light', { courseLook: 'photo' }), photo: true });
  await page.waitForTimeout(600);
  const [x, y] = await onScreen(page, WANAKA, null, packOf(WANAKA).centre);
  const { data } = await (await import('sharp')).default(await page.screenshot({ scale: 'css', clip: { x: x - 15, y: y - 15, width: 30, height: 30 } })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let plain = 0;
  for (let i = 0; i < data.length; i += 3) if ([58, 62, 58].every((c, k) => Math.abs(data[i + k]! - c) <= 1)) plain++;
  expect(plain / (data.length / 3), 'share with no photo').toBeLessThan(0.1);
  await shot(page, 'photo-whole-320x568');
});

test('a change made elsewhere shows on the open map, without starting it again', async ({ page, context }) => {
  const ground: [number, number, number] = [42, 111, 176]; // water
  await openMap(page, WANAKA, 7, { records: theme('light') });
  await canvas(page).evaluate((c) => c.setAttribute('data-first', ''));
  expect(await share(page, ground)).toBeLessThan(0.001);
  const f = localFrame(holeOf(WANAKA, 7).line[1]!);
  const ring = [[-40, -40], [40, -40], [40, 40], [-40, 40], [-40, -40]].map((p) => f.toLngLat(p as [number, number]));
  const change: Change = { field: 'shape', target: 'user:pond', value: { kind: 'water', geometry: { type: 'Polygon', coordinates: [ring] } } };
  const backup: Backup = {
    app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), bags: [], clubs: [], scorecards: [], myCourses: [], rounds: [], roundEvents: [], ranges: [],
    settings: { ...DEFAULT_SETTINGS, activeBagId: 'bag' },
    courseEdits: [{ ...change, id: editId(WANAKA, change), courseId: WANAKA, updatedAt: Date.now() }],
  };
  // Another tab of the app loads a backup with a pond in it.
  const other = await context.newPage();
  await other.goto('./#settings');
  await openSettings(other, 'Backup');
  await loadBackup(other, { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(other.getByText('Backup loaded.')).toBeVisible();
  await page.bringToFront();
  await expect.poll(() => share(page, ground)).toBeGreaterThan(0.01);
  await expect(page.locator('.map canvas[data-first]')).toHaveCount(1);
  await expect(title(page)).toContainText('Hole 7');
  await button(page, 'More about this hole').tap();
  await expect(page.getByRole('dialog')).toContainText('Water');
  await expect(page.getByRole('dialog')).not.toContainText('Water not mapped');
});
