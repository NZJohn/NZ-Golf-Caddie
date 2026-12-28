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

test('how long the smart club takes to come', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel');
  test.setTimeout(60_000);
  await forecast(context, watch, { kmh: 30, from: 100 });
  // When each question went and its answer came, by kind.
  await page.addInitScript(() => {
    const Real = Worker;
    const log: { kind: string; from: number; to: number }[] = ((window as unknown as { log: object }).log = []) as never;
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        const post = this.postMessage.bind(this);
        const sent = new Map<number, { kind: string; from: number; to: number }>();
        this.postMessage = ((m: { id: number; ask?: { kind: string } }) => {
          if (m.ask) sent.set(m.id, { kind: m.ask.kind, from: performance.now(), to: 0 });
          if (m.ask?.kind === 'caddie') ((window as unknown as { qs: string[] }).qs ??= []).push(JSON.stringify(m.ask));
          post(m);
        }) as Worker['postMessage'];
        this.addEventListener('message', ({ data }: MessageEvent<{ id: number }>) => {
          const s = sent.get(data.id);
          if (s) log.push({ ...s, to: performance.now() });
        });
      }
    };
    const up: { club: string; at: number }[] = ((window as unknown as { up: object }).up = []) as never;
    const long: string[] = ((window as unknown as { long: string[] }).long = []);
    new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(`${Math.round(e.startTime)}+${Math.round(e.duration)}`))).observe({ type: 'longtask', buffered: true });
    new MutationObserver(() => {
      const smart = document.querySelector('button.advice-chance') ? 'smart' : document.querySelector('.sign.advice .sign-club')?.textContent?.match(/[a-z]{3}/) ? 'plain' : '';
      if (smart && up.at(-1)?.club !== smart) up.push({ club: smart, at: performance.now() });
    }).observe(document, { childList: true, subtree: true });
  });
  const times = () =>
    page.evaluate(() => {
      const w = window as unknown as { log: { kind: string; from: number; to: number }[]; up: { club: string; at: number }[] };
      const out = { up: w.up.map((x) => `${x.club} ${Math.round(x.at)}`).join(', '), log: w.log.map((x) => `${x.kind} ${Math.round(x.from)}+${Math.round(x.to - x.from)}`).join(', ') };
      w.log.length = 0;
      w.up.length = 0;
      return out;
    });
  const waits: number[] = [];
  for (let i = 0; i < 3; i++) {
    if (i) await page.reload();
    else await open(page, 9, { first: true });
    await expect(chance(page)).toBeVisible();
    await page.waitForTimeout(1200);
    const { up, log } = await times();
    const [, plain, smart] = /plain (\d+), smart (\d+)/.exec(up) ?? [];
    waits.push(Number(smart) - Number(plain));
    console.log('LONG', await page.evaluate(() => (window as unknown as { long: string[] }).long.join(' ')));
    console.log('DIFF', await page.evaluate(() => {
      const qs = (window as unknown as { qs: string[] }).qs.map((q) => JSON.parse(q));
      const out: string[] = [];
      const cmp = (a: any, b: any, at: string) => { if (typeof a === 'object' && a && b && typeof b === 'object') for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { if (!['ground', 'clubs'].includes(k)) cmp(a[k], b[k], `${at}.${k}`); } else if (a !== b) out.push(`${at}: ${String(a).slice(0, 40)} > ${String(b).slice(0, 40)}`); };
      for (let i = 1; i < qs.length; i++) { cmp(qs[i - 1], qs[i], `q${i}`); if (JSON.stringify(qs[i - 1].clubs) !== JSON.stringify(qs[i].clubs)) out.push(`clubs${i}`); }
      return out.join('; ');
    }));
    console.log(`Opened again on the tee, ms: ${up}. Asked and answered: ${log}`);
  }
  const next: number[] = [];
  for (const number of [10, 11, 12]) {
    await page.locator('.hole-sign').tap();
    await settled(page);
    await page.getByRole('dialog').getByRole('button', { name: `Hole ${number}, no score` }).tap();
    await expect(page.locator('.map-screen.round')).toHaveAttribute('data-hole', holeOf(COURSE, number).id);
    await expect(chance(page)).toBeVisible();
    await page.waitForTimeout(1500);
    const { up, log } = await times();
    const [, plain, smart] = /plain (\d+), smart (\d+)/.exec(up) ?? [];
    next.push(Number(smart) - Number(plain));
    console.log(`On to hole ${number}, ms: ${up}. Asked and answered: ${log}`);
  }
  console.log(`From the plain club to the smart one, ms. Opened again: ${waits.join(', ')}. The next holes: ${next.join(', ')}`);
});
