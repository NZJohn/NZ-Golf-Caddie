import type { Locator, Page } from '@playwright/test';
import type { Scorecard } from '../src/course/mine.ts';
import { button, choose, expect, heading, settled, test } from './golfer.ts';
import { shot } from './shots.ts';

// Made-up numbers. Nothing here is copied from a real card.
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const INDEX = [7, 13, 17, 1, 9, 15, 11, 3, 5, 8, 18, 2, 14, 6, 10, 16, 4, 12];
const METRES = [352, 471, 148, 389, 331, 162, 488, 365, 340, 347, 131, 402, 465, 358, 327, 155, 377, 493];
/** An outline on the map with no holes, so all of the card has to be typed. */
const BARE = 'castle-hill-golf-course-9-hole-rustic';
const WANAKA = 'wanaka-golf-club';
const NINE = 'allan-grange-golf-club';
/** The map has its pars and nothing else. */
const PARS_ONLY = 'christchurch-golf-club';

const made = (over: Partial<Scorecard> = {}): Scorecard => ({
  id: 'white-men', courseId: BARE, loopId: 'all', tee: 'White', colour: 'white', gender: 'men', rating: 71.2, slope: 121, unit: 'metres', updatedAt: 1,
  holes: PARS.map((par, i) => ({ number: i + 1, par, strokeIndex: INDEX[i]!, lengthM: METRES[i]! })),
  ...over,
});

/** A phone with a bag, the course downloaded and perhaps a card or two, without going through those screens. */
async function open(page: Page, course: string, where: string, { cards = [], theme = 'light' }: { cards?: Scorecard[]; theme?: string } = {}): Promise<void> {
  await page.goto('./');
  await expect(heading(page, 'What’s in your bag?')).toBeVisible();
  await page.evaluate(
    async ({ course: id, cards: rows, theme: look }) => {
      const pack: unknown = await (await fetch(`courses/${id}.json`)).json();
      const db = await new Promise<IDBDatabase>((done, fail) => {
        const r = indexedDB.open('golf-caddie');
        r.onsuccess = () => done(r.result);
        r.onerror = () => fail(r.error);
      });
      const t = db.transaction(['bags', 'packs', 'scorecards', 'settings'], 'readwrite');
      t.objectStore('bags').put({ id: 'b', name: 'My bag', handicap: null, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 });
      t.objectStore('settings').put({ id: 'app', activeBagId: 'b', theme: look });
      t.objectStore('packs').put({ id, pack, version: '1', photoVersion: null, bytes: 1, downloadedAt: 1 });
      for (const c of rows) t.objectStore('scorecards').put({ ...c, courseId: id });
      await new Promise((done) => (t.oncomplete = done));
      db.close();
    },
    { course, cards, theme },
  );
  await page.goto(`./#courses/${course}/cards${where && `/${where}`}`);
  await page.reload();
}
const stored = (page: Page): Promise<Scorecard[]> =>
  page.evaluate(
    () =>
      new Promise((done, fail) => {
        const r = indexedDB.open('golf-caddie');
        r.onerror = () => fail(r.error);
        r.onsuccess = () => {
          const q = r.result.transaction('scorecards').objectStore('scorecards').getAll();
          q.onsuccess = () => (r.result.close(), done(q.result as Scorecard[]));
        };
      }),
  );

const pad = (page: Page): Locator => page.locator('.pad');
const key = (page: Page, name: string): Locator => pad(page).getByRole('button', { name, exact: true });
/** "Hole 4 par", whatever is in it. */
const cell = (page: Page, name: string): Locator => page.getByRole('main').getByRole('button', { name: new RegExp(`^${name}(,| |$)`) });
const total = (page: Page, name: string): Locator => page.getByRole('row', { name: new RegExp(`^${name}`) });

let taps = 0;
/** Seconds to look at the card for the next few numbers, and to press one key. Zero unless timing it. */
const PACE = process.env.CARD_PACE ? { look: 1200, press: 350, find: 700 } : { look: 0, press: 0, find: 0 };
async function tap(page: Page, target: Locator, wait: number): Promise<void> {
  if (wait) await page.waitForTimeout(wait);
  await target.tap();
  taps++;
}
async function typePars(page: Page): Promise<void> {
  for (const [i, p] of PARS.entries()) await tap(page, key(page, `Par ${p}`), PACE.press + (i % 3 ? 0 : PACE.look));
}
async function pickIndexes(page: Page): Promise<void> {
  for (const [i, v] of INDEX.entries()) await tap(page, key(page, String(v)), PACE.find + (i % 2 ? 0 : PACE.look));
}
async function typeLengths(page: Page, lengths = METRES): Promise<void> {
  for (const n of lengths) for (const [i, d] of [...String(n)].entries()) await tap(page, key(page, d), PACE.press + (i ? 0 : PACE.look));
}

