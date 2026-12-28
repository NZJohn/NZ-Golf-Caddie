/** Getting a round under way, and finding it again. */
import type { Page } from '@playwright/test';
import type { Round } from '../src/round/types.ts';
import { forecast } from './forecast.ts';
import { button, choose, expect, heading, test, turn } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { putCourse } from './on-course.ts';
import { shot } from './shots.ts';

const WANAKA = 'wanaka-golf-club';
const FIRST_TEE: [number, number] = [169.1410588, -44.6970097];

const saved = (page: Page): Promise<Round[]> =>
  page.evaluate(
    () =>
      new Promise((ok, no) => {
        const open = indexedDB.open('golf-caddie');
        open.onerror = () => no(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('rounds').objectStore('rounds').getAll();
          all.onsuccess = () => {
            open.result.close();
            ok(all.result as Round[]);
          };
        };
      }),
  );
const start = (page: Page) => button(page, 'Start round');
const link = (page: Page, name: string | RegExp) => page.getByRole('main').getByRole('link', { name });
const playing = (page: Page) => expect(page).toHaveURL(/#play\/[0-9a-f-]{36}$/);
/** Closes the app and opens it from its icon. */
async function openAgain(page: Page): Promise<void> {
  await page.goto('about:blank');
  await page.goto('./');
}

test('at the course: three taps from opening the app to the first tee', async ({ page, context, watch }) => {
  await forecast(context, watch);
  await standAt(context, FIRST_TEE);
  await putCourse(page, WANAKA, { photo: true });
  await openAgain(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Play' }).tap();
  const here = link(page, /^Wānaka Golf Club|^Wanaka Golf Club/);
  await expect(here).toBeVisible();
  await shot(page, `home-near-${test.info().project.name}`);
  await here.tap();
  await expect(start(page)).toBeVisible();
  await expect(page.getByText('Good to about')).toBeVisible();
  await expect(page.getByText(/km\/h from the west/)).toBeVisible();
  await shot(page, `new-round-${test.info().project.name}`);
  await start(page).tap();
  await playing(page);

  const [round, ...others] = await saved(page);
  expect(others).toEqual([]);
  expect(round).toMatchObject({ courseId: WANAKA, format: 'stroke', competition: false, practice: false, finishedAt: null });
  expect(round!.holes.map((h) => h.number)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
  expect(round!.players).toMatchObject([{ name: 'Me', me: true, handicapIndex: null }]);

  // From now on the app opens on it, with no taps.
  await openAgain(page);
  await playing(page);
  await page.goto('./#play');
  await expect(link(page, 'Resume')).toBeVisible();
  await expect(page.getByText('Hole 1')).toBeVisible();
  await shot(page, `home-going-${test.info().project.name}`);
});

test('anywhere else: search for a course, and it downloads by itself', async ({ page, context, watch }) => {
  await forecast(context, watch, 'down');
  await putCourse(page, WANAKA);
  await page.goto('./#play');
  await expect(heading(page, 'Play')).toBeVisible();
  await shot(page, `home-empty-${test.info().project.name}`);
  await link(page, 'Start a round').tap();
  await expect(heading(page, 'Which course?')).toBeVisible();
  await shot(page, `pick-${test.info().project.name}`);
  await page.getByRole('searchbox').fill('te anau');
  watch.expected.push(/photo/); // only two courses have one here
  await link(page, /^Te Anau/).first().tap();
  await expect(start(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('None yet. You can type the wind in')).toBeVisible();
  await page.getByText('Before you start').scrollIntoViewIfNeeded();
  await shot(page, `checks-${test.info().project.name}`);
  await start(page).tap();
  await playing(page);
  expect((await saved(page))[0]!.holes).toHaveLength(18);
});
