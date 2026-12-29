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

test('the club on the button when the finger goes down is the one that is saved', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 10, from: 200 });
  await smartSays(page, { club: 'sw', name: 'Sand wedge', afterMs: 1500 });
  const stop = await standAt(context, short(16, 130), 4);
  await open(page, 16);
  await expect(club(page)).toHaveText('Sand wedge');
  await button(page, 'Heavy rough').tap();
  await expect(page.locator('.sign.advice')).toContainText('from heavy rough');
  // Its spaces are ones that don't break, so \s and not a space.
  await expect(mark(page)).toContainText(/2, (?!Sand\swedge)[\w\s-]+, heavy\srough/);
  await page.waitForTimeout(200);
  const wanted = /2, ([\w\s-]+), heavy\srough/.exec(await mark(page).innerText())![1]!.replace(/\s/g, ' ');
  const b = (await mark(page).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await expect(mark(page)).toContainText('Sand wedge');
  await page.mouse.up();
  await expect.poll(async () => (await eventsOf(page)).at(-1)).toMatchObject({ kind: 'shot', shot: { clubName: wanted, lie: 'heavyRough', advised: { size: 'full' } } });
  const last = (await eventsOf(page)).at(-1) as unknown as { shot: { clubId: string; advised: { clubId: string } } };
  expect(last.shot.advised.clubId).toBe(last.shot.clubId);
  // With nothing pressed since, the next one is what the board says when it is tapped.
  await expect(club(page)).toHaveText('Sand wedge');
  await page.waitForTimeout(1300);
  await mark(page).tap();
  await expect.poll(async () => (await eventsOf(page)).length).toBe(3);
  expect((await eventsOf(page)).at(-1)).toMatchObject({ shot: { clubName: 'Sand wedge' } });
  await stop();
});

test('each question to the smart caddie says what it advised last, however fast the player walks', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  await smartSays(page, { afterMs: 900 });
  let stop = await standAt(context, short(16, 135), 4);
  await open(page, 16);
  await expect(club(page)).toHaveText('6-iron');
  const before = (await saidBefore(page)).length;
  for (let m = 133; m > 119; m -= 2) {
    if (m === 127) await say(page, { club: '5i', name: '5-iron' });
    await stop();
    stop = await standAt(context, short(16, m), 4);
    await page.waitForTimeout(600);
  }
  await expect(club(page)).toHaveText('5-iron');
  const asked = (await saidBefore(page)).slice(before);
  expect(asked.length).toBeGreaterThan(3);
  expect(asked.map(([told]) => told)).toEqual(asked.map(([, said]) => said));
  await stop();
});

test('the plain club doesn’t come back while the way there is measured again', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  await smartSays(page, { club: '5i', name: '5-iron', pastM: -40 });
  let stop = await standAt(context, tee(9), 4);
  await open(page, 9, { first: true });
  await expect(club(page)).toHaveText('5-iron');
  await page.waitForTimeout(1000);
  await keepWatch(page);
  // The next answer goes 30 m further, and how far that is takes a while to come.
  await say(page, { pastM: -10, plainMs: 600 });
  const f = localFrame(tee(9));
  for (const step of [3, 6]) {
    await stop();
    stop = await standAt(context, f.toLngLat([step, 0]), 4);
    await page.waitForTimeout(1500);
  }
  await expect(page.locator('.advice-near .on')).toContainText('right on it');
  expect([...new Set((await seen(page)).map(([name]) => name))]).toEqual(['5-iron']);
  await stop();
});

test('with no GPS, a shot put on the map isn’t given the club for where the last one was hit', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  await open(page, 1, { first: true });
  await expect(chance(page)).toBeVisible();
  await mark(page).tap();
  await expect(mark(page)).toContainText('2');
  await page.waitForTimeout(1300);
  await expect(chance(page)).toBeVisible();
  await mark(page).tap();
  const map = (await page.locator('.map-gl').boundingBox())!;
  await page.touchscreen.tap(map.x + map.width / 2, map.y + 150);
  await button(page, 'Mark shot here').tap();
  await expect.poll(async () => (await eventsOf(page)).length).toBe(2);
  const [first, second] = (await eventsOf(page)) as unknown as { shot: { from: LngLat; clubId: string | null; advised: object | null; target: LngLat | null; lie: string | null } }[];
  expect(distanceM(first!.shot.from, second!.shot.from)).toBeGreaterThan(60);
  expect(first!.shot).toMatchObject({ clubId: expect.any(String), lie: 'tee' });
  expect(second!.shot).toMatchObject({ clubId: null, advised: null });
  expect(second!.shot.lie).not.toBeNull();
});

test('the plan never starts with another club than the one on the board', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  await smartSays(page, { does: 'real', planMs: 1500 });
  const stop = await standAt(context, tee(5), 4);
  await open(page, 5, { first: true });
  await expect(card(page)).toBeVisible();
  await keepWatch(page);
  const first = (await club(page).innerText()).trim();
  // The middle of the map is a good deal nearer than a driver goes.
  await page.locator('.map canvas').first().press('Enter');
  await button(page, 'Aim here').tap();
  await expect(club(page)).not.toHaveText(first);
  await expect(card(page)).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(500);
  const said = (await seen(page)).filter(([, plan]) => plan);
  expect(said.length).toBeGreaterThan(1);
  for (const [name, plan] of said) expect(plan.startsWith(`${name}, `), `${name} on the board, and the plan says: ${plan}`).toBe(true);
  await stop();
});

