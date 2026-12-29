import { describe, expect, it } from 'vitest';
import { addUp, changeIn, count, eachMonth, eachRound, holeHistory, HOW, isMeasure, lastRounds, MEASURES, missedFairways, puttKinds, ROUNDS_TO_COMPARE, running, scoreKinds, summarise, valueOf } from '../src/stats/summary.ts';
import { eighteen, holeFact, roundFact } from './gameFacts.ts';
import { dice } from './round.ts';

describe('the usual numbers', () => {
  it('counts chances taken out of chances there were', () => {
    const r = roundFact(1, eighteen([1], (i) => ({
      fairway: i === 0 ? 'hit' : i === 1 ? 'left' : i === 4 ? 'missed' : null, gir: i < 3 ? i === 0 : null, upAndDown: i === 5 ? true : i === 6 ? false : null, sandSave: i === 5 ? false : null,
    })));
    const s = summarise([r]);
    expect(s).toMatchObject({ rounds: 1, fairways: { made: 1, of: 3 }, greens: { made: 1, of: 3 }, upAndDowns: { made: 1, of: 2 }, sandSaves: { made: 0, of: 1 }, putts: null, pickedUp: 0 });
    expect(s.overPar).toBe(18);
    expect(s.byPar).toEqual([{ par: 3, average: 4, holes: 4 }, { par: 4, average: 5, holes: 11 }, { par: 5, average: 6, holes: 3 }]);
    expect(missedFairways([r])).toEqual({ left: 1, hit: 1, right: 0, missed: 1 });
    expect(scoreKinds([r])).toEqual([0, 0, 18, 0]);
  });
  it('gives putts for 18 holes, from nine holes up', () => {
    const nine = roundFact(1, eighteen([0]).slice(0, 9).map((h, i) => ({ ...h, putts: i < 8 ? 2 : 3 })));
    expect(summarise([nine]).putts).toBeCloseTo(38);
    expect(valueOf('putts', count('putts', [roundFact(1, nine.holes.slice(0, 8))]))).toBeNull();
    expect(puttKinds([nine])).toEqual([0, 8, 1]);
    expect(valueOf('threePutts', count('threePutts', [nine]))).toBeCloseTo(1 / 9);
  });
  it('says nothing about par when no card has one, and leaves out holes picked up on', () => {
    expect(summarise([roundFact(1, eighteen([1], () => ({ par: null })))])).toMatchObject({ overPar: null, byPar: [] });
    const s = summarise([roundFact(1, [...eighteen([0]).slice(0, 17), holeFact(17, null, { pickedUp: true })])]);
    expect(s).toMatchObject({ overPar: 0, pickedUp: 1 });
  });
  it('leaves Ambrose out, because that is the team’s score', () => {
    expect(summarise([roundFact(1, eighteen([-1]), { format: 'ambrose' })])).toMatchObject({ rounds: 0, overPar: null });
  });
  it('gives nothing for no rounds', () => {
    expect(summarise([])).toMatchObject({ rounds: 0, fairways: { made: 0, of: 0 }, putts: null, penalties: null, byPar: [], overPar: null });
    expect(isMeasure('putts')).toBe(true);
    expect(isMeasure('toString')).toBe(false);
    expect(isMeasure(undefined)).toBe(false);
  });
});

describe('over time', () => {
  const season = Array.from({ length: 23 }, (_, n) => roundFact(n, eighteen([n < 12 ? 1 : 0.5])));
  it('puts rounds in order, whatever order they came in', () => {
    const points = eachRound('score', [...season].reverse());
    expect(points.map((p) => p.id)).toEqual(season.map((r) => r.id));
    expect(running(points)).toHaveLength(19);
    expect(running(points)[0]).toMatchObject({ sum: 90, of: 90, at: season[4]!.startedAt });
    expect(lastRounds(points).map((w) => [w.last, Number(valueOf('score', w.count)!.toFixed(6))])).toEqual([[5, 9], [10, 9], [20, 13.05]]);
    expect(lastRounds(points.slice(0, 5))).toEqual([]);
  });
  it('adds up months, and leaves out rounds that say nothing', () => {
    expect(eachMonth('score', season).map((m) => [m.id, m.rounds])).toEqual([['2026-01', 4], ['2026-02', 4], ['2026-03', 4], ['2026-04', 4], ['2026-05', 5], ['2026-06', 2]]);
    expect(eachMonth('putts', season)).toEqual([]);
    expect(eachRound('sandSaves', season)).toEqual([]);
    expect(addUp([])).toEqual({ sum: 0, of: 0, rounds: 0 });
  });
});

