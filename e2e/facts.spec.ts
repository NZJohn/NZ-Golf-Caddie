/** What a finished round came to: worked out behind the scenes, kept on the phone, and quick to open however many there are. */
import type { Page } from '@playwright/test';
import type { Round, RoundEvent } from '../src/round/types.ts';
import type { RoundFacts } from '../src/stats/types.ts';
import { forecast } from './forecast.ts';
import { button, choose, expect, heading, test } from './golfer.ts';
import { standAt } from './gps/stand.ts';
import { holeOf } from './on-course.ts';
import { COURSE, roundOf, rows } from './play-steps.ts';
import { openAt, putSeason, season, type Season } from './season.ts';

interface Kept {
  id: string;
  facts: RoundFacts;
  /** The shots of each hole, as text. */
  shots: string;
}
const kept = async (page: Page): Promise<Record<string, Kept>> =>
  Object.fromEntries((await rows<Kept>(page, 'roundFacts')).map((r) => {
    const shots = JSON.parse(r.shots) as RoundFacts['holes'][number]['shots'][];
    return [r.id, { ...r, facts: { ...r.facts, holes: r.facts.holes.map((h, i) => ({ ...h, shots: shots[i]! })) } }];
  }));
/** Without what the test itself changes: the bag, and all the times. */
const bare = (f: RoundFacts) => ({ ...f, madeFrom: '', bagId: '', holes: f.holes.map((h) => ({ ...h, shots: h.shots.map((s) => ({ ...s, at: 0 })) })) });
/** Nobody asked for these. They are made a moment after a round ends. */
const SOON = { timeout: 15_000 };

test('worked out when a round is finished, right to the last figure, and gone with the round', async ({ page, context, watch }) => {
  await forecast(context, watch);
  watch.expected.push(/GPU stall due to ReadPixels/); // the map of its shots
  const s = season(3, 'facts', { competitions: 0.5 });
  const last = s.rounds[2]!;
  // The last one has yet to be finished.
  await putSeason(page, { ...s, rounds: s.rounds.map((r) => (r === last ? { ...r, finishedAt: null, competition: false } : r)), events: s.events.filter((e) => e.roundId !== last.id || e.kind !== 'finish') });
  await openAt(page, 'play');
  await expect(button(page, 'Finish this round')).toBeVisible();
  expect(await kept(page)).toEqual({});
  await button(page, 'Finish this round').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Finish' }).tap();
  await expect.poll(async () => Object.keys(await kept(page)).length, SOON).toBe(3);

  const now = await kept(page);
  for (const [i, f] of s.facts.entries()) expect(bare(now[f.id]!.facts)).toEqual(bare(i === 2 ? { ...f, competition: false } : f));

  await page.goto(`./#play/${encodeURIComponent(last.id)}/summary`);
  await button(page, 'Delete this round').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).tap();
  await expect.poll(async () => Object.keys(await kept(page)).sort()).toEqual([s.rounds[0]!.id, s.rounds[1]!.id].sort());
  await button(page, 'Undo').tap();
  await expect.poll(async () => (await rows(page, 'rounds')).length).toBe(3);
  await openAt(page, 'play/stats');
  await expect(page.locator('.which')).toContainText('3 rounds', SOON);
  expect(bare((await kept(page))[last.id]!.facts)).toEqual(bare({ ...s.facts[2]!, competition: false }));
});

/** Every round again and again, a week further back each time. */
function copies(s: Season, count: number): Pick<Season, 'rounds' | 'events'> {
  const rounds: Round[] = [];
  const events: RoundEvent[] = [];
  for (let i = 0; i < count; i++) {
    const r = s.rounds[i % s.rounds.length]!;
    const by = -Math.floor(i / s.rounds.length) * s.rounds.length * 7 * 86_400_000;
    const id = `${r.id}~${i}`;
    rounds.push({ ...r, id, startedAt: r.startedAt + by, finishedAt: r.finishedAt! + by, updatedAt: r.updatedAt + by });
    for (const e of s.events) if (e.roundId === r.id) events.push({ ...e, id: `${e.id}~${i}`, roundId: id, at: e.at + by } as RoundEvent);
  }
  return { rounds, events };
}

