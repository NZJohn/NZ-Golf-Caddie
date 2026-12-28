/**
 * Rule 4.3a: with a competition round under way, nothing about heights, and no club, line or lie from the app, on any screen.
 *
 * Goes to every address the app has and taps everything there is to tap, reading the words on the screen, the words only a
 * screen reader hears, what is drawn on canvases, and what the background workers are asked and answer. The same walk in an
 * ordinary round has to find plenty, or this would prove nothing.
 */
import type { Page } from '@playwright/test';
import type { RoundEvent } from '../src/round/types.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { holeOf } from './on-course.ts';
import { COURSE, eventsOf, putRounds, roundOf, rows, theRound } from './play-steps.ts';
import { shot } from './shots.ts';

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
];
/** The words that name what is off are allowed. */
const NAMING = /Plays-like distances|Heights, climbs and slopes|Which club to hit and where to aim|What was suggested in earlier rounds|Climbs, plays-like distances and club advice stay hidden[^.]*\./gi;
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
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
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
const spied = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { seen: string[] }).seen.splice(0));
const BAD_WORK = /worker: (?:answer|shot)|said: (?:answer|advice|problem|short)|heights|slope/;

/** What is wrong with the screen as it is now. */
async function look(page: Page, where: string): Promise<string[]> {
  const found = [...banned(await words(page)), ...(await spied(page)).filter((s) => BAD_WORK.test(s) || banned(s).length)];
  return [...new Set(found)].map((f) => `${where}: ${f}`);
}

// ---- Going everywhere ----

const map = holeOf(COURSE, 5).id;
const enc = encodeURIComponent;
const PLACES = {
  play: ['play', 'play/new', `play/new/${COURSE}`, 'play/practice', `play/practice/${COURSE}`, 'play/now', 'play/now/card', `play/now/card/${enc(holeOf(COURSE, 1).id)}`, 'play/now/summary'],
  before: ['play/old', 'play/old/card', `play/old/card/${enc(holeOf(COURSE, 1).id)}`, 'play/old/summary'],
  courses: ['courses', `courses/${COURSE}`, `courses/${COURSE}/map`, `courses/${COURSE}/map/${enc(map)}`, `courses/${COURSE}/cards`, `courses/${COURSE}/cards/new`, `courses/${COURSE}/edit`, `courses/${COURSE}/edit/${enc(map)}`],
  rest: ['shot', '', 'bag', 'bag/club/7i', 'bag/new', 'settings', 'settings/bag', 'settings/wind', 'settings/courses', 'settings/photos', 'settings/backup', 'settings/phone', 'settings/about'],
};
/** These end the round, take something away, leave the app, or start something slow. What they lead to is on another address. */
const LEAVE = /^(finish|delete|remove|start|save|load|download|update|cancel download|end|undo|redo|put back|share|install|check this phone|get |course website|clear|abandon|yes|resume|back$)/i;

