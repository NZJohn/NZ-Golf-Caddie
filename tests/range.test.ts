import { describe, expect, it } from 'vitest';
import { CATALOGUE, newClub, type Bag, type Club } from '../src/bag/model.ts';
import { isRangeSession } from '../src/range/check.ts';
import { FOR_BAG, FOR_MIDDLE, numbersFor, numbersOf, offerFor, onCourse, withDistance } from '../src/range/numbers.ts';
import { applyTap, BALL_SHARE, mergeSession, newSession, sideOf, type Change } from '../src/range/session.ts';
import type { RangeSession, RangeShot } from '../src/range/types.ts';

const bag: Bag = { id: 'b', name: 'Mine', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 };
const club = (key: string, metres: number | null, estimate = false): Club => ({ ...newClub('b', CATALOGUE.find((c) => c.key === key)!, 0, key, 1), carry: metres === null ? null : { metres, estimate } });
let n = 0;
const ball = (carryM: number, more: Partial<RangeShot> = {}): RangeShot => ({ id: `x${++n}`, at: n * 30_000, clubId: '7i', clubName: '7-iron', size: 'full', carryM, rightM: null, mishit: false, ...more });
const session = (shots: RangeShot[], more: Partial<RangeSession> = {}): RangeSession => ({ ...newSession('s', 'b', 1), shots, ballShare: 0, ...more });
let seq = 0;
const tap = (s: RangeSession, change: Change, at = 1e6 + ++seq * 1000): RangeSession => applyTap(s, { id: `t${++seq}`, sessionId: s.id, at, seq, change });

/** The same numbers every time. */
function dice(seed: number) {
  const next = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}

describe('what each tap does', () => {
  it('adds, takes out and puts right, and doing it again changes nothing', () => {
    const [a, b, c] = [ball(120), ball(130), ball(135)];
    let s = tap(tap(session([]), { add: a }), { add: b });
    expect(s.shots).toEqual([a, b]);
    expect(tap(s, { add: b }).shots).toEqual([a, b]);
    s = tap(s, { remove: a.id });
    expect(s.shots).toEqual([b]);
    expect(tap(s, { add: a }).shots, 'an old tap can’t bring it back').toEqual([b]);
    const right = { ...c, at: b.at };
    s = tap(s, { swap: b.id, for: right });
    expect(tap(s, { swap: b.id, for: right })).toEqual({ ...s, updatedAt: expect.any(Number) });
    expect(s.shots).toEqual([right]);
    expect(s.removed).toEqual([a.id, b.id]);
  });
  it('keeps the place of a ball that was put right', () => {
    const [a, b] = [ball(120), ball(130)];
    expect(tap(session([a, b]), { swap: a.id, for: { ...a, id: 'new', carryM: 125 } }).shots.map((s) => s.carryM)).toEqual([125, 130]);
  });
  it('counts a tap that bounced once, and two balls the same distance twice', () => {
    const a = ball(120);
    const s = session([a]);
    expect(tap(s, { add: { ...a, id: 'again', at: a.at + 300 } }).shots).toHaveLength(1);
    expect(tap(s, { add: { ...a, id: 'again', at: a.at + 4000 } }).shots).toHaveLength(2);
    expect(tap(s, { add: { ...a, id: 'again', at: a.at + 300, carryM: 121 } }).shots).toHaveLength(2);
  });
  it('an older change that turns up late doesn’t undo a newer one', () => {
    const s = tap(session([]), { set: { note: 'new' } }, 5000);
    expect(tap(s, { set: { note: 'old' } }, 4000).note).toBe('new');
    expect(tap(s, { set: { ballShare: 0.1 } }, 5000)).toMatchObject({ note: 'new', ballShare: 0.1 });
  });
  it('knows the side however it was said', () => {
    expect([ball(1, { side: 'left' }), ball(1, { rightM: 4 }), ball(1, { rightM: 0 }), ball(1)].map(sideOf)).toEqual(['left', 'right', 'straight', null]);
  });
});

