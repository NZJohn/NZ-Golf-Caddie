/** The ? on the round screen: a tap on anything says what it means and does nothing else, and nothing on the screen is without words. */
import type { Page } from '@playwright/test';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import type { Round, RoundEvent } from '../src/round/types.ts';
import { THINGS } from '../src/ui/play/explain/things.ts';
import { faint, heard, loose } from './access.ts';
import { courseBag } from './bag.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { smartSays } from './made-up.ts';
import { drawn, holeOf } from './on-course.ts';
import { COURSE, eventsOf, putRounds, roundOf } from './play-steps.ts';
import { shot } from './shots.ts';
import { check } from './sizes.ts';
import { giveVoice } from './speech.ts';

test.use({ board: 'full' });
test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.beforeEach(({ watch }) => {
  test.skip(test.info().project.name !== 'pixel', 'The size is what counts here');
  watch.expected.push(/GPU stall due to ReadPixels/);
});

const SIZES = [[393, 700], [320, 568], [360, 640], [390, 844], [382, 600], [669, 902], [951, 620], [852, 393]] as const;
const ask = (page: Page) => page.getByRole('button', { name: /^What’s this\?/ });
const card = (page: Page) => page.locator('.explain-card');
const layer = (page: Page) => page.getByRole('dialog', { name: 'What’s this?' });
const big = (page: Page) => page.locator('.round-do .mark');

function back(number: number, metres: number): LngLat {
  const h = holeOf(COURSE, number);
  const f = localFrame(h.green.centre);
  const next = h.line.map(f.toXY).reverse().find((p) => Math.hypot(...p) >= metres)!;
  const d = Math.hypot(...next);
  return f.toLngLat([(next[0] / d) * metres, (next[1] / d) * metres]);
}
const startingOn = (number: number, more: Partial<Round> = {}): Round => {
  const r = roundOf('now', more);
  return { ...r, holes: [...r.holes.slice(number - 1), ...r.holes.slice(0, number - 1)] };
};
const drive = (number: number, n = 1): RoundEvent =>
  ({
    id: 'e1', roundId: 'now', n, at: Date.now() - 60_000, kind: 'shot',
    shot: { id: 's1', hole: holeOf(COURSE, number).id, from: holeOf(COURSE, number).line[0]!, accuracyM: 5, lie: 'tee', clubId: 'driver', clubName: 'Driver', size: 'full', target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: Date.now() - 60_000 },
  }) as RoundEvent;