test('two hundred rounds with every shot marked: made without freezing the screen, then open in under a second', async ({ page }) => {
  test.setTimeout(150_000);
  const s = season(10, 'many');
  await putSeason(page, copies(s, 200));
  await openAt(page, 'play/stats');
  await page.evaluate(() => {
    let last = performance.now();
    const gaps: number[] = ((window as unknown as { gaps: number[] }).gaps = []);
    const look = (now: number) => (gaps.push(now - last), (last = now), requestAnimationFrame(look));
    requestAnimationFrame(look);
  });
  const from = Date.now();
  // Only counted, because reading them all here would hold the page up.
  const count = () =>
    page.evaluate(() => new Promise<number>((ok) => {
      const open = indexedDB.open('golf-caddie');
      open.onsuccess = () => {
        const ask = open.result.transaction('roundFacts').objectStore('roundFacts').count();
        ask.onsuccess = () => (open.result.close(), ok(ask.result));
      };
    }));
  await expect.poll(count, { timeout: 90_000, intervals: [250] }).toBe(200);
  const gaps = await page.evaluate(() => (window as unknown as { gaps: number[] }).gaps.sort((a, b) => b - a));
  console.log(`200 rounds worked out in ${Date.now() - from} ms or less. Longest waits for a frame: ${gaps.slice(0, 5).map(Math.round).join(', ')} ms`);
  // One long wait can be the machine these tests run on. A screen that is held up has many.
  expect(gaps[2], 'milliseconds the screen stood still').toBeLessThan(300);
  expect(gaps[0], 'the longest of all').toBeLessThan(1500);

  // Every one of them, and not this season alone. The choice holds until the app is closed.
  const cdp = await page.context().newCDPSession(page);
  for (const rate of [1, 4, 6]) {
    // The quickest of three, so a hiccup on the machine can't fail the app. A slow screen is slow every time.
    const took: number[] = [];
    for (let i = 0; i < 3; i++) {
      await openAt(page, 'play');
      await expect(page.getByRole('main').getByRole('link', { name: /^Your game/ })).toBeVisible();
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
      took.push(await page.evaluate(async () => {
        const start = performance.now();
        location.hash = 'play/stats';
        while (!document.querySelector('.sign.first')) await new Promise((f) => requestAnimationFrame(f));
        return performance.now() - start;
      }));
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    }
    console.log(`Your game with 200 whole rounds opened in ${took.map(Math.round).join(', ')} ms with the processor ${rate} times slower`);
    if (rate === 4) expect(Math.min(...took)).toBeLessThan(1000);
  }
  await expect(heading(page, 'Your game')).toBeVisible();
  await page.locator('.which').tap();
  await choose(page, 'When', 'All rounds');
  await button(page, 'Done').tap();
  await expect(page.locator('.which')).toContainText('200 rounds');
});

test('three hundred rounds on this course hold up neither the club nor the screen when a round is opened', async ({ page, context, watch }) => {
  test.setTimeout(150_000);
  await forecast(context, watch);
  watch.expected.push(/GPU stall due to ReadPixels/);
  const stop = await standAt(context, holeOf(COURSE, 1).line[0]!);
  const many = copies(season(10, 'club', { courses: [COURSE] }), 300);
  const now = roundOf('now', { startedAt: Date.now() - 60_000, updatedAt: Date.now() });
  const cdp = await context.newCDPSession(page);
  /** On a phone four times slower. How long until each is there, and how much longer than a frame or two the screen stood still in the ten seconds after. */
  const open = async () => {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const from = Date.now();
    await page.reload();
    await expect(page.locator('.sign.advice .sign-club')).toHaveText(/\w/, { timeout: 20_000 });
    const club = Date.now() - from;
    await expect(page.locator('button.advice-chance')).toBeVisible({ timeout: 20_000 });
    const smart = Date.now() - from;
    await page.waitForTimeout(10_000);
    const stuck = await page.evaluate(() => (window as unknown as { stuck: number[] }).stuck);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    return { club, smart, stuck: Math.round(stuck.reduce((a, b) => a + b, 0)), worst: Math.round(Math.max(0, ...stuck)) };
  };
  await page.addInitScript(() => {
    const stuck: number[] = ((window as unknown as { stuck: number[] }).stuck = []);
    new PerformanceObserver((list) => stuck.push(...list.getEntries().map((e) => e.duration - 50))).observe({ type: 'longtask', buffered: true });
  });
  await putSeason(page, { rounds: [now], events: [], courses: [COURSE] });
  await page.goto('./#play/now');
  await open();
  const alone = await open();
  await putSeason(page, { ...many, courses: [COURSE] });
  await page.goto('./#play/now');
  const first = await open();
  // The better of two, so a hiccup on the machine can't fail the app.
  const [a, b] = [await open(), await open()];
  const again = { club: Math.min(a.club, b.club), smart: Math.min(a.smart, b.smart), stuck: Math.min(a.stuck, b.stuck), worst: Math.min(a.worst, b.worst) };
  console.log(`A round opened with no others: ${JSON.stringify(alone)}. With 300, none worked out yet: ${JSON.stringify(first)}. With 300: ${JSON.stringify(again)}`);
  // The first time is the only one of its kind, so it gets more room.
  for (const [x, room] of [[first, 3000], [again, 1500]] as const) {
    expect(x.club, 'milliseconds until the club').toBeLessThan(alone.club + room);
    expect(x.worst, 'the longest the screen stood still, milliseconds').toBeLessThan(alone.worst + room / 3);
  }
  await stop();
});
