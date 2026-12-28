/** What the round screen shows and saves while an answer is on its way, and how long that takes. */
import type { Page } from '@playwright/test';
import { distanceM, localFrame, type LngLat } from '../src/geo/geo.ts';
import type { Round } from '../src/round/types.ts';
import { courseBag } from './bag.ts';
import { forecast } from './forecast.ts';
import { button, expect, settled, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { saidBefore, say, smartSays } from './made-up.ts';
import { drawn, holeOf, packOf, putCourse } from './on-course.ts';
import { COURSE, eventsOf, roundOf } from './play-steps.ts';

test.beforeEach(({ watch }) => void watch.expected.push(/GPU stall due to ReadPixels/));

/** Metres short of the middle of a green, back down the hole. */
function short(number: number, metres: number): LngLat {
  const h = holeOf(COURSE, number);
  const f = localFrame(h.green.centre);
  const next = h.line.map(f.toXY).reverse().find((p) => Math.hypot(...p) >= metres)!;
  const d = Math.hypot(...next);
  return f.toLngLat([(next[0] / d) * metres, (next[1] / d) * metres]);
}
const tee = (number: number): LngLat => holeOf(COURSE, number).line[0]!;
/** A round that starts on one hole, with a tee shot already hit there unless it is `first`. */
async function open(page: Page, number: number, { first = false }: { first?: boolean } = {}): Promise<void> {
  const holes = packOf(COURSE).holes.filter((h) => h.number !== null).sort((a, b) => a.number! - b.number!);
  const at = holes.findIndex((h) => h.number === number);
  const round: Round = {
    ...roundOf('now'), cards: [], players: [{ ...roundOf('now').players[0]!, cardId: null }],
    holes: [...holes.slice(at), ...holes.slice(0, at)].map((h) => ({ key: h.id, holeId: h.id, lap: 1, number: h.number! })),
  };
  const time = Date.now() - 60_000;
  const teeShot = {
    id: 'e1', roundId: 'now', n: 1, at: time, kind: 'shot',
    shot: { id: 's1', hole: holeOf(COURSE, number).id, from: tee(number), accuracyM: 5, lie: 'tee', clubId: 'driver', clubName: 'Driver', size: 'full', target: null, advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: time },
  };
  await putCourse(page, COURSE, { photo: true, records: { clubs: courseBag(), settings: [{ id: 'app', activeBagId: 'bag', courseLook: 'photo' }], rounds: [round], roundEvents: first ? [] : [teeShot] } });
  await page.goto('./#play/now');
  await page.reload();
  await drawn(page);
}
const club = (page: Page) => page.locator('.sign.advice .sign-club');
const chance = (page: Page) => page.locator('button.advice-chance');
const mark = (page: Page) => page.locator('.round-do .mark');
const card = (page: Page) => page.getByRole('group', { name: 'Plan for this hole' });
/** Every club the board has from now on, and what the plan over the map says beside it. */
const keepWatch = (page: Page) =>
  page.evaluate(() => {
    const seen: [club: string, plan: string][] = ((window as unknown as { seen: [string, string][] }).seen = []);
    const look = () => {
      const now: [string, string] = [document.querySelector('.sign.advice .sign-club')?.textContent ?? '', document.querySelector('.plan-open')?.getAttribute('aria-label') ?? ''];
      if (now[0] && String(seen.at(-1)) !== String(now)) seen.push(now);
    };
    // What is drawn, and not what React goes through on the way there.
    const each = () => (look(), requestAnimationFrame(each));
    each();
  });
const seen = (page: Page): Promise<[club: string, plan: string][]> => page.evaluate(() => (window as unknown as { seen: [string, string][] }).seen);

test('where the time goes', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel');
  test.setTimeout(60_000);
  await forecast(context, watch, { kmh: 30, from: 100 });
  await open(page, 9, { first: true });
  await expect(chance(page)).toBeVisible();
  await page.waitForTimeout(1500);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  for (let i = 0; i < 2; i++) {
    await cdp.send('Profiler.start');
    await page.reload();
    await expect(chance(page)).toBeVisible();
    const { profile } = (await cdp.send('Profiler.stop')) as { profile: { nodes: { id: number; parent?: number; children?: number[]; callFrame: { functionName: string; url: string; lineNumber: number; columnNumber: number } }[]; samples: number[]; timeDeltas: number[] } };
    const by = new Map(profile.nodes.map((n) => [n.id, n]));
    const up = new Map<number, number>();
    for (const n of profile.nodes) for (const c of n.children ?? []) up.set(c, n.id);
    const name = (n: { callFrame: { functionName: string; url: string; lineNumber: number; columnNumber: number } }) => `${n.callFrame.functionName || '?'} ${n.callFrame.url.split('/').at(-1)}:${n.callFrame.lineNumber}:${n.callFrame.columnNumber}`;
    const self = new Map<string, number>();
    const total = new Map<string, number>();
    profile.samples.forEach((s, k) => {
      const ms = profile.timeDeltas[k]! / 1000;
      const me = name(by.get(s)!);
      self.set(me, (self.get(me) ?? 0) + ms);
      const seen = new Set<string>();
      for (let at: number | undefined = s; at !== undefined; at = up.get(at)) seen.add(name(by.get(at)!));
      for (const x of seen) total.set(x, (total.get(x) ?? 0) + ms);
    });
    const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${v.toFixed(0)} ${k}`).join(' | ');
    console.log('SELF', top(self, 22));
    console.log('TOTAL', top(total, 45));
  }
});