async function open(page: Page, round: Round, events: RoundEvent[] = [], settings: object = {}, records: Record<string, object[]> = {}): Promise<void> {
  await putRounds(page, [round], events, { clubs: courseBag(), settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', ...settings }], ...records });
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
}
const smart = (page: Page) => expect(page.locator('button.advice-chance')).toBeVisible({ timeout: 12_000 });

/** Anything to be seen on the round screen, in words or as a button or a picture, that has no words of its own here. */
const unexplained = (page: Page): Promise<string[]> =>
  page.evaluate(
    (known) => {
      const root = document.querySelector('main.round')!;
      const out: string[] = [];
      const seen = (el: Element, r: DOMRect) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && r.width > 1 && r.height > 1 && !el.closest('.sr, .explain-btn, dialog') && !hidden(el);
      // Only there to be heard: what the small board leaves out.
      const hidden = (el: Element | null): boolean => !!el && el !== root && (getComputedStyle(el).clipPath !== 'none' || hidden(el.parentElement));
      const say = (el: Element, words: string) => `${words.trim().slice(0, 50)} <${el.tagName.toLowerCase()} class="${el.getAttribute('class') ?? ''}"> in <${el.parentElement?.getAttribute('class') ?? ''}>`;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        const el = n.parentElement!;
        if (/[\p{L}\p{N}]/u.test(n.data) && seen(el, el.getBoundingClientRect()) && !el.closest(known)) out.push(say(el, n.data));
      }
      for (const el of root.querySelectorAll('button, svg, [role="img"], .maplibregl-marker > *')) {
        // The ring at the flag can't be seen, only taken hold of.
        if (seen(el, el.getBoundingClientRect()) && !el.closest(known) && !el.matches('.aim-pin.bare')) out.push(say(el, el.getAttribute('aria-label') ?? ''));
      }
      return [...new Set(out)];
    },
    THINGS.map((t) => t.at).join(', '),
  );
/** Taps every one of them, with no aiming, and gives what each said. Nothing in the round may change. */
async function askAll(page: Page, where: string): Promise<Map<string, string>> {
  expect.soft(await unexplained(page), where).toEqual([]);
  const before = JSON.stringify(await eventsOf(page));
  await ask(page).tap();
  await expect(layer(page)).toBeVisible();
  await page.waitForTimeout(350);
  const said = new Map(
    await page.evaluate(async () => {
      const out: [string, string][] = [];
      for (const key of [...document.querySelectorAll<HTMLElement>('.explain-things [data-key]')].map((b) => b.dataset.key!)) {
        const b = document.querySelector<HTMLElement>(`[data-key="${key}"]`);
        if (!b) continue;
        b.click();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const c = document.querySelector<HTMLElement>('.explain-card');
        out.push([b.innerText.trim(), c ? [...c.querySelectorAll('h2, p')].map((p) => p.textContent).join(' | ') : 'NOTHING']);
      }
      return out;
    }),
  );
  for (const [name, words] of said) {
    console.log(`SAID|${where}|${name}|${words}`);
    expect.soft(words, `${where}: ${name}`).not.toMatch(/NOTHING|undefined|null|NaN|\s\.|\.\.|  |A message|words beside it are about|No club to give|The next thing to do/);
  }
  await button(page, 'Done').tap();
  await expect(layer(page)).toBeHidden();
  expect(JSON.stringify(await eventsOf(page)), `${where}: the round is as it was`).toBe(before);
  return said;
}

/** What the ? lies over. */
const over = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const r = document.querySelector('.explain-btn')!.getBoundingClientRect();
    const others = [...document.querySelectorAll('.map-top > *, .map-tools > *, .map-menu, .grab > span, .hole-panel, .map-credit, .maplibregl-marker > *:not(.bare)')];
    return others.filter((o) => ((b) => b.width > 1 && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top)(o.getBoundingClientRect())).map((o) => o.className);
  });
/** Taps each thing in turn: its card has to be on the screen, whole, and clear of it. */
const cards = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const out: string[] = [];
    const wide = innerWidth >= 700;
    // A board that had to be scrolled to it takes a moment to come to rest.
    const rest = async () => {
      for (let was = '', i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, was ? 90 : 20));
        const now = [...document.querySelectorAll('.explain-card, .explain-things [aria-pressed="true"] i')].map((x) => JSON.stringify(x.getBoundingClientRect())).join();
        if (now === was && (i > 4 || document.querySelector('.explain-things [aria-pressed="true"] i'))) return;
        was = now;
      }
    };
    for (const key of [...document.querySelectorAll<HTMLElement>('.explain-things [data-key]')].map((b) => b.dataset.key!)) {
      const b = document.querySelector<HTMLElement>(`[data-key="${key}"]`);
      if (!b) continue; // it has gone, such as the word that there is more, once that is reached
      b.click();
      await rest();
      const c = document.querySelector<HTMLElement>('.explain-card');
      if (!c) {
        out.push(`${key} has no card`);
        continue;
      }
      const r = c.getBoundingClientRect();
      const bar = document.querySelector('.explain-bar')!.getBoundingClientRect();
      if (r.left < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5 || r.top < bar.bottom) out.push(`${key}: its card is off the screen, ${[r.left, r.top, r.right, r.bottom].map(Math.round).join()}`);
      if (c.scrollHeight > c.clientHeight + 2) out.push(`${key}: its card has to be scrolled, ${c.scrollHeight} in ${c.clientHeight}`);
      if (wide && r.left < innerWidth / 2 && r.right > innerWidth / 2) out.push(`${key}: its card is over the fold`);
      for (const i of document.querySelectorAll('.explain-things [aria-pressed="true"] i')) {
        const t = i.getBoundingClientRect();
        if (t.left < r.right && t.right > r.left && t.top < r.bottom && t.bottom > r.top) out.push(`${key}: its card is over it`);
      }
      // The word that there is more goes once it has been reached.
      if (!key.startsWith('more-below') && !document.querySelector('.explain-things [aria-pressed="true"] i')) out.push(`${key}: it can’t be seen`);
    }
    return out;
  });