test('a whole card by thumb, off paper', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, BARE, '');
  await expect(page.getByText('None for Castle Hill')).toBeVisible();
  taps = 0;
  const from = Date.now();
  await tap(page, page.getByRole('link', { name: 'Add a scorecard' }), PACE.find);
  await tap(page, button(page, 'White'), PACE.look);
  if (PACE.find) await page.waitForTimeout(PACE.find);
  await choose(page, 'For', 'Men');
  taps++;
  await tap(page, button(page, 'Start typing'), PACE.find);
  await expect(heading(page, 'White, men')).toBeVisible();
  await expect(cell(page, 'Hole 1 par')).toHaveAttribute('aria-current', 'true');
  await typePars(page);
  await expect(total(page, 'Out')).toContainText('36');
  await pickIndexes(page);
  await typeLengths(page);
  await typeLengths(page, [712, 121]);
  const seconds = (Date.now() - from) / 1000;
  await expect(pad(page)).toHaveCount(0);
  await expect(page.getByText('The card is full')).toBeVisible();
  console.log(`CARD: ${taps} taps${PACE.look ? `, ${seconds.toFixed(0)} seconds at a person's pace` : ''}`);
  // Four to start, one for each par and stroke index, three for each length, and the rating and slope.
  expect(taps).toBe(4 + 18 + 18 + 54 + 6);

  await expect(total(page, 'Out')).toHaveText(/Out\s*36\s*3046/);
  await expect(total(page, 'In')).toHaveText(/In\s*36\s*3055/);
  await expect(total(page, 'Total')).toHaveText(/Total\s*72\s*6101/);
  await expect.poll(async () => (await stored(page))[0]).toMatchObject({ tee: 'White', gender: 'men', loopId: 'all', rating: 71.2, slope: 121, holes: made().holes });
  await page.getByRole('main').getByRole('button', { name: 'Done' }).tap();
  const row = page.getByRole('link', { name: /^White, men/ });
  await expect(row).toContainText('Par 72, 6101 m');
  await expect(row).toContainText('Rating 71.2, slope 121');
});

test('the hole being typed stays in view, and nothing typed is lost to a fold or a reload', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page, BARE, 'k', { cards: [made({ id: 'k', rating: null, slope: null, holes: made().holes.map((h) => ({ ...h, lengthM: null })) })] });
  const inView = async (name: string) => {
    await settled(page);
    await expect(cell(page, name)).toBeInViewport({ ratio: 1 });
    const box = (await cell(page, name).boundingBox())!;
    expect(box.y + box.height, `${name} is above the keys`).toBeLessThanOrEqual((await pad(page).boundingBox())!.y);
  };
  for (let i = 0; i < 12; i++) {
    await expect(cell(page, `Hole ${i + 1} length`)).toHaveAttribute('aria-current', 'true');
    await typeLengths(page, [METRES[i]!]);
  }
  await inView('Hole 13 length');
  await inView('Hole 14 length');
  await key(page, '4').tap();
  await key(page, '6').tap();
  await expect(cell(page, 'Hole 13 length')).toHaveText('46');
  // Unfold it, turn it, and fold it again, with a number half typed.
  for (const [width, height] of [[951, 620], [669, 902], [852, 393], [382, 600]] as const) {
    await page.setViewportSize({ width, height });
    await expect(cell(page, 'Hole 13 length')).toHaveText('46');
    await expect(cell(page, 'Hole 13 length')).toBeInViewport({ ratio: 1 });
  }
  await key(page, '5').tap();
  await expect(cell(page, 'Hole 13 length')).toHaveText('465');
  await expect.poll(async () => (await stored(page))[0]!.holes[12]!.lengthM).toBe(465);
  await page.reload();
  await expect(cell(page, 'Hole 13 length')).toHaveText('465');
  await expect(cell(page, 'Hole 14 length')).toHaveAttribute('aria-current', 'true');
  await inView('Hole 14 length');
  // Reloaded the instant after a key, before the database has it.
  await typeLengths(page, [358]);
  await key(page, '3').tap();
  await key(page, '2').tap();
  await page.reload();
  await expect(cell(page, 'Hole 14 length')).toHaveText('358');
  await expect(cell(page, 'Hole 15 length')).toHaveText('32');
  await key(page, '7').tap();
  await expect(cell(page, 'Hole 15 length')).toHaveText('327');
  await button(page, 'Done').tap();
  await expect.poll(async () => (await stored(page))[0]!.holes.slice(13, 15).map((h) => h.lengthM)).toEqual([358, 327]);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('card-now'))).toBeNull();
});

