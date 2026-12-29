/** The smart caddie on the round screen: what it says, that it never gets in the way of the plain club, and its settings. */
import type { Page } from '@playwright/test';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import type { Round } from '../src/round/types.ts';
import { courseBag } from './bag.ts';
import { forecast } from './forecast.ts';
import { button, choose, expect, onLie, settled, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { askedSmart, say, smartSays } from './made-up.ts';
import { drawn, holeOf, packOf, putCourse } from './on-course.ts';
import { COURSE, eventsOf, roundOf, rows } from './play-steps.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

test.use({ board: 'full' });
test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

/** Metres short of the middle of a green, and to the right of the line there. */
function short(course: string, number: number, metres: number, right = 0): LngLat {
  const h = holeOf(course, number);
  const f = localFrame(h.green.centre);
  const line = h.line.map(f.toXY).reverse();
  const next = line.find((p) => Math.hypot(...p) >= metres)!;
  const d = Math.hypot(...next);
  const [x, y] = [next[0] / d, next[1] / d];
  return f.toLngLat([x * metres - y * right, y * metres + x * right]);
}
function roundAt(course: string, number: number, more: Partial<Round> = {}): Round {
  const holes = packOf(course).holes.filter((h) => h.number !== null).sort((a, b) => a.number! - b.number!);
  const first = holes.findIndex((h) => h.number === number);
  const order = [...holes.slice(first), ...holes.slice(0, first)];
  return { ...roundOf('now', more), courseId: course, courseName: packOf(course).name, holes: order.map((h) => ({ key: h.id, holeId: h.id, lap: 1, number: h.number! })), cards: [], players: [{ ...roundOf('now').players[0]!, cardId: null }] };
}
/** With one shot already hit, so that the next isn't from a tee. */
const teeShot = (course: string, number: number) => ({
  id: 'e1', roundId: 'now', n: 1, at: Date.now() - 60_000, kind: 'shot',
  shot: { id: 's1', hole: holeOf(course, number).id, from: holeOf(course, number).line[0]!, accuracyM: 5, lie: 'tee', clubId: 'driver', clubName: 'Driver', size: 'full', target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: Date.now() - 60_000 },
});
async function open(page: Page, course: string, number: number, { first = false, settings = {}, ...more }: Partial<Round> & { first?: boolean; settings?: object } = {}): Promise<void> {
  await putCourse(page, course, {
    photo: course === COURSE,
    records: { clubs: courseBag(), settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', ...settings }], rounds: [roundAt(course, number, more)], roundEvents: first ? [] : [teeShot(course, number)] },
  });
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
}
const board = (page: Page) => page.locator('.sign.advice');
const club = (page: Page) => board(page).locator('.sign-club');
const chance = (page: Page) => board(page).locator('button.advice-chance');
const mark = (page: Page) => page.getByRole('button', { name: /^Mark shot/ });
const CLUB = /^(Driver|\d-(wood|hybrid|iron)|(Pitching|Gap|Sand) wedge)$/;
const name = (what: string) => `smart-${what}-${test.info().project.name}`;

test('the club it picks is the one on the board, on the button, on the map and in the shot', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 10, from: 200 });
  await smartSays(page, {});
  const stop = await standAt(context, short(COURSE, 16, 130), 4);
  await open(page, COURSE, 16);
  await expect(club(page)).toHaveText('6-iron');
  await expect(board(page)).toContainText('Full swing. Aim 6 m left.');
  await expect(board(page)).toContainText(/1[23]\d\sm, plays \d+/);
  await expect(chance(page)).toHaveText('About 60% hit the green. Front bunker in play. Medium confidence in the club.');
  await expect(board(page).locator('.advice-near li')).toHaveText([/7-iron.*12\sm short$/, /6-iron.*2\sm short/, /5-iron.*9\sm past/]);
  await expect(mark(page)).toContainText('6-iron');
  await page.waitForTimeout(500);
  await shot(page, name('approach'));
  await chance(page).tap();
  await settled(page);
  const why = page.getByRole('dialog', { name: 'Why this club' });
  await expect(why).toContainText('Leaves the most room at the front bunker. Medium confidence in the club.');
  await expect(why.locator('.row.where')).toHaveText([/On the green\s*About 60%/, /Bunker\s*About 15%/, /Rough\s*About 15%/, /Fairway\s*About 10%/]);
  await expect(why.locator('.row.other')).toHaveCount(3);
  await shot(page, name('why'));
  await why.getByRole('heading', { name: 'How to play it' }).scrollIntoViewIfNeeded();
  await shot(page, name('why-2'));
  await button(page, 'Done').tap();
  await mark(page).tap();
  await expect.poll(async () => (await eventsOf(page)).at(-1)).toMatchObject({ kind: 'shot', shot: { clubId: '6i', clubName: '6-iron', size: 'full', advised: { clubId: '6i', size: 'full' } } });
  await stop();
});

