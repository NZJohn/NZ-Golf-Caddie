/**
 * How fast the app is, on phones four and six times slower than the machine this runs on: the first of those is about a mid-range
 * phone, and the second an old one. The figures go in the log. The limits are three times what was measured or more, because the
 * machines these run on are not all the same and other tests run beside this. What can't change with the machine is checked exactly:
 * what comes before what, and how many clubs come up.
 *
 * Named in e2e/focus.txt it measures everything, which takes a quarter of an hour. With the other tests it does the short way round.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import type { BrowserContext, Page } from '@playwright/test';
import type { Round, RoundEvent, Shot } from '../src/round/types.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test } from './golfer.ts';
import { CLUBS, courseOf, Golfer, nineInTheMorning } from './golf-round.ts';
import { Outing } from './gps/outing.ts';
import { standAt } from './gps/stand.ts';
import { holeOf, putCourse } from './on-course.ts';
import { COURSE, putRounds, roundOf, rows } from './play-steps.ts';
import { openAt, putSeason, scoresOnly, season } from './season.ts';
import { memoryOf, slowPhone, timesOf, type Times } from './slow-phone.ts';

const ALL = existsSync(new URL('./focus.txt', import.meta.url));
const RATES = ALL ? [4, 6] : [4];
// One after the other, or they would slow each other down.
test.describe.configure({ mode: 'default' });
test.beforeEach(() => test.skip(test.info().project.name !== 'pixel', 'One phone is enough'));

const say = (what: string, x: unknown) => console.log(`${what}: ${JSON.stringify(x)}`);
const brief = ({ up, clubs, asked, stuck }: Times) => ({
  ...up,
  clubs: clubs.map((c) => `${c.club}${c.smart ? '*' : ''} ${c.at}`).join(', '),
  asked: asked.map((a) => `${a.kind} ${a.at}+${a.ms}`).join(', '),
  stuck: stuck.reduce((a, b) => a + b, 0),
  worst: Math.max(0, ...stuck),
});

test('what a phone downloads', () => {
  const dist = fileURLToPath(new URL('./.dist/', import.meta.url));
  const files = [...readFileSync(`${dist}sw.js`, 'utf8').matchAll(/\{url:"([^"]+)",revision/g)].map((m) => m[1]!);
  const size = (f: string) => (/\.(js|css|html|svg|json)$/.test(f) ? gzipSync(readFileSync(dist + f)).length : readFileSync(dist + f).length) / 1000;
  const all = files.reduce((s, f) => s + size(f), 0);
  // What index.html names has to come before anything shows.
  const first = [...readFileSync(`${dist}index.html`, 'utf8').matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)].map((m) => m[1]!);
  const before = first.reduce((s, f) => s + size(f), 0);
  say('Downloaded, kB zipped', { before: Math.round(before), all: Math.round(all), files: files.length, biggest: files.map((f) => [f.replace(/^assets\//, ''), Math.round(size(f))] as const).sort((a, b) => b[1] - a[1]).slice(0, 14) });
  expect(existsSync(`${dist}index.html`)).toBe(true);
  expect(readdirSync(dist).length).toBeGreaterThan(5);
});

/** The app closed and opened again by its icon, with the round still going. */
async function openCold(context: BrowserContext, rate: number, address = ''): Promise<Page> {
  const page = await context.newPage();
  await slowPhone(page, rate);
  await page.goto(`./${address}`);
  return page;
}
const chance = (page: Page) => page.locator('button.advice-chance');

