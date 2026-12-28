/** The editor when things go less smoothly: other people's files, a map that changes underneath, and a player pressing everything. */
import type { Page } from '@playwright/test';
import { buildCourse } from '../src/course/edits.ts';
import { editId, type Change, type CourseEdit, type Scorecard } from '../src/course/mine.ts';
import { exportCourse } from '../src/course/share.ts';
import type { CoursePack } from '../src/course/types.ts';
import { stamp } from '../src/course/update.ts';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import { aim, allHoles, beside, editsOf, openEditor, placeAt, redo, said, tile, undo } from './drawing.ts';
import { button, expect, heading, test } from './golfer.ts';
import { drawn, holeOf, packOf } from './on-course.ts';
import { shot } from './shots.ts';

const WANAKA = 'wanaka-golf-club';
const CASTLE_HILL = 'castle-hill-golf-course-9-hole-rustic';
/** A nine played twice: the 3rd and the 12th are one line on the map. */
const TWICE = 'gibbston-valley-golf-club';

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

const step = (p: LngLat, x: number, y: number): LngLat => localFrame(p).toLngLat([x, y]);
const square = (p: LngLat, r: number) => ({ type: 'Polygon' as const, coordinates: [[[-r, -r], [r, -r], [r, r], [-r, r], [-r, -r]].map(([x, y]) => step(p, x!, y!))] });
/** Changes as the app saves them. */
const kept = (pack: CoursePack, changes: Change[], updatedAt = 1000): CourseEdit[] => changes.map((c) => ({ ...c, id: editId(pack.id, c), courseId: pack.id, updatedAt, was: stamp(pack, c) }));
const cardFor = (courseId: string, more: Partial<Scorecard> = {}): Scorecard => ({
  id: 'card-1', courseId, loopId: 'loop-1', tee: 'White', colour: 'white', gender: 'men', unit: 'metres', rating: 70.1, slope: 121, updatedAt: 5,
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1, lengthM: 300 })),
  ...more,
});
const fromMate = (pack: CoursePack, changes: Change[], cards: Scorecard[] = []): string => exportCourse(buildCourse(pack, kept(pack, changes), cards), 'mine');
const choose = (page: Page, name: string, text: string) => page.getByLabel('Course file').setInputFiles({ name, mimeType: 'application/geo+json', buffer: Buffer.from(text) });
async function openShare(page: Page): Promise<void> {
  await button(page, 'Share this course, or load one').tap();
  await expect(heading(page, 'Share or load')).toBeVisible();
}
const cardsOf = (page: Page): Promise<Scorecard[]> =>
  page.evaluate(
    () =>
      new Promise((ok) => {
        const r = indexedDB.open('golf-caddie');
        r.onsuccess = () => {
          const all = r.result.transaction('scorecards').objectStore('scorecards').getAll();
          all.onsuccess = () => (r.result.close(), ok(all.result as Scorecard[]));
        };
      }),
  );
const bare = (l: Awaited<ReturnType<typeof editsOf>>) => l.map(({ field, target, value }) => ({ field, target, value: value as unknown })).sort((a, b) => (a.field + a.target < b.field + b.target ? -1 : 1));
const holeButton = (page: Page, n: number) => page.getByRole('button', { name: new RegExp(`^Hole ${n}\\.`) });

