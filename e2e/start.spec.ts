/** Getting a round under way, and finding it again. */
import type { Page } from '@playwright/test';
import type { Round } from '../src/round/types.ts';
import { forecast } from './forecast.ts';
import { button, choose, closeSheet, expect, heading, settled, test, turn } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { putCourse } from './on-course.ts';
import { shot } from './shots.ts';

const WANAKA = 'wanaka-golf-club';
const FIRST_TEE: [number, number] = [169.1410588, -44.6970097];
const NO_PHOTO = [/404.*\/photos\//, /Failed to load resource.*404/]; // only two courses have one in the tests
test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/)); // a round opens on its map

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
            ok((all.result as Round[]).sort((a, b) => b.startedAt - a.startedAt));
          };
        };
      }),
  );
const start = (page: Page) => button(page, 'Start round');
const link = (page: Page, name: string | RegExp) => page.getByRole('main').getByRole('link', { name });
const row = (page: Page, name: string) => page.getByRole('main').getByRole('button', { name: new RegExp(`^${name}`) });
const playing = (page: Page) => expect(page).toHaveURL(/#play\/[0-9a-f-]{36}$/);
const pick = (page: Page, label: string, option: string) => page.getByRole('combobox', { name: label, exact: true }).selectOption({ label: option });
/** Closes the app and opens it from its icon. */
async function openAgain(page: Page, at = ''): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`./${at}`);
}
const photo = async (page: Page, name: string) => {
  await settled(page);
  await shot(page, `${name}-${test.info().project.name}`);
};