test('the plain club is up first, and stays up when the smart caddie is slow, silent, has nothing to say or falls over', async ({ page, context, watch }) => {
  test.setTimeout(120_000);
  await forecast(context, watch, { kmh: 10, from: 200 });
  await smartSays(page, { afterMs: 2500 });
  const stop = await standAt(context, short(COURSE, 16, 130), 4);
  await open(page, COURSE, 16);
  // Slow: the plain one can be read and used until the other comes.
  await page.reload();
  await expect(club(page)).toHaveText(CLUB);
  const plain = await club(page).innerText();
  expect(plain).not.toBe('6-iron');
  await expect(board(page)).toContainText('Checking the hazards…');
  await expect(mark(page)).toContainText(plain);
  await shot(page, name('checking'));
  await expect(club(page)).toHaveText('6-iron');
  await expect(board(page)).not.toContainText('Checking');

  for (const does of ['nothing', 'quiet', 'falls over'] as const) {
    await say(page, { does, afterMs: 50 });
    // A question of its own, so that the old answer doesn't do.
    await onLie(page, 'Heavy rough');
    await expect(board(page), does).toContainText('from heavy rough');
    await expect(chance(page), does).toHaveCount(0);
    await expect(club(page), does).toHaveText(CLUB);
    await expect(mark(page), does).toContainText((await club(page).innerText()).trim());
    if (does === 'quiet') await page.waitForTimeout(7000); // it isn't waited for for ever
    await expect(board(page), does).not.toContainText('Checking');
    await expect(board(page).locator('.advice-near li').first(), does).toBeVisible();
    // And the plain one still answers what is asked next.
    await onLie(page, 'Fairway');
    await expect(board(page), does).not.toContainText('from heavy rough');
    await expect(club(page), does).toHaveText(plain);
  }
  await say(page, { does: 'answer', afterMs: 50 });
  await onLie(page, 'Light rough');
  await expect(club(page)).toHaveText('6-iron');
  await stop();
});

test('the club doesn’t flicker as the player walks', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  await smartSays(page, { afterMs: 700 });
  let stop = await standAt(context, short(COURSE, 16, 131), 4);
  await open(page, COURSE, 16);
  // From where they stand, and not from where they last hit, which is what there is until the GPS has found them.
  await expect(board(page)).toContainText(/13\d\sm, plays/);
  await expect(chance(page)).toBeVisible();
  await expect(club(page)).toHaveText('6-iron');
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { clubs: string[] }).clubs = []);
    const sign = document.querySelector('.sign.advice')!;
    new MutationObserver(() => {
      const now = sign.querySelector('.sign-club')!.textContent!;
      if (seen.at(-1) !== now) seen.push(now);
    }).observe(sign, { childList: true, subtree: true, characterData: true });
  });
  const asked = (await askedSmart(page)).length;
  for (let m = 129; m > 117; m -= 2) {
    await stop();
    stop = await standAt(context, short(COURSE, 16, m), 4);
    await page.waitForTimeout(700);
  }
  await expect(board(page)).toContainText(/11[789]\sm, plays/);
  expect((await askedSmart(page)).length).toBeGreaterThan(asked + 2);
  expect(await page.evaluate(() => (window as unknown as { clubs: string[] }).clubs)).toEqual(['6-iron']);
  await stop();
});

