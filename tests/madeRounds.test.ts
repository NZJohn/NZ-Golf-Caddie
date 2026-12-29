/** Seasons that a made-up golfer plays on real courses, and what is worked out from what the phone saved of them, held against what really happened. */
import { describe, expect, it } from 'vitest';
import { distanceM } from '../src/geo/geo.ts';
import { flagAt } from '../src/round/aim.ts';
import { isRound, isRoundEvent } from '../src/round/check.ts';
import type { HoleFact, ShotFact } from '../src/stats/types.ts';
import { madePlayer, madeRounds, seasonsOf, type MadeRound, type RealHole } from './madeRounds.ts';

const COURSES = ['queenstown-golf-club', 'wanaka-golf-club'];
const both = (rounds: MadeRound[]) => rounds.flatMap((r) => r.facts.holes.map((h, i): [HoleFact, RealHole, MadeRound] => [h, r.real[i]!, r]));
const middle = (all: number[]): number => all.sort((a, b) => a - b)[all.length >> 1]!;
/** How far each stroke really was from the flag. */
const really = (r: MadeRound, h: HoleFact, real: RealHole): number[] => {
  const flag = flagAt(r.course, r.course.pack.holes.find((x) => x.id === h.holeId)!, r.state.pins[h.key]);
  return real.from.map((at) => distanceM(at, flag));
};

describe('with a phone that is never out, and everything marked', () => {
  const holes = both(madeRounds(madePlayer(24), 8, 'exact', { gpsM: 0, flags: true, courses: COURSES }));
  it('the card and every shot are as they were', () => {
    expect(holes).toHaveLength(144);
    for (const [h, real, r] of holes) {
      expect([h.strokes, h.penalties, h.shots.length], `${r.round.id} ${h.number}`).toEqual([real.strokes, real.penalties, real.from.length]);
      if (real.strokes !== null) expect([h.putts, h.whole, h.unmarked]).toEqual([real.putts, true, 0]);
      const left = really(r, h, real);
      h.shots.forEach((s, i) => {
        expect(s.leftM).toBeCloseTo(left[i]!, 0);
        const next = real.from[i + 1];
        if (s.lengthM !== null && next) expect(s.lengthM).toBeCloseTo(distanceM(real.from[i]!, next), 0);
        if (!s.penalties && next) expect(s.nextM).toBeCloseTo(left[i + 1]!, 0);
      });
    }
    expect(holes.some(([h]) => h.penalties > 0), 'with a ball in the water or gone somewhere').toBe(true);
  });
  it('greens, up and downs and sand saves are as anyone would count them', () => {
    let [greens, chances, saved] = [0, 0, 0];
    for (const [h, real, r] of holes) {
      if (real.strokes === null) continue;
      const green = real.strokes - real.putts <= h.par! - 2;
      expect(h.gir).toBe(green);
      if (green) greens++;
      const left = really(r, h, real);
      const near = (i: number) => real.lies[i] !== 'green' && left[i]! <= (real.lies[i] === 'greensideBunker' ? 60 : 50);
      const [first, sand] = [left.findIndex((_, i) => near(i)), real.lies.indexOf('greensideBunker')];
      // No ball is ever lost from this close here, so what is left is the strokes that are left.
      const inTwo = (from: number) => real.from.length - from <= 2;
      expect(h.upAndDown, `${r.round.id} ${h.number}`).toBe(green || first < 0 ? null : inTwo(first));
      expect(h.sandSave).toBe(sand < 0 ? null : inTwo(sand));
      if (h.upAndDown !== null) chances++;
      if (h.upAndDown) saved++;
    }
    expect(greens).toBeGreaterThan(10);
    expect(saved).toBeGreaterThan(5);
    expect(chances - saved).toBeGreaterThan(5);
  });
  it('and a season by the same name is the same season, saved as the app saves one', () => {
    const [again] = madeRounds(madePlayer(24), 1, 'exact', { gpsM: 0, flags: true, courses: COURSES });
    expect(again!.facts).toEqual(holes[0]![2].facts);
    const file = JSON.parse(JSON.stringify([again!.round, again!.events])) as [unknown, unknown[]];
    expect(isRound(file[0])).toBe(true);
    expect(file[1].every(isRoundEvent)).toBe(true);
  });
});