test('taking back, undoing and correcting', async ({ page }) => {
  await open(page, BARE, 'k', { cards: [made({ id: 'k', holes: made().holes.map((h) => ({ ...h, par: null, strokeIndex: null, lengthM: null })), rating: null, slope: null })] });
  await key(page, 'Par 4').tap();
  await key(page, 'Par 4').tap(); // meant 5
  await expect(cell(page, 'Hole 3 par')).toHaveAttribute('aria-current', 'true');
  await key(page, 'Delete').tap();
  await expect(cell(page, 'Hole 2 par')).toHaveAttribute('aria-current', 'true');
  await expect(cell(page, 'Hole 2 par')).toHaveText('');
  await key(page, 'Par 5').tap();
  await expect(cell(page, 'Hole 2 par')).toHaveText('5');
  await button(page, 'Undo').tap();
  await button(page, 'Undo').tap();
  await expect(cell(page, 'Hole 1 par')).toHaveAttribute('aria-current', 'true');
  await expect(cell(page, 'Hole 1 par')).toHaveText('');
  await expect(button(page, 'Undo')).toBeDisabled();

  // A short hole needs Next, because 62 could be the start of 620.
  await cell(page, 'Hole 3 length').tap();
  await key(page, '6').tap();
  await key(page, '2').tap();
  await expect(cell(page, 'Hole 3 length')).toHaveAttribute('aria-current', 'true');
  await key(page, 'Next').tap();
  await expect(cell(page, 'Hole 3 length')).toHaveText('62');
  await expect(cell(page, 'Hole 4 length')).toHaveAttribute('aria-current', 'true');
  // A stray digit is dropped when tapping somewhere else.
  await key(page, '3').tap();
  await cell(page, 'Hole 1 stroke index').tap();
  await expect(cell(page, 'Hole 4 length')).toHaveText('');

  // A stroke index already used is crossed out, but can still be picked, and both holes are marked.
  await key(page, '7').tap();
  await key(page, '7, used').tap();
  await expect(cell(page, 'Hole 1 stroke index')).toHaveAccessibleName('Hole 1 stroke index 7, check this one');
  await expect(cell(page, 'Hole 2 stroke index')).toHaveAccessibleName('Hole 2 stroke index 7, check this one');
  await page.getByRole('button', { name: 'Stroke index 7 is on holes 1 and 2.' }).tap();
  await key(page, '13').tap();
  await expect(page.getByText('Worth checking')).toHaveCount(0);
});

test('Wānaka: the map fills in par and stroke index, for men and women apart, to be checked', async ({ page }) => {
  await open(page, WANAKA, 'new');
  await button(page, 'Start typing').tap();
  await expect(page.getByRole('alert')).toHaveText('Pick the tees first.');
  await button(page, 'Yellow').tap();
  await expect(page.getByRole('alert')).toHaveText('Choose men or women first.');
  await choose(page, 'For', 'Women');
  await expect(page.getByText('The map has par and stroke index for some holes.')).toBeVisible();
  await page.reload(); // the choices are still there
  await expect(button(page, 'Yellow')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Start typing').tap();

  await expect(heading(page, 'Yellow, women')).toBeVisible();
  await expect(total(page, 'Total')).toContainText('72');
  await expect(page.getByText('Par came from the map. Is it the same as on your card?')).toBeVisible();
  await expect(cell(page, 'Hole 1 par')).toHaveAccessibleName('Hole 1 par 5, from the map');
  // One is different on this card. Then the question comes back.
  await cell(page, 'Hole 1 par').tap();
  await key(page, 'Par 4').tap();
  await expect(total(page, 'Total')).toContainText('71');
  await button(page, 'Yes, all the same').tap();
  await expect(page.getByText('Stroke index came from the map.')).toBeVisible();
  await button(page, 'Check later').tap();
  await expect(cell(page, 'Hole 1 length')).toHaveAttribute('aria-current', 'true');
  await expect(cell(page, 'Hole 2 par')).toHaveAccessibleName(/^Hole 2 par \d$/);
  await expect(cell(page, 'Hole 2 stroke index')).toHaveAccessibleName(/from the map$/);
  await expect(page.getByRole('button', { name: 'Stroke index came from the map. Check it against your card.' })).toBeVisible();
  const [saved] = await stored(page);
  expect(saved!.holes[0]!.fromMap).toEqual(['strokeIndex']);

  // The men's card for the same tees has its own.
  await button(page, 'Card details').tap();
  await choose(page, 'For', 'Men');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).tap();
  await expect(heading(page, 'Yellow, men')).toBeVisible();
  await expect.poll(async () => (await stored(page))[0]!.holes[0]).toMatchObject({ par: 4, strokeIndex: 4, fromMap: ['strokeIndex'] });
});