test('real answers: an approach, a tee shot out of reach, and a target of their own', async ({ page, context, watch }) => {
  test.setTimeout(90_000);
  await forecast(context, watch, { kmh: 15, from: 250 });
  let stop = await standAt(context, short(COURSE, 16, 130), 4);
  await open(page, COURSE, 16);
  await expect(chance(page)).toHaveText(/^About \d+% hit the green\. .*(High|Medium|Low) confidence in the club\.$/);
  await expect(club(page)).toHaveText(CLUB);
  await expect(board(page).locator('.advice-near li')).toHaveCount(3);
  await expect(board(page).locator('.advice-near li').first()).toContainText(/\d+\sm short/);
  await expect(board(page).locator('.advice-near li').last()).toContainText(/\d+\sm past/);
  await shot(page, name('real-approach'));
  await chance(page).tap();
  await settled(page);
  const parts = await page.getByRole('dialog').locator('.row.where i').evaluateAll((all) => all.map((i) => Number((i as HTMLElement).style.getPropertyValue('--part'))));
  expect(parts.reduce((a, b) => a + b, 0)).toBeGreaterThan(0.95);
  expect(parts.reduce((a, b) => a + b, 0)).toBeLessThan(1.001);
  await shot(page, name('real-why'));
  await button(page, 'Done').tap();
  await stop();

  stop = await standAt(context, holeOf(COURSE, 9).line[0]!, 4);
  await open(page, COURSE, 9, { first: true });
  await expect(chance(page)).toHaveText(/hit the fairway\. /);
  await expect(board(page)).toContainText(/\d+\sm, plays \d+ ?To the ring\. (Leaves|Short of trouble, leaves) about \d+\sm\./);
  await expect(board(page).locator('.advice-near .on')).toContainText('right on it');
  await page.waitForTimeout(1500);
  await shot(page, name('real-tee'));
  // Their own spot, on the map: the club is for getting there.
  const map = page.locator('.map canvas').first();
  await map.press('Enter');
  await button(page, 'Aim here').tap();
  await expect(chance(page)).toBeVisible();
  const far = Number(/(\d+)\sm, plays/.exec(await board(page).innerText())![1]);
  expect(Math.abs(far - Number(/Leaves about (\d+)\sm/.exec(await board(page).innerText())?.[1] ?? 0))).toBeGreaterThan(0);
  await expect(board(page).locator('.advice-near .on')).toContainText(/right on it|\b\d{1,2} m (short|past)/);
  await page.waitForTimeout(1000);
  await shot(page, name('real-own'));
  await stop();
});

test('the smart answer comes within a second on a slow phone', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel');
  await forecast(context, watch, { kmh: 30, from: 100 });
  await page.addInitScript(() => {
    const Real = Worker;
    const kept: Record<string, unknown> = Object.assign(window, { asked: {} as Record<string, unknown> }).asked;
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        const post = this.postMessage.bind(this);
        this.postMessage = ((m: { ask?: { kind: string } }) => {
          if (m.ask) Object.assign(kept, { url: String(url), [m.ask.kind]: m });
          post(m);
        }) as Worker['postMessage'];
      }
    };
  });
  await open(page, COURSE, 9, { first: true, settings: { windGrowsWithHeight: true } });
  await expect(chance(page)).toBeVisible();
  await page.waitForTimeout(1500);
  const ms = await page.evaluate(async () => {
    const asked = (window as unknown as { asked: { url: string; flights: object; scene: object; caddie: object } }).asked;
    const out = { start: [] as number[], scene: [] as number[], first: [] as number[], again: [] as number[] };
    for (let i = 0; i < 3; i++) {
      const w = new Worker(asked.url, { type: 'module' });
      const time = async (m: object) => {
        const began = performance.now();
        await new Promise((ok) => {
          w.onmessage = ok;
          w.postMessage(m);
        });
        return Math.round(performance.now() - began);
      };
      // The app starts it and gives it the bag while the course opens.
      out.start.push(await time(asked.flights));
      out.scene.push(await time(asked.scene));
      out.first.push(await time(asked.caddie));
      out.again.push(await time(asked.caddie));
      w.terminate();
    }
    return out;
  });
  console.log(`Started, ms: ${ms.start.join(', ')}. The hole made: ${ms.scene.join(', ')}. First answer: ${ms.first.join(', ')}. The next: ${ms.again.join(', ')}`);
  // As for the plain club: a phone six times slower is allowed for here.
  expect(Math.min(...ms.again) * 6).toBeLessThan(1000);
});

