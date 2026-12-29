/**
 * Rule 4.3a: with a competition round under way, nothing about heights, and no club, line or lie from the app, on any screen.
 *
 * Goes to every address the app has and taps everything there is to tap, reading the words on the screen, the words only a
 * screen reader hears, what the voice says, what is drawn on canvases, and what the background workers are asked and answer. The same walk in an
 * ordinary round has to find plenty, or this would prove nothing.
 */
import type { Page } from '@playwright/test';
import { localFrame } from '../src/geo/geo.ts';
import type { RoundEvent } from '../src/round/types.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test, turn } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { holeOf } from './on-course.ts';
import { COURSE, eventsOf, putRounds, roundOf, rows, theRound } from './play-steps.ts';
import { shot } from './shots.ts';
import { session } from './range-steps.ts';
import { giveVoice, words as spoken } from './speech.ts';
import { check, SIZES } from './sizes.ts';

// ---- What mustn't be there ----

const M = String.raw`\d+\s?(?:m|yd|ft|cm)\b`;
const BANNED: RegExp[] = [
  /\bplays?\b.{0,12}\d/i, // "128 m, plays 141"
  new RegExp(`${M} (?:up|down)\\b`, 'i'), // "6 m up"
  /\b(?:up|down)hill\b/i,
  /\bgreen level\b/i,
  /\baim (?:\d|straight|left|right)/i,
  /\bswing\. /i, // "Full swing. Aim…"
  new RegExp(`\\bfinish(?:es)? ${M}|${M} (?:short|past)\\b|\\bright on it\\b`, 'i'), // the clubs either side
  /\d ?% ?(?:slope|–|to)|\bslope drops|near flat|steep/i,
  /\bfront to back, .{0,40}(?:fall|lean|tilt|drop)/i,
  /\btight lie|\bsuggest|\brecommend/i,
  /\b(?:about|under|over) \d+%/i, // "About 60% hit the green"
  /\bconfidence\b|\bin play\b|\bleaves (?:about )?\d/i,
  /\bland it\b|\balong the ground\b|\bpunched\b|\b\d\.\d strokes\b|\bshot by shot\b/i, // around the green, past trees and the plan
  /\bon average\b|\byou average \d|\bfairways hit\b|\bgreens hit\b|\bup and downs\b|\blongest drive\b/i, // what their rounds add up to
];
/** The words that name what is off are allowed, and so is the example in an empty note. */
const NAMING = /Such as: aim left of the bunker|Plays-like distances|Heights, climbs and slopes|Which club to hit and where to aim|What was suggested in earlier rounds|Climbs, plays-like distances and club advice stay hidden[^.]*\./gi;
const banned = (text: string): string[] => {
  const words = text.replace(NAMING, ' ');
  return BANNED.flatMap((b) => {
    const m = b.exec(words);
    return m ? [`${b}: …${words.slice(Math.max(0, m.index - 40), m.index + 50)}…`.replace(/\s+/g, ' ')] : [];
  });
};

/** Notes what is drawn, what the workers are asked and say, and any heights read from storage. */
const spy = (page: Page) =>
  page.addInitScript(() => {
    const seen: string[] = ((window as unknown as { spiedOn: string[] }).spiedOn = []);
    const note = (s: string) => void (seen.length < 5000 && seen.push(s));
    const say = (d: unknown): void => {
      const m = d as { ask?: { kind: string }; reply?: { kind?: string; best?: unknown }; meta?: unknown } | null;
      if (m?.ask) note(`asked a worker: ${m.ask.kind}`);
      if (m?.reply && !Array.isArray(m.reply)) note(`a worker said: ${m.reply.kind ?? 'answer'}`);
    };
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(...a: ConstructorParameters<typeof Worker>) {
        super(...a);
        this.addEventListener('message', (e) => say(e.data));
      }
      override postMessage(...a: [never, never]) {
        say(a[0]);
        super.postMessage(...a);
      }
    };
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      if (typeof key === 'string' && key.endsWith('/terrain')) note('read the heights');
      return get.call(this, key);
    };
    const { set, get: was } = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'fillStyle')!;
    Object.defineProperty(CanvasRenderingContext2D.prototype, 'fillStyle', {
      get: was,
      set(v) {
        if (/^#(f9d24a|f08c22|c93024|560d2e)$/i.test(String(v))) note('coloured a slope');
        set!.call(this, v);
      },
    });
    const write = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (...a) {
      note(`wrote on a canvas: ${a[0]}`);
      return write.apply(this, a);
    };
  });