test('a second tee asks only for the lengths, and a card can be deleted and brought back', async ({ page }) => {
  await open(page, BARE, '', { cards: [made()] });
  await page.getByRole('link', { name: 'Copy White, men for another tee' }).tap();
  await button(page, 'Yellow').tap();
  await expect(page.getByRole('switch', { name: 'Same par and stroke index' })).toBeChecked();
  await button(page, 'Start typing').tap();
  await expect(cell(page, 'Hole 1 length')).toHaveAttribute('aria-current', 'true');
  await expect(cell(page, 'Hole 4 stroke index')).toHaveText('1');
  await typeLengths(page, METRES.map((m) => m - 21));
  await key(page, 'Skip').tap();
  await key(page, 'Finish').tap();
  await page.getByRole('main').getByRole('button', { name: 'Done' }).tap();
  await expect(page.getByRole('link', { name: /^(White|Yellow), men/ })).toHaveCount(2);
  await expect(page.getByRole('link', { name: /^Yellow, men/ })).toContainText('Par 72, 5723 m');
  await button(page, 'Delete White, men').tap();
  await expect(page.getByRole('link', { name: /^White, men/ })).toHaveCount(0);
  await button(page, 'Undo').tap();
  await expect(page.getByRole('link', { name: /^White, men/ })).toContainText('6101 m');
  // The same from inside the card.
  await page.getByRole('link', { name: /^Yellow, men/ }).tap();
  await button(page, 'Card details').tap();
  await button(page, 'Delete this card').tap();
  await expect(heading(page, 'Scorecards')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Yellow, men/ })).toHaveCount(0);
  await button(page, 'Undo').tap();
  await expect(page.getByRole('link', { name: /^Yellow, men/ })).toBeVisible();
});

test('undoing after a change from men to women never brings back the men’s numbers', async ({ page }) => {
  await open(page, WANAKA, 'new');
  await button(page, 'Yellow').tap();
  await choose(page, 'For', 'Men');
  await button(page, 'Start typing').tap();
  await button(page, 'Check later').tap();
  await button(page, 'Check later').tap();
  await expect(cell(page, 'Hole 1 par')).toHaveAccessibleName('Hole 1 par 4, from the map');
  await typeLengths(page, [401]);
  await button(page, 'Card details').tap();
  await choose(page, 'For', 'Women');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).tap();
  await expect(cell(page, 'Hole 1 par')).toHaveAccessibleName('Hole 1 par 5, from the map');
  await button(page, 'Undo').tap();
  await expect(cell(page, 'Hole 1 length')).toHaveText('');
  await expect(heading(page, 'Yellow, women')).toBeVisible();
  await expect(cell(page, 'Hole 1 par')).toHaveAccessibleName('Hole 1 par 5, from the map');
  await expect(total(page, 'Total')).toContainText('72');
  await expect.poll(async () => (await stored(page))[0]).toMatchObject({ gender: 'women', holes: [{ par: 5, strokeIndex: 15, lengthM: null, fromMap: ['par', 'strokeIndex'] }, ...Array.from({ length: 17 }, () => ({}))] });
  // The list says where that par is from, and that it still wants checking.
  await button(page, 'Done').tap();
  const row = page.getByRole('link', { name: /^Yellow, women/ });
  await expect(row).toContainText('Par 72 from the map');
  await expect(row).toContainText('2 things to check');
});

