import { describe, expect, it } from 'vitest';
import { courseHandicap, roundHandicap, sayHandicap, shareOut, strokesAt, type Ranked } from '../src/round/handicap.ts';
import { card, INDEX, PARS } from './roundHelp.ts';

const ranked = (index: (number | null)[], lap: (i: number) => 1 | 2 = () => 1): Ranked[] => index.map((strokeIndex, i) => ({ key: `h${i + 1}`, strokeIndex, lap: lap(i), number: i + 1 }));
const shares = (h: number, index: (number | null)[], lap?: (i: number) => 1 | 2) => [...shareOut(h, ranked(index, lap)).values()];
const total = (v: (number | null)[]) => v.reduce<number>((a, x) => a + (x ?? NaN), 0);

describe('course handicap', () => {
  it('is index x slope / 113 + rating - par', () => {
    // 15.3 x 125 / 113 = 16.9248, and 70.4 - 71 = -0.6
    expect(courseHandicap(15.3, card()).eighteen).toBeCloseTo(16.3248, 4);
    // Half of 15.3 is 7.65, which the rules make 7.7. 7.7 x 125 / 113 = 8.5177, less half of 0.6.
    expect(courseHandicap(15.3, card()).nine).toBeCloseTo(8.2177, 4);
  });
  it('works for a plus handicap, which is under 0', () => {
    // -2.4 x 125 / 113 = -2.6549, -0.6
    const h = courseHandicap(-2.4, card()).eighteen!;
    expect(h).toBeCloseTo(-3.2549, 4);
    expect(roundHandicap(h)).toBe(-3);
    expect(sayHandicap(roundHandicap(h))).toBe('+3');
  });
  it('rounds a half up, both sides of 0', () => {
    expect([12.5, 12.49, 0.5, -0.5, -1.5, -1.51, -0.2].map(roundHandicap)).toEqual([13, 12, 1, 0, -1, -2, 0]);
    expect(Object.is(roundHandicap(-0.2), 0)).toBe(true);
  });
  it('knows a half when the sum comes to a hair less', () => {
    // 12.2 x 113 / 113 + 72.3 - 72 is 12.5, so 13.
    const slope113 = (rating: number, extra: number) => card({ rating, slope: 113, pars: PARS.map((p, i) => (i < extra ? p + 1 : p)) });
    expect(roundHandicap(courseHandicap(12.2, slope113(72.3, 1)).eighteen!)).toBe(13);
    // -4.9 + 68.4 - 71 = -7.5, so plus 7.
    expect(roundHandicap(courseHandicap(-4.9, slope113(68.4, 0)).eighteen!)).toBe(-7);
    for (let i = -40; i <= 540; i++) {
      for (let r = 660; r <= 740; r++) {
        // In tenths: index + rating - 71, and a half goes up.
        expect(roundHandicap(courseHandicap(i / 10, slope113(r / 10, 0)).eighteen!)).toBe(Math.floor((i + r - 710 + 5) / 10));
      }
    }
  });
  it('reads a rating for nine holes and one for 18', () => {
    const nine = card({ pars: PARS.slice(0, 9), index: INDEX.slice(0, 9), rating: 35.2, slope: 113 }); // par 36
    expect(courseHandicap(20, nine)).toMatchObject({ nine: expect.closeTo(9.2, 6), eighteen: expect.closeTo(18.4, 6) });
    expect(courseHandicap(20, { ...nine, rating: 70.4 })).toMatchObject({ nine: expect.closeTo(9.2, 6), eighteen: expect.closeTo(18.4, 6) });
  });
  it('says what is missing and works nothing out', () => {
    expect(courseHandicap(null, card())).toEqual({ eighteen: null, nine: null, missing: ['index'] });
    expect(courseHandicap(12, card({ rating: null, slope: null, pars: [null, ...PARS.slice(1)] })).missing).toEqual(['rating', 'slope', 'par']);
    expect(courseHandicap(12, null).missing).toEqual(['rating', 'slope', 'par']);
    expect(courseHandicap(12, card({ pars: PARS.slice(0, 12) })).missing).toEqual(['holes']);
  });
});

describe('sharing strokes out', () => {
  it('goes by stroke index, twice round over 18', () => {
    expect(shares(5, INDEX)).toEqual([0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0]); // 1 to 5
    expect(shares(20, INDEX)).toEqual(INDEX.map((v) => (v <= 2 ? 2 : 1)));
    expect(shares(40, INDEX)).toEqual(INDEX.map((v) => (v <= 4 ? 3 : 2)));
  });
  it('takes them back from stroke index 18 down for a plus handicap', () => {
    expect(shares(-3, INDEX)).toEqual(INDEX.map((v) => (v >= 16 ? -1 : 0)));
    expect(strokesAt(-19, 17, 18)).toBe(-2);
  });
  it('always adds up to the handicap', () => {
    for (let h = -20; h <= 54; h++) {
      expect(total(shares(h, INDEX))).toBe(h);
      expect(total(shares(h, INDEX.slice(0, 9)))).toBe(h);
      expect(total(shares(h, [...INDEX.slice(0, 9), ...INDEX.slice(0, 9)], (i) => (i < 9 ? 1 : 2)))).toBe(h);
    }
  });
  it('puts nine holes of an 18-hole card in order', () => {
    // 7, 1, 15, 11, 5, 3, 17, 9, 13 are the 4th, 1st, 8th, 6th, 3rd, 2nd, 9th, 5th and 7th hardest.
    expect(shares(4, INDEX.slice(0, 9))).toEqual([1, 1, 0, 0, 1, 1, 0, 0, 0]);
    expect(shares(11, INDEX.slice(0, 9))).toEqual([1, 2, 1, 1, 1, 2, 1, 1, 1]);
  });
  it('gives the first lap its stroke first where both laps have the same index', () => {
    const index = [3, 1, 9, 5, 2, 4, 8, 6, 7];
    // Seven strokes: 1 and 1 again, 2 and 2, 3 and 3, then the first 4.
    expect(shares(7, [...index, ...index], (i) => (i < 9 ? 1 : 2))).toEqual([1, 1, 0, 0, 1, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0]);
  });
  it('keeps the place of a hole that isn’t in the round', () => {
    // 17 holes of 18: the one with index 7 isn't on the map. Ten strokes still go to 1 to 10, and one of them is lost with it.
    expect(shares(10, INDEX.slice(1))).toEqual(INDEX.slice(1).map((v) => (v <= 10 ? 1 : 0)));
    // Eight holes of nine: 1 is first or second, so it gets one of three. 5 could be third or fourth.
    expect(shares(3, [1, 15, 11, 5, 3, 17, 9, 13])).toEqual([1, 0, 0, null, 1, 0, 0, 0]);
  });
  it('leaves a hole open only where a missing index matters', () => {
    const gaps = INDEX.map((v) => (v === 7 || v === 12 ? null : v));
    // The other 16 are different numbers from 1 to 18, so their places are certain.
    expect(shares(10, gaps)).toEqual(INDEX.map((v) => (v === 7 || v === 12 ? null : v <= 10 ? 1 : 0)));
    expect(shares(18, gaps)).toEqual(INDEX.map(() => 1));
    expect(shares(0, INDEX.map(() => null))).toEqual(INDEX.map(() => 0));
    expect(shares(3, INDEX.map(() => null))).toEqual(INDEX.map(() => null));
    // Over nine the missing one could come before or after the rest: 1 is first or second, 15 is seventh or eighth.
    expect(shares(4, [null, ...INDEX.slice(1, 9)])).toEqual([null, 1, 0, 0, 1, 1, 0, null, 0]);
  });
});
