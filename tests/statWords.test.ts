import { describe, expect, it } from 'vitest';
import { sayChange, sayCount, sayFigure, sayHistory, sayHistoryShort, sayLayout, sayLeftOut, sayOver, sayRound, sayTees } from '../src/stats/statWords.ts';
import type { HoleHistory } from '../src/stats/summary.ts';
import { AT_FIRST, EVERYTHING, pick, since } from '../src/ui/stats/filter.ts';
import { ticksFor } from '../src/ui/stats/charts.tsx';
import { eighteen, FIRST, roundFact } from './gameFacts.ts';

describe('numbers in words', () => {
  it('says chances taken, and a percentage only when there are enough of them', () => {
    expect(sayCount('fairways', { sum: 7, of: 14 })).toEqual({ big: '7 of 14', small: null });
    expect(sayCount('fairways', { sum: 62, of: 131 })).toEqual({ big: '62 of 131', small: '47%' });
    expect(sayFigure('greens', { sum: 10, of: 40 })).toBe('10 of 40 (25%)');
    expect(sayCount('sandSaves', { sum: 0, of: 0 })).toEqual({ big: '–', small: null });
  });
  it('gives averages for 18 holes, or what there is of them', () => {
    expect(sayCount('putts', { sum: 66, of: 36 })).toEqual({ big: '33', small: 'a round' });
    expect(sayCount('putts', { sum: 11, of: 5 })).toEqual({ big: '11', small: 'on 5 holes' });
    expect(sayCount('score', { sum: 15, of: 18 })).toEqual({ big: '15 over par', small: 'on average' });
    expect(sayCount('score', { sum: 1, of: 1 })).toEqual({ big: '1 over par', small: 'on 1 hole' });
    expect(sayCount('par3', { sum: 10, of: 16 })).toEqual({ big: '3.6', small: '16 holes' });
    expect(sayOver(-1.26)).toBe('1.3 under par');
    expect(sayOver(0.04)).toBe('level par');
  });
  it('says what one round really was, and what its dot stands for when it wasn’t 18 holes', () => {
    expect(sayRound('score', { sum: 6, of: 9 })).toEqual({ was: '6 over par on 9 holes', drawn: '12 for 18' });
    expect(sayRound('score', { sum: -1, of: 9 })).toEqual({ was: '1 under par on 9 holes', drawn: '−2 for 18' });
    expect(sayRound('putts', { sum: 17, of: 9 })).toEqual({ was: '17 on 9 holes', drawn: '34 for 18' });
    expect(sayRound('score', { sum: 15, of: 18 })).toEqual({ was: '15 over par', drawn: null });
    expect(sayRound('putts', { sum: 33, of: 18 })).toEqual({ was: '33', drawn: null });
    expect(sayRound('greens', { sum: 4, of: 9 })).toEqual({ was: '4 of 9', drawn: null });
    expect(sayRound('par3', { sum: 2, of: 4 })).toEqual({ was: '3.5', drawn: null });
  });
  it('says how far to believe a change', () => {
    const [now, before] = [{ sum: 90, of: 90, rounds: 5 }, { sum: 180, of: 90, rounds: 5 }];
    expect(sayChange('score', null, 7)).toBe('3 more rounds and this can say whether it’s changing.');
    expect(sayChange('score', { last: 5, now, before, verdict: 'better' }, 10)).toBe('Getting better: 18 over par on average in your last 5 rounds, and 36 over par before that.');
    expect(sayChange('score', { last: 5, now, before, verdict: 'same' }, 10)).toMatch(/within your usual ups and downs\.$/);
    expect(sayChange('greens', { last: 5, now: { sum: 10, of: 90, rounds: 5 }, before: { sum: 40, of: 90, rounds: 5 }, verdict: 'worse' }, 10)).toBe('Not going as well: 10 of 90 (11%) in your last 5 rounds, and 40 of 90 (44%) before that.');
  });
  it('says which rounds a number leaves out, and what it needs', () => {
    expect(sayLeftOut('putts', { sum: 1, of: 1, rounds: 3 }, 3)).toBeNull();
    expect(sayLeftOut('putts', { sum: 1, of: 1, rounds: 2 }, 3)).toBe('1 round of 3 isn’t in this. It needs putts on the score sheet.');
    expect(sayLeftOut('score', { sum: 0, of: 0, rounds: 0 }, 1)).toBe('Your round doesn’t have this. It needs a par on the card.');
  });
  it('names tees and which holes were played', () => {
    expect(['18', 'front', 'nine', 'nine twice', '4,5,6', '1,3,5', '7'].map(sayLayout)).toEqual(['18 holes', 'Front nine', 'Nine holes', 'Nine holes twice', 'Holes 4 to 6', '3 holes', 'Hole 7']);
    expect(sayTees({ name: 'White', gender: 'men' })).toBe('White tees, men');
    expect(sayTees({ name: null, gender: 'men' })).toBe('No scorecard');
  });
  it('tells a hole’s past', () => {
    const h: HoleHistory = { times: 6, average: 5.33, best: 4, last: null, par: 4, pickedUp: 0 };
    expect(sayHistory(h)).toBe('Played 6 times. Average 5.3, best 4.');
    expect(sayHistory({ ...h, times: 2, pickedUp: 1 })).toBe('Played twice. Average 5.3, best 4. Picked up once.');
    expect(sayHistory({ ...h, times: 1, best: 7, average: 7 })).toBe('Played once: 7.');
    expect(sayHistory({ ...h, times: 0, best: null, average: null, pickedUp: 3 })).toBe('No score here yet. Picked up 3 times.');
    expect(sayHistoryShort(h)).toBe('You average 5.3 here, best 4');
    expect(sayHistoryShort({ ...h, times: 0, average: null })).toBeNull();
  });
});

