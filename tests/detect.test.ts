import { describe, expect, it } from 'vitest';
import type { Position } from '../src/course/fix.ts';
import type { Course } from '../src/course/mine.ts';
import { localFrame, type LngLat, type XY } from '../src/geo/geo.ts';
import { holeWatcher, told, type HoleWatcher, type Offer } from '../src/round/detect.ts';
import { holeSets, mapHoleOf, startingAt } from '../src/round/holes.ts';
import { replay } from '../src/round/replay.ts';
import type { RoundHole } from '../src/round/types.ts';
import { readPack } from './packs.ts';
import { aRound, aShot, diary, START } from './round.ts';
import { follow, markAll, phone, walk, type Followed, type Marked, type Trouble } from './walk.ts';

/** Fairways side by side, shared greens, nines played twice, holes missing from the map, a links and a mountain course. */
const COURSES = [
  'wanaka-golf-club', 'te-anau-golf-club', 'tokarahi-golf-club', '12-oaks-golf-club', 'jacks-point-golf-course', 'otago-golf-club', 'hagley-golf-club', 'dunstan-golf-club',
  'chisholm-park-golf', 'queens-park-golf-club', 'timaru-golf-club', 'bluff-golf-club', 'arrowtown-golf-club', 'waikaka-golf-club', 'ringa-ringa-heights-golf-club', 'roxburgh-golf-club',
];
const open = (id: string): { course: Course; holes: RoundHole[] } => {
  const pack = readPack(id);
  const course: Course = { id, pack, original: pack, teeSpots: {}, cards: [], edits: [], orphans: [] };
  return { course, holes: holeSets(course).find((s) => s.holes.length === 18)!.holes };
};
interface Total extends Omit<Followed, 'late' | 'wrong'> {
  late: number;
  wrong: number;
}
function rounds(name: string, ids: string[], how: { trouble?: Trouble; pocket?: boolean; accuracyM?: number }): Total {
  const sum: Total = { tees: 0, right: 0, late: 0, never: 0, wrong: 0, early: 0, strayed: 0 };
  ids.forEach((id, i) => {
    const { course, holes } = open(id);
    const trouble = how.trouble ? Object.fromEntries([1, 6, 11, 16].map((h) => [h, how.trouble!])) : {};
    const moments = walk(course, holes, 900 + i, trouble);
    const f = follow(course, holes, moments, phone(course, moments, 40 + i, how), trouble);
    for (const k of ['tees', 'right', 'never', 'early', 'strayed'] as const) sum[k] += f[k];
    sum.late += f.late.length;
    sum.wrong += f.wrong.length;
  });
  console.log(`${name}: right hole by ${sum.right} of ${sum.tees} tee shots, ${sum.late} late, ${sum.never} never. ${sum.wrong} wrong offers, score asked for too soon ${sum.early} times, moved wrongly ${sum.strayed} times`);
  return sum;
}