for (const [width, height] of SIZES) {
  test(`${width}x${height}: the ? covers nothing, and each explanation is clear of what it explains`, async ({ page, context, watch }) => {
    test.setTimeout(60_000);
    await forecast(context, watch, { kmh: 18, from: 200 });
    await page.setViewportSize({ width, height });
    const stop = await standAt(context, back(3, 135), 5);
    await open(page, startingOn(3), [drive(3)]);
    await smart(page);
    await check(page, 'the round, with the ? on it');
    await page.evaluate(() => document.querySelector('.hole-scroll')!.scrollTo(0, 0));
    expect.soft(await over(page), 'under the ?').toEqual([]);

    await ask(page).tap();
    await page.waitForTimeout(400);
    await shot(page, `explain-${width}x${height}-on`);
    expect.soft(await cards(page)).toEqual([]);
    // The one the owner asked about first: how far, and what it plays like.
    await button(page, 'Close this').tap();
    await page.evaluate(() => document.querySelector('.hole-scroll')!.scrollTo(0, 0));
    await page.waitForTimeout(500);
    const plays = (await page.locator('.sign-plays > b').boundingBox())!;
    await page.touchscreen.tap(plays.x + 20, plays.y + plays.height / 2);
    await expect(card(page)).toContainText(/\d+\s?m is how far it is to/);
    await shot(page, `explain-${width}x${height}-plays`);

    // The same with the map big.
    await button(page, 'Done').tap();
    await page.waitForTimeout(600);
    await button(page, 'Bigger map').tap();
    await page.waitForTimeout(700);
    await check(page, 'the big map, with the ? on it');
    expect.soft(await over(page), 'under the ?, with the map big').toEqual([]);
    expect.soft(await unexplained(page), 'the big map').toEqual([]);
    await ask(page).tap();
    await page.waitForTimeout(400);
    if ([320, 951].includes(width)) await shot(page, `explain-${width}x${height}-big`);
    expect.soft(await cards(page), 'the big map').toEqual([]);
    await stop();
  });
}