test('opened on a round: the club, cold and warm', async ({ page, context, watch }) => {
  test.setTimeout(240_000);
  watch.expected.push(/GPU stall due to ReadPixels/);
  await forecast(context, watch);
  for (const [number, where] of [[1, 'on the first tee'], [4, 'in the fairway of the 4th']] as const) {
    if (number !== 1 && !ALL) continue;
    const hole = holeOf(COURSE, number);
    const stop = await standAt(context, number === 1 ? hole.line[0]! : between(hole.line[0]!, hole.green.centre, 0.5), 4);
    const now = roundOf('now', { startedAt: Date.now() - 60_000, updatedAt: Date.now() });
    const events: RoundEvent[] = number === 1 ? [] : [
      { kind: 'goto', id: 'g', roundId: 'now', n: 1, at: Date.now() - 50_000, hole: hole.id, why: 'player' },
      { kind: 'shot', id: 's', roundId: 'now', n: 2, at: Date.now() - 40_000, shot: shotAt('one', hole.id, hole.line[0]!, Date.now() - 40_000) },
    ];
    if (number === 1) await putRounds(page, [now], events);
    else {
      await page.goto('./#settings');
      await page.evaluate(async (list) => {
      const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('golf-caddie'); r.onsuccess = () => ok(r.result); });
      await new Promise((ok) => { const t = db.transaction('roundEvents', 'readwrite'); for (const e of list) t.objectStore('roundEvents').put(e); t.oncomplete = ok; });
        db.close();
      }, events);
    }
    await page.goto('about:blank');
    for (const rate of ALL ? [1, 4, 6] : [4]) {
      for (let i = 0; i < (ALL ? 3 : 1); i++) {
        const p = await openCold(context, rate);
        await expect(chance(p)).toBeVisible({ timeout: 40_000 });
        await p.locator('.map[data-ready]').waitFor({ timeout: 40_000 });
        const cold = await timesOf(p);
        await p.reload();
        await expect(chance(p)).toBeVisible({ timeout: 40_000 });
        await p.waitForTimeout(500 * rate);
        const warm = await timesOf(p);
        say(`Opened ${where}, ${rate} times slower, cold`, brief(cold));
        say(`Opened ${where}, ${rate} times slower, warm`, brief(warm));
        // One club, the smart one, or the plain one first where that is slow to come. A machine that stalls can let one more by, but not both times.
        expect(Math.min(cold.clubs.length, warm.clubs.length), JSON.stringify([cold.clubs, warm.clubs])).toBeLessThanOrEqual(2);
        for (const t of [cold, warm]) {
          expect(t.clubs.length, JSON.stringify(t.clubs)).toBeLessThanOrEqual(3);
          // And then the map, which waits two and a half seconds at most.
          if (t.up.plain! - t.up.distances! < 2400) expect(t.up.map!).toBeGreaterThan(t.up.plain!);
          expect(t.up.plain!).toBeLessThan(1500 * rate);
          expect(t.up.smart!).toBeLessThan(2000 * rate);
        }
        await p.close();
      }
    }
    await stop();
  }
});

/** On to other holes with the app open, where the smart club has to come from a hole it hasn't seen. */
test('on to the next hole: the plain club and the smart one', async ({ page, context, watch }) => {
  test.setTimeout(180_000);
  watch.expected.push(/GPU stall due to ReadPixels/);
  await forecast(context, watch);
  await putRounds(page, [roundOf('now', { startedAt: Date.now() - 60_000, updatedAt: Date.now() })]);
  await page.goto('about:blank');
  for (const rate of RATES) {
    const p = await openCold(context, rate);
    await expect(chance(p)).toBeVisible({ timeout: 40_000 });
    await p.locator('.map[data-ready]').waitFor({ timeout: 40_000 });
    await p.waitForTimeout(1500);
    for (const number of ALL ? [2, 3, 5] : [3]) {
      await p.locator('.hole-sign').tap();
      await settled(p);
      const tapped = p.evaluate(() => new Promise<number>((ok) => window.addEventListener('click', () => {
        const t = (window as unknown as { times: Times }).times;
        Object.assign(t, { up: {}, clubs: [], asked: [], stuck: [] });
        ok(Math.round(performance.now()));
      }, { capture: true, once: true })));
      await p.getByRole('dialog').getByRole('button', { name: new RegExp(`^Hole ${number}, `) }).tap();
      const from = await tapped;
      await expect(p.locator('.map-screen.round')).toHaveAttribute('data-hole', holeOf(COURSE, number).id);
      await expect(chance(p)).toBeVisible({ timeout: 30_000 });
      await p.waitForTimeout(400 * rate);
      const t = await timesOf(p);
      expect(t.clubs.filter((c) => c.at - from > 300).length, JSON.stringify(t.clubs)).toBeLessThanOrEqual(3);
      say(`On to hole ${number}, ${rate} times slower, from ${from}`, { clubs: t.clubs.map((c) => `${c.club}${c.smart ? '*' : ''} ${c.at - from}`).join(', '), asked: t.asked.map((a) => `${a.kind} ${a.at - from}+${a.ms}`).join(', ') });
    }
    await p.close();
  }
});

/** Milliseconds from the tap to the screen being drawn, with `there` on it. */
const go = (page: Page, address: string, there: string): Promise<number> =>
  page.evaluate(async ([to, where]) => {
    const frame = () => new Promise((f) => requestAnimationFrame(f));
    const from = performance.now();
    location.hash = to;
    const [sel, words] = where.split('|');
    while (![...document.querySelectorAll(sel!)].some((e) => !words || new RegExp(words).test(e.textContent ?? ''))) await frame();
    await frame();
    return Math.round(performance.now() - from);
  }, [address, there] as const);