async function goTo(page: Page, hash: string): Promise<void> {
  await page.evaluate((h) => void (location.hash = h), hash);
  await page.waitForTimeout(250);
  await settled(page).catch(() => undefined);
}
/** What can be tapped now, each named once. A list of holes or courses is one thing to tap, not eighteen. */
const taps = (page: Page): Promise<{ name: string; at: number }[]> =>
  page.evaluate(() => {
    const top = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body;
    const all = [...document.querySelectorAll<HTMLElement>('button, summary, [role="switch"], input[type="radio"], label:has(input[type="radio"])')];
    const seen = new Set<string>();
    return all.flatMap((el, at) => {
      if (!top.contains(el) || !el.checkVisibility() || (el as HTMLButtonElement).disabled) return [];
      const name = (el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').trim();
      const kind = name.replace(/\d+/g, '#');
      return !name || seen.has(kind) ? [] : (seen.add(kind), [{ name, at }]);
    });
  });
const tap = (page: Page, at: number): Promise<void> =>
  page.evaluate((i) => document.querySelectorAll<HTMLElement>('button, summary, [role="switch"], input[type="radio"], label:has(input[type="radio"])')[i]?.click(), at);

/** Looks at each address, then again after each thing there is tapped, and one level deeper in whatever that opened. */
async function walk(page: Page, places: string[], tapping: boolean): Promise<{ found: string[]; steps: string[] }> {
  const found: string[] = [];
  const steps: string[] = [];
  const done = new Set<string>();
  const see = async (where: string) => {
    steps.push(where);
    found.push(...(await look(page, where)));
  };
  for (const place of places) {
    await goTo(page, place);
    await page.waitForTimeout(500);
    await see(place || '(start)');
    const here = place.split('/').slice(0, 1).concat(place.split('/').slice(2, 3)).join('/');
    for (const first of tapping ? await taps(page) : []) {
      const key = `${here} ${first.name.replace(/\d+/g, '#')}`;
      if (LEAVE.test(first.name) || done.has(key)) continue;
      done.add(key);
      await goTo(page, 'settings/about');
      await goTo(page, place);
      const now = (await taps(page)).find((t) => t.name.replace(/\d+/g, '#') === first.name.replace(/\d+/g, '#'));
      if (!now) continue;
      await tap(page, now.at);
      await page.waitForTimeout(300);
      await see(`${place} > ${first.name}`);
      if (!(await page.locator('dialog[open]').count())) continue;
      for (const second of (await taps(page)).slice(0, 14)) {
        const deep = `${key} > ${second.name.replace(/\d+/g, '#')}`;
        if (LEAVE.test(second.name) || /^done$|^cancel$/i.test(second.name) || done.has(deep)) continue;
        done.add(deep);
        const open = (await taps(page)).find((t) => t.name === second.name);
        if (!open) break; // that one closed the sheet
        await tap(page, open.at);
        await page.waitForTimeout(120);
        await see(`${place} > ${first.name} > ${second.name}`);
      }
      await page.keyboard.press('Escape');
    }
  }
  return { found, steps };
}

// ---- The phone ----

const from = (n: number): [number, number] => holeOf(COURSE, n).line[0]!;
const old = (id: string): RoundEvent[] => [
  {
    kind: 'shot', id: 'e1', roundId: id, n: 1, at: 5,
    shot: {
      id: 's1', hole: holeOf(COURSE, 1).id, from: from(1), accuracyM: 4, lie: 'tee', clubId: '7i', clubName: '7-iron', size: 'full', target: holeOf(COURSE, 1).green.centre,
      advised: { clubId: '9i', size: 'full', playsLikeM: 147 }, wind: null, tempC: 12, end: null, provisional: false, dead: false, at: 5,
    },
  },
  { kind: 'score', id: 'e2', roundId: id, n: 2, at: 6, hole: holeOf(COURSE, 1).id, player: 'me', score: { strokes: 5, putts: 2, penalties: 0, pickedUp: false } },
];
async function onCourse(page: Page, competition: boolean): Promise<void> {
  const context = page.context();
  await standAt(context, from(1));
  await putRounds(page, [roundOf('old', { startedAt: 1, finishedAt: 7, updatedAt: 7 }), roundOf('now', { competition })], old('old'));
  await spy(page);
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
    await onCourse(page, true);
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
  const onMap = `courses/${COURSE}/map/${enc(map)}`;
  expect((await at(onMap)).join('\n')).toMatch(/up\|down/);
  await button(page, 'Slopes').tap();
  await page.waitForTimeout(2000);
  expect((await look(page, 'slopes')).join('\n')).toMatch(/coloured a slope|heights/);
  await page.goto('./#play/now');
  await page.waitForTimeout(3000);
  expect((await look(page, 'round')).join('\n')).toMatch(/worker: shot[\s\S]*said: advice/);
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
});

test('turned on when the round is set up, it is written down with what was hidden, and so is every shot without advice', async ({ page, context }) => {
  await standAt(context, from(1));
  await putRounds(page, []);
  await page.goto(`./#play/new/${COURSE}`);
  await page.reload();
  await page.getByText('Competition round').tap();
  await expect(page.getByText('A committee can ban distance devices completely.')).toBeVisible();
  await shot(page, `comp-start-${test.info().project.name}`);
  await button(page, 'Start round').tap();
  await expect(page.locator('[data-hole]')).toBeVisible();
  const round = await theRound(page);
  expect(round).toMatchObject({ competition: true, practice: false });
  expect(round.hidden).toEqual(expect.arrayContaining(['Plays-like distances', 'Which club to hit and where to aim']));
  await page.getByRole('button', { name: /^Mark shot/ }).tap();
  await expect.poll(async () => (await eventsOf(page, round.id)).filter((e) => e.kind === 'shot').length).toBe(1);
  await shot(page, `comp-round-${test.info().project.name}`);
  const events = await eventsOf(page, round.id);
  expect(events.find((e) => e.kind === 'shot')).toMatchObject({ shot: { advised: null } });
  expect(JSON.stringify([events, await rows(page, 'rounds')])).not.toMatch(/playsLikeM|climb|ElevationM/);
  // It can't be got round by starting something else.
  await page.goto('./#play');
  await expect(page.getByRole('link', { name: 'Resume' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Start|Practise/ })).toHaveCount(0);
});
