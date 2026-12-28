/** Puts courses on the phone without going through the screens that normally do it, so tests of one screen don't break with another. */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { CoursePack } from '../src/course/types.ts';

export const packOf = (id: string): CoursePack => JSON.parse(readFileSync(new URL(`../data/courses/${id}.json`, import.meta.url), 'utf8')) as CoursePack;
export const holeOf = (id: string, number: number) => packOf(id).holes.find((h) => h.number === number)!;

/** A golfer with a bag, and this course already downloaded. */
export async function putCourse(page: Page, id: string, records: Record<string, object[]> = {}): Promise<void> {
  await page.goto('./');
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.evaluate(
    async ([courseId, extra]) => {
      const bytes = async (path: string) => {
        const res = await fetch(path);
        return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
      };
      const pack = (await (await fetch(`courses/${courseId}.json`)).json()) as CoursePack;
      const terrain = pack.terrain && (await bytes(`courses/${pack.terrain.file}`));
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const r = indexedDB.open('golf-caddie');
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error);
      });
      const rows: Record<string, object[]> = {
        bags: [{ id: 'bag', name: 'My bag', handicap: null, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 }],
        packs: [{ id: courseId, pack, version: 'test', photoVersion: null, bytes: 1, downloadedAt: 1 }],
        packFiles: terrain ? [{ id: `${courseId}/terrain`, courseId, bytes: terrain }] : [],
      };
      for (const [table, more] of Object.entries(extra)) rows[table] = [...(rows[table] ?? []), ...more];
      await new Promise<void>((ok, no) => {
        const t = db.transaction(Object.keys(rows), 'readwrite');
        for (const [table, list] of Object.entries(rows)) for (const row of list) t.objectStore(table).put(row);
        t.oncomplete = () => ok();
        t.onerror = () => no(t.error);
      });
      db.close();
    },
    [id, records] as const,
  );
}

/** Straight to the map of a hole, or of the whole course. */
export async function openMap(page: Page, id: string, hole?: number, records: Record<string, object[]> = {}): Promise<void> {
  await putCourse(page, id, records);
  await page.goto(`./#courses/${id}/map${hole ? `/${encodeURIComponent(holeOf(id, hole).id)}` : ''}`);
  await page.reload();
  await drawn(page);
}
/** Wait until the map has finished drawing. */
export async function drawn(page: Page): Promise<void> {
  await page.locator('.map[data-ready]').waitFor();
  await page.waitForTimeout(600);
}