describe('two phones with one session', () => {
  const start = session([ball(120), ball(125)]);
  const [a, b] = start.shots;
  const mine = tap(tap(start, { add: ball(130) }, 2e6), { set: { note: 'Mats' } }, 2.1e6);
  const theirs = tap(tap(tap(start, { remove: a!.id }, 2.2e6), { add: ball(140) }, 2.3e6), { set: { finishedAt: 9 } }, 2e6);
  it('ends up the same on both, with every ball and nothing back that was taken out', () => {
    const one = mergeSession(mine, theirs);
    expect({ ...mergeSession(theirs, mine) }).toEqual(one);
    expect(one.shots.map((s) => s.carryM)).toEqual([b!.carryM, 130, 140]);
    expect(one).toMatchObject({ note: 'Mats', finishedAt: null, removed: [a!.id], updatedAt: 2.3e6 });
    expect(JSON.stringify(mergeSession(one, mine))).toBe(JSON.stringify(one));
    expect(JSON.stringify(mergeSession(one, theirs))).toBe(JSON.stringify(one));
  });
  it('the same copy twice is no change, to the letter', () => {
    for (const s of [start, mine, theirs]) expect(JSON.stringify(mergeSession(s, structuredClone(s)))).toBe(JSON.stringify(s));
  });
});

describe('sessions from a file', () => {
  const good = session([ball(120), ball(0, { mishit: true }), ball(130, { side: 'left' }), ball(130, { rightM: -4.5 })], { wind: { helpKmh: -10, acrossKmh: 0 }, tempC: 12, altitudeM: 300, note: 'x', removed: ['q'], detailsAt: 4 });
  it('takes what the app saves', () => {
    for (const s of [good, session([]), newSession('a', 'b', 1)]) expect(isRangeSession(JSON.parse(JSON.stringify(s)))).toBe(true);
  });
  it.each<[string, object]>([
    ['no shots', { shots: undefined }],
    ['a distance in words', { shots: [{ ...ball(1), carryM: 'far' }] }],
    ['a size it doesn’t know', { shots: [{ ...ball(1), size: 'quarter' }] }],
    ['a side it doesn’t know', { shots: [{ ...ball(1), side: 'up' }] }],
    ['one ball twice', { shots: [good.shots[0], good.shots[0]] }],
    ['a ball share of everything', { ballShare: 1 }],
    ['no note', { note: null }],
    ['half a wind', { wind: { helpKmh: 3 } }],
  ])('refuses %s', (_, wrong) => expect(isRangeSession({ ...good, ...wrong })).toBe(false));
});

describe('numbers for a club', () => {
  it('says nothing from too few, and leaves mishits out', () => {
    const four = numbersFor([ball(120), ball(125), ball(122), ball(128), ball(40, { mishit: true })]);
    expect(four).toMatchObject({ good: 4, mishits: 1, middleM: null, scatterM: null, unsureM: null, shortestM: 120, longestM: 128 });
    expect(numbersFor([...four.balls, ball(124)])).toMatchObject({ good: 5, middleM: 124, scatterM: null });
    expect([FOR_MIDDLE, FOR_BAG]).toEqual([5, 8]);
  });
  it('has one group for each swing, longest first', () => {
    const shots = [...Array(5)].flatMap(() => [ball(60, { clubId: 'sw', size: 'half' }), ball(75, { clubId: 'sw' }), ball(130)]);
    expect(numbersOf(shots).map((x) => [x.clubId, x.size, x.middleM])).toEqual([['7i', 'full', 130], ['sw', 'full', 75], ['sw', 'half', 60]]);
  });
  it('counts the sides that were said', () => {
    expect(numbersFor([ball(1, { side: 'left' }), ball(1, { rightM: -3 }), ball(1, { side: 'straight' }), ball(1), ball(1, { side: 'right', mishit: true })]).sides).toEqual({ left: 2, straight: 1, right: 0 });
  });
  it.each([8, 12, 20, 40])('with %i balls the scatter is right on average, and the middle is as sure as it says', (count) => {
    const roll = dice(count * 7919);
    let [scatter, inside] = [0, 0];
    const goes = 2000;
    for (let i = 0; i < goes; i++) {
      const x = numbersFor([...Array(count)].map(() => ball(130 + 8 * roll())));
      scatter += x.scatterM! / goes;
      if (Math.abs(x.middleM! - 130) <= x.unsureM!) inside++;
    }
    expect(scatter).toBeGreaterThan(7.3);
    expect(scatter).toBeLessThan(8.7);
    expect(inside / goes).toBeGreaterThan(0.88);
  });
});