test('at the course: three taps from opening the app to the first tee', async ({ page, context, watch }) => {
  await forecast(context, watch);
  await standAt(context, FIRST_TEE);
  await putCourse(page, WANAKA, { photo: true });
  await openAgain(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Play' }).tap();
  await link(page, /^Wanaka Golf Club/).tap();
  await expect(start(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Good to about')).toBeVisible();
  await expect(page.getByText('12 km/h from the west. 16 °C. Fetched just now.')).toBeVisible();
  await photo(page, 'new-round');
  await start(page).tap();
  await playing(page);

  const [round, ...others] = await saved(page);
  expect(others).toEqual([]);
  expect(round).toMatchObject({ courseId: WANAKA, format: 'stroke', net: false, competition: false, practice: false, finishedAt: null, bagId: 'bag' });
  expect(round!.holes.map((h) => h.number)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
  expect(round!.players).toMatchObject([{ name: 'Me', me: true, handicapIndex: null }]);
  expect(round!.cards).toMatchObject([{ tee: 'White', gender: 'men' }]);

  // From now on the app opens on it, with no taps, until it is finished.
  await openAgain(page);
  await playing(page);
  await openAgain(page, '#courses'); // unless they were on their way somewhere else
  await expect(heading(page, 'Courses')).toBeVisible();
  await page.goto('./#play');
  await expect(link(page, 'Resume')).toBeVisible();
  await expect(page.getByText('Hole 1', { exact: true })).toBeVisible();
  await photo(page, 'home-going');
  await button(page, 'Finish this round').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Finish', exact: true }).tap();
  await expect(link(page, 'Resume')).toHaveCount(0);
  await expect(link(page, /^Wanaka Golf Club.*Today/s).last()).toBeVisible();
  await openAgain(page);
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Shot' })).toHaveAttribute('aria-current', 'page');
});

test('anywhere else: search for a course, and it downloads by itself', async ({ page, context, watch }) => {
  const sky = await forecast(context, watch, 'down');
  watch.expected.push(...NO_PHOTO);
  await putCourse(page, WANAKA);
  await page.goto('./#play');
  await expect(heading(page, 'Play')).toBeVisible();
  await photo(page, 'home-empty');
  await link(page, 'Start a round').tap();
  await expect(heading(page, 'Which course?')).toBeVisible();
  await photo(page, 'pick');
  await page.getByRole('searchbox').fill('te anau');
  await link(page, /^Te Anau/).first().tap();
  await expect(start(page)).toBeVisible({ timeout: 15_000 });
  // Only what the forecast needs is sent: the course to the nearest kilometre or so.
  await expect.poll(() => sky.asked.length).toBeGreaterThan(0);
  expect(sky.asked[0]!.search).toContain('latitude=-45.44&longitude=167.70&');
  // What is missing is said, and stops nothing.
  await expect(page.getByText('None yet. You can type the wind in')).toBeVisible();
  await expect(page.getByText('Holes 9 to 12 aren’t on the map')).toBeVisible();
  await page.getByText('Before you start').evaluate((el) => el.scrollIntoView());
  await photo(page, 'checks');
  sky.say({ kmh: 30, gust: 55, from: 350 });
  await button(page, 'Try again').tap();
  await expect(page.getByText('30 km/h from the north, gusts to 55.')).toBeVisible();
  await start(page).tap();
  await playing(page);
  expect((await saved(page))[0]!.holes).toHaveLength(18);
});

test('a Stableford foursome off the back nine, and the next round remembers everyone', async ({ page, context, watch }) => {
  await forecast(context, watch);
  await putCourse(page, WANAKA);
  await page.goto(`./#play/new/${WANAKA}`);
  await choose(page, 'Holes', 'Back 9');
  await pick(page, 'Start on', 'Hole 12');
  await pick(page, 'Format', 'Stableford');
  await turn(page, 'Count handicaps', true);
  await expect(page.getByText('No handicap yet for Me')).toBeVisible();

  await row(page, 'Me').tap();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Rangi');
  await sheet.getByRole('textbox', { name: 'Handicap index' }).fill('18.4');
  await expect(sheet.getByText('this card has no slope and rating')).toBeVisible();
  await photo(page, 'player');
  await closeSheet(page);
  await expect(row(page, 'Rangi')).toContainText('White, men · about 18 strokes');

  for (const [name, tee] of [['Ana', 'Yellow, women'], ['Tui', 'White, men'], ['Hemi', 'Blue, men']] as const) {
    await button(page, 'Add a player').tap();
    await sheet.getByRole('textbox', { name: 'Name' }).fill(name);
    await sheet.getByRole('combobox', { name: 'Tees' }).selectOption({ label: tee });
    if (name === 'Tui') {
      await sheet.getByRole('textbox', { name: 'Handicap index' }).fill('2');
      await sheet.getByRole('switch', { name: 'Plus handicap' }).tap();
    }
    if (name === 'Hemi') for (let i = 0; i < 3; i++) await sheet.getByRole('button', { name: 'More strokes over 18 holes' }).tap();
    await closeSheet(page);
  }
  await expect(button(page, 'Add a player')).toHaveCount(0);
  // Off to check something and back: nothing is lost.
  await page.reload();
  await expect(row(page, 'Ana')).toContainText('Yellow, women · no handicap');
  await expect(row(page, 'Tui')).toContainText('+2 strokes');
  await photo(page, 'foursome');
  await row(page, 'Ana').tap();
  await button(page, 'Take Ana out').tap();
  await expect(row(page, 'Ana')).toHaveCount(0);
  await button(page, 'Undo').tap();
  await expect(row(page, 'Ana')).toBeVisible();
  await start(page).tap();
  await playing(page);

  const [round] = await saved(page);
  expect(round!.holes.map((h) => h.number)).toEqual([12, 13, 14, 15, 16, 17, 18, 10, 11]);
  expect(round!.format).toBe('stableford');
  expect(round!.net).toBe(true);
  expect(round!.players.map((p) => [p.name, p.me, p.gender, p.handicapIndex, p.courseHandicap])).toEqual([
    ['Rangi', true, 'men', 18.4, 18],
    ['Ana', false, 'women', null, null],
    ['Tui', false, 'men', -2, -2],
    ['Hemi', false, 'men', null, 3],
  ]);
  expect(round!.cards.map((c) => `${c.tee}, ${c.gender}`)).toEqual(['White, men', 'Yellow, women', 'Blue, men']);
  expect(round!.cards.every((c) => c.holes.length === 18)).toBe(true);

  // Another one while that is going has to finish it first.
  await page.goto(`./#play/new/${WANAKA}`);
  await expect(row(page, 'Rangi')).toContainText('about 18 strokes');
  await expect(page.getByRole('combobox', { name: 'Format' })).toHaveValue('stableford');
  await button(page, 'Add a player').tap();
  await photo(page, 'regulars');
  await sheet.getByRole('button', { name: 'Ana', exact: true }).tap();
  await expect(row(page, 'Ana')).toContainText('Yellow, women');
  await start(page).tap();
  await expect(page.getByRole('alertdialog')).toContainText('Wanaka Golf Club isn’t finished');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Finish it' }).tap();
  await playing(page);
  const [second, first, ...more] = await saved(page);
  expect(more).toEqual([]);
  expect([second!.finishedAt, second!.players.length]).toEqual([null, 2]);
  expect(first!.finishedAt).not.toBeNull();
});

test('a competition round says what goes, and nothing else can start until it is over', async ({ page, context, watch }) => {
  await forecast(context, watch);
  await putCourse(page, WANAKA);
  await page.goto(`./#play/new/${WANAKA}`);
  await turn(page, 'Competition round', true);
  await expect(page.getByText('A committee can ban distance devices completely.')).toBeVisible();
  await page.getByText('A committee can ban').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await photo(page, 'competition');
  await start(page).tap();
  await playing(page);
  expect((await saved(page))[0]).toMatchObject({ competition: true, practice: false });
  await page.goto('./#play');
  await expect(page.getByText('Competition round')).toBeVisible();
  await expect(link(page, /Start another|Practise/)).toHaveCount(0);
  for (const way of ['new', 'practice']) {
    await page.goto(`./#play/${way}/${WANAKA}`);
    await expect(page.getByText('You have a competition round going at Wanaka Golf Club.')).toBeVisible();
    await expect(button(page, 'Start practising').or(start(page))).toHaveCount(0);
  }
});

test('practice is set up apart from real rounds, and the app doesn’t open on it', async ({ page, context, watch }) => {
  const sky = await forecast(context, watch);
  await putCourse(page, WANAKA);
  await page.goto('./#play');
  await link(page, 'Practise from a chair').tap();
  await link(page, /^Wanaka Golf Club/).tap();
  await expect(page.getByRole('switch', { name: 'Competition round' })).toHaveCount(0);
  await photo(page, 'practice');
  await button(page, 'Start practising').tap();
  await playing(page);
  expect((await saved(page))[0]).toMatchObject({ practice: true, competition: false });
  await openAgain(page);
  await expect(page).not.toHaveURL(/play/);
  await page.goto('./#play');
  await expect(page.getByText(/^Practice, started/)).toBeVisible();
  expect(sky.asked, 'practice needs no forecast').toEqual([]);
});

test('a round left overnight waits on the list, and isn’t opened in the player’s face', async ({ page, context, watch }) => {
  await forecast(context, watch);
  await putCourse(page, WANAKA);
  await page.goto(`./#play/new/${WANAKA}`);
  await start(page).tap();
  await playing(page);
  await page.clock.install({ time: Date.now() + 20 * 3_600_000 });
  await openAgain(page);
  await expect(page).toHaveURL(/#play$/);
  await expect(link(page, 'Resume')).toBeVisible();
});

test('a course with nothing but an outline can still be scored', async ({ page, context, watch }) => {
  await forecast(context, watch);
  watch.expected.push(...NO_PHOTO);
  const id = 'castle-hill-golf-course-9-hole-rustic';
  await putCourse(page, id);
  await page.goto(`./#play/new/${id}`);
  await expect(page.getByText('No holes are mapped here, so you can keep score but not see distances.')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Tees' })).toContainText('No scorecard');
  await choose(page, 'Holes', '9');
  await start(page).tap();
  await playing(page);
  await expect(page.locator('[data-hole]')).toBeVisible();
  await photo(page, 'outline-only');
  const [round] = await saved(page);
  expect(round!.holes.map((h) => h.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(round!.cards).toEqual([]);
});

test('the last forecast stays with no signal, says how old it is, and is replaced when a signal comes back', async ({ page, context, watch }) => {
  const sky = await forecast(context, watch, 'down');
  const now = Date.now();
  const hours = Array.from({ length: 48 }, (_, i) => ({
    time: Math.floor(now / 3_600_000) * 3_600_000 + (i - 24) * 3_600_000, windKmh: 9, gustKmh: 12, windFromDeg: 90, tempC: 11, pressureHpa: 970, humidity: 50, rainMm: 0,
  }));
  await putCourse(page, WANAKA, { records: { weather: [{ courseId: WANAKA, fetchedAt: now - 45 * 60_000, hours }] } });
  await page.goto(`./#play/new/${WANAKA}`);
  await expect(page.getByText(/^9\skm\/h from the east\. 11\s°C\. The forecast is 4[56]\smin old\.$/)).toBeVisible();
  await expect.poll(() => sky.asked.length, 'more than half an hour old, so it tried').toBe(1);

  sky.say({ kmh: 25, gust: 30, from: 180, tempC: 8 });
  await context.setOffline(true);
  await context.setOffline(false);
  // It doesn't try again straight after a failure, so as not to wear the battery down.
  await page.waitForTimeout(500);
  expect(sky.asked).toHaveLength(1);
  await page.clock.install({ time: Date.now() + 3 * 60_000 });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('25 km/h from the south. 8 °C. Fetched just now.')).toBeVisible();
  expect(sky.asked).toHaveLength(2);
});

test('a scorecard typed on the way is there on coming back', async ({ page, context, watch }) => {
  await forecast(context, watch);
  await putCourse(page, WANAKA);
  await page.goto(`./#play/new/${WANAKA}`);
  await pick(page, 'Tees', 'Yellow, women');
  await pick(page, 'Start on', 'Hole 5');
  const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1, lengthM: 280 }));
  await putCourse(page, WANAKA, {
    records: { scorecards: [{ id: 'typed', courseId: WANAKA, loopId: 'loop-1', tee: 'Yellow', colour: 'yellow', gender: 'women', holes, unit: 'metres', rating: 72.4, slope: 125, updatedAt: Date.now() }] },
  });
  await page.goto(`./#play/new/${WANAKA}`);
  await expect(page.getByRole('combobox', { name: 'Start on' })).toHaveValue(/w796885855/);
  await start(page).tap();
  await playing(page);
  expect((await saved(page))[0]!.cards).toMatchObject([{ id: 'typed', rating: 72.4 }]);
});