describe('which rounds', () => {
  const now = new Date(2026, 11, 31, 15).getTime();
  it('counts back in months, to the start of the day', () => {
    expect(since('year', now)).toBe(new Date(2025, 11, 31).getTime());
    expect(since('quarter', now)).toBe(new Date(2026, 8, 30).getTime()); // September has no 31st
    expect(since('all', now)).toBe(-Infinity);
  });
  it('takes a course and competition rounds, newest first', () => {
    const all = [roundFact(1, eighteen([1])), roundFact(2, eighteen([1]), { competition: true }), roundFact(3, eighteen([1]), { courseId: 'd' }), roundFact(-60, eighteen([1]))];
    const at = FIRST + 100 * 86_400_000;
    expect(pick(all, AT_FIRST, at).map((r) => r.id)).toEqual(['r3', 'r2', 'r1']);
    expect(pick(all, EVERYTHING, at)).toHaveLength(4);
    expect(pick(all, { ...EVERYTHING, courseId: 'c', competition: true }, at).map((r) => r.id)).toEqual(['r2']);
  });
});

describe('numbers up the side of a drawing', () => {
  it('are round, few, and take in every value', () => {
    for (const [values, least, limits] of [[[12.3, 21.7, 15], 4, {}], [[0.31, 0.62], 0.2, { min: 0, max: 1 }], [[3.4, 3.42], 0.4, {}], [[0], 4, { min: 0 }], [[1, 1], 0.2, { min: 0, max: 1 }], [[-3, 40], 4, {}], [[0, 1], 0.2, { min: 0, max: 1 }]] as const) {
      const t = ticksFor([...values], least, limits);
      expect(t.length, String(values)).toBeGreaterThanOrEqual(2);
      expect(t.length, String(values)).toBeLessThanOrEqual(6);
      expect(t[0]).toBeLessThanOrEqual(Math.min(...values));
      expect(t.at(-1)).toBeGreaterThanOrEqual(Math.max(...values));
      if ('min' in limits) expect(t[0]).toBeGreaterThanOrEqual(limits.min);
      if ('max' in limits) expect(t.at(-1)).toBeLessThanOrEqual(limits.max);
    }
  });
});