/** Everything on the page in words, seen or only heard, open or shut. */
const words = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const out = [document.body.innerText];
    for (const el of document.querySelectorAll('*')) {
      for (const a of ['aria-label', 'aria-description', 'aria-valuetext', 'title', 'alt', 'placeholder']) out.push(el.getAttribute(a) ?? '');
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) out.push(el.value);
      if (el.matches('.sr, svg title, svg desc, svg text, [role="status"], option')) out.push(el.textContent ?? '');
    }
    return out.filter(Boolean).join('\n');
  });
const spied = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { spiedOn: string[] }).spiedOn.splice(0));
const BAD_WORK = /worker: (?:answer|shot|scene|caddie|plan|trees)|said: (?:answer|advice|problem|short)|heights|slope/;

/** What is wrong with the screen as it is now. */
async function look(page: Page, where: string): Promise<string[]> {
  const out = (await spoken(page)).filter((s) => banned(s).length).map((s) => `spoke: ${s}`);
  const found = [...banned(await words(page)), ...out, ...(await spied(page)).filter((s) => BAD_WORK.test(s) || banned(s).length)];
  return [...new Set(found)].map((f) => `${where}: ${f}`);
}

// ---- Going everywhere ----

const map = holeOf(COURSE, 5).id;
const enc = encodeURIComponent;
const PLACES = {
  play: ['play', 'play/new', `play/new/${COURSE}`, 'play/practice', `play/practice/${COURSE}`, 'play/now', 'play/now/card', `play/now/card/${enc(holeOf(COURSE, 1).id)}`, 'play/now/summary'],
  before: ['play/old', 'play/old/card', `play/old/card/${enc(holeOf(COURSE, 1).id)}`, 'play/old/summary', 'play/chair'],
  courses: ['courses', `courses/${COURSE}`, `courses/${COURSE}/map`, `courses/${COURSE}/map/${enc(map)}`, `courses/${COURSE}/cards`, `courses/${COURSE}/cards/new`, `courses/${COURSE}/edit`, `courses/${COURSE}/edit/${enc(map)}`],
  rest: ['shot', '', 'bag', 'bag/club/7i', 'bag/new', 'bag/range', 'bag/range/now', 'settings', 'settings/bag', 'settings/caddie', 'settings/wind', 'settings/lies', 'settings/voice', 'settings/courses', 'settings/photos', 'settings/backup', 'settings/phone', 'settings/about', 'settings/help', 'settings/help/plays',
    // "Your game", which is one locked screen until the round is over.
    'play/stats', 'play/stats/trends/score', 'play/stats/trends/fairways', 'play/stats/records', `play/stats/records/${COURSE}`, 'play/stats/lost', 'play/stats/caddie'],
};
/** These end the round, take something away, leave the app, or start something slow. What they lead to is on another address. */
const LEAVE = /^(finish|delete|remove|start|save|load|download|update|cancel download|end|undo|redo|put back|share|install|check this phone|get |course website|clear|abandon|yes|resume|back$)/i;