describe('walking sixteen real courses', { timeout: 60_000 }, () => {
  it('is on the right hole by the tee shot, and never moves to a wrong one', () => {
    const r = rounds('GPS on all the way', COURSES, {});
    expect(r.tees).toBeGreaterThan(270);
    expect(r.right / r.tees).toBeGreaterThan(0.985);
    expect(r.never).toBe(0);
    expect(r.strayed).toBe(0);
    expect(r.wrong).toBeLessThanOrEqual(1);
    expect(r.early).toBeLessThanOrEqual(3);
  });
  it('copes with a phone that is only out of the pocket for each shot', () => {
    const r = rounds('Phone in a pocket', COURSES, { pocket: true });
    expect(r.right / r.tees).toBeGreaterThan(0.97);
    expect(r.strayed).toBeLessThanOrEqual(1);
    expect(r.wrong).toBeLessThanOrEqual(3);
  });
  it('copes with a poor signal', () => {
    const r = rounds('Good to 12 m only', COURSES.slice(0, 8), { accuracyM: 12 });
    expect(r.right / r.tees).toBeGreaterThan(0.94);
    expect(r.strayed).toBe(0);
  });
  it("isn't fooled by looking for a ball on the next fairway", () => {
    const r = rounds('Lost balls', COURSES.slice(0, 8), { trouble: 'search' });
    expect(r.right / r.tees).toBeGreaterThan(0.97);
    expect(r.strayed).toBe(0);
    expect(r.wrong).toBeLessThanOrEqual(3);
  });
  it('sorts itself out after a wrong turn, or going back for a club', () => {
    const wrongWay = rounds('Wrong way from the green', COURSES.slice(0, 8), { trouble: 'wrongWay' });
    expect(wrongWay.right / wrongWay.tees).toBeGreaterThan(0.95);
    expect(wrongWay.strayed).toBeLessThanOrEqual(1);
    const club = rounds('Back for a club', COURSES.slice(8), { trouble: 'club' });
    expect(club.right / club.tees).toBeGreaterThan(0.97);
    expect(club.strayed).toBe(0);
  });
  it('notices most of the time when two holes are missed out', () => {
    const r = rounds('Two holes missed out', COURSES.slice(0, 8), { trouble: 'cut' });
    expect(r.right / r.tees).toBeGreaterThan(0.8);
    expect(r.strayed).toBeLessThanOrEqual(1);
  });
});

describe('marking every shot on sixteen real courses', { timeout: 60_000 }, () => {
  const marks = (name: string, how: { pocket?: boolean; trouble?: Trouble }): Marked => {
    const sum: Marked = { shots: 0, wrong: 0, needless: 0, asked: 0, strayed: 0 };
    COURSES.forEach((id, i) => {
      const { course, holes } = open(id);
      const moments = walk(course, holes, 300 + i, how.trouble ? Object.fromEntries([1, 6, 11, 16].map((h) => [h, how.trouble!])) : {});
      const m = markAll(course, holes, moments, phone(course, moments, 70 + i, how), 5 + i);
      for (const k of Object.keys(sum) as (keyof Marked)[]) sum[k] += m[k];
    });
    console.log(`${name}: ${sum.shots} shots, ${sum.wrong} on a wrong hole. Asked ${sum.asked} times, ${sum.needless} for nothing. Moved to a wrong hole without asking ${sum.strayed} times`);
    return sum;
  };
  it('saves each one on the hole it was hit on, for people who often close the score without saving it', () => {
    const r = marks('GPS on all the way', {});
    expect(r.shots).toBeGreaterThan(1000);
    expect(r.wrong).toBe(0);
    expect(r.strayed).toBe(0);
    expect(r.needless / r.shots).toBeLessThan(0.005);
  });
  it('does so with a phone that is only out of the pocket for each shot', () => {
    const r = marks('Phone in a pocket', { pocket: true });
    expect(r.wrong / r.shots).toBeLessThan(0.002);
    expect(r.strayed).toBe(0);
    expect(r.needless / r.shots).toBeLessThan(0.01);
  });
  it('asks when holes are missed out, and seldom gets one wrong', () => {
    const r = marks('Two holes missed out, four times a round', { trouble: 'cut' });
    expect(r.strayed).toBeLessThanOrEqual(1);
    expect(r.wrong / r.shots).toBeLessThan(0.03);
    expect(r.asked).toBeGreaterThan(5);
  });
});