test('loads what another map tool drew, once', async ({ page }) => {
  const { centre: tee } = packOf(CASTLE_HILL);
  const green = step(tee, 0, 300);
  const thing = (properties: object, geometry: object) => ({ type: 'Feature', properties, geometry });
  const text = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      thing({ golf: 'tee', tee: 'blue', ref: '1' }, { type: 'Point', coordinates: step(tee, 4, 2) }),
      thing({ golf: 'green' }, square(green, 9)),
      thing({ golf: 'bunker' }, square(step(green, 18, 0), 3)),
      thing({ golf: 'hole', ref: '1', par: '4' }, { type: 'LineString', coordinates: [tee, green] }),
      thing({ highway: 'footway' }, { type: 'LineString', coordinates: [tee, green] }),
    ],
  });
  await openEditor(page, CASTLE_HILL);
  await openShare(page);
  const name = `${'a_very_long_name_'.repeat(8)}.geojson`;
  await choose(page, name, text);
  await expect(heading(page, 'What would change')).toBeVisible();
  await expect(page.getByText('Adds hole 1')).toBeVisible();
  await expect(page.getByText('Marks 1 tee')).toBeVisible();
  await expect(page.getByText('Adds 1 green and 1 bunker')).toBeVisible();
  await expect(page.getByText('Pars and stroke indexes. Enter those as a scorecard.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const panel = (await page.locator('.ed-panel').boundingBox())!;
  // A long name doesn't hide what the file would do.
  const words = (await page.getByText('Adds hole 1').boundingBox())!;
  expect(words.y + words.height).toBeLessThan(panel.y + panel.height - 80);
  await shot(page, 'em-other-tool');
  expect(await editsOf(page)).toEqual([]);
  await button(page, 'Load it').tap();
  await expect(holeButton(page, 1)).toBeVisible();
  const toast = (await page.locator('.ed-said').boundingBox())!;
  expect(toast.x + toast.width).toBeLessThanOrEqual(page.viewportSize()!.width - 60);
  await page.waitForTimeout(400);
  await shot(page, 'em-other-tool-loaded');
  await holeButton(page, 1).tap();
  await expect(tile(page, 'Tees')).toContainText('Blue');
  await expect(tile(page, 'Green')).toContainText('Outlined');
  await expect(tile(page, 'Bunkers')).toContainText('1 mapped');
  await allHoles(page).tap();
  await openShare(page);
  await choose(page, 'again.geojson', text);
  await expect(heading(page, 'Nothing new')).toBeVisible();
  await button(page, 'Back to share or load').tap();
  await button(page, 'Back to all holes').tap();
  await undo(page).tap();
  await expect(heading(page, 'No holes yet')).toBeVisible();
  expect(await editsOf(page)).toEqual([]);
});

test('says why a file can’t be loaded', async ({ page }) => {
  await openEditor(page, CASTLE_HILL);
  await openShare(page);
  const alert = page.getByRole('alert');
  await choose(page, 'wanaka.geojson', fromMate(packOf(WANAKA), [{ field: 'number', target: holeOf(WANAKA, 3).id, value: 5 }]));
  await expect(alert).toHaveText('That file is for Wanaka Golf Club, not for Castle Hill Golf Course (9-hole rustic).');
  await choose(page, 'newer.geojson', fromMate(packOf(CASTLE_HILL), []).replace('"version":1', '"version":2'));
  await expect(alert).toHaveText('That file is from a newer version of the app. Update the app, then try again.');
  await choose(page, 'film.mp4', 'x'.repeat(12_000_000));
  await expect(alert).toHaveText('That file is too big to be a golf course.');
  await choose(page, 'empty.geojson', '');
  await expect(alert).toContainText('isn’t a course the app can read');
  // One that the phone only lists, because it is kept online.
  await page.evaluate(() => void (Blob.prototype.text = () => Promise.reject(new DOMException('Gone', 'NotReadableError'))));
  await choose(page, 'online.geojson', '{}');
  await expect(alert).toHaveText('That file didn’t open. If it’s kept online, save it on the phone first.');
  expect(await editsOf(page)).toEqual([]);
});

test('takes back a scorecard that came in a file, but not once the player has worked on it', async ({ page }) => {
  const pack = packOf(WANAKA);
  await openEditor(page, WANAKA, undefined, { photo: true });
  await openShare(page);
  await choose(page, 'from-a-mate.geojson', fromMate(pack, [{ field: 'number', target: holeOf(WANAKA, 18).id, value: 17 }], [cardFor(WANAKA)]));
  await expect(page.getByText('Adds 1 scorecard: White, men')).toBeVisible();
  await button(page, 'Load it').tap();
  await said(page, 'Loaded from-a-mate.geojson.');
  expect(await cardsOf(page)).toHaveLength(1);
  await undo(page).tap();
  await expect.poll(() => cardsOf(page)).toEqual([]);
  expect(await editsOf(page)).toEqual([]);
  await redo(page).tap();
  await expect.poll(async () => (await cardsOf(page)).length).toBe(1);

  await page.goto(`./#courses/${WANAKA}/cards/card-1`);
  await page.getByRole('main').getByRole('button', { name: /^Hole 2 par(,| |$)/ }).tap();
  await page.locator('.pad').getByRole('button', { name: 'Par 5', exact: true }).tap();
  await expect.poll(async () => (await cardsOf(page))[0]!.holes[1]!.par).toBe(5);
  await page.goto(`./#courses/${WANAKA}/edit`);
  await drawn(page);
  await undo(page).tap();
  await said(page, 'That can’t be undone now, because it has been changed somewhere else since.');
  expect((await cardsOf(page))[0]!.holes[1]!.par).toBe(5);
  await expect(undo(page)).toBeDisabled();
});