test('a men’s card copied for women doesn’t give them the men’s par', async ({ page }) => {
  await open(page, WANAKA, '', { cards: [made({ loopId: 'loop-1' })] });
  await page.getByRole('link', { name: 'Copy White, men for another tee' }).tap();
  await button(page, 'Yellow').tap();
  const same = page.getByRole('switch', { name: 'Same par and stroke index' });
  await expect(same).toBeChecked();
  await choose(page, 'For', 'Women');
  await expect(same).not.toBeChecked();
  await button(page, 'Start typing').tap();
  await expect(heading(page, 'Yellow, women')).toBeVisible();
  await expect(cell(page, 'Hole 1 par')).toHaveAccessibleName('Hole 1 par 5, from the map');
  await expect(total(page, 'Total')).toContainText('72');
});

test('a card with one hole to go isn’t called empty', async ({ page }) => {
  const last = made().holes.map((h) => (h.number === 18 ? { ...h, par: null, lengthM: null } : h));
  const none = made().holes.map((h) => ({ ...h, par: null, strokeIndex: null, lengthM: null }));
  await open(page, BARE, '', { cards: [made({ id: 'a', holes: last }), made({ id: 'b', tee: 'Red', colour: 'red', holes: none, rating: null, slope: null })] });
  const white = page.getByRole('link', { name: /^White, men/ });
  await expect(white).toContainText('Not finished');
  await expect(white).not.toContainText('Not filled in yet');
  await expect(page.getByRole('link', { name: /^Red, men/ })).toContainText('Not filled in yet');
});

test('a phone call halfway through, and the app shut before coming back', async ({ page, context }) => {
  await open(page, BARE, 'k', { cards: [made({ id: 'k', rating: null, slope: null, holes: made().holes.map((h) => ({ ...h, lengthM: null })) })] });
  await typeLengths(page, [352, 471]);
  await key(page, '1').tap();
  await key(page, '4').tap();
  await page.close();
  // Opened from its icon, at its first screen.
  const again = await context.newPage();
  await again.goto('./');
  await again.getByRole('navigation').getByRole('link', { name: 'Courses' }).tap();
  await again.goto(`./#courses/${BARE}/cards`);
  await again.getByRole('link', { name: /^White, men/ }).tap();
  await expect(cell(again, 'Hole 2 length')).toHaveText('471');
  await expect(cell(again, 'Hole 3 length')).toHaveText('14');
  await key(again, '8').tap();
  await expect(cell(again, 'Hole 4 length')).toHaveAttribute('aria-current', 'true');
  await expect.poll(async () => (await stored(again))[0]!.holes.slice(0, 4).map((h) => h.lengthM)).toEqual([352, 471, 148, null]);
});

test('a nine can have a card for once or twice round', async ({ page }) => {
  await open(page, NINE, 'new');
  await button(page, 'Red').tap();
  await choose(page, 'For', 'Women');
  await expect(page.getByRole('radio', { name: '9', exact: true })).toBeChecked();
  await choose(page, 'Holes on the card', '18, twice round');
  await button(page, 'Start typing').tap();
  await expect(cell(page, 'Hole 18 par')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Back nine' })).toBeVisible();
  await page.goBack();
  await page.goto(`./#courses/${NINE}/cards/new`);
  await button(page, 'White').tap();
  await choose(page, 'For', 'Men');
  await choose(page, 'Holes on the card', '9');
  await button(page, 'Start typing').tap();
  await expect(page.getByRole('table')).toHaveCount(1);
  await expect(cell(page, 'Hole 10 par')).toHaveCount(0);
});

test('a card in yards keeps the printed numbers', async ({ page }) => {
  await open(page, PARS_ONLY, 'new');
  await button(page, 'Blue').tap();
  await choose(page, 'For', 'Men');
  await choose(page, 'Lengths on the card are in', 'Yards');
  await button(page, 'Start typing').tap();
  await button(page, 'Yes, all the same').tap();
  await cell(page, 'Hole 1 length').tap();
  await typeLengths(page, [385, 411, 167]);
  await expect(page.getByRole('columnheader', { name: 'Yards' }).first()).toBeVisible();
  await expect(total(page, 'Out')).toContainText('963');
  await expect.poll(async () => (await stored(page))[0]!.holes[0]!.lengthM).toBeCloseTo(385 * 0.9144, 6);
  await page.reload();
  await expect(cell(page, 'Hole 2 length')).toContainText('411');
  // Set to yards by mistake: the numbers stay, and now mean metres.
  await button(page, 'Card details').tap();
  await choose(page, 'Lengths on the card are in', 'Metres');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).tap();
  await expect(cell(page, 'Hole 2 length')).toContainText('411');
  await expect.poll(async () => (await stored(page))[0]!.holes[1]!.lengthM).toBeCloseTo(411, 6);
});