test('a plan that is on its way isn’t said to be missing', async ({ page, context, watch }) => {
  await forecast(context, watch, { kmh: 0 });
  await smartSays(page, { does: 'real', planMs: 2500 });
  const stop = await standAt(context, short(16, 130), 4);
  await open(page, 16);
  await expect(chance(page)).toBeVisible();
  await button(page, 'More').tap();
  await page.getByRole('dialog').getByRole('button', { name: /^Plan for this hole/ }).tap();
  const sheet = page.getByRole('dialog', { name: 'Plan for hole 16' });
  await expect(sheet).toContainText('Working out a plan…');
  await expect(sheet.locator('.plan-shot').first()).toBeVisible();
  await expect(sheet).not.toContainText('Working');
  await stop();
});

test('a question about this shot doesn’t wait for the plan of the hole', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel');
  await forecast(context, watch, { kmh: 0 });
  await page.addInitScript(() => {
    const Real = Worker;
    const asked: Record<string, unknown> = Object.assign(window, { asked: {} as Record<string, unknown> }).asked;
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        const post = this.postMessage.bind(this);
        this.postMessage = ((m: { ask?: { kind: string } }) => {
          if (m.ask) Object.assign(asked, { url: String(url), [m.ask.kind]: m.ask });
          post(m);
        }) as Worker['postMessage'];
      }
    };
  });
  // A par 5, so there are three shots to plan.
  await open(page, 12, { first: true });
  await expect(card(page)).toBeVisible();
  const order = await page.evaluate(async () => {
    const { url, scene, caddie, plan } = (window as unknown as { asked: Record<string, object> & { url: string } }).asked;
    const w = new Worker(url!, { type: 'module' });
    const came: string[] = [];
    await new Promise<void>((ok) => {
      w.onmessage = ({ data }: MessageEvent<{ id: string; reply: unknown }>) => {
        came.push(data.reply ? data.id : `no ${data.id}`);
        if (came.length === 4) ok();
      };
      for (const [id, ask] of Object.entries({ scene, plan, caddie, last: caddie })) w.postMessage({ id, ask });
    });
    w.terminate();
    return came;
  });
  expect(order).toEqual(['scene', 'caddie', 'last', 'plan']);
});

test('the score doesn’t come up over a sheet that is being read', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel');
  test.setTimeout(120_000);
  await forecast(context, watch, { kmh: 0 });
  let stop = await standAt(context, holeOf(COURSE, 1).green.centre, 4);
  await open(page, 1);
  await page.waitForTimeout(12_000);
  await button(page, 'Change this shot, or see the working').tap();
  await settled(page);
  await stop();
  // It takes half a minute on the next tee to be sure that the first hole is over.
  stop = await standAt(context, tee(2), 4);
  await page.waitForTimeout(45_000);
  await expect(page.locator('dialog[open]')).toHaveCount(1); // one under another isn't there for `getByRole`
  await expect(page.getByRole('dialog', { name: 'This shot' })).toBeVisible();
  await button(page, 'Done').tap();
  await expect(page.getByRole('button', { name: 'Save and go to hole 2' }).or(page.getByRole('dialog', { name: /Hole 1/ })).first()).toBeVisible({ timeout: 20_000 });
  await stop();
});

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
          post(m);
        }) as Worker['postMessage'];
        this.addEventListener('message', ({ data }: MessageEvent<{ id: number }>) => {
          const s = sent.get(data.id);
          if (s) log.push({ ...s, to: performance.now() });
        });
      }
    };
    const up: { club: string; at: number }[] = ((window as unknown as { up: object }).up = []) as never;
    new MutationObserver(() => {
      const smart = document.querySelector('button.advice-chance') ? 'smart' : document.querySelector('.sign.advice .sign-club')?.textContent?.match(/[a-z]{3}/) ? 'plain' : 'none';
      if (up.at(-1)?.club !== smart) up.push({ club: smart, at: performance.now() });
    }).observe(document, { childList: true, subtree: true });
  });
  const times = () =>
    page.evaluate(() => {
      const w = window as unknown as { log: { kind: string; from: number; to: number }[]; up: { club: string; at: number }[] };
      // From the first question about the shot. The plain club often doesn't come up at all, because it gives the smart one half a second.
      const asked = Math.min(...w.log.filter((x) => x.kind === 'shot').map((x) => x.from));
      const wait = w.up.find((x) => x.club === 'smart' && x.at > asked)!.at - asked;
      const out = { wait: Math.round(wait), up: w.up.map((x) => `${x.club} ${Math.round(x.at)}`).join(', '), log: w.log.map((x) => `${x.kind} ${Math.round(x.from)}+${Math.round(x.to - x.from)}`).join(', ') };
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
    const { wait, up, log } = await times();
    waits.push(wait);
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
    const { wait, up, log } = await times();
    next.push(wait);
    console.log(`On to hole ${number}, ms: ${up}. Asked and answered: ${log}`);
  }
  console.log(`From asking to the smart club, ms. Opened again: ${waits.join(', ')}. The next holes: ${next.join(', ')}`);
  // The club on a browser with no graphics chip to help it. Slower than this and people would have put the phone away.
  expect(Math.min(...waits)).toBeLessThan(2000);
  expect(Math.min(...next)).toBeLessThan(1500);
});