test('asks before a mate’s file replaces the player’s own work, and gives it back', async ({ page }) => {
  const pack = packOf(WANAKA);
  const h = holeOf(WANAKA, 7);
  const green = (x: number): Change => ({ field: 'green', target: h.id, value: { centre: step(h.green.centre, x, 0), front: null, back: null } });
  const theirs = fromMate(pack, [green(-15), { field: 'shape', target: 'user:theirs', value: { kind: 'bunker', geometry: square(step(h.green.centre, 0, 40), 3) } }], [cardFor(WANAKA)]);
  await openEditor(page, WANAKA, undefined, { photo: true, records: { courseEdits: kept(pack, [green(12)]), scorecards: [cardFor(WANAKA, { id: 'my-card', rating: 69 })] } });
  const [mine] = await editsOf(page);
  await openShare(page);
  await choose(page, 'from-a-mate.geojson', theirs);
  await expect(page.getByRole('list').getByText('Adds 1 bunker')).toBeVisible();
  const over = page.getByRole('switch', { name: 'Replace mine too' });
  await expect(over).not.toBeChecked();
  await expect(page.getByText('Sets the green on hole 7. Replaces 1 scorecard: White, men.')).toBeVisible();
  await shot(page, 'em-replace');
  await button(page, 'Load it').tap();
  await said(page, 'Loaded from-a-mate.geojson.');
  const now = await editsOf(page);
  expect(now).toHaveLength(2);
  expect(now.find((e) => e.id === mine!.id)).toEqual(mine);
  expect((await cardsOf(page)).map((c) => [c.id, c.rating])).toEqual([['my-card', 69]]);

  await openShare(page);
  await choose(page, 'from-a-mate.geojson', theirs);
  await expect(button(page, 'Load it')).toBeDisabled();
  await over.tap();
  await expect(over).toBeChecked();
  await button(page, 'Load it').tap();
  await expect.poll(async () => (await cardsOf(page)).map((c) => [c.id, c.rating])).toEqual([['my-card', 70.1]]);
  await undo(page).tap();
  await expect.poll(async () => (await cardsOf(page)).map((c) => [c.id, c.rating])).toEqual([['my-card', 69]]);
  expect((await editsOf(page)).find((e) => e.id === mine!.id)).toEqual(mine);
});

/** A newer map comes down in another tab, through the app's own Update button. */
async function updateMap(page: Page, watch: { expected: RegExp[] }, id: string, name: string, change: (p: CoursePack) => void): Promise<void> {
  const pack = packOf(id);
  pack.osmTimestamp = '2031-01-01T00:00:00Z';
  change(pack);
  // Only two courses have a photo in the repository.
  watch.expected.push(/404.*\.photo/, /status of 404/);
  const tab = await page.context().newPage();
  await tab.route(`**/${id}.json`, (route) => route.fulfill({ json: pack }));
  await tab.goto('./#settings/courses');
  await button(tab, `Update ${name}`).tap();
  await expect(tab.locator('.kept').filter({ hasText: name })).toContainText('its photo didn’t come');
  await tab.close();
}

test('a map update while a file waits to be loaded changes what it would do', async ({ page, watch }) => {
  const pack = packOf(CASTLE_HILL);
  const line: LngLat[] = [pack.centre, step(pack.centre, 0, 300)];
  await openEditor(page, CASTLE_HILL);
  await openShare(page);
  await choose(page, 'from-a-mate.geojson', fromMate(pack, [{ field: 'hole', target: 'user:1', value: { number: 1, line } }]));
  await expect(page.getByText('Adds hole 1')).toBeVisible();
  await updateMap(page, watch, CASTLE_HILL, pack.name, (p) => {
    p.holes = [{ ...structuredClone(holeOf(WANAKA, 1)), id: 'osm:w1', line, lineLengthM: 300, teeIds: [], bunkerIds: [], fairwayIds: [], waterIds: [], green: { featureId: null, centre: line[1]!, front: null, back: null, depthM: null } }];
    p.loops = [{ id: 'loop-1', name: '1 mapped hole', holeIds: ['osm:w1'] }];
  });
  await expect(heading(page, 'Nothing new')).toBeVisible();
});

