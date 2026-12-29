/**
 * The brief's definition of done for the round: every hole of a course with a phone whose GPS walks it, tee to green,
 * marking, scoring and moving on by itself, through everything that goes wrong on a real day. Then the card and every
 * saved event are held against what was really done.
 */
import type { Scorecard } from '../src/course/mine.ts';
import { mapTees } from '../src/course/scorecard.ts';
import { distanceM, type LngLat } from '../src/geo/geo.ts';
import { chance } from '../src/round/simulate.ts';
import type { Round, RoundEvent, RoundHole } from '../src/round/types.ts';
import { forecast } from './forecast.ts';
import { button, choose, expect, test, turn } from './golfer.ts';
import { CLUBS, courseOf, Golfer, nineInTheMorning, savedRounds, type Played } from './golf-round.ts';
import { Outing } from './gps/outing.ts';
import { putCourse } from './on-course.ts';
import { shot } from './shots.ts';

const count = (events: RoundEvent[], kind: RoundEvent['kind']) => events.filter((e) => e.kind === kind).length;
// Drawing a sharper map makes these take several times as long, and they aren't about how it looks.
test.use({ deviceScaleFactor: 1 });

const near = (p: LngLat, east: number, north: number): LngLat => [p[0] + east / 79_000, p[1] + north / 111_200];