test('how the caddie decides can be changed, and put back', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  await smartSays(page, {});
  const stop = await standAt(context, short(COURSE, 16, 130), 4);
  await open(page, COURSE, 16);
  await chance(page).tap();
  await choose(page, 'How to play it', 'Safe');
  await expect(page.getByRole('dialog')).toContainText('Keeps away from water, sand and trees');
  await expect(page.getByRole('dialog')).toContainText('Leaves the most room');
  await page.getByRole('dialog').getByRole('link', { name: 'Strokes and lay-ups' }).tap();
  await expect(page.getByRole('heading', { name: 'Caddie', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Safe/ })).toHaveAttribute('aria-pressed', 'true');
  await shot(page, name('settings'));
  await page.getByRole('button', { name: /^Aggressive/ }).tap();
  await page.getByRole('textbox', { name: 'Distance you like to leave' }).fill('85');
  await page.getByRole('combobox', { name: 'From' }).selectOption('sand');
  const box = page.getByRole('textbox', { name: 'Strokes from 80 m, sand' }).or(page.getByRole('textbox', { name: 'Strokes from 100 m, sand' })).first();
  await box.fill('2.9');
  await expect(page.getByRole('alert')).toContainText('takes fewer strokes than');
  await box.scrollIntoViewIfNeeded();
  await shot(page, name('strokes'));
  const kept = async () => (await rows<Record<string, unknown>>(page, 'settings'))[0]!;
  expect(await kept()).toMatchObject({ strategy: 'aggressive', favouriteM: 85, strokes: { sand: expect.arrayContaining([[100, 2.9]]) } });
  await button(page, 'Put our estimates back').tap();
  await expect(button(page, 'Put our estimates back')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await kept()).toMatchObject({ strategy: 'aggressive', favouriteM: 85, strokes: null });
  await stop();
});

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height, what] of [...SIZES, [412, 839, 'a big Android phone'] as const]) {
    test(`${width}x${height}, ${what}: nothing cut off, covered or too small`, async ({ page, context, watch }) => {
      test.skip(test.info().project.name !== 'pixel');
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height });
      await forecast(context, watch, { kmh: 30, from: 100 });
      // The longest name it could have.
      await smartSays(page, { club: 'pw', name: 'Pitching wedge', aimM: 14 });
      const stop = await standAt(context, short(COURSE, 2, 98), 4);
      for (const theme of ['light', 'dark', 'outdoor']) {
        await open(page, COURSE, 2, { settings: { theme } });
        await expect(chance(page)).toBeVisible();
        await check(page, `${theme}, the board`);
        if (theme === (width % 2 ? 'dark' : 'light') || width === 390 || width === 320) await shot(page, `smart-${width}x${height}-${theme}`);
        await chance(page).tap();
        await settled(page);
        await check(page, `${theme}, why`);
        if (width === 390 || (width === 320 && theme === 'light')) await shot(page, `smart-why-${width}-${theme}`);
        await button(page, 'Done').tap();
        await page.goto('./#settings/caddie');
        await expect(page.getByRole('heading', { name: 'Caddie', level: 1 })).toBeVisible();
        await check(page, `${theme}, settings`);
      }
      await stop();
    });
  }
});