describe('one hole at a time', () => {
  const { course, holes } = open('wanaka-golf-club');
  const { toXY, toLngLat } = localFrame(course.pack.centre);
  const spot = (i: number, where: 'tee' | 'green' | number): XY => {
    const h = mapHoleOf(course, holes[i]!)!;
    if (where === 'green') return toXY(h.green.centre);
    const [a, b] = [toXY(h.line[0]!), toXY(h.line.at(-1)!)];
    const t = where === 'tee' ? 0 : where;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  /** Stands somewhere for a while and gives the last thing said. */
  const player = (list = holes, w: HoleWatcher = holeWatcher(course, list)) => {
    let time = START;
    return (p: XY | LngLat, seconds: number, tell: Partial<Parameters<HoleWatcher['see']>[1]> & { hole: string }, still = true) => {
      let last = null as ReturnType<HoleWatcher['see']> | null;
      const at = Math.abs(p[0]) > 160 && Math.abs(p[0]) < 180 && p[1] < -30 && p[1] > -50 ? (p as LngLat) : toLngLat(p);
      for (let t = 0; t < seconds; t++) last = w.see({ at, accuracyM: 5, time: (time += 1000), still } satisfies Position, { done: [], touched: 0, ...tell });
      return last!;
    };
  };
  const key = (i: number): string => holes[i]!.key;

  it('asks for the score after the last hole, even when they walk back beside it', () => {
    const go = player();
    const last = { hole: key(17), done: holes.slice(0, 17).map((h) => h.key) };
    go(spot(17, 'tee'), 60, last);
    go(spot(17, 0.5), 60, last);
    const [x, y] = spot(17, 'green');
    // A putt or two, and nowhere else to go: 23 m to the side of the line they came up.
    expect(go([x, y], 60, last).offer).toBeNull();
    for (let s = 0.1; s < 1; s += 0.1) go([x + 60 * s, y + 40 * s], 5, last, false);
    expect(go([x + 60, y + 40], 15, last).offer).toEqual({ kind: 'score', hole: key(17) });
  });
  it('says where they are, and asks for the score only once they have left the green', () => {
    const go = player();
    expect(go(spot(4, 'tee'), 60, { hole: key(4) })).toEqual({ hole: key(4), place: 'tee', offer: null, tee: null });
    expect(go(spot(4, 0.5), 60, { hole: key(4) })).toEqual({ hole: key(4), place: 'hole', offer: null, tee: null });
    expect(go(spot(4, 'green'), 90, { hole: key(4) })).toEqual({ hole: key(4), place: 'green', offer: null, tee: null });
    const [g, t] = [spot(4, 'green'), spot(5, 'tee')];
    const off: Offer[] = [];
    for (let s = 0; s <= 1; s += 0.05) {
      const said = go([g[0] + (t[0] - g[0]) * s, g[1] + (t[1] - g[1]) * s], 2, { hole: key(4) }, false).offer;
      if (said) off.push(said);
    }
    const there = go(t, 20, { hole: key(4) });
    expect([...off, there.offer].every((o) => o === null || o.hole === key(o.kind === 'score' ? 4 : 5))).toBe(true);
    expect(there.offer).toEqual({ kind: 'next', hole: key(5), sure: true });
    expect(go(t, 5, { hole: key(5), done: [key(4)] })).toEqual({ hole: key(5), place: 'tee', offer: null, tee: null });
  });
  it('drops an offer when told "Not yet", or when another shot is marked', () => {
    const go = player();
    go(spot(4, 0.6), 30, { hole: key(4) });
    go(spot(4, 'green'), 90, { hole: key(4) });
    expect(go(spot(5, 'tee'), 40, { hole: key(4) }).offer).not.toBeNull();
    expect(go(spot(4, 0.9), 10, { hole: key(4), touched: 1 }).offer).toBeNull();
  });
  it('still notices the next tee when a shot has been marked there on the last hole', () => {
    const go = player();
    go(spot(4, 0.6), 30, { hole: key(4) });
    go(spot(4, 'green'), 90, { hole: key(4) });
    go(spot(5, 'tee'), 60, { hole: key(4) });
    // Marked with the app on the 5th, and hit down the 6th.
    go(spot(5, 'tee'), 2, { hole: key(4), marked: 1 });
    expect(go(spot(5, 0.6), 40, { hole: key(4), marked: 1 }).offer).toMatchObject({ kind: 'next', hole: key(5) });
  });
  it('is sure of the next hole once they have stood on its tee, and not when they only walk up it', () => {
    const done = [0, 1, 2, 3, 4, 5, 6].map(key);
    const off = () => {
      const go = player();
      go(spot(6, 0.6), 30, { hole: key(6) });
      go(spot(6, 'green'), 90, { hole: key(6) });
      return go;
    };
    expect(off()(spot(7, 'tee'), 40, { hole: key(6), done }).offer).toEqual({ kind: 'next', hole: key(7), sure: true });
    // Straight over the tee without stopping, as people do when they miss a hole out.
    const past = off();
    let last = null as Offer | null;
    for (let x = 0; x <= 0.7; x += 0.01) last = past(spot(7, x), 3, { hole: key(6), done }, false).offer;
    expect(last).toEqual({ kind: 'next', hole: key(7), sure: false });
  });
  it('says when they are on the tee of a hole that isn’t next, long before it offers to go there', () => {
    const go = player();
    go(spot(4, 0.6), 30, { hole: key(4) });
    go(spot(4, 'green'), 90, { hole: key(4) });
    // On the 11th tee, right after the 5th.
    expect(go(spot(10, 'tee'), 3, { hole: key(4) })).toMatchObject({ offer: null, tee: key(10) });
    expect(go(spot(10, 'tee'), 3, { hole: key(4), done: [key(10)] })).toMatchObject({ tee: null });
    expect(go(spot(4, 0.5), 3, { hole: key(4) })).toMatchObject({ tee: null });
  });
  it('goes along with a hole changed by hand', () => {
    const go = player();
    go(spot(2, 0.5), 60, { hole: key(2) });
    expect(go(spot(2, 0.5), 5, { hole: key(9) }).offer, 'just looking at the 10th').toBeNull();
    expect(go(spot(9, 'tee'), 30, { hole: key(9) })).toMatchObject({ hole: key(9), offer: null, tee: null });
  });
  it('picks up where it was after the app is opened again, on the green or the way to the next tee', () => {
    for (const from of ['green', 'tee'] as const) {
      const go = player();
      if (from === 'green') go(spot(4, 'green'), 30, { hole: key(4) });
      expect(go(spot(5, 'tee'), 60, { hole: key(4) }).offer, from).toEqual({ kind: 'next', hole: key(5), sure: true });
    }
  });
  it('says nothing from the clubhouse, home, or with a hopeless signal', () => {
    const go = player();
    go(spot(4, 0.5), 30, { hole: key(4) });
    expect(go([5000, 5000], 3600, { hole: key(4) })).toEqual({ hole: null, place: null, offer: null, tee: null });
    expect(go(spot(4, 0.6), 20, { hole: key(4) }), 'lunch changes nothing').toMatchObject({ hole: key(4), offer: null, tee: null });
    const w = holeWatcher(course, holes);
    let said = null;
    for (let t = 0; t < 600; t++) said = w.see({ at: toLngLat(spot(9, 'tee')), accuracyM: 80, time: START + t * 1000, still: true }, { hole: key(4), done: [], touched: 0 }).offer;
    expect(said).toBeNull();
    expect(w.see({ at: toLngLat(spot(4, 'tee')), accuracyM: 5, time: START, still: true }, { hole: 'gone', done: [], touched: 0 })).toEqual({ hole: null, place: null, offer: null, tee: null });
  });
  it('follows the order of a shotgun start, and asks for the score at the very end', () => {
    const list = startingAt(holes, key(16));
    const go = player(list);
    go(spot(17, 0.7), 60, { hole: key(17) });
    go(spot(17, 'green'), 90, { hole: key(17) });
    expect(go(spot(0, 'tee'), 40, { hole: key(17) }).offer).toEqual({ kind: 'next', hole: key(0), sure: true });
    const last = player(list);
    last(spot(15, 0.7), 60, { hole: key(15) });
    last(spot(15, 'green'), 120, { hole: key(15) });
    const [x, y] = spot(15, 'green');
    expect(last([x + 55, y + 40], 60, { hole: key(15) }, false).offer).toEqual({ kind: 'score', hole: key(15) });
  });
  it('goes on to the next hole still to play after going back for one that was missed', () => {
    const go = player();
    const done = [0, 1, 3, 4].map(key);
    go(spot(2, 0.7), 60, { hole: key(2), done });
    go(spot(2, 'green'), 90, { hole: key(2), done });
    // Past the 4th tee, which is done, and on to the 6th.
    expect(go(spot(3, 'tee'), 60, { hole: key(2), done }).offer).not.toMatchObject({ hole: key(3) });
    expect(go(spot(5, 'tee'), 60, { hole: key(2), done: [...done, key(2)] }).offer).toEqual({ kind: 'next', hole: key(5), sure: true });
  });
  it('tells the two laps of a nine apart by the hole the round is on', () => {
    const nine = open('tokarahi-golf-club');
    const twice = nine.holes;
    const green = mapHoleOf(nine.course, twice[8]!)!.green.centre;
    const tee = mapHoleOf(nine.course, twice[0]!)!.line[0]!;
    const w = holeWatcher(nine.course, twice);
    let said: Offer | null = null;
    for (let t = 0; t < 180; t++) said = w.see({ at: t < 100 ? green : tee, accuracyM: 5, time: START + t * 1000, still: true }, { hole: twice[8]!.key, done: twice.slice(0, 8).map((h) => h.key), touched: 0 }).offer;
    expect(said).toEqual({ kind: 'next', hole: twice[9]!.key, sure: true });
  });
  it('knows a very short hole is over the second time round too', () => {
    const { course: nine, holes: twice } = open('frankton-golf-centre');
    const f = localFrame(nine.pack.centre);
    const line = (i: number): XY[] => mapHoleOf(nine, twice[i]!)!.line.map(f.toXY);
    const after = (lap: 0 | 9): number => {
      const w = holeWatcher(nine, twice);
      let time = START;
      let said: Offer | null = null;
      const go = (i: number, at: XY, seconds: number): void => {
        const done = twice.slice(0, i).map((h) => h.key);
        for (let t = 0; t < seconds; t++) said = w.see({ at: f.toLngLat(at), accuracyM: 6, time: (time += 1000), still: true }, { hole: twice[i]!.key, done, touched: 0 }).offer;
      };
      // Out on the 9th, where the phone had them in sight all the way.
      const ninth = line(8);
      if (lap) go(8, [(ninth[0]![0] + ninth.at(-1)![0]) / 2, (ninth[0]![1] + ninth.at(-1)![1]) / 2], 60);
      go(lap, line(lap)[0]!, 30);
      // The signal never put them on the green, and the next tee is beside the hole they have just played.
      const begun = time;
      while (!said && time - begun < 300_000) go(lap, line(lap + 1)[0]!, 1);
      return (time - begun) / 1000;
    };
    expect(after(9)).toBeLessThanOrEqual(after(0) + 5);
    expect(after(0)).toBeLessThan(120);
  });
  it('gets what it needs from the round', () => {
    const { events, add } = diary();
    add({ kind: 'score', hole: 'h1', player: 'me', score: { strokes: 4, putts: 2, penalties: 0, pickedUp: false } });
    add({ kind: 'goto', hole: 'h2', why: 'auto' });
    expect(told(replay(aRound(), events))).toEqual({ hole: 'h2', done: ['h1'], touched: 0, marked: 0 });
    add({ kind: 'shot', shot: aShot('a', 'h2', { at: START + 5 }) });
    // A shot is only a hint that they are on the hole showing. Picking a hole, or saying "No", settles it.
    expect(told(replay(aRound(), events), START + 9)).toEqual({ hole: 'h2', done: ['h1'], touched: START + 9, marked: START + 5 });
  });
});