test('18 holes at Wānaka, with a reload, a phone call, no signal from the 6th and a few mistakes', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel', 'One phone is enough for a whole round');
  test.setTimeout(600_000);
  page.setDefaultTimeout(10_000);
  watch.expected.push(/GPU stall due to ReadPixels/, /ERR_INTERNET_DISCONNECTED/);
  await forecast(context, watch, { kmh: 14, from: 300 });
  const course = courseOf('wanaka-golf-club');
  expect(mapTees(course).map((t) => t.tee)).toContain('White');
  const tee = (n: number) => course.pack.holes.find((h) => h.number === n)!.line[0]!;
  const carPark = near(tee(1), -45, -30);
  const outing = await Outing.begin(page, carPark, nineInTheMorning(), { accuracyM: 5, seed: 7, every: 2 });
  await putCourse(page, course.id, { photo: true, records: { clubs: CLUBS } });
  await page.goto('./#play');
  await page.reload();

  // ---- Start: three taps ----
  await page.getByRole('main').getByRole('link', { name: /naka Golf Club/ }).first().tap();
  const tees = page.getByRole('combobox', { name: 'Tees' });
  const white = await tees.locator('option').filter({ hasText: /^White/ }).first().getAttribute('value');
  await tees.selectOption(white!);
  await page.getByRole('button', { name: /^Start round/ }).tap();
  await expect(page).toHaveURL(/#play\/[0-9a-f-]{36}$/);
  const { rounds } = await savedRounds(page);
  const { holes } = rounds[0]!;
  expect(holes.map((h) => h.number)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));

  const g = new Golfer(page, outing, course, holes, 'a fine day');
  await page.locator('.map[data-ready]').waitFor();
  await outing.walkTo(near(tee(1), 1.5, -1));
  await shot(page, 'full-first-tee');

  for (const [i, h] of holes.entries()) {
    const n = h.number;
    const now = await g.playHole(h, async (k, so) => {
      if (n === 2 && k === 2) {
        // A tap in the pocket, taken back.
        await g.markButton.tap();
        await expect(g.markButton).toContainText(/Mark shot\s*3/);
        await page.waitForTimeout(450); // any sooner and it is taken for the thumb bouncing
        await page.getByRole('button', { name: /^Undo/ }).tap();
        await expect(g.markButton).toContainText(/Mark shot\s*2/);
      }
      if (n === 3 && k === 3) {
        // The app is closed by the phone and opened again.
        await page.goto('about:blank');
        await page.goto('./');
        await g.showing(h);
        await expect(g.markButton).toContainText(/Mark shot\s*3/);
        await outing.stand(5);
      }
      if (n === 5 && k === 2) {
        await page.getByRole('button', { name: 'Menu', exact: true }).tap();
        await page.getByRole('button', { name: /^Penalty or drop/ }).tap();
        await page.getByRole('button', { name: /^Unplayable/ }).tap();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        so.penalties++;
      }
      if (n === 6 && k === 1) await context.setOffline(true);
      if (n === 8 && k === 2) await outing.away(240);
      if (n === 11 && k === 2) await page.reload(); // with no signal
      if (n === 11 && k === 2) await outing.stand(5);
    });
    if (n === 14) await outing.away(70, near(outing.at, 20, 10));

    // ---- Off to the next tee ----
    const next = holes[i + 1];
    await g.leaveGreen(next ? near(tee(next.number), 1, 1) : near(outing.at, 60, 40));
    await expect(g.scoreSheet).toContainText(`Hole ${n}`);
    if (n === 1 || n === 5) await shot(page, `full-score-${n}`);
    await g.checkScore(now);
    await button(page, next ? 'Save, next hole' : 'Save').tap();
    if (next) await g.showing(next);
  }

  console.log('Waited on the tee for the score, seconds:', g.waited.join(' '), '. Scores put right:', g.corrected.join(' ') || 'none');
  expect(g.corrected.length).toBeLessThan(4);

  // ---- The end ----
  await button(page, 'Finish the round').tap();
  await expect(page).toHaveURL(/\/summary$/);
  const total = g.played.reduce((sum, p) => sum + g.strokes(p), 0);
  await expect(page.getByRole('main')).toContainText(String(total));
  await shot(page, 'full-summary');
  await page.goto(page.url().replace('/summary', '/card').replace(/^.*#/, './#'));
  await expect(page.getByRole('main')).toContainText('Scorecard');
  await shot(page, 'full-card');
  for (const p of g.played) await expect(page.getByRole('main')).toContainText(String(g.strokes(p)));

  const { rounds: after, events } = await savedRounds(page);
  expect(after).toHaveLength(1);
  expect(after[0]!.finishedAt).not.toBeNull();
  sameAsPlayed(events, g.played, after[0]!);
  // One for each stroke before the green, one by mistake and one undo for it. A score is saved once, or twice when the putts were changed.
  expect(count(events, 'shot')).toBe(g.played.reduce((s, p) => s + p.balls.length, 0) + 1);
  expect(count(events, 'undo')).toBe(1);
  expect(count(events, 'penalty')).toBe(1);
  expect(count(events, 'finish')).toBe(1);
  expect(events.filter((e) => e.kind === 'goto').map((e) => e.kind === 'goto' && e.hole)).toEqual(holes.slice(1).map((h) => h.key));
});

test('a nine played twice by four players, in Stableford', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'iphone-size', 'One phone is enough for a whole round');
  test.setTimeout(600_000);
  page.setDefaultTimeout(10_000);
  watch.expected.push(/GPU stall due to ReadPixels/);
  await forecast(context, watch);
  const course = courseOf('frankton-golf-centre');
  const { pack } = course;
  const loopId = pack.loops[0]!.id;
  // The card as the club prints it: odd stroke indexes on the front, even on the back.
  const card = (gender: 'men' | 'women', tee: string, fifth: number): Scorecard => {
    const par = (n: number) => (gender === 'women' && n === 5 ? fifth : pack.holes.find((h) => h.number === n)!.par.value!);
    const total = 2 * Array.from({ length: 9 }, (_, i) => par(i + 1)).reduce((a, b) => a + b, 0);
    return {
      id: `card-${gender}`, courseId: course.id, loopId, tee, colour: gender === 'men' ? 'white' : 'red', gender, unit: 'metres', rating: total, slope: 113, updatedAt: 1,
      holes: Array.from({ length: 18 }, (_, i) => {
        const h = pack.holes.find((x) => x.number === (i % 9) + 1)!;
        return { number: i + 1, par: par((i % 9) + 1), strokeIndex: h.strokeIndex.value! + (i < 9 ? 0 : 1), lengthM: Math.round(h.lineLengthM) };
      }),
    };
  };
  const cards = [card('men', 'White', 4), card('women', 'Red', 5)];
  const tee = (h: RoundHole) => pack.holes.find((x) => x.id === h.holeId)!.line[0]!;
  const first = pack.holes.find((h) => h.number === 1)!.line[0]!;
  // This phone gives no speed with its readings, and is a little rougher.
  const outing = await Outing.begin(page, near(first, 20, 15), nineInTheMorning(), { accuracyM: 7, speed: false, seed: 21 });
  await putCourse(page, course.id, { records: { clubs: CLUBS, scorecards: cards } });
  await page.goto('./#play/new/frankton-golf-centre');
  await page.reload();

  // ---- Setting it up ----
  const main = page.getByRole('main');
  await choose(page, 'Holes', '18, twice round');
  await page.getByRole('combobox', { name: 'Format' }).selectOption({ label: 'Stableford' });
  await turn(page, 'Count handicaps', true);
  const group = [
    { name: 'Me', index: 12, women: false },
    { name: 'Ana', index: 20, women: true },
    { name: 'Ben', index: 4, women: false },
    { name: 'Kiri', index: 31, women: false },
  ];
  const sheet = page.getByRole('dialog', { name: /^(You|Player)$/ });
  for (const who of group) {
    if (who.name === 'Me') await main.getByRole('button', { name: /^Me\b/ }).tap();
    else await button(page, 'Add a player').tap();
    if (who.name !== 'Me') await sheet.getByRole('textbox', { name: 'Name' }).fill(who.name);
    if (who.women) {
      const tees = sheet.getByRole('combobox', { name: 'Tees' });
      await tees.selectOption('card-women');
    }
    await sheet.getByRole('textbox', { name: 'Handicap index' }).fill(String(who.index));
    await sheet.getByRole('button', { name: 'Done' }).tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await shot(page, 'twice-setup');
  await page.getByRole('button', { name: /^Start round/ }).tap();
  await expect(page).toHaveURL(/#play\/[0-9a-f-]{36}$/);
  const round = (await savedRounds(page)).rounds[0]!;
  const { holes } = round;
  expect(holes.map((h) => [h.number, h.lap])).toEqual(Array.from({ length: 18 }, (_, i) => [i + 1, i < 9 ? 1 : 2]));
  expect(round.players.map((p) => [p.name, p.courseHandicap])).toEqual(group.map((p) => [p.name, p.index]));

  const g = new Golfer(page, outing, course, holes, 'twice round');
  const theirs = chance('the others');
  const scores: Record<string, (number | null)[]> = { Me: [], Ana: [], Ben: [], Kiri: [] };
  await outing.walkTo(near(tee(holes[0]!), 1, 1));
  for (const [i, h] of holes.entries()) {
    const now = await g.playHole(h);
    const next = holes[i + 1];
    await g.leaveGreen(next ? near(tee(next), -1, 1) : near(outing.at, 50, 50));
    const keys = (name: string) => g.scoreSheet.getByRole('group', { name: `Score for ${name}` });
    await g.checkScore(now);
    scores.Me!.push(g.strokes(now));
    for (const { name, women } of group.slice(1)) {
      const { par } = cards[women ? 1 : 0]!.holes[i]!;
      const pickedUp = name === 'Kiri' && i % 7 === 3;
      const strokes = par! - 1 + Math.floor(theirs() * 5);
      const key = keys(name).getByRole('button', { name: new RegExp(`^${strokes}(\\s*par)?$`) });
      if (pickedUp || !(await key.isVisible())) await keys(name).getByRole('button', { name: `More scores for ${name}` }).tap();
      if (pickedUp) await g.scoreSheet.getByRole('button', { name: 'Picked up' }).tap();
      else await key.tap();
      scores[name]!.push(pickedUp ? null : strokes);
      if (!pickedUp) await expect(keys(name).locator('[aria-pressed="true"]')).toHaveText(new RegExp(`^${strokes}`));
    }
    if (i === 4) await shot(page, 'twice-score');
    await button(page, next ? 'Save, next hole' : 'Save').tap();
    if (next) await g.showing(next);
  }

  console.log('Waited on the tee for the score, seconds:', g.waited.join(' '), '. Scores put right:', g.corrected.join(' ') || 'none');
  expect(g.corrected.length).toBeLessThan(4);
  await button(page, 'Finish the round').tap();
  await expect(page).toHaveURL(/\/summary$/);
  await expect(page.getByRole('main')).toContainText('Kiri');
  await shot(page, 'twice-summary');
  // Points worked out here by hand and not by the app: 2 for a net par, one more for each stroke better.
  const points = (who: (typeof group)[number]): number =>
    scores[who.name]!.reduce<number>((sum, strokes, i) => {
      const { par, strokeIndex } = cards[who.women ? 1 : 0]!.holes[i]!;
      const gets = Math.floor(who.index / 18) + (strokeIndex! <= who.index % 18 ? 1 : 0);
      return sum + (strokes === null ? 0 : Math.max(0, 2 + par! + gets - strokes));
    }, 0);
  const board = await page.getByRole('main').innerText();
  for (const who of group) expect(board, `${who.name}’s points`).toMatch(new RegExp(`^${who.name === 'Me' ? 'You' : who.name}\\n.*\\s${points(who)} points$`, 'm'));

  const { events } = await savedRounds(page);
  sameAsPlayed(events, g.played, round);
  for (const [i, { name }] of group.entries()) {
    const id = round.players[i]!.id;
    const kept = holes.map((h) => events.flatMap((e) => (e.kind === 'score' && e.player === id && e.hole === h.key ? [e.score] : [])).at(-1));
    expect(kept.map((x) => x!.strokes), name).toEqual(scores[name]);
  }
  expect(events.filter((e) => e.kind === 'goto').map((e) => e.kind === 'goto' && e.hole)).toEqual(holes.slice(1).map((h) => h.key));
});

test('nine holes with the phone locked in a pocket between shots', async ({ page, context, watch }) => {
  test.skip(test.info().project.name !== 'pixel', 'One phone is enough for a whole round');
  test.setTimeout(300_000);
  page.setDefaultTimeout(10_000);
  watch.expected.push(/GPU stall due to ReadPixels/);
  await forecast(context, watch);
  const course = courseOf('awatere-golf-club');
  const tee = (h: RoundHole) => course.pack.holes.find((x) => x.id === h.holeId)!.line[0]!;
  const first = course.pack.holes.find((h) => h.number === 1)!.line[0]!;
  const outing = await Outing.begin(page, near(first, 10, 10), nineInTheMorning(), { accuracyM: 6, seed: 3 });
  await putCourse(page, course.id, { records: { clubs: CLUBS } });
  await page.goto(`./#play/new/${course.id}`);
  await page.reload();
  await page.getByRole('button', { name: /^Start round/ }).tap();
  await expect(page).toHaveURL(/#play\/[0-9a-f-]{36}$/);
  const round = (await savedRounds(page)).rounds[0]!;
  const g = new Golfer(page, outing, course, round.holes, 'in the pocket', true);
  await outing.walkTo(near(first, 1, 1));
  for (const [i, h] of round.holes.entries()) {
    const now = await g.playHole(h);
    const next = round.holes[i + 1];
    await g.leaveGreen(next ? near(tee(next), 1, -1) : near(outing.at, 70, 40));
    await g.checkScore(now);
    await button(page, next ? 'Save, next hole' : 'Save').tap();
    if (next) await g.showing(next);
  }
  console.log('Pocket: waited', g.waited.join(' '), '. Scores put right:', g.corrected.join(' ') || 'none');
  await button(page, 'Finish the round').tap();
  await expect(page).toHaveURL(/\/summary$/);
  const { events } = await savedRounds(page);
  sameAsPlayed(events, g.played, round);
  expect(count(events, 'shot')).toBe(g.played.reduce((s, p) => s + p.balls.length, 0));
});

/** Every shot where it was really hit from, in order, on the right hole, once. */
function sameAsPlayed(events: RoundEvent[], played: Played[], { holes, players }: Round): void {
  const me = players.find((p) => p.me)!.id;
  expect(events.map((e) => e.n)).toEqual(events.map((_, i) => i + 1));
  expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
  expect(events.map((e) => e.at)).toEqual([...events.map((e) => e.at)].sort((a, b) => a - b));
  const undone = new Set(events.flatMap((e) => (e.kind === 'undo' ? [e.event] : [])));
  const shots = events.flatMap((e) => (e.kind === 'shot' && !undone.has(e.id) ? [e.shot] : []));
  expect(shots.map((s) => s.hole)).toEqual(played.flatMap((p) => p.balls.map(() => p.key)));
  const out = shots.map((s, i) => distanceM(s.from, played.flatMap((p) => p.balls)[i]!));
  expect(Math.max(...out)).toBeLessThan(15);
  expect(out.reduce((a, b) => a + b, 0) / out.length).toBeLessThan(6);
  for (const p of played) {
    const scores = events.flatMap((e) => (e.kind === 'score' && e.player === me && e.hole === p.key ? [e.score] : []));
    expect(scores.at(-1), `score saved for hole ${p.number}`).toMatchObject({ strokes: p.balls.length + p.putts + p.penalties, putts: p.putts, penalties: p.penalties, pickedUp: false });
  }
  expect(played.map((p) => p.key)).toEqual(holes.map((h) => h.key));
}