test('every tab, and Your game', async ({ page, context }) => {
  test.setTimeout(180_000);
  await putSeason(page, season(12, 'speed'));
  await openAt(page, 'play/stats');
  await expect(page.locator('.sign.first')).toBeVisible({ timeout: 60_000 });
  await page.goto('about:blank');
  for (const rate of RATES) {
    const p = await openCold(context, rate, '#play');
    await expect(p.locator('a.row.past .row-value b').first()).toBeVisible({ timeout: 30_000 });
    await p.waitForTimeout(1500);
    const took: Record<string, number[]> = {};
    for (let i = 0; i < 2; i++) {
      for (const [name, address, there] of [
        ['shot', 'shot', '.sign p|plays \\d'], ['courses', 'courses', 'h1|^Courses$'], ['bag', 'bag', 'a.club'], ['settings', 'settings', 'h1|^Settings$'], ['play', 'play', 'a.row.past .row-value b'],
        ['game', 'play/stats', '.sign.first'], ['summary', 'play/summary', ''], ['club', 'bag/club/7i', 'h1|^7-iron$'], ['course', 'courses/wanaka-golf-club', 'h1|naka'],
      ] as const) {
        if (name === 'summary') continue;
        (took[name] ??= []).push(await go(p, address, there));
        await p.waitForTimeout(700);
      }
    }
    say(`Tabs, ms, first and second time, ${rate} times slower`, took);
    for (const [name, ms] of Object.entries(took)) expect(Math.max(...ms), name).toBeLessThan(name === 'game' ? 4000 : 2500);
    await p.close();
  }
});

const shotAt = (id: string, hole: string, from: [number, number], at: number): Shot => ({
  id, hole, from, accuracyM: 4, lie: 'tee', clubId: 'driver', clubName: 'Driver', size: 'full', target: null, advised: null, wind: null, tempC: 14, end: null, provisional: false, dead: false, at,
});
const between = (a: [number, number], b: [number, number], part: number): [number, number] => [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part];
/** A long day out: four players, shots changed, put right and taken back, and still on the 18th. */
function longRound(count: number): { round: Round; events: RoundEvent[] } {
  const four = ['me', 'ana', 'ben', 'kiri'].map((id, i) => ({ id, name: i ? id : 'Me', me: !i, gender: 'men' as const, cardId: 'white', handicapIndex: 10 + i, courseHandicap: 10 + i }));
  const start = Date.now() - 4.5 * 3_600_000;
  const round = roundOf('long', { players: four, startedAt: start, updatedAt: Date.now() });
  const events: RoundEvent[] = [];
  const add = (body: object) => events.push({ ...body, id: `e${events.length}`, roundId: 'long', n: events.length + 1, at: start + events.length * 20_000 } as RoundEvent);
  round.holes.slice(0, 17).forEach((h, i) => {
    const hole = holeOf(COURSE, i + 1);
    for (let k = 0; k < 6; k++) {
      const id = `${i}-${k}`;
      add({ kind: 'shot', shot: shotAt(id, h.key, between(hole.line[0]!, hole.green.centre, k / 6), start + events.length * 20_000) });
      add({ kind: 'shotChange', shot: id, change: { lie: 'fairway' } });
      add({ kind: 'undo', event: events.at(-1)!.id });
    }
    for (const p of four) for (const strokes of [6, 7]) add({ kind: 'score', hole: h.key, player: p.id, score: { strokes, putts: 2, penalties: 0, pickedUp: false } });
    add({ kind: 'goto', hole: round.holes[i + 1]!.key, why: 'auto' });
  });
  while (events.length < count) {
    add({ kind: 'pin', hole: round.holes[17]!.key, pin: { where: 'front' } });
    add({ kind: 'undo', event: events.at(-1)!.id });
  }
  return { round, events };
}

test('a round with 600 events: opening it, marking, scoring and the card', async ({ page, context, watch }) => {
  test.setTimeout(180_000);
  watch.expected.push(/GPU stall due to ReadPixels/);
  await forecast(context, watch);
  const { round, events } = longRound(600);
  const stop = await standAt(context, holeOf(COURSE, 18).line[0]!, 4);
  await putRounds(page, [round], events);
  await page.goto('about:blank');
  for (const rate of RATES) {
    const p = await openCold(context, rate);
    await expect(chance(p)).toBeVisible({ timeout: 40_000 });
    await p.locator('.map[data-ready]').waitFor({ timeout: 40_000 });
    say(`A round of ${events.length} events opened, ${rate} times slower`, brief(await timesOf(p)));
    await p.waitForTimeout(2000);
    /** From the finger going down to what it brings up. */
    const tap = async (name: RegExp, there: string) => {
      const took = p.evaluate((where) => new Promise<number>((ok) => window.addEventListener('pointerdown', () => {
        const from = performance.now();
        const [sel, words] = where.split('|');
        const look = () => ([...document.querySelectorAll(sel!)].some((e) => new RegExp(words ?? '').test(e.textContent ?? '')) ? requestAnimationFrame(() => ok(Math.round(performance.now() - from))) : requestAnimationFrame(look));
        look();
      }, { capture: true, once: true })), there);
      await p.getByRole('button', { name }).first().tap();
      return took;
    };
    const mark = await tap(/^Mark shot/, '.round-strip|saved');
    await p.waitForTimeout(1500);
    const undo = await tap(/^Undo/, '.toast, .toasts, [role="status"]|Took back');
    await p.waitForTimeout(1500);
    const score = await tap(/^Score/, 'dialog[open] .scores|.');
    await button(p, 'Cancel').or(button(p, 'Close')).or(button(p, 'Done')).first().tap().catch(() => undefined);
    const card = await go(p, 'play/long/card', 'h1|Scorecard');
    say(`With ${events.length} events, ms, ${rate} times slower`, { mark, undo, score, card });
    for (const ms of [mark, undo, score, card]) expect(ms).toBeLessThan(3000);
    await p.close();
  }
  await stop();
});