test('a keyboard works too: typing, Tab, Enter, arrows and paste', async ({ page }) => {
  await open(page, BARE, 'k', { cards: [made({ id: 'k', holes: made().holes.map((h) => ({ ...h, par: null, strokeIndex: null, lengthM: null })), rating: null, slope: null })] });
  await expect(cell(page, 'Hole 1 par')).toHaveAttribute('aria-current', 'true');
  await page.keyboard.type(PARS.join(''));
  await expect(cell(page, 'Hole 1 stroke index')).toBeFocused();
  // A 1 waits, since it could be 10 to 18. Tab or Enter settles it.
  await page.keyboard.type('713171');
  await page.keyboard.press('Tab');
  await expect(cell(page, 'Hole 4 stroke index')).toHaveText('1');
  await expect(cell(page, 'Hole 5 stroke index')).toBeFocused();
  await page.keyboard.type('91511');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  await expect(cell(page, 'Hole 7 length')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(cell(page, 'Hole 7 stroke index')).toHaveText('');
  await cell(page, 'Hole 1 length').tap();
  await page.evaluate((text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text', text);
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, METRES.join('\n'));
  await expect(total(page, 'Total')).toHaveText(/Total\s*72\s*6101/);
  await page.keyboard.press('Escape');
  await expect(pad(page)).toHaveCount(0);
});

test('a key pressed the moment the card shows counts', async ({ page }) => {
  await page.addInitScript(() => {
    const seen = new MutationObserver(() => {
      if (!document.querySelector('[data-cell="par/1"][aria-current="true"]')) return;
      seen.disconnect();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '4', bubbles: true, cancelable: true }));
    });
    seen.observe(document, { childList: true, subtree: true });
  });
  await open(page, BARE, 'k', { cards: [made({ id: 'k', holes: made().holes.map((h) => ({ ...h, par: null, strokeIndex: null, lengthM: null })), rating: null, slope: null })] });
  await expect(cell(page, 'Hole 1 par')).toHaveText('4');
  await expect(cell(page, 'Hole 2 par')).toHaveAttribute('aria-current', 'true');
});

test('across each hole, for those who read a card that way', async ({ page }) => {
  await open(page, BARE, 'k', { cards: [made({ id: 'k', holes: made().holes.map((h) => ({ ...h, par: null, strokeIndex: null, lengthM: null })), rating: null, slope: null })] });
  await button(page, 'Card details').tap();
  await choose(page, 'Type it in', 'Across each hole');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).tap();
  await cell(page, 'Hole 1 par').tap();
  const height = (await pad(page).boundingBox())!.height;
  await key(page, 'Par 4').tap();
  expect((await pad(page).boundingBox())!.height, 'the keys stay one height').toBeCloseTo(height, 0);
  await key(page, '7').tap();
  expect((await pad(page).boundingBox())!.height, 'the keys stay one height').toBeCloseTo(height, 0);
  await typeLengths(page, [352]);
  await expect(cell(page, 'Hole 2 par')).toHaveAttribute('aria-current', 'true');
  await page.reload();
  await key(page, 'Par 5').tap();
  await expect(cell(page, 'Hole 2 stroke index')).toHaveAttribute('aria-current', 'true');
});

// ---- Every screen size ----

const SIZES = [[320, 568], [360, 640], [390, 844], [412, 839], [382, 600], [466, 678], [669, 902], [951, 620], [852, 393], [640, 360]] as const;

