/** Reading the club out: only when asked to, only what is on the board, and never while they walk. And the shake when a shot is marked. */
import type { BrowserContext, Page } from '@playwright/test';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import type { Round } from '../src/round/types.ts';
import { forecast } from './forecast.ts';
import { button, choose, expect, settled, test, turn } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { smartSays, type Says } from './made-up.ts';
import { drawn, holeOf } from './on-course.ts';
import { COURSE, eventsOf, putRounds, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';
import { giveVoice, GOOGLE, HAZEL, KAREN, said, voiceDoes, words, type FakeVoice } from './speech.ts';

const ON = { on: true, itself: true, pick: null, speed: 'normal' };
const ASKED = { ...ON, itself: false };
const setting = (more: object) => ({ settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', ...more }] });
const mark = (page: Page) => page.locator('.round-do .mark');
const sayIt = (page: Page) => button(page, 'Say it');
const board = (page: Page) => page.locator('.sign.advice');
/** The smart caddie's word is in, so the club won't change by itself. */
const sure = (page: Page) => expect(board(page).locator('button.advice-chance')).toBeVisible({ timeout: 10_000 });

/** Metres back from the middle of a green, along the hole. */
function short(number: number, metres: number): LngLat {
  const h = holeOf(COURSE, number);
  const f = localFrame(h.green.centre);
  const next = h.line.map(f.toXY).reverse().find((p) => Math.hypot(...p) >= metres)!;
  const d = Math.hypot(...next);
  return f.toLngLat([(next[0] / d) * metres, (next[1] / d) * metres]);
}
/** The first two shots of a hole hit from far back, so that being nearer means a new one. */
const hitFrom = (number: number, from: LngLat) => ({
  id: 'e1', roundId: 'now', n: 1, at: Date.now() - 60_000, kind: 'shot' as const,
  shot: { id: 's1', hole: holeOf(COURSE, number).id, from, accuracyM: 5, lie: 'tee' as const, clubId: 'driver', clubName: 'Driver', size: 'full' as const, target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: Date.now() - 60_000 },
});
const startingOn = (number: number, more: Partial<Round> = {}): Round => {
  const r = roundOf('now', more);
  return { ...r, holes: [...r.holes.slice(number - 1), ...r.holes.slice(0, number - 1)] };
};
async function open(page: Page): Promise<void> {
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
}
/** A round on the second hole with the drive marked, and the phone in their hand. */
async function atBall(page: Page, settings: object, more: Partial<Round> = {}): Promise<void> {
  await putRounds(page, [startingOn(2, more)], [hitFrom(2, holeOf(COURSE, 2).line[0]!)], setting(settings));
  await open(page);
}
/** Walks there at a real pace, a reading every half second. */
async function walk(context: BrowserContext, from: LngLat, to: LngLat, seconds: number): Promise<void> {
  for (let i = 1; i <= seconds * 2; i++) {
    const part = i / (seconds * 2);
    await context.setGeolocation({ longitude: from[0] + (to[0] - from[0]) * part, latitude: from[1] + (to[1] - from[1]) * part, accuracy: 5 });
    await new Promise((r) => setTimeout(r, 500));
  }
}
const SMART: Partial<Says> = { club: '7i', name: '7-iron', aimM: -6 };

test.beforeEach(async ({ watch, context }) => {
  watch.expected.push(/GPU stall due to ReadPixels/);
  await forecast(context, watch, { kmh: 0 });
});

test('off until it is turned on. Then it says what the board says, once, when they are at the ball', async ({ page, context }) => {
  test.setTimeout(90_000);
  await giveVoice(page);
  await smartSays(page, SMART);
  const stop = await standAt(context, short(2, 120), 4);
  await atBall(page, {});
  await sure(page);
  await page.waitForTimeout(6000);
  await expect(sayIt(page)).toHaveCount(0);
  expect(await words(page)).toEqual([]);

  await page.goto('./#settings');
  await page.getByRole('link', { name: /^Voice and vibration/ }).tap();
  await turn(page, 'Voice', true);
  // Heard straight away, so nobody has to walk a hole to find out how it sounds.
  await expect.poll(() => words(page)).toEqual(['Seven iron. Plays 141. Aim left edge of the green.']);
  expect((await said(page))[0]!.voice).toBe(HAZEL.name);
  await settled(page);
  await shot(page, `voice-settings-${test.info().project.name}`);

  await page.goto('./#play/now');
  await sure(page);
  await expect.poll(() => words(page), { timeout: 15_000 }).toHaveLength(2);
  const plays = /plays (\d+)/.exec(await board(page).innerText())![1];
  const heard = (await words(page))[1]!;
  expect(heard).toMatch(new RegExp(`^Seven iron\\. Plays ${plays}\\. Aim (6 metres left|left edge of the green)\\.$`));
  await expect(board(page)).toContainText('Aim 6 m left');
  await shot(page, `voice-round-${test.info().project.name}`);

  // The same answer, however long they stand there, whatever they look at, and after the app is opened again.
  await page.waitForTimeout(5000);
  await page.locator('.round-do .side-btn').last().tap();
  await settled(page);
  await button(page, 'Close').or(button(page, 'Done')).or(button(page, 'Cancel')).first().tap();
  await page.waitForTimeout(3500);
  expect(await words(page)).toHaveLength(2);
  await open(page);
  await sure(page);
  await page.waitForTimeout(8000);
  expect(await words(page)).toEqual([]);

  // Asked for, as often as they like.
  await sayIt(page).tap();
  await expect.poll(() => words(page)).toEqual([heard]);
  await expect(sayIt(page)).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(600);
  await voiceDoes(page, 'never ends');
  await sayIt(page).tap();
  await expect.poll(() => words(page)).toEqual([heard, heard]);
  // Any sooner and it counts as the same tap, from a cold thumb.
  await page.waitForTimeout(600);
  await button(page, 'Stop').tap();
  await expect(sayIt(page)).toBeVisible();
  expect((await said(page))[1]!.whole).toBe(false);

  await stop();
});

test('nothing while they walk, nor where the last shot was marked, and then the next club once they have stopped', async ({ page, context }) => {
  test.setTimeout(90_000);
  await giveVoice(page);
  await smartSays(page, SMART);
  const [a, b] = [short(2, 150), short(2, 115)];
  let stop = await standAt(context, a, 4);
  await atBall(page, { voice: ON });
  await sure(page);
  await expect.poll(() => words(page), { timeout: 15_000 }).toHaveLength(1);
  await mark(page).tap();
  await expect(mark(page)).toContainText('3');
  await page.waitForTimeout(6000);
  expect(await words(page), 'standing where it was marked').toHaveLength(1);

  await stop();
  await walk(context, a, b, 24);
  expect(await words(page), 'on the way').toHaveLength(1);
  await expect(board(page)).toContainText(/1[12]\d\sm/);
  stop = await standAt(context, b, 4);
  await expect.poll(() => words(page), { timeout: 25_000 }).toHaveLength(2);
  const plays = /plays (\d+)/.exec(await board(page).innerText())![1];
  expect((await words(page))[1]).toContain(`Plays ${plays}.`);
  // One at a time, always.
  const all = await said(page);
  for (const [i, s] of all.entries()) if (i) expect(all[i - 1]!.over!).toBeLessThanOrEqual(s.at);
  await stop();
});

test('a change of club is said in place of the old one, and never on top of it', async ({ page, context }) => {
  test.setTimeout(60_000);
  await giveVoice(page);
  await smartSays(page, SMART);
  const stop = await standAt(context, short(2, 120), 4);
  await atBall(page, { voice: ON });
  await sure(page);
  await expect.poll(() => words(page), { timeout: 15_000 }).toHaveLength(1);
  await page.evaluate(() => Object.assign((window as unknown as { smartSays: Says }).smartSays, { club: '5i', name: '5-iron' }));
  await button(page, 'Heavy rough').tap();
  await expect.poll(() => words(page), { timeout: 10_000 }).toHaveLength(2);
  const all = await said(page);
  // From heavy rough the number is a guess, and sounds like one.
  expect(all[1]!.text).toMatch(/^Five iron\. Plays about \d+\. Aim /);
  expect(all[0]!.over!).toBeLessThanOrEqual(all[1]!.at);
  await stop();
});

test('in a competition it only ever says how far', async ({ page, context }) => {
  test.setTimeout(60_000);
  await giveVoice(page);
  const stop = await standAt(context, short(2, 120), 4);
  await atBall(page, { voice: ON }, { competition: true });
  await expect.poll(() => words(page), { timeout: 15_000 }).toHaveLength(1);
  await sayIt(page).tap();
  await expect.poll(() => words(page)).toHaveLength(2);
  const far = /\d+/.exec(await board(page).locator('.sign-club').innerText())![0];
  expect(await words(page)).toEqual([`${far} metres to the flag.`, `${far} metres to the flag.`]);
  await page.goto('./#settings/voice');
  await button(page, 'Try it').tap();
  await expect.poll(async () => (await words(page)).at(-1)).toBe('141 metres to the flag.');
  await stop();
});

test('quiet with the phone locked, and it stops when it is', async ({ page, context }) => {
  test.setTimeout(60_000);
  await giveVoice(page);
  await smartSays(page, SMART);
  await page.addInitScript(() => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', { get: () => hidden });
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
    Object.assign(window, { pocket: (h: boolean) => ((hidden = h), document.dispatchEvent(new Event('visibilitychange'))) });
  });
  const pocket = (h: boolean) => page.evaluate((x) => (window as unknown as { pocket: (h: boolean) => void }).pocket(x), h);
  const stop = await standAt(context, short(2, 120), 4);
  await atBall(page, { voice: ON });
  await voiceDoes(page, 'never ends');
  await expect(button(page, 'Stop')).toBeVisible({ timeout: 15_000 });
  await pocket(true);
  expect((await said(page)).at(-1)).toMatchObject({ whole: false });
  expect((await said(page)).at(-1)!.over).not.toBeNull();
  const before = (await words(page)).length;
  await page.waitForTimeout(6000);
  expect(await words(page)).toHaveLength(before);
  // Cut off, so they haven't heard it. It is said once more when they have the phone out again.
  await voiceDoes(page, 'speaks');
  await pocket(false);
  await expect.poll(() => words(page), { timeout: 15_000 }).toHaveLength(before + 1);
  await page.waitForTimeout(5000);
  expect(await words(page)).toHaveLength(before + 1);
  await stop();
});

test('a voice that never ends is let go of, and the button works again', async ({ page, context }) => {
  test.setTimeout(60_000);
  await giveVoice(page, { does: 'never ends' });
  await smartSays(page, SMART);
  const stop = await standAt(context, short(2, 120), 4);
  await atBall(page, { voice: ASKED });
  await sure(page);
  await sayIt(page).tap();
  await expect(button(page, 'Stop')).toBeVisible();
  await expect(sayIt(page)).toBeVisible({ timeout: 15_000 });
  // Two on an iPhone, where the silent one that wakes the voice never ended either.
  const before = (await words(page)).length;
  expect(before).toBeLessThanOrEqual(2);
  await voiceDoes(page, 'speaks');
  await sayIt(page).tap();
  await expect.poll(async () => (await said(page)).at(-1)?.whole).toBe(true);
  expect(await words(page)).toHaveLength(before + 1);
  await stop();
});

test('a club that is only up while the smart one is worked out again doesn’t cut it off', async ({ page, context }) => {
  test.setTimeout(60_000);
  await giveVoice(page);
  await smartSays(page, { ...SMART, club: '5i', name: '5-iron', afterMs: 1500 });
  const stop = await standAt(context, short(2, 120), 4);
  await atBall(page, { voice: ASKED });
  await sure(page);
  await sayIt(page).tap();
  await expect.poll(async () => (await said(page))[0]?.whole).toBe(true);
  await voiceDoes(page, 'never ends');
  await page.waitForTimeout(600);
  await sayIt(page).tap();
  await expect(button(page, 'Stop')).toBeVisible();
  const club = board(page).locator('.sign-club');
  await button(page, 'Light rough').tap();
  await expect(club).not.toHaveText('5-iron');
  await expect(club).toHaveText('5-iron');
  await page.waitForTimeout(300);
  await expect(button(page, 'Stop')).toBeVisible();
  expect(await words(page)).toHaveLength(2);
  expect((await said(page))[1]!.over).toBeNull();
  await stop();
});

test('a phone that won’t speak before a tap: the button shows it, and any tap will do', async ({ page, context }) => {
  test.setTimeout(60_000);
  await giveVoice(page, { does: 'wants a tap' });
  await smartSays(page, SMART);
  const stop = await standAt(context, short(2, 120), 4);
  await atBall(page, { voice: ON });
  await expect(page.locator('.say-it[data-asks]')).toBeVisible({ timeout: 20_000 });
  expect(await words(page)).toEqual([]);
  await shot(page, `voice-asks-${test.info().project.name}`);
  // Something else altogether.
  await button(page, 'Fairway').tap();
  await expect.poll(() => words(page), { timeout: 10_000 }).toHaveLength(1);
  await expect(page.locator('.say-it[data-asks]')).toHaveCount(0);
  await stop();
});
test('a phone that won’t speak before a tap: a tap on “Say it” is enough by itself', async ({ page, context }) => {
  await giveVoice(page, { does: 'wants a tap' });
  await smartSays(page, SMART);
  const stop = await standAt(context, short(2, 120), 4);
  await atBall(page, { voice: ASKED });
  await sure(page);
  await sayIt(page).tap();
  await expect.poll(() => words(page)).toHaveLength(1);
  await expect.poll(async () => (await said(page))[0]!.whole).toBe(true);
  await stop();
});

const NONE: [string, FakeVoice[]][] = [['none at all', []], ['one, over the internet', [GOOGLE]]];
for (const [what, voices] of NONE) {
  test(`with no voice of the phone’s own, ${what}: it says so, and sends nothing anywhere`, async ({ page, context }) => {
    test.setTimeout(60_000);
    await giveVoice(page, { voices });
    await smartSays(page, SMART);
    const stop = await standAt(context, short(2, 120), 4);
    await atBall(page, { voice: ON });
    await sure(page);
    await page.waitForTimeout(6000);
    await sayIt(page).tap();
    await expect(page.getByText('This phone has no English voice of its own.')).toBeVisible();
    expect(await words(page)).toEqual([]);
    await button(page, 'Voices').tap();
    await expect(page.getByRole('heading', { name: 'Voice and vibration', level: 1 })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('no English voice of its own');
    await settled(page);
    await shot(page, `voice-none-${voices.length}-${test.info().project.name}`);
    if (voices.length) {
      await expect(page.getByText('Your browser sends the words to the company that makes the voice.')).toBeVisible();
      await page.getByRole('button', { name: /^Google UK/ }).tap();
      await expect.poll(async () => (await said(page)).at(-1)?.voice).toBe(GOOGLE.name);
    }
    await stop();
  });
}

test('picking a voice and how fast, and turning it off', async ({ page }) => {
  await giveVoice(page, { voices: [KAREN, HAZEL, GOOGLE] });
  await putRounds(page, [], [], setting({ voice: ON }));
  await page.goto('./#settings/voice');
  await page.reload();
  const pick = (name: string | RegExp) => page.getByRole('button', { name });
  await expect(pick(/^Best on this phone/)).toHaveAttribute('aria-pressed', 'true');
  await expect(pick(/^Best on this phone/)).toContainText('Hazel, British');
  await pick(/^Karen/).tap();
  await expect(pick(/^Karen/)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await said(page)).at(-1)?.voice).toBe('Karen');
  await choose(page, 'Speed', 'Slow');
  await turn(page, 'Speak without a tap', false);
  await expect.poll(() => page.evaluate(() => new Promise((ok) => {
    const r = indexedDB.open('golf-caddie');
    r.onsuccess = () => {
      const ask = r.result.transaction('settings').objectStore('settings').get('app');
      ask.onsuccess = () => (r.result.close(), ok((ask.result as { voice: object }).voice));
    };
  }))).toEqual({ on: true, itself: false, pick: 'karen/en-AU', speed: 'slow' });
  await page.reload();
  await expect(pick(/^Karen/)).toHaveAttribute('aria-pressed', 'true');
  await turn(page, 'Voice', false);
  await expect(pick(/^Karen/)).toHaveCount(0);
  await page.goto('./#settings');
  await expect(page.getByRole('link', { name: /^Voice and vibration/ })).toContainText('Voice off');
});

test('practice speaks as well, for each new ball', async ({ page }) => {
  test.setTimeout(60_000);
  await giveVoice(page);
  await smartSays(page, SMART);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await putRounds(page, [startingOn(2, { practice: true })], [], setting({ voice: ON }));
  await open(page);
  await expect.poll(() => words(page), { timeout: 15_000 }).toHaveLength(1);
  await page.waitForTimeout(600);
  await mark(page).tap();
  await expect(page.locator('.practice-bar')).toContainText(/went \d+\sm/);
  const again = await page.locator('.round-do .mark').innerText();
  if (/^Hit it/.test(again) && !/green/.test(again)) await expect.poll(() => words(page), { timeout: 15_000 }).toHaveLength(2);
});

test('the phone shakes when a shot is marked, unless they turned that off', async ({ page, context }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    Object.assign(window, { shook: 0 });
    navigator.vibrate = () => ((window as unknown as { shook: number }).shook++, true);
  });
  const shook = () => page.evaluate(() => (window as unknown as { shook: number }).shook);
  const stop = await standAt(context, short(2, 120), 4);
  await atBall(page, {});
  await mark(page).tap();
  await expect(mark(page)).toContainText('3');
  await expect.poll(shook).toBe(1);
  await page.goto('./#settings/voice');
  await turn(page, 'Vibrate', false);
  await open(page);
  await expect(mark(page)).toContainText('3');
  await page.waitForTimeout(1500);
  await mark(page).tap();
  await expect(mark(page)).toContainText('4');
  await expect.poll(async () => (await eventsOf(page)).length).toBe(3);
  expect(await shook()).toBe(0);
  await stop();
});