test('a tap on anything explains it and does nothing, and each way out works', async ({ page, context, watch }) => {
  test.setTimeout(60_000);
  await forecast(context, watch, { kmh: 18, from: 200 });
  const stop = await standAt(context, back(3, 135), 5);
  await open(page, startingOn(3), [drive(3)]);
  await smart(page);
  const before = JSON.stringify(await eventsOf(page));
  const centre = async (at: string) => {
    const b = (await page.locator(at).first().boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2] as const;
  };
  await ask(page).tap();
  await expect(button(page, 'Done')).toBeVisible();
  await page.waitForTimeout(600);
  for (const [at, says] of [['.round-do .mark', 'Mark shot'], ['.round-do .side-btn:first-child', 'Undo'], ['.round-do .side-btn:last-child', 'Score'], ['.hole-sign', 'The hole you’re on'], ['.map-tools .tool', 'Flag'], ['.sign-club', 'The club to hit'], ['.lie-now', 'What your ball is on'], ['.to-do', 'What to do now'], ['.map-menu .tool', 'Menu'], ['.map-top .back', 'Back'], ['.flag-pin', 'The flag']] as const) {
    await page.touchscreen.tap(...(await centre(at)));
    await expect(card(page).getByRole('heading'), at).toHaveText(says);
    await button(page, 'Close this').tap();
    await expect(card(page)).toHaveCount(0);
  }
  expect(JSON.stringify(await eventsOf(page))).toBe(before);
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  // The ? again ends it, and it is about where it was.
  await button(page, 'Stop explaining').tap();
  await expect(layer(page)).toBeHidden();
  await expect(page.locator('main.round')).toBeVisible();

  await ask(page).tap();
  await expect(layer(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(layer(page)).toBeHidden();

  // Everything as one list, and then to Help and back to the round.
  await ask(page).tap();
  await button(page, 'Everything on this screen, as a list').tap();
  await settled(page);
  const list = page.getByRole('dialog', { name: 'Everything on this screen' });
  await expect(list).toContainText('The club to hit');
  await expect(list).toContainText('Bunker');
  await expect(list).toContainText('Green');
  await shot(page, 'explain-list');
  await list.getByRole('button', { name: 'Done' }).tap();
  await expect(list).toBeHidden();
  await page.waitForTimeout(600);
  await page.touchscreen.tap(...(await centre('.sign-plays > b')));
  await button(page, 'More in Help').tap();
  await expect(page).toHaveURL(/#settings\/help\/plays$/);
  await page.getByRole('button', { name: 'Your round' }).tap();
  await expect(page.locator('main.round')).toBeVisible();
  await expect(layer(page)).toHaveCount(0);
  // And marking works as before.
  await expect(big(page)).toContainText('Mark shot');
  await page.waitForTimeout(600);
  await big(page).tap();
  await expect.poll(async () => (await eventsOf(page)).length).toBe(2);
  await stop();
});

for (const look of ['photo', 'drawn'] as const) {
  test(`the ${look} map: a tap anywhere says what is drawn there`, async ({ page, context, watch }) => {
    test.setTimeout(90_000);
    await forecast(context, watch, { kmh: 18, from: 200 });
    const stop = await standAt(context, back(3, 135), 5);
    await open(page, startingOn(3), [drive(3)], { courseLook: look });
    await smart(page);
    await ask(page).tap();
    await page.waitForTimeout(900);
    const box = await page.evaluate(() => {
      const m = document.querySelector('.map')!.getBoundingClientRect();
      return { left: m.left + 4, right: m.right - 4, top: document.querySelector('.explain-bar')!.getBoundingClientRect().bottom + 6, bottom: document.querySelector('.hole-panel')!.getBoundingClientRect().top - 6 };
    });
    const names = new Map<string, number>();
    for (let y = box.top; y < box.bottom; y += 17) {
      for (let x = box.left; x < box.right; x += 23) {
        // On what is there, and not on the last answer.
        await page.evaluate(() => document.querySelector<HTMLElement>('.explain-card [aria-label="Close this"]')?.click());
        await page.evaluate(([x, y]) => document.querySelector('.explain-things')!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: x, clientY: y })), [x, y] as const);
        const name = await card(page).getByRole('heading').innerText({ timeout: 1500 });
        names.set(name, (names.get(name) ?? 0) + 1);
        if (names.get(name) === 1 && ['Bunker', 'Nothing drawn just here'].includes(name)) await shot(page, `explain-map-${look}-${name.split(' ')[0]!.toLowerCase()}`);
      }
    }
    console.log(`MAP|${look}|${JSON.stringify([...names])}`);
    for (const want of ['Fairway', 'Bunker', 'You', 'The flag', 'The yellow line']) expect.soft([...names.keys()], want).toContain(want);
    await stop();
  });
}

test('practice: everything has words, from the tee until the ball is in the hole', async ({ page, context, watch }) => {
  test.setTimeout(150_000);
  await forecast(context, watch, { kmh: 18, from: 200 });
  await page.setViewportSize({ width: 393, height: 700 });
  await open(page, roundOf('now', { practice: true }));
  await smart(page);
  await askAll(page, 'practice, on the tee');
  const steps = new Set<string>();
  for (let i = 0; i < 16; i++) {
    await expect(big(page)).toBeEnabled({ timeout: 8000 });
    const says = (await big(page).innerText()).split('\n')[0]!;
    if (/^Go to hole/.test(says)) break;
    await page.waitForTimeout(700);
    await big(page).tap();
    await page.waitForTimeout(2500);
    const at = `practice, ${(await big(page).innerText()).split('\n')[0]!}`;
    if (steps.has(at)) expect.soft(await unexplained(page), at).toEqual([]);
    else await askAll(page, at);
    steps.add(at);
  }
  expect([...steps].some((s) => /Go to hole/.test(s)), [...steps].join()).toBe(true);
});