test('a map update while drawing loses nothing, then asks, and each answer does what it says', async ({ page, watch }) => {
  const pack = packOf(CASTLE_HILL);
  const tee = pack.centre;
  const green = step(tee, 0, 300);
  const edits = [
    ...kept(pack, [{ field: 'hole', target: 'user:1', value: { number: 1, line: [tee, green] } }, { field: 'shape', target: 'user:b', value: { kind: 'bunker', geometry: square(step(green, 20, 0), 4) } }]),
    // Numbered again after it was added, and given a bend.
    ...kept(pack, [{ field: 'number', target: 'user:1', value: 4 }, { field: 'line', target: 'user:1', value: [tee, step(tee, 25, 150), green] }], 2000),
  ];
  await openEditor(page, CASTLE_HILL, undefined, { records: { courseEdits: edits } });
  await holeButton(page, 4).tap();
  await tile(page, 'Bunkers').tap();
  await button(page, 'Draw its outline').tap();
  const spot = step(tee, -20, 200);
  await placeAt(page, spot, 'Place point 1');
  await placeAt(page, step(spot, 0, 9), 'Place point 2');
  await updateMap(page, watch, CASTLE_HILL, pack.name, (p) => {
    p.holes = [{ ...structuredClone(holeOf(WANAKA, 1)), id: 'osm:w1', number: 4, name: null, line: [step(tee, 3, 1), step(green, 2, 0)], lineLengthM: 300, teeIds: [], bunkerIds: ['osm:w2'], fairwayIds: [], waterIds: [], green: { featureId: null, centre: step(green, 2, 0), front: null, back: null, depthM: null } }];
    p.features = [...p.features, { id: 'osm:w2', kind: 'bunker', geometry: square(step(green, 21, 1), 4) }];
    p.loops = [{ id: 'loop-1', name: '1 mapped hole', holeIds: ['osm:w1'] }];
  });
  await placeAt(page, step(spot, -9, 5), 'Place point 3');
  await button(page, 'Finish').tap();
  await said(page, 'Bunker added.');
  await allHoles(page).tap();

  const ask = page.getByRole('button', { name: /^The map has changed\. 2 of your changes need a look/ });
  await ask.tap();
  await expect(heading(page, 'The map has changed')).toBeVisible();
  await expect(page.getByText('You drew a bunker on hole 4, and now the map has one there too.').or(page.getByText('You added hole 4, and now the map has it too.')).or(page.getByText('You added hole 1, and now the map has it too.'))).toBeVisible();
  await shot(page, 'em-questions');
  const before = bare(await editsOf(page));
  // Whichever comes first, all the way through keeping mine.
  while (await button(page, 'Keep mine').isVisible()) {
    await button(page, 'Keep mine').tap();
    await said(page, 'Kept yours.');
    await page.waitForTimeout(300);
  }
  await expect(heading(page, 'Pick a hole to fix')).toBeVisible();
  await expect(ask).toHaveCount(0);
  await expect(page.locator('.ed-holes button')).toHaveCount(1);
  await expect(holeButton(page, 4)).toBeVisible();
  // The bend that was put in after the hole was added is still there.
  await holeButton(page, 4).tap();
  await expect(tile(page, 'Hole line')).toContainText('1 bend');
  await allHoles(page).tap();
  for (let i = 0; i < 2; i++) {
    await undo(page).tap();
    await said(page, 'Undone: kept yours.');
    await page.waitForTimeout(200);
  }
  expect(bare(await editsOf(page))).toEqual(before);

  await page.getByRole('button', { name: /^The map has changed/ }).tap();
  while (!(await button(page, 'Keep both').isVisible())) {
    await button(page, 'Use the map’s').tap();
    await page.waitForTimeout(400);
  }
  await button(page, 'Keep both').tap();
  await said(page, 'Kept both.');
  if (await button(page, 'Use the map’s').isVisible()) await button(page, 'Use the map’s').tap();
  await expect(page.locator('.ed-holes button')).toHaveCount(2);
  await page.waitForTimeout(400);
  await shot(page, 'em-kept-both');
  await page.reload();
  await drawn(page);
  await expect(page.getByRole('button', { name: /^The map has changed/ })).toHaveCount(0);
  await expect(page.locator('.ed-holes button')).toHaveCount(2);
});