async function goTo(page: Page, hash: string): Promise<void> {
  await page.evaluate((h) => void (location.hash = h), hash);
  await page.waitForTimeout(250);
  await settled(page).catch(() => undefined);
}
const TAPPABLE = 'button, summary, [role="switch"], input[type="radio"], label:has(input[type="radio"])';
/** One name for each sort of thing: a list of holes or courses is one thing to tap, not eighteen. */
const sort = (name: string): string => name.replace(/\d+/g, '#').replace(/^(Favourite|(?:More|Less) (?:distance|backspin|scatter)), .*/i, '$1');
/** What can be tapped now, on whatever is on top. */
async function taps(page: Page): Promise<{ name: string; at: number }[]> {
  const all = await page.evaluate((what) => {
    const top = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body;
    return [...document.querySelectorAll<HTMLElement>(what)].flatMap((el, at) =>
      top.contains(el) && el.checkVisibility() && !(el as HTMLButtonElement).disabled
        ? [{ name: (el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').trim(), at }]
        : [],
    );
  }, TAPPABLE);
  const seen = new Set<string>();
  return all.filter(({ name }) => name && !LEAVE.test(name) && !seen.has(sort(name)) && seen.add(sort(name)));
}
/** False when it isn't there to tap any more. */
async function tap(page: Page, name: string): Promise<boolean> {
  const now = (await taps(page)).find((t) => sort(t.name) === sort(name));
  if (now) await page.evaluate(([what, i]) => document.querySelectorAll<HTMLElement>(what)[i]?.click(), [TAPPABLE, now.at] as const);
  await page.waitForTimeout(250);
  return !!now;
}

/** Looks at each address, then again after each thing there is tapped, and after each thing in whatever that opened. */
async function walk(page: Page, places: string[], tapping: boolean): Promise<{ found: string[]; steps: string[] }> {
  const found: string[] = [];
  const steps: string[] = [];
  const done = new Set<string>();
  const see = async (where: string) => {
    steps.push(where);
    found.push(...(await look(page, where)));
  };
  /** Back to an address, afresh, and into a sheet there. */
  const open = async (place: string, ...names: string[]): Promise<boolean> => {
    await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => (d as HTMLDialogElement).close()));
    await goTo(page, 'settings/about');
    await goTo(page, place);
    for (const name of names) if (!(await tap(page, name))) return false;
    return true;
  };
  const sheet = (): Promise<string | null> => page.evaluate(() => [...document.querySelectorAll('dialog[open]')].pop()?.getAttribute('aria-label') ?? null);
  for (const place of places) {
    await goTo(page, place);
    await page.waitForTimeout(500);
    await see(place || '(start)');
    const map = page.locator('.map canvas').first();
    if (await map.isVisible()) {
      // Measures to the middle of the map, as a tap there does.
      await map.press('Enter');
      await page.waitForTimeout(400);
      await see(`${place} > a tap on the map`);
      if (await tap(page, 'Aim here')) await see(`${place} > a tap on the map > Aim here`);
    }
    if (!tapping) continue;
    const screen = place.split('/').filter((_, i) => i !== 1).join('/');
    for (const first of await taps(page)) {
      if (done.has(`${screen} ${sort(first.name)}`)) continue;
      done.add(`${screen} ${sort(first.name)}`);
      if (!(await open(place, first.name))) continue;
      await see(`${place} > ${first.name}`);
      const title = await sheet();
      if (title === null) continue;
      for (const second of await taps(page)) {
        const key = `${sort(title)} ${sort(second.name)}`;
        if (/^(done|cancel|close)$/i.test(second.name) || done.has(key)) continue;
        done.add(key);
        if ((await sheet()) !== title && !(await open(place, first.name))) break;
        if (await tap(page, second.name)) await see(`${place} > ${first.name} > ${second.name}`);
      }
    }
  }
  return { found, steps };
}

// ---- The phone ----

const from = (n: number): [number, number] => holeOf(COURSE, n).line[0]!;
/** A month ago, so that "Your game" has a round to show once there is no competition. */
const THEN = Date.now() - 30 * 86_400_000;
const old = (id: string): RoundEvent[] => [
  {
    kind: 'shot', id: 'e1', roundId: id, n: 1, at: THEN + 5,
    shot: {
      id: 's1', hole: holeOf(COURSE, 1).id, from: from(1), accuracyM: 4, lie: 'tee', clubId: '7i', clubName: '7-iron', size: 'full', target: holeOf(COURSE, 1).green.centre,
      advised: { clubId: '9i', size: 'full', playsLikeM: 147 }, wind: null, tempC: 12, end: null, provisional: false, dead: false, at: THEN + 5,
    },
  },
  { kind: 'score', id: 'e2', roundId: id, n: 2, at: THEN + 6, hole: holeOf(COURSE, 1).id, player: 'me', score: { strokes: 5, putts: 2, penalties: 0, pickedUp: false } },
  { kind: 'finish', id: 'e3', roundId: id, n: 3, at: THEN + 7 },
];
/** `chair` leaves a practice round unfinished as well. */
async function onCourse(page: Page, competition: boolean, chair = false): Promise<void> {
  const context = page.context();
  await standAt(context, from(1));
  await putRounds(page, [roundOf('old', { startedAt: THEN, finishedAt: THEN + 7, updatedAt: THEN + 7 }), ...(chair ? [roundOf('chair', { startedAt: 2, practice: true })] : []), roundOf('now', { competition })], old('old'), {
    ranges: [session('now', { finishedAt: null }), session('old', { startedAt: 5 })],
    settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo', voice: { on: true, itself: true, pick: null, speed: 'normal' } }],
  });
  await spy(page);
  await giveVoice(page);
  await page.goto('./#play/now');
  await page.reload();
  await expect(page.locator('[data-hole]')).toBeVisible();
  await page.waitForTimeout(1500);
}

test.beforeEach(async ({ watch, context }) => {
  watch.expected.push(/GPU stall due to ReadPixels/, /photo/);
  await forecast(context, watch, { kmh: 25, from: 200 });
});

for (const [area, places] of Object.entries(PLACES)) {
  test(`in a competition nothing the Rules forbid is anywhere in the app: ${area}`, async ({ page }) => {
    test.setTimeout(240_000);
    await onCourse(page, true, true);
    // Every address at both sizes, and everything that can be tapped at one of them: it takes minutes.
    const tapping = test.info().project.name === 'pixel';
    const began = Date.now();
    const { found, steps } = await walk(page, places, tapping);
    console.log(`${area}: looked ${steps.length} times in ${Math.round((Date.now() - began) / 1000)} s\n${tapping ? steps.join('\n') : ''}`);
    expect(found).toEqual([]);
    if (tapping) expect(steps.length).toBeGreaterThan(places.length * 1.5);
  });
}

test('the same walk in an ordinary round finds plenty, so it would have seen it', async ({ page }) => {
  test.setTimeout(120_000);
  await onCourse(page, false);
  const at = async (place: string) => {
    await goTo(page, place);
    await page.waitForTimeout(2500);
    return look(page, place);
  };
  expect((await at('shot')).join('\n')).toMatch(/plays[\s\S]*worker: answer/);
  expect((await at('play/stats')).join('\n')).toMatch(/fairways hit/i);
  const onMap = `courses/${COURSE}/map/${enc(map)}`;
  expect((await at(onMap)).join('\n')).toMatch(/up\|down/);
  await button(page, 'Slopes').tap();
  await page.waitForTimeout(2000);
  expect((await look(page, 'slopes')).join('\n')).toMatch(/coloured a slope|heights/);
  await page.goto('./#play/now');
  await page.waitForTimeout(3000);
  await button(page, 'Say it').or(button(page, 'Stop')).tap();
  await page.waitForTimeout(500);
  const round = (await look(page, 'round')).join('\n');
  expect(round).toMatch(/spoke: .*Aim/);
  expect(round).toMatch(/worker: shot[\s\S]*said: advice/);
  expect(round).toMatch(/worker: scene[\s\S]*worker: caddie/);
  expect(round).toMatch(/confidence/i);
});

test('none of the smart caddie: no plan, no chances, nowhere to land it, and nothing worked out behind the screen', async ({ page, context }) => {
  test.setTimeout(120_000);
  const h = holeOf(COURSE, 1);
  const f = localFrame(h.green.centre);
  const near = (metres: number) => {
    const p = f.toXY(h.line.at(-2)!);
    const d = Math.hypot(...p);
    return f.toLngLat([(p[0] * metres) / d, (p[1] * metres) / d]);
  };
  const smart = page.locator('.plan-card, .advice-chance, .advice-past, .land-spot, .short-side, .plan-dot');
  const found: Record<string, string[]> = {};
  await spy(page);
  for (const competition of [true, false]) {
    const kind = competition ? 'competition' : 'ordinary';
    found[kind] = [];
    await putRounds(page, [roundOf('now', { competition })]);
    for (const [where, at] of [['tee', from(1)], ['approach', near(130)], ['green', near(28)]] as const) {
      const stop = await standAt(context, at);
      await page.goto('./#play/now');
      await page.reload();
      await expect(page.locator('[data-hole]')).toBeVisible();
      await page.waitForTimeout(3500);
      if (competition) {
        await expect(smart, where).toHaveCount(0);
        await expect(page.locator('.sign.advice .sign-club'), where).toHaveText(/^\d+ m$/);
        await shot(page, `comp-${where}-${test.info().project.name}`);
      } else if (await smart.count()) found[kind]!.push(where);
      await page.getByRole('button', { name: 'More', exact: true }).tap();
      const plan = page.getByRole('dialog').getByRole('button', { name: /^Plan for this hole/ });
      if (competition) await expect(plan, where).toHaveCount(0);
      else if (await plan.count()) found[kind]!.push(`${where}, menu`);
      const asked = (await spied(page)).filter((s) => /worker: (scene|caddie|plan|trees|shot)/.test(s));
      if (competition) expect(asked, where).toEqual([]);
      else if (asked.some((s) => /caddie/.test(s))) found[kind]!.push(`${where}, worker`);
      await button(page, 'Done').tap();
      await stop();
    }
  }
  // The same places in an ordinary round have all of it, or this would prove nothing.
  expect(found.ordinary).toEqual(expect.arrayContaining(['tee', 'tee, menu', 'tee, worker', 'approach', 'approach, worker', 'green']));
});

test('the lock holds through a reload and in another tab, and ends with the round', async ({ page, context }) => {
  await onCourse(page, true);
  await page.goto('./#shot');
  await page.reload();
  await expect(page.getByText('The shot calculator is off while you play your competition round.')).toBeVisible();
  await shot(page, `comp-shot-${test.info().project.name}`);
  const other = await context.newPage();
  await other.goto(`./#courses/${COURSE}/map/${enc(map)}`);
  await other.locator('.map[data-ready]').waitFor();
  await expect(button(other, 'Slopes')).toHaveCount(0);
  await expect(other.locator('.reading')).not.toContainText(/up|down|level/);
  await shot(other, `comp-map-${test.info().project.name}`);
  // Finished in one tab, everything is back in both.
  await page.goto('./#play');
  await button(page, 'Finish this round').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Finish' }).tap();
  await expect(button(other, 'Slopes')).toBeVisible();
  await expect(other.locator('.reading').first()).toContainText(/up|down|level/);
  await page.goto('./#shot');
  await expect(page.getByRole('main')).toContainText(/plays \d/);
  expect((await theRound(page)).competition).toBe(true);

  // Carried on with, it is all off again, and the round says it was on for a while.
  await page.goto('./#play/now/summary');
  await expect(page.getByText(/^Played in competition mode, with these off: plays-like distances; heights, climbs and slopes/)).toBeVisible();
  await settled(page);
  await page.getByText(/^Played in competition mode/).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await shot(page, `comp-summary-${test.info().project.name}`);
  await page.getByRole('button', { name: /Carry on playing/ }).tap();
  await expect(page.locator('[data-hole]')).toBeVisible();
  await expect(button(other, 'Slopes')).toHaveCount(0);
  await page.goto('./#play/now/summary');
  await expect(page.getByText(/^The round was finished at .* and carried on with at .*\. In between, everything was on\.$/)).toBeVisible();
});

for (const competition of [true, false]) {
  test(`how far each club went in this round ${competition ? 'waits until a competition is over' : 'shows at once in an ordinary one'}`, async ({ page, context }) => {
    await standAt(context, from(1));
    const [a, b] = [holeOf(COURSE, 1).line[0]!, holeOf(COURSE, 1).green.centre];
    const hits = [0, 0.5, 0.8].map((part, i): RoundEvent => ({
      kind: 'shot', id: `e${i}`, roundId: 'now', n: i + 1, at: Date.now() - (9 - i) * 60_000,
      shot: {
        id: `s${i}`, hole: holeOf(COURSE, 1).id, from: [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part], accuracyM: 4, lie: 'fairway', clubId: '7i', clubName: '7-iron', size: 'full',
        target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: Date.now() - (9 - i) * 60_000,
      },
    }));
    await putRounds(page, [roundOf('now', { competition })], hits);
    await page.goto('./#play/now');
    await page.reload();
    await page.getByRole('button', { name: 'More', exact: true }).tap();
    await page.getByRole('dialog').getByRole('button', { name: /^Shots on this hole/ }).tap();
    const sheet = page.getByRole('dialog', { name: 'Shots on hole 1' });
    await expect(sheet).toContainText('7-iron');
    await settled(page);
    if (competition) await shot(page, `comp-shots-${test.info().project.name}`);
    expect(/\d+\s?m\b/.test(await sheet.innerText())).toBe(!competition);
    await sheet.getByRole('button', { name: 'Done' }).tap();
    await page.locator('.round-do').getByRole('button', { name: /^Mark/ }).tap();
    const strip = page.locator('.round-strip');
    await expect(strip).toContainText('Shot 4 saved');
    expect(/went/.test(await strip.innerText())).toBe(!competition);
    if (!competition) return;
    await page.goto('./#play/now/summary');
    await expect(page.getByRole('heading', { name: 'Finish the round?' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Your shots' })).toHaveCount(0);
    await button(page, 'Finish the round').tap();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Finish' }).tap();
    await expect(page.getByRole('region', { name: 'Your shots' })).toBeVisible();
  });
}

test('the range stays shut until the round is over, with nothing of it in My bag', async ({ page }) => {
  await onCourse(page, true);
  for (const place of ['bag/range', 'bag/range/now', 'bag/range/old']) {
    await page.goto(`./#${place}`);
    await expect(page.getByText('The range is off while you play your competition round.')).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(/ball|\d+ m\b/);
  }
  await shot(page, `comp-range-${test.info().project.name}`);
  await page.goto('./#bag');
  await expect(page.getByRole('link', { name: /^7-iron/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'At the range' })).toHaveCount(0);
  await page.goto('./#play');
  await button(page, 'Finish this round').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Finish' }).tap();
  await page.goto('./#bag');
  await page.getByRole('link', { name: 'At the range' }).tap();
  await expect(page.getByRole('link', { name: 'Carry on' })).toBeVisible();
});

test('practising stays shut until the round is over, even a practice round begun before it', async ({ page, context }) => {
  await standAt(context, from(1));
  const chair = { practice: true, startedAt: 2 };
  await putRounds(page, [roundOf('chair', chair), roundOf('done', { ...chair, finishedAt: 9 }), roundOf('now', { competition: true })], [{ kind: 'finish', id: 'f', roundId: 'done', n: 1, at: 9 }]);
  await page.goto('./#play/chair');
  await page.reload();
  await expect(page.getByText('Practice is off while you play your competition round.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Hit it/ })).toHaveCount(0);
  await shot(page, `comp-practice-${test.info().project.name}`);
  await page.goto('./#play/done/summary');
  await expect(page.getByText(/Practice round, from a chair/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Carry on playing/ })).toHaveCount(0);
  // Back as soon as it is over.
  await page.goto('./#play/now/summary');
  await button(page, 'Finish the round').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Finish' }).tap();
  await expect(page.getByRole('heading', { name: 'Round finished' })).toBeVisible();
  await page.goto('./#play/chair');
  await expect(page.getByRole('button', { name: /Hit it/ })).toBeVisible();
});

test('what the app says about it fits every screen', async ({ page }) => {
  test.skip(test.info().project.name !== 'pixel', 'it sets its own sizes');
  test.setTimeout(120_000);
  await onCourse(page, true);
  for (const [width, height, name] of [...SIZES, [412, 839, 'an ordinary Android phone']] as const) {
    await page.setViewportSize({ width, height });
    for (const place of ['shot', 'play', 'play/now/summary', `courses/${COURSE}/map/${enc(map)}`, 'settings/backup']) {
      await goTo(page, place);
      await page.waitForTimeout(300);
      await check(page, `${place} on ${name}`);
    }
    if (width === 951 || width === 320) {
      await goTo(page, 'shot');
      await shot(page, `comp-shot-${width}`);
    }
  }
});

test('turned on when the round is set up, it is written down with what was hidden, and so is every shot without advice', async ({ page, context }) => {
  await standAt(context, from(1));
  await putRounds(page, []);
  await page.goto(`./#play/new/${COURSE}`);
  await page.reload();
  await turn(page, 'Competition round', true);
  await expect(page.getByText('A committee can ban distance devices completely.')).toBeVisible();
  await shot(page, `comp-start-${test.info().project.name}`);
  await page.getByRole('button', { name: /^Start round/ }).tap();
  await expect(page.locator('[data-hole]')).toBeVisible();
  const round = await theRound(page);
  expect(round).toMatchObject({ competition: true, practice: false });
  expect(round.hidden).toEqual(expect.arrayContaining(['Plays-like distances', 'Which club to hit and where to aim']));
  await page.waitForTimeout(600); // Start round was in the same place, and sooner than this it's that tap bouncing
  await page.getByRole('button', { name: /^Mark shot/ }).tap();
  await expect.poll(async () => (await eventsOf(page, round.id)).filter((e) => e.kind === 'shot').length).toBe(1);
  await page.waitForTimeout(2500);
  await shot(page, `comp-round-${test.info().project.name}`);
  const events = await eventsOf(page, round.id);
  expect(events.find((e) => e.kind === 'shot')).toMatchObject({ shot: { advised: null } });
  expect(JSON.stringify([events, await rows(page, 'rounds')])).not.toMatch(/playsLikeM|climbM|ElevationM/);
  // It can't be got round by starting something else.
  await page.goto('./#play');
  await expect(page.getByRole('link', { name: 'Resume' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Start|Practise/ })).toHaveCount(0);
});