const VOICE = { voice: { on: true, itself: false, pick: null, speed: 'normal' } };
const mine = { players: [{ ...roundOf('now').players[0]!, courseHandicap: 18 }] };
test('a real round: everything has words, from the tee to the green', async ({ page, context, watch }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(12_000);
  await forecast(context, watch, { kmh: 22, from: 90 });
  await giveVoice(page);
  let stop = await standAt(context, holeOf(COURSE, 5).line[0]!, 4);
  await open(page, startingOn(5, mine), [], VOICE);
  await smart(page);
  await shot(page, 'explain-tee');
  const tee = await askAll(page, 'on the tee');
  expect([...tee.keys()]).toEqual(expect.arrayContaining(['Plan for the hole', 'The yellow ring', 'Say it', 'Where to aim', 'What’s left']));
  await page.waitForTimeout(600);
  await big(page).tap();
  await expect(page.locator('.round-strip')).toContainText('saved');
  await askAll(page, 'just marked');
  await stop();
  for (const [metres, accuracy] of [[150, 30], [60, 5], [22, 4], [5, 3]] as const) {
    stop = await standAt(context, back(5, metres), accuracy);
    await open(page, startingOn(5, mine), [drive(5, 50)], VOICE);
    await page.waitForTimeout(metres > 40 ? 2500 : 4000);
    if (metres === 22) await page.setViewportSize({ width: 412, height: 915 }); // room for the picture of the shot
    if (metres === 22) await shot(page, 'explain-short');
    const said = await askAll(page, `${metres} m from the flag, to ${accuracy} m`);
    if (metres === 22) expect([...said.keys()]).toEqual(expect.arrayContaining(['The shot from the side', 'The small ring', 'Where to land it', 'In the air, then along the ground']));
    await stop();
  }
});
test('a real round: everything has words when something has gone wrong', async ({ page, context, watch }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(12_000);
  await forecast(context, watch, { kmh: 22, from: 90 });
  const stop = await standAt(context, back(5, 150), 5);
  await open(page, startingOn(5, mine), [drive(5)]);
  await smart(page);
  // A tap on the map, then what can be done with the spot.
  await page.locator('.map canvas').first().press('Enter');
  await expect(button(page, 'Aim here')).toBeVisible();
  await askAll(page, 'measuring');
  await page.waitForTimeout(600);
  await button(page, 'Aim here').tap();
  await smart(page);
  await askAll(page, 'aiming somewhere else');
  const more = async (name: RegExp) => {
    await page.waitForTimeout(600);
    await button(page, 'Menu').tap();
    await settled(page);
    await page.waitForTimeout(600);
    await page.getByRole('dialog').getByRole('button', { name }).first().tap();
    await settled(page);
  };
  await more(/^Look for a ball/);
  await askAll(page, 'looking for a ball');
  await page.locator('.search-clock').getByRole('button', { name: 'Found' }).tap();
  await more(/^Put my ball on the map/);
  await askAll(page, 'putting the ball on the map');
  await page.waitForTimeout(600);
  await big(page).tap();
  await page.waitForTimeout(1500);
  await askAll(page, 'the ball put there by hand');
  await more(/^Hit a provisional ball/);
  await page.waitForTimeout(1500);
  await askAll(page, 'a provisional ball');
  await more(/^Pause/);
  await expect(page.locator('.sign-club')).toHaveText('Paused');
  await askAll(page, 'paused');
  await stop();
});

for (const [width, height] of [[393, 700], [320, 568], [360, 640], [382, 600], [852, 393]] as const) {
  test(`${width}x${height}, practising: the ? covers neither the plan nor the bar`, async ({ page, context, watch }) => {
    test.setTimeout(60_000);
    await forecast(context, watch, { kmh: 18, from: 200 });
    await page.setViewportSize({ width, height });
    for (const practice of [true, false]) {
      const stop = practice ? null : await standAt(context, holeOf(COURSE, 5).line[0]!, 4);
      await open(page, startingOn(5, { practice }));
      await expect(page.locator('.plan-card')).toBeVisible({ timeout: 15_000 });
      await smart(page);
      await page.waitForTimeout(800);
      const what = practice ? 'practice' : 'tee';
      expect.soft(await over(page), what).toEqual([]);
      await check(page, what);
      await page.evaluate(() => document.querySelector('.hole-scroll')!.scrollTo(0, 0));
      await page.waitForTimeout(300);
      await shot(page, `explain-${what}-${width}x${height}`);
      await ask(page).tap();
      await page.waitForTimeout(400);
      expect.soft(await cards(page), what).toEqual([]);
      await stop?.();
    }
  });
}