test('front, middle and back stay in that order when the green is moved, on both holes that share it', async ({ page }) => {
  const h = holeOf(TWICE, 3);
  const from = h.line.at(-2)!;
  const end = h.green.centre;
  /** Metres short of the green as it was. */
  const short = (m: number) => beside(end, from, 0, m);
  await openEditor(page, TWICE, 3);
  await tile(page, 'Green').tap();
  await page.getByRole('button', { name: /^(Set|Move) the front of the green$/ }).tap();
  await placeAt(page, short(7));
  await said(page, 'Front of the green placed.');
  await page.getByRole('button', { name: /^(Set|Move) the back of the green$/ }).tap();
  await placeAt(page, short(-7));
  await said(page, 'Back of the green placed.');
  const figures = async (n: number): Promise<number[]> => {
    await page.goto(`./#courses/${TWICE}/map/${encodeURIComponent(holeOf(TWICE, n).id)}`);
    await drawn(page);
    return (await page.locator('.reading dd').allInnerTexts()).map((t) => parseInt(t, 10));
  };
  const third = await figures(3);
  expect(third).toHaveLength(3);
  expect(await figures(12)).toEqual(third);
  expect(third[1]! - third[0]!).toBeGreaterThanOrEqual(5);

  await page.goto(`./#courses/${TWICE}/edit/${encodeURIComponent(h.id)}`);
  await drawn(page);
  await tile(page, 'Green').tap();
  await button(page, 'Move the middle of the green').tap();
  await placeAt(page, short(11));
  await said(page, 'Middle of the green moved.');
  for (const n of [3, 12]) {
    const now = await figures(n);
    expect(now, `hole ${n}`).toEqual([...now].sort((a, b) => a - b));
    expect(now.length === 3 ? now[1] : now[0]).toBeLessThanOrEqual(third[1]! - 9);
  }
  const twelfth = await figures(12);
  await page.goto(`./#courses/${TWICE}/edit/${encodeURIComponent(h.id)}`);
  await drawn(page);
  await button(page, 'Delete this hole').tap();
  await said(page, 'Hole 3 deleted.');
  expect(await figures(12)).toEqual(twelfth);
});

test('a double tap draws one thing, and a full phone says so', async ({ page }) => {
  await openEditor(page, WANAKA, 7, { photo: true });
  const h = holeOf(WANAKA, 7);
  const spot = beside(h.line[0]!, h.line.at(-1)!, 15, h.lineLengthM * 0.6);
  await tile(page, 'Bunkers').tap();
  await button(page, 'Round, 2 taps').tap();
  await placeAt(page, spot, 'Middle is here');
  await aim(page, beside(spot, h.line.at(-1)!, 5, 0));
  await button(page, 'Edge is here').evaluate((el) => {
    (el as HTMLElement).click();
    (el as HTMLElement).click();
  });
  await said(page, 'Bunker added.');
  await page.waitForTimeout(500);
  expect(await editsOf(page)).toHaveLength(1);
  await page.getByRole('button', { name: /^Bunker.*Yours/ }).tap();
  await button(page, 'Delete it').tap();
  await said(page, 'Bunker deleted.');
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
  });
  await undo(page).tap();
  await said(page, 'The phone couldn’t save that. It may be out of space.');
  await page.reload();
  await drawn(page);
  await undo(page).tap();
  await expect.poll(async () => (await editsOf(page)).length).toBe(1);
});