/** Anything cut off, too small, covered, scrolling sideways or on the fold. */
const faults = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const name = (el: Element) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`;
    const root: Element = document.querySelector('dialog[open]') ?? document.body;
    if (document.documentElement.scrollWidth > innerWidth) out.push(`the page is ${document.documentElement.scrollWidth} wide on a ${innerWidth} screen`);
    if (document.querySelector('.card-editor') && document.documentElement.scrollHeight > innerHeight) out.push('the page behind the card scrolls');
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      if (el instanceof SVGElement || !el.checkVisibility({ visibilityProperty: true })) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || el.closest('.sr')) continue;
      if (/auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1) out.push(`${name(el)} scrolls sideways`);
      if (r.right > innerWidth + 1 || r.left < -1) out.push(`${name(el)} runs off the side`);
      if (el.matches('button, a, th, td, h1, p') && el.scrollWidth > el.clientWidth + 1) out.push(`${name(el)} is cut off`);
    }
    for (const el of root.querySelectorAll<HTMLElement>('button, a[href], select, input')) {
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      const target = el.matches('input[type="radio"], input[type="checkbox"]') ? el.closest('label')! : el;
      target.scrollIntoView({ block: 'center' });
      const r = target.getBoundingClientRect();
      if (!el.matches('p a') && (r.width < 43.5 || r.height < 43.5)) out.push(`${name(target)} is ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (innerWidth >= 700 && !target.closest('dialog') && r.left < innerWidth / 2 && r.right > innerWidth / 2) out.push(`${name(target)} crosses the fold`);
      const on = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!on || !(target.contains(on) || on.contains(el))) out.push(`${name(target)} is covered by ${on ? name(on) : 'nothing, it is off screen'}`);
    }
    window.scrollTo(0, 0);
    return [...new Set(out)];
  });

async function look(page: Page, where: string, picture: boolean, theme: string): Promise<void> {
  await settled(page);
  const { width, height } = page.viewportSize()!;
  if (picture) await shot(page, `cards-${where.replace(/\W+/g, '-')}-${width}x${height}-${theme}`);
  expect.soft(await faults(page), where).toEqual([]);
}

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height] of SIZES) {
    test(`${width}x${height}: nothing is cut off, too small, covered or on the fold`, async ({ page }, info) => {
      test.skip(info.project.name !== 'pixel', 'The size is set here, so once is enough.');
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height });
      const theme = height === 568 || height === 678 ? 'outdoor' : height === 844 || height === 902 ? 'dark' : 'light';
      const odd = made({ id: 'odd', tee: 'Championship back', colour: 'purple', gender: 'women', slope: 160, holes: made().holes.map((h, i) => (i === 3 ? { ...h, lengthM: 138 } : i === 8 ? { ...h, strokeIndex: 7 } : i === 11 ? { ...h, lengthM: null } : h)) });
      await open(page, WANAKA, '', { theme, cards: [made({ loopId: 'loop-1' }), { ...odd, loopId: 'loop-1' }] });
      const check = (where: string, picture = true) => look(page, where, picture, theme);
      const some = height === 568 || height === 620 || height === 360;
      await expect(page.getByRole('link', { name: /^White, men/ })).toBeVisible();
      await check('list', some || height === 844);

      await page.goto(`./#courses/${WANAKA}/cards/odd`);
      await expect(page.locator('.card-editor')).toBeVisible();
      await check('typing one length', false);
      await cell(page, 'Hole 14 par').tap();
      await check('par keys', some || height === 393);
      await cell(page, 'Hole 5 stroke index').tap();
      await check('index keys', some || height === 902 || height === 600);
      await cell(page, 'Hole 6 length').tap();
      await key(page, '1').tap();
      await key(page, '6').tap();
      await check('length keys', some || height === 678 || height === 844);
      await page.keyboard.press('Escape');
      await check('looking it over', some || height === 902);
      await button(page, 'Card details').tap();
      await check('details', height === 568);

      await page.goto(`./#courses/${WANAKA}/cards/new`);
      await button(page, 'Yellow').tap();
      await choose(page, 'For', 'Women');
      await check('new', some);
      await button(page, 'Start typing').tap();
      await expect(button(page, 'Yes, all the same')).toBeVisible();
      await check('question', some || height === 844);
    });
  }
  for (const [width, height] of [[390, 844], [669, 902], [951, 620], [852, 393]] as const) {
    test(`${width}x${height}: a card for nine holes`, async ({ page }, info) => {
      test.skip(info.project.name !== 'pixel', 'The size is set here, so once is enough.');
      await page.setViewportSize({ width, height });
      await open(page, NINE, 'nine', { cards: [made({ id: 'nine', loopId: 'loop-1', holes: made().holes.slice(0, 9), rating: 35.4 })] });
      await expect(page.getByRole('table')).toHaveCount(1);
      await look(page, 'nine', width > 390, 'light');
      await cell(page, 'Hole 9 length').tap();
      await look(page, 'nine keys', width > 390, 'light');
    });
  }
});