describe('with a real phone and a forgetful golfer', () => {
  it('two lengths in three are out by no more than it says', () => {
    let [in_, all] = [0, 0];
    for (const [h, real] of both(madeRounds(madePlayer(18), 6, 'gps', { gpsM: 6 }))) {
      h.shots.forEach((s, i) => {
        const next = real.from[i + 1];
        if (s.lengthM === null || !next) return;
        all++;
        if (Math.abs(s.lengthM - distanceM(real.from[i]!, next)) <= s.unsureM!) in_++;
      });
    }
    expect(all).toBeGreaterThan(300);
    expect(in_ / all).toBeGreaterThan(0.62);
    expect(in_ / all).toBeLessThan(0.78);
  });
  it('a hole says how many strokes weren’t marked, and is never taken for a whole one', () => {
    const holes = both(madeRounds(madePlayer(18), 8, 'forgets', { forgets: 0.15, marks: 'none' }));
    let forgotten = 0;
    for (const [h, real] of holes) {
      if (real.strokes === null) continue;
      const missed = real.from.length - real.putts - h.shots.length;
      // A chip or a putt on the very edge is the only one that can be taken for the other.
      expect(h.unmarked, h.key).toBe(missed);
      if (missed) forgotten++;
      expect(h.whole).toBe(false);
      expect(h.toGreen).toBe(missed === 0);
    }
    expect(forgotten).toBeGreaterThan(20);
  });
});

describe('what the golfer is really like is in there to be found', () => {
  const by = (rounds: MadeRound[], clubId: string, is: (s: ShotFact) => boolean = () => true) =>
    rounds.flatMap((r) => r.facts.holes.flatMap((h) => h.shots)).filter((s) => s.clubId === clubId && s.size === 'full' && s.target && (s.lie === 'fairway' || s.lie === 'tee') && is(s));
  it('a 7-iron that goes 127 and not 135, and leaks right', () => {
    const calm = { calm: true, gpsM: 0, follows: 1 };
    const [true_, wrong] = [undefined, { '7i': { carryM: 127, rightM: 8 } }].map((really) => {
      const shots = by(madeRounds(madePlayer(18, { really }), 24, 'seven', calm), '7i', (s) => Math.abs(s.climbM ?? 9) < 4);
      expect(shots.length).toBeGreaterThan(12);
      return { length: middle(shots.map((s) => s.lengthM!)), right: middle(shots.map((s) => s.target!.rightM)) };
    });
    // The middle of a dozen or two such shots is itself a few metres out.
    expect(Math.abs(true_!.length - wrong!.length - 8)).toBeLessThan(5);
    expect(Math.abs(wrong!.right - true_!.right - 8)).toBeLessThan(6);
  });
  it('someone who chips like a beginner and drives like anyone else', () => {
    const saved = (short?: number) => {
      const holes = both(madeRounds(madePlayer(12, { skill: short ? { short } : {} }), 12, 'chips')).map(([h]) => h).filter((h) => h.upAndDown !== null);
      return holes.filter((h) => h.upAndDown).length / holes.length;
    };
    expect(saved() - saved(45)).toBeGreaterThan(0.1);
  });
  it('and hundreds of seasons can be drawn from one pile', () => {
    const pile = Array.from({ length: 30 }, (_, i) => i);
    const seasons = seasonsOf(pile, 10, 200, 'x');
    expect(seasons).toHaveLength(200);
    for (const s of seasons) {
      expect(new Set(s).size).toBe(10);
      expect([...s].sort((a, b) => a - b)).toEqual(s);
    }
    expect(new Set(seasons.map(String)).size).toBeGreaterThan(190);
    expect(seasonsOf(pile, 10, 200, 'x')).toEqual(seasons);
  });
});