/** The button is all there without a scroll, big enough, clear of the club, and its own words fit in it. */
async function fits(page: Page, when: string): Promise<void> {
  const it = page.locator('.say-it');
  await expect.soft(it, when).toBeInViewport({ ratio: 1 });
  await check(page, `${when}, the board`);
  const m = await page.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.querySelector('.advice .sign-club')!);
    const club = r.getBoundingClientRect();
    const [say, words] = ['.say-it', '.say-it span'].map((s) => document.querySelector(s)!.getBoundingClientRect()) as [DOMRect, DOMRect];
    return { beside: say.left - club.right, under: say.top - club.bottom, wide: Math.min(say.width, say.height), inside: Math.min(words.left - say.left, say.right - words.right, say.bottom - words.bottom) };
  });
  expect.soft(m.beside >= 2 || m.under >= 0, `${when}: the club runs under the button (${m.beside}, ${m.under})`).toBe(true);
  expect.soft(m.wide, `${when}: a thumb needs 44`).toBeGreaterThanOrEqual(44);
  expect.soft(m.inside, `${when}: “Say it” is out of its button`).toBeGreaterThanOrEqual(3);
}

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height, what] of [...SIZES, [412, 839, 'an ordinary Android phone'] as const]) {
    test(`${width}x${height}, ${what}: the button fits beside the longest club, with the map small or big, and so do the settings`, async ({ page, context }) => {
      test.skip(test.info().project.name !== 'pixel', 'The size is set here');
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height });
      await giveVoice(page, { voices: [KAREN, HAZEL, GOOGLE] });
      const stop = await standAt(context, short(2, 98), 4);
      await smartSays(page, { club: 'pw', name: 'Pitching wedge', aimM: 14 });
      for (const theme of ['light', 'dark', 'outdoor'] as const) {
        await atBall(page, { voice: ON, theme });
        await sure(page);
        await fits(page, theme);
        await button(page, 'Bigger map').tap();
        await expect(page.locator('.map-screen.round')).toHaveAttribute('data-small', 'true');
        await page.waitForTimeout(400);
        await fits(page, `${theme}, bigger map`);
        if (theme === (width % 2 ? 'dark' : 'light') || width === 320) await shot(page, `voice-small-${width}x${height}-${theme}`);
        await button(page, 'Smaller map').tap();
        await expect(page.locator('.map-screen.round')).not.toHaveAttribute('data-small');
        if (theme === (width % 2 ? 'dark' : 'light') && [393, 320, 640, 951].includes(width)) await shot(page, `voice-${width}x${height}-${theme}`);
        await page.goto('./#settings/voice');
        await expect(page.getByRole('heading', { name: 'Voice and vibration', level: 1 })).toBeVisible();
        await expect(page.getByRole('button', { name: /^Google UK/ })).toBeVisible();
        await check(page, `${theme}, settings`);
        if (width === 390 && theme !== 'light') await shot(page, `voice-page-${width}x${height}-${theme}`);
      }
      await stop();
    });
  }

  for (const [width, height] of [[320, 568], [393, 700], [852, 393]] as const) {
    test(`${width}x${height}, with the bigger map: the longest things it has to sit beside`, async ({ page, context, watch }) => {
      test.skip(test.info().project.name !== 'pixel', 'The size is set here');
      test.setTimeout(90_000);
      await forecast(context, watch, 'down');
      await page.setViewportSize({ width, height });
      await giveVoice(page);
      await smartSays(page, { club: 'pw', name: 'Pitching wedge', aimM: 14 });
      const go = async (metres: number, lie: string, name: string, more: Partial<Round> = {}) => {
        const stop = await standAt(context, short(2, metres), 4);
        await atBall(page, { voice: ON }, more);
        if (lie) await button(page, lie).tap();
        if (!more.competition && metres > 60) await sure(page);
        await button(page, 'Bigger map').tap();
        await page.waitForTimeout(500);
        await fits(page, name);
        await shot(page, `voice-beside-${width}-${name}`);
        // It stays small for the next round as well, and the lies are only up with the whole board.
        await button(page, 'Smaller map').tap();
        await expect(button(page, 'Bigger map')).toBeVisible();
        await stop();
      };
      // Something it went without, and a guess.
      await go(98, 'Heavy rough', 'guess');
      await go(24, 'Light rough', 'short');
      await go(98, '', 'competition', { competition: true });
    });
  }
});
