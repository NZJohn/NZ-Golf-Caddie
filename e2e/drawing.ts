/** Using the course editor's map as a golfer does: tapping, dragging the photo under the cross, pressing the big button. */
import { expect, type CDPSession, type Page } from '@playwright/test';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import { button } from './golfer.ts';
import { drawn, holeOf, putCourse } from './on-course.ts';

export async function openEditor(page: Page, id: string, hole?: number, extras: Parameters<typeof putCourse>[2] = {}): Promise<void> {
  await putCourse(page, id, extras);
  await page.goto(`./#courses/${id}/edit${hole ? `/${encodeURIComponent(holeOf(id, hole).id)}` : ''}`);
  await page.reload();
  await drawn(page);
}

export interface CrossNow {
  at: LngLat;
  /** Metres to a pixel. */
  scale: number;
  turn: number;
}
export async function crossNow(page: Page): Promise<CrossNow> {
  const d = await page.locator('.cross').evaluate((el) => ({ ...(el as unknown as SVGElement).dataset }));
  return { at: d.at!.split(',').map(Number) as LngLat, scale: Number(d.scale), turn: Number(d.turn) };
}
/** Where a place is on the screen, from where the cross is. */
export async function onScreen(page: Page, p: LngLat): Promise<{ x: number; y: number; dx: number; dy: number }> {
  const c = await crossNow(page);
  const box = (await page.locator('.cross').boundingBox())!;
  const [e, n] = localFrame(c.at).toXY(p);
  const a = (c.turn * Math.PI) / 180;
  const dx = (e * Math.cos(a) - n * Math.sin(a)) / c.scale;
  const dy = -(e * Math.sin(a) + n * Math.cos(a)) / c.scale;
  return { x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 + dy, dx, dy };
}
/** Slide a finger over the map. Ends slowly, so the map doesn't glide on. */
export async function dragBy(page: Page, cdp: CDPSession, dx: number, dy: number): Promise<void> {
  const box = (await page.locator('.cross').boundingBox())!;
  const x = box.x + box.width / 2 - dx / 2;
  const y = box.y + box.height / 2 - dy / 2;
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: [number, number]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  await send('touchStart', [x, y]);
  // The map waits for a few pixels before it takes a touch as a drag, and those don't count.
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    await send('touchMove', [x + (dx * i) / steps, y + (dy * i) / steps]);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(120);
  await send('touchMove', [x + dx, y + dy]);
  await send('touchEnd');
  await page.waitForTimeout(60);
}
/** Brings a place under the cross with a tap near it and then drags, until it is within `px` pixels. */
export async function aim(page: Page, p: LngLat, px = 2): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const map = (await page.locator('.ed-map').boundingBox())!;
  let s = await onScreen(page, p);
  const inside = s.x > map.x + 20 && s.x < map.x + map.width - 80 && s.y > map.y + 70 && s.y < map.y + map.height - 40;
  if (inside && Math.hypot(s.dx, s.dy) > 60) {
    await page.touchscreen.tap(s.x, s.y);
    await page.waitForTimeout(650);
  }
  for (let i = 0; i < 40; i++) {
    s = await onScreen(page, p);
    const d = Math.hypot(s.dx, s.dy);
    if (d <= px) break;
    const k = Math.min(1, 140 / d);
    await dragBy(page, cdp, -s.dx * k, -s.dy * k);
  }
  await cdp.detach();
  expect(Math.hypot(s.dx, s.dy), 'the cross got there').toBeLessThanOrEqual(px);
}
/** Aim, then press the big button. */
export async function placeAt(page: Page, p: LngLat, action: string | RegExp = 'Place here'): Promise<void> {
  await aim(page, p);
  const main = page.locator('.ed-main');
  if ((await main.innerText()) === 'Zoom in here first') {
    await main.tap();
    await page.waitForTimeout(400);
    await aim(page, p);
  }
  await main.filter({ hasText: action }).tap();
}
/** The player's changes as they are stored. */
export const editsOf = (page: Page): Promise<{ id: string; field: string; target: string; value: never; key?: string }[]> =>
  page.evaluate(
    () =>
      new Promise((ok, no) => {
        const r = indexedDB.open('golf-caddie');
        r.onerror = () => no(r.error);
        r.onsuccess = () => {
          const all = r.result.transaction('courseEdits').objectStore('courseEdits').getAll();
          all.onsuccess = () => {
            ok(all.result as never);
            r.result.close();
          };
        };
      }),
  );
export const tile = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) });
export const undo = (page: Page) => page.getByRole('button', { name: /^Undo/ });
export const redo = (page: Page) => page.getByRole('button', { name: /^Redo/ });
export const said = (page: Page, text: string) => expect(page.locator('.ed-said')).toHaveText(text);
export const allHoles = (page: Page) => button(page, 'All holes');
/** A spot so many metres right of and past a place, looking the way the hole is played. */
export function beside(from: LngLat, to: LngLat, right: number, on: number): LngLat {
  const f = localFrame(from);
  const [x, y] = f.toXY(to);
  const d = Math.hypot(x, y);
  const [ux, uy] = [x / d, y / d];
  return f.toLngLat([ux * on + uy * right, uy * on - ux * right]);
}