test('with no forecast, no clubs or no GPS it still has words', async ({ page, context, watch }) => {
  test.setTimeout(120_000);
  await forecast(context, watch, 'down');
  watch.expected.push(/open-meteo/, /Failed to load resource/);
  const stop = await standAt(context, back(3, 135), 5);
  await open(page, startingOn(3), [drive(3)]);
  await smart(page);
  await askAll(page, 'no forecast');
  // The small board says it on the line under what to do.
  await button(page, 'Bigger map').tap();
  await page.waitForTimeout(600);
  const small = await askAll(page, 'no forecast, the big map');
  expect(small.get('What isn’t counted')).toContain('allow for the wind yourself');
  await page.waitForTimeout(600);
  await button(page, 'More').tap();
  await open(page, startingOn(3), [drive(3)], {}, { clubs: [] });
  await page.waitForTimeout(2000);
  await askAll(page, 'no clubs');
  await stop();
  // At home, 50 km away.
  const off = await standAt(context, [168.2, -45.4], 5);
  await open(page, startingOn(3));
  await page.waitForTimeout(4000);
  await askAll(page, 'far away');
  await off();
});

test('the smart caddie with a message of its own', async ({ page, context, watch }) => {
  test.setTimeout(60_000);
  await smartSays(page, { afterMs: 6000, aimM: 5 });
  await forecast(context, watch, { kmh: 18, from: 200 });
  const stop = await standAt(context, back(3, 135), 5);
  await open(page, startingOn(3), [drive(3)]);
  await expect(page.locator('p.advice-chance')).toBeVisible();
  // The words change with the screen, while they are being read.
  await ask(page).tap();
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-key^="chance"]')!.click());
  await expect(card(page).getByRole('heading')).toHaveText('Checking the hazards');
  await expect(card(page).getByRole('heading')).toHaveText('How the shot is likely to go', { timeout: 12_000 });
  await expect(card(page)).toContainText('Front bunker in play');
  await stop();
});

test('in a competition it gives nothing away', async ({ page, context, watch }) => {
  test.setTimeout(60_000);
  await forecast(context, watch, { kmh: 18, from: 200 });
  const stop = await standAt(context, back(3, 135), 5);
  await open(page, startingOn(3, { competition: true }), [drive(3)]);
  await page.waitForTimeout(2500);
  const said = await askAll(page, 'competition');
  const words = [...said].flat().join('\n');
  expect(words).toMatch(/how far, and the club is up to you/);
  expect(words).not.toMatch(/\bplays?\b.{0,12}\d|uphill|downhill|confidence|\bfewest strokes|\blikely to finish|higher than you|lower than you|\d+%/i);
  await ask(page).tap();
  await page.waitForTimeout(400);
  await shot(page, 'explain-competition');
  await button(page, 'Everything on this screen, as a list').tap();
  await expect(page.getByRole('dialog', { name: 'Everything on this screen' })).not.toContainText(/hills and wind|likely to finish|plays like/i);
  await stop();
});

for (const theme of ['light', 'dark', 'outdoor'] as const) {
  test(`${theme}: easy to see, hear and work`, async ({ page, context, watch }) => {
    test.setTimeout(90_000);
    await forecast(context, watch, { kmh: 18, from: 200 });
    await page.setViewportSize({ width: 393, height: 700 });
    const stop = await standAt(context, back(3, 135), 5);
    await open(page, startingOn(3), [drive(3)], { theme });
    await smart(page);
    await ask(page).tap();
    await page.waitForTimeout(600);
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-key^="chance"]')!.click());
    await page.waitForTimeout(800);
    await shot(page, `explain-${theme}`);
    expect.soft(await faint(page)).toEqual([]);
    const { faults, order } = await heard(page);
    expect.soft(faults).toEqual([]);
    expect.soft(await loose(page)).toEqual([]);
    if (theme === 'light') {
      console.log(`HEARD|${order.join(' / ')}`);
      expect(order.join()).toContain('button: The club to hit');
      await expect(page.locator('dialog.explain [role="status"]')).toContainText('How the shot is likely to go. Out of 100 shots');
      // With the keyboard alone: along to a thing, and Enter.
      await button(page, 'Everything on this screen, as a list').focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(card(page).getByRole('heading')).toHaveText('Back');
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab');
        if (await page.evaluate(() => document.activeElement?.getAttribute('data-key')?.startsWith('beside'))) break;
      }
      await page.keyboard.press('Enter');
      await expect(card(page).getByRole('heading')).toHaveText('Where each club would finish');
      await expect(page.locator('.explain-things [aria-pressed="true"] i').first()).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(layer(page)).toBeHidden();
      await expect(ask(page)).toBeFocused();
    }
    await stop();
  });
}
