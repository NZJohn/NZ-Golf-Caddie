/** The steps a golfer takes on the course screens. */
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { button, expect, heading } from './golfer.ts';

export const WANAKA = { latitude: -44.69, longitude: 169.14, accuracy: 12 };

/** Opens the app somewhere with a bag already saved, to skip the first-run screens. */
export async function startWithBag(page: Page, hash: string, settings: Record<string, unknown> = {}): Promise<void> {
  await page.goto('./');
  await expect(heading(page, 'What’s in your bag?')).toBeVisible();
  await page.evaluate(
    (more) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('golf-caddie');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const t = open.result.transaction(['bags', 'settings'], 'readwrite');
          t.objectStore('bags').put({ id: 'b1', name: 'My bag', handicap: null, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 });
          t.objectStore('settings').put({ id: 'app', activeBagId: 'b1', ...more });
          t.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    settings,
  );
  await page.goto(`./?again#${hash}`);
}
export async function standAt(context: BrowserContext, where: { latitude: number; longitude: number; accuracy: number }): Promise<void> {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(where);
}
export const searchBox = (page: Page): Locator => page.getByRole('searchbox', { name: 'Search courses' });
/** Links to courses, whichever group they are in. */
export const courseLinks = (within: Page | Locator): Locator => within.locator('.course > a');
export const groupOf = (page: Page, title: string): Locator => page.locator('section').filter({ has: page.getByRole('heading', { name: title, exact: true, level: 2 }) });
export const star = (within: Page | Locator, course: string): Locator => within.getByRole('button', { name: `Favourite, ${course}` });

/** From a course's screen. */
export async function download(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Download/ }).tap();
  await expect(page.getByRole('main').last().getByRole('link', { name: 'Map', exact: true })).toBeVisible({ timeout: 15_000 });
  // The photo comes last, or says why it didn't.
  await expect(page.getByRole('progressbar')).toHaveCount(0, { timeout: 15_000 });
}
export const holeRow = (page: Page, n: number): Locator => page.getByRole('link', { name: new RegExp(`^Hole ${n},`) });
export { button };
