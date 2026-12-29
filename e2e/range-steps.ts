/** Range sessions put straight onto the phone, and the taps of someone at the range. */
import type { Locator, Page } from '@playwright/test';
import { isRangeSession } from '../src/range/check.ts';
import type { RangeSession, RangeShot } from '../src/range/types.ts';
import { courseBag } from './bag.ts';
import { expect } from './golfer.ts';
import { rows } from './play-steps.ts';

const NAMES: Record<string, string> = { driver: 'Driver', '5i': '5-iron', '7i': '7-iron', '8i': '8-iron', pw: 'Pitching wedge', sw: 'Sand wedge' };
/** Balls with one club, half a minute apart. */
export const balls = (clubId: string, far: number[], from: number, more: Partial<RangeShot> = {}): RangeShot[] =>
  far.map((carryM, i) => ({ id: `${clubId}${more.size ?? ''}${i}`, at: from + i * 30_000, clubId, clubName: NAMES[clubId]!, size: 'full', carryM, rightM: null, side: (['straight', 'right', 'left', 'straight', 'right'] as const)[i % 5]!, mishit: false, ...more }));
/** A good half hour: a 7-iron that is shorter than the bag says, an 8-iron that isn't, and some with too few balls. */
export function session(id: string, more: Partial<RangeSession> = {}): RangeSession {
  const at = more.startedAt ?? Date.now() - 45 * 60_000;
  const m = 60_000;
  return {
    id, bagId: 'bag', startedAt: at, finishedAt: at + 40 * m, ballShare: 0.05, tempC: null, altitudeM: null, wind: null, note: '', updatedAt: at + 40 * m,
    shots: [
      ...balls('sw', [44, 48, 46, 47, 45, 49, 46, 47, 45], at, { size: 'threeQuarter' }),
      ...balls('8i', [112, 116, 115, 110, 118, 113, 114, 117, 113, 116], at + 6 * m),
      ...balls('7i', [109, 114, 112, 116, 111, 113, 108, 115, 112, 113, 110, 114], at + 12 * m),
      { ...balls('7i', [60], at + 19 * m, { mishit: true })[0]!, id: 'topped' },
      ...balls('5i', [140, 146, 138, 143, 150], at + 22 * m),
      ...balls('driver', [185, 210, 196], at + 28 * m),
    ],
    ...more,
  };
}
/** Straight into the database, behind the app's back. */
export const put = (page: Page, records: Record<string, object[]>): Promise<void> =>
  page.evaluate(async (all) => {
    const db = await new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open('golf-caddie');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    await new Promise<void>((ok, no) => {
      const t = db.transaction(Object.keys(all), 'readwrite');
      for (const [table, list] of Object.entries(all)) for (const row of list) t.objectStore(table).put(row);
      t.oncomplete = () => ok();
      t.onerror = () => no(t.error);
    });
    db.close();
  }, records);
/** A golfer with a full bag, and these on the phone. */
export async function putRange(page: Page, ranges: RangeSession[], settings: object = {}): Promise<void> {
  await page.goto('./');
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  const clubs = courseBag().map((c) => (c.id === 'sw' ? { ...c, threeQuarter: { metres: 62, estimate: true }, half: { metres: 49, estimate: true } } : c));
  await put(page, {
    bags: [{ id: 'bag', name: 'My bag', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 }],
    clubs,
    settings: [{ id: 'app', activeBagId: 'bag', ...settings }],
    ranges,
  });
  await page.goto('./#bag/range');
  await page.reload();
}
/** What is kept, each fit for a backup as well: one that isn't would make the whole file unreadable. */
export async function kept(page: Page): Promise<RangeSession[]> {
  const all = await rows<RangeSession>(page, 'ranges');
  for (const s of all) if (!isRangeSession(JSON.parse(JSON.stringify(s)))) throw new Error(`A backup with this in it couldn’t be read: ${JSON.stringify(s)}`);
  return all;
}

const main = (page: Page): Locator => page.getByRole('main');
export const key = (page: Page, name: string): Locator => main(page).getByRole('button', { name, exact: true });
/** The number on the board. */
export const typed = (page: Page): Locator => page.locator('.range-far');
export async function type(page: Page, metres: number): Promise<void> {
  for (const digit of String(metres)) await key(page, digit).tap();
  await expect(typed(page)).toContainText(String(metres));
}
/** Nobody hits two within this long, and the app takes a second tap in the same place sooner than that for a bounce. */
const BETWEEN = 750;
export async function hit(page: Page, metres: number, how: 'Left' | 'Straight' | 'Right' | 'Mishit' | 'Just save'): Promise<void> {
  if (metres) await type(page, metres);
  await key(page, how).tap();
  await expect(typed(page)).toContainText('–');
  await page.waitForTimeout(BETWEEN);
}
export async function pickClub(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: /Change club$/ }).tap();
  const sheet = page.getByRole('dialog', { name: 'Which club?' });
  await page.waitForTimeout(600); // the sheet takes a tap in the same place sooner than this for a bounce
  await sheet.getByRole('button', { name: new RegExp(`^${name}(\\d+ balls?)?$`) }).tap();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('.range-club')).toContainText(name.replace(/ (half|¾)$/, ''));
}