test('every hole can be deleted, nothing falls over, and the course comes back', async ({ page }) => {
  const id = 'glenorchy-golf-club';
  await openEditor(page, id);
  const holes = page.locator('.ed-holes button');
  const all = await holes.count();
  for (let i = all; i > 0; i--) {
    await holes.first().tap();
    await button(page, 'Delete this hole').tap();
    if (i > 1) await expect(holes).toHaveCount(i - 1);
  }
  await expect(heading(page, 'No holes yet')).toBeVisible();
  await expect(page.getByText('You’ve deleted every hole.')).toBeVisible();
  await shot(page, 'em-all-deleted');
  for (const screen of ['', '/map', '/cards']) {
    await page.goto(`./#courses/${id}${screen}`);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.waitForTimeout(500);
    await shot(page, `em-no-holes${screen.replace('/', '-')}`);
  }
  await page.goto(`./#courses/${id}/edit`);
  await drawn(page);
  await button(page, 'Put the whole course back').tap();
  await button(page, 'Put back').tap();
  await expect(holes).toHaveCount(all);
  expect(await editsOf(page)).toEqual([]);
});

/** Presses whatever is there, places things all over, and reloads again and again. Then takes all of it back. */
for (const [id, seed] of [[WANAKA, 5], [TWICE, 23], [CASTLE_HILL, 41]] as const) {
  test(`random work on ${id} can all be undone`, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'pixel', 'Once is enough for this one');
    test.setTimeout(150_000);
    let n: number = seed;
    const r = () => (n = (n * 16807) % 2147483647) / 2147483647;
    await openEditor(page, id, undefined, { photo: id === WANAKA });
    await page.evaluate(async () => void (await navigator.serviceWorker.ready));
    const log: string[] = [];
    page.on('requestfailed', (q) => {
      if (!/cyrillic-opsz/.test(q.url())) return;
      console.log(`FONT after ${log.slice(-5).join(' > ')}`);
      void page.evaluate(() => [...new Set(document.body.innerText)].filter((c) => c.charCodeAt(0) > 126).join('') + ' | ' + document.querySelector('.ed-panel')?.innerHTML.slice(0, 1500)).then((t) => console.log(`FONT chars ${t}`), () => undefined);
    });
    const leave = /^(Back to the course|Undo|Redo|Zoom|Share|Load a shared|I’m |Cancel$|Show the)/;
    for (let i = 0; i < 48; i++) {
      if (i === 24) await context.setOffline(true);
      if (i % 6 === 5) {
        await page.reload();
        await drawn(page);
        log.push('RELOAD');
      }
      const main = page.locator('.ed-main:enabled');
      const placing = (await main.count()) > 0 && (await page.locator('.cross').count()) > 0;
      const x = r();
      if (placing && x < 0.75) {
        const map = (await page.locator('.ed-map').boundingBox())!;
        await page.touchscreen.tap(map.x + map.width * (0.25 + r() * 0.4), map.y + map.height * (0.3 + r() * 0.4));
        await page.waitForTimeout(450);
        const finish = button(page, 'Finish');
        const what = (await finish.count()) && r() < 0.4 ? finish : main;
        log.push(await what.innerText());
        await what.tap();
      } else if (x < 0.85) {
        const names: string[] = [];
        const list = page.locator('.ed-panel button:enabled:visible');
        const open = (await page.locator('dialog[open]').count()) > 0;
        const buttons = [];
        for (const b of await list.all()) {
          const name = (await b.getAttribute('aria-label')) ?? (await b.innerText());
          if (leave.test(name) || (open && !(await b.evaluate((el) => !!el.closest('dialog'))))) continue;
          names.push(name.split('\n')[0]!);
          buttons.push(b);
        }
        if (!buttons.length) continue;
        const k = Math.floor(r() * buttons.length);
        log.push(names[k]!);
        await buttons[k]!.tap();
      } else {
        const b = r() < 0.6 ? undo(page) : redo(page);
        if (await b.isEnabled()) {
          log.push((await b.getAttribute('aria-label'))!);
          await b.tap();
        }
      }
      await page.waitForTimeout(150);
      await expect(page.locator('.ed-panel h1'), log.join(' > ')).toBeVisible();
    }
    console.log(`RANDOM ${id}: ${log.length} presses, ${(await editsOf(page)).length} changes in the end`);
    await context.setOffline(false);
    if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
    for (const name of ['Cancel', 'Done']) if (await button(page, name).count()) await button(page, name).tap();
    for (let i = 0; i < 100 && (await undo(page).isEnabled()); i++) {
      await undo(page).tap();
      await expect(page.locator('.ed-said'), log.join(' > ')).toContainText(/Undone|taken back/);
      await page.waitForTimeout(120);
    }
    expect(await editsOf(page), log.join(' > ')).toEqual([]);
  });
}