describe('from the range to the bag', () => {
  it('allows for the ball', () => {
    expect(onCourse(114, session([], { ballShare: 0.05 }), club('7i', 130), bag)).toBeCloseTo(120, 5);
    expect(BALL_SHARE).toBe(0.05);
  });
  it('allows for wind, cold and height, which change nothing when they are the bag’s own', () => {
    const seven = club('7i', 130);
    const at = (more: Partial<RangeSession>) => onCourse(130, session([], more), seven, bag)!;
    expect(at({ tempC: 15, altitudeM: 0, wind: { helpKmh: 0, acrossKmh: 0 } })).toBeCloseTo(130, 1);
    expect(at({ wind: { helpKmh: -20, acrossKmh: 0 } })).toBeGreaterThan(140);
    expect(at({ wind: { helpKmh: 20, acrossKmh: 0 } })).toBeLessThan(125);
    expect(at({ tempC: 2 })).toBeGreaterThan(131);
    expect(at({ altitudeM: 600 })).toBeLessThan(129);
    expect(onCourse(60, session([], { tempC: 5 }), club('sw', 80), bag, 'half')).toBeGreaterThan(60);
    expect(onCourse(200, session([], { wind: { helpKmh: -150, acrossKmh: 0 } }), club('lw', 60), bag)).toBeNull();
  });

  const eight = (around: number) => [-7, -4, -2, -1, 1, 2, 4, 7].map((d) => ball(around + d));
  it.each<[string, RangeShot[], Club[], Partial<RangeSession>, object]>([
    ['too few', eight(115).slice(1), [club('7i', 135)], {}, { say: 'more', toM: null, bag: { metres: 135, sure: true } }],
    ['well short of the bag', eight(120), [club('7i', 135)], {}, { say: 'use', toM: 120 }],
    ['the same as the bag', eight(133), [club('7i', 135)], {}, { say: 'same', toM: 133 }],
    ['the same as a guess, which it confirms', eight(133), [club('7i', 135, true)], {}, { say: 'use', toM: 133, bag: { metres: 135, sure: false } }],
    ['no distance yet', eight(133), [club('7i', null)], {}, { say: 'use', toM: 133, bag: null }],
    ['range balls that explain it', eight(128), [club('7i', 135)], { ballShare: 0.05 }, { say: 'same', toM: 135 }],
    ['a club that has gone', eight(120), [], {}, { say: 'gone', club: null }],
    ['a club that is now a putter', eight(120), [{ ...club('7i', 120), kind: 'putter' }], {}, { say: 'gone' }],
    ['a part swing the club no longer has', eight(60).map((b) => ({ ...b, size: 'half' as const })), [club('7i', 130)], {}, { say: 'gone' }],
  ])('%s', (_, shots, clubs, more, want) => expect(offerFor(numbersFor(shots), session(shots, more), clubs, bag)).toMatchObject(want));

  it('hardly ever wants to change a bag that is already right', () => {
    const roll = dice(4242);
    for (const [count, most] of [[8, 0.1], [15, 0.08], [30, 0.06]] as const) {
      let wrong = 0;
      for (let i = 0; i < 1000; i++) {
        const shots = [...Array(count)].map(() => ball(Math.round((130 + 10 * roll()) * 0.95)));
        if (offerFor(numbersFor(shots), session(shots, { ballShare: 0.05 }), [club('7i', 130)], bag).say === 'use') wrong++;
      }
      expect(wrong / 1000, `${count} balls`).toBeLessThan(most);
    }
  });

  it('changes the carry, keeps the roll, and stays put when a ball speed was setting it', () => {
    const seven = { ...club('7i', 135), total: 145, monitor: { ballSpeedMph: 100, spinRpm: 6500 } };
    expect(withDistance(seven, 'full', 127)).toMatchObject({ carry: { metres: 127, estimate: false }, total: 137, monitor: { ballSpeedMph: null, spinRpm: 6500 } });
    expect(withDistance(club('7i', 135, true), 'full', 127)).toMatchObject({ total: null, monitor: null });
    expect(withDistance(club('sw', 80), 'half', 52)).toMatchObject({ carry: { metres: 80 }, half: { metres: 52, estimate: false } });
  });
});