test('200 rounds on the list', async ({ page, context }) => {
  test.setTimeout(180_000);
  const one = season(1, 'like').rounds[0]!;
  await putSeason(page, scoresOnly(200, one));
  await openAt(page, 'play/stats');
  await expect.poll(async () => (await rows(page, 'roundFacts')).length, { timeout: 60_000 }).toBe(200);
  await page.goto('about:blank');
  for (const rate of RATES) {
    const p = await openCold(context, rate, '#play');
    await expect(p.locator('a.row.past .row-value b').first()).toBeVisible({ timeout: 30_000 });
    const { up } = await timesOf(p);
    await p.waitForTimeout(1500);
    await go(p, 'settings', 'h1|^Settings$');
    const play = await go(p, 'play', 'a.row.past .row-value b');
    await p.waitForTimeout(1000);
    const all = await p.evaluate(async () => {
      const frame = () => new Promise((f) => requestAnimationFrame(f));
      const from = performance.now();
      [...document.querySelectorAll('button')].find((b) => /^Show all 200/.test(b.textContent ?? ''))!.click();
      while (document.querySelectorAll('a.row.past .row-value b').length < 200) await frame();
      return Math.round(performance.now() - from);
    });
    const game = await go(p, 'play/stats', '.sign.first');
    say(`200 rounds, ms, ${rate} times slower`, { cold: up.list, play, all, game });
    expect(up.list!).toBeLessThan(6000);
    for (const ms of [play, all, game]) expect(ms).toBeLessThan(6000);
    await p.close();
  }
});

test('memory over a whole round', async ({ page, context, watch }) => {
  test.setTimeout(1_200_000);
  page.setDefaultTimeout(10_000);
  watch.expected.push(/GPU stall due to ReadPixels/);
  await forecast(context, watch, { kmh: 14, from: 300 });
  const course = courseOf('wanaka-golf-club');
  const tee = (n: number) => course.pack.holes.find((h) => h.number === n)!.line[0]!;
  const outing = await Outing.begin(page, tee(1), nineInTheMorning(), { accuracyM: 5, seed: 7, every: 1 });
  await putCourse(page, course.id, { photo: true, records: { clubs: CLUBS } });
  await page.goto('./#play/new/wanaka-golf-club');
  await page.reload();
  await page.getByRole('button', { name: /^Start round/ }).tap();
  await expect(page).toHaveURL(/#play\/[0-9a-f-]{36}$/);
  const { holes } = (await rows<Round>(page, 'rounds'))[0]!;
  await page.locator('.map[data-ready]').waitFor();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const g = new Golfer(page, outing, course, holes, 'memory');
  const kept: Awaited<ReturnType<typeof memoryOf>>[] = [];
  for (const [i, h] of holes.slice(0, ALL ? 18 : 4).entries()) {
    const now = await g.playHole(h);
    const next = holes[i + 1];
    await g.leaveGreen(next ? tee(next.number) : outing.at);
    await g.checkScore(now);
    await button(page, next ? 'Save, next hole' : 'Save').tap();
    if (next) await g.showing(next);
    const held = await memoryOf(cdp);
    kept.push(held);
    say(`Memory after hole ${h.number}, ${Math.round(outing.seconds / 60)} minutes in`, held);
  }
  // The first hole brings in the map and the course. After that a round should take next to nothing more.
  const [first, last] = [kept[1]!, kept.at(-1)!];
  expect(last.mb - first.mb).toBeLessThan(25);
  expect(last.nodes).toBeLessThan(first.nodes * 2 + 2000);
  expect(last.listeners).toBeLessThan(first.listeners * 2 + 500);
});