describe('whether anything has changed', () => {
  /** Rounds where each hole goes by chance, and every round has a good or a bad day in it as well. */
  const played = (rounds: number, seed: number, better = 0, from = 0) => {
    const next = dice(seed);
    return Array.from({ length: rounds }, (_, n) => {
      const day = (next() - 0.5) * 0.5;
      const skill = n >= from ? better : 0;
      const roll = (chance: number) => next() < chance + skill / 4 - day / 4;
      return roundFact(n, eighteen([0]).map((h) => {
        const gir = roll(0.3);
        const x = next() + day - skill;
        const putts = roll(0.2) ? 1 : roll(0.8) ? 2 : 3;
        return { ...h, strokes: h.par! + (x < 0.05 ? -1 : x < 0.35 ? 0 : x < 0.8 ? 1 : 2), putts, gir, fairway: h.par === 3 ? null : roll(0.5) ? 'hit' as const : 'left' as const, upAndDown: gir ? null : roll(0.3), sandSave: next() < 0.1 ? roll(0.25) : null };
      }));
    });
  };
  it('says nothing until there are ten rounds', () => {
    expect(changeIn('score', eachRound('score', played(ROUNDS_TO_COMPARE - 1, 1)))).toBeNull();
    expect(changeIn('score', eachRound('score', played(ROUNDS_TO_COMPARE, 1)))).toMatchObject({ last: 5 });
    expect(changeIn('score', eachRound('score', played(20, 1)))).toMatchObject({ last: 10 });
  });
  it('almost never sees a change in a game that hasn’t changed', () => {
    let [wrong, asked] = [0, 0];
    for (let seed = 0; seed < 150; seed++) {
      const rounds = played(10 + (seed % 3) * 15, seed * 7919 + 1);
      for (const m of MEASURES) {
        const c = changeIn(m, eachRound(m, rounds));
        if (!c) continue;
        asked++;
        if (c.verdict !== 'same') wrong++;
      }
    }
    expect(asked).toBeGreaterThan(1200);
    expect(wrong / asked).toBeLessThan(0.02);
  });
  it('sees a real one, and which way it went', () => {
    let seen = 0;
    for (let seed = 0; seed < 40; seed++) {
      const verdict = changeIn('score', eachRound('score', played(30, seed * 104_729 + 5, 0.4, 20)))!.verdict;
      expect(verdict).not.toBe('worse');
      if (verdict === 'better') seen++;
    }
    expect(seen).toBeGreaterThan(30);
    const down = Array.from({ length: 12 }, (_, n) => roundFact(n, eighteen([0]).map((h, i) => ({ ...h, gir: i < (n < 7 ? 12 : 4) + (n % 2) }))));
    expect(changeIn('greens', eachRound('greens', down))!.verdict).toBe('worse');
  });
  it('knows which way is better for each number', () => {
    expect(Object.entries(HOW).filter(([, h]) => h.better === 'more').map(([m]) => m)).toEqual(['fairways', 'greens', 'upAndDowns', 'sandSaves']);
  });
});

describe('one hole', () => {
  const on = (strokes: number | null, n: number, more = {}) => roundFact(n, [holeFact(0, strokes, { pickedUp: strokes === null }), holeFact(1, 4)], more);
  it('gives how often, the average, the best and the last', () => {
    expect(holeHistory([on(6, 3), on(4, 1), on(5, 2)], 'c', 'h1')).toEqual({ times: 3, average: 5, best: 4, last: { at: on(6, 3).startedAt, strokes: 6 }, par: 4, pickedUp: 0 });
  });
  it('counts both times round, and says when it was picked up', () => {
    const twice = roundFact(1, [holeFact(0, 5), holeFact(0, 3, { key: 'h1@2', number: 10 })]);
    expect(holeHistory([twice, on(null, 2)], 'c', 'h1')).toMatchObject({ times: 2, average: 4, best: 3, pickedUp: 1 });
    expect(holeHistory([on(null, 2)], 'c', 'h1')).toMatchObject({ times: 0, average: null, best: null, last: null, pickedUp: 1 });
  });
  it('has nothing on a hole never played, played somewhere else, or skipped', () => {
    expect(holeHistory([on(5, 1)], 'c', 'h3')).toBeNull();
    expect(holeHistory([on(5, 1)], 'other', 'h1')).toBeNull();
    expect(holeHistory([roundFact(1, [holeFact(0, null)])], 'c', 'h1')).toBeNull();
    expect(holeHistory([on(3, 1, { format: 'ambrose' })], 'c', 'h1')).toBeNull();
  });
});
