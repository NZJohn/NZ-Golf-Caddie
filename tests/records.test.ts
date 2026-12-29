import { describe, expect, it } from 'vitest';
import { bestAndHardest, bestOfEach, birdiesIn, courseRecords, longestDrive, topRecords } from '../src/stats/records.ts';
import type { RoundFacts } from '../src/stats/types.ts';
import { eighteen, holeFact, roundFact, shotFact } from './gameFacts.ts';

const reds = { cardId: 'red', name: 'Red', gender: 'women' as const, rating: 71, slope: 118 };
const nine = (n: number, over: number, layout: 'front' | 'back', more: Partial<RoundFacts> = {}) => roundFact(n, eighteen([over]).slice(...(layout === 'front' ? [0, 9] : [9, 18])), { layout, ...more });

describe('records on a course', () => {
  it('keeps tees apart, and rounds of 18 apart from nines', () => {
    const [c] = courseRecords([roundFact(1, eighteen([1])), roundFact(2, eighteen([1, 0])), roundFact(3, eighteen([0]), { tees: reds }), nine(4, 0, 'front')]);
    expect(c!.rounds).toBe(4);
    expect(c!.tees.map((t) => [t.name, t.layouts.map((l) => [l.layout, l.times, l.best?.strokes])])).toEqual([['White', [['18', 2, 80], ['front', 1, 36]]], ['Red', [['18', 1, 71]]]]);
    expect(c!.tees[0]!.layouts[0]).toMatchObject({ average: 84.5, best: { par: 71, round: { id: 'r2' } } });
  });
  it('finds the best nines, in a round of 18 or by themselves', () => {
    const [c] = courseRecords([roundFact(1, eighteen([1]).map((h, i) => (i > 8 ? { ...h, strokes: h.par } : h))), nine(2, 0, 'front'), nine(3, 1, 'back')]);
    expect(c!.tees[0]!.nines).toMatchObject([{ nine: 'front', strokes: 36, par: 36, round: { id: 'r2' } }, { nine: 'back', strokes: 35, par: 35, round: { id: 'r1' } }]);
  });
  it('takes each time round a nine by itself', () => {
    const lap = (n: 1 | 2, over: number) => eighteen([over]).slice(0, 9).map((h) => ({ ...h, key: n === 2 ? `${h.key}@2` : h.key, number: h.number + (n - 1) * 9 }));
    const [c] = courseRecords([roundFact(1, [...lap(1, 1), ...lap(2, 0)], { layout: 'nine twice' })]);
    expect(c!.tees[0]!.nines).toMatchObject([{ nine: 'nine', strokes: 36 }]);
    expect(c!.holes).toHaveLength(9);
    expect(c!.holes[0]).toMatchObject({ number: 1, times: 2, best: 4, average: 4.5 });
  });
  it('gives no best to a round with a hole missing, or picked up on', () => {
    const [c] = courseRecords([roundFact(1, [...eighteen([0]).slice(0, 17), holeFact(17, null, { pickedUp: true })])]);
    expect(c!.tees[0]!.layouts[0]).toMatchObject({ times: 1, scored: 0, best: null, average: null });
    expect(c!.tees[0]!.nines).toMatchObject([{ nine: 'front', strokes: 36 }]);
  });
  it('doesn’t mix two different eighteens of a course with 27 holes', () => {
    const other = (n: number, over: number) => roundFact(n, eighteen([over]).map((h, i) => ({ ...h, holeId: `x${i}`, key: `x${i}` })));
    const [c] = courseRecords([roundFact(1, eighteen([1])), other(2, 0), other(3, 1)]);
    expect(c!.tees[0]!.layouts.map((l) => [l.times, l.best!.strokes])).toEqual([[2, 71], [1, 89]]);
  });
  it('keeps the first of two equal rounds, and puts the last course played first', () => {
    const all = courseRecords([roundFact(5, eighteen([1])), roundFact(2, eighteen([1])), roundFact(9, eighteen([1]), { courseId: 'd', courseName: 'Kea Park' })]);
    expect(all.map((c) => c.courseName)).toEqual(['Kea Park', 'Tarn Links']);
    expect(all[1]!.tees[0]!.layouts[0]!.best!.round.id).toBe('r2');
  });
  it('knows each hole, and says which goes best only after three times and with a par', () => {
    const over = (i: number) => (i === 6 ? 0 : i === 3 ? 3 : 1);
    const holes = () => eighteen([1]).map((h, i) => ({ ...h, strokes: h.par! + over(i) }));
    const twice = courseRecords([roundFact(1, holes()), roundFact(2, holes())])[0]!;
    expect(bestAndHardest(twice.holes)).toBeNull();
    const three = courseRecords([1, 2, 3].map((n) => roundFact(n, holes())))[0]!;
    expect(bestAndHardest(three.holes)).toMatchObject({ best: { number: 7, over: 0 }, hardest: { number: 4, over: 3 } });
    expect(bestOfEach(three.holes)).toBe(71 + 16 + 3);
    expect(bestOfEach(three.holes.slice(0, 12))).toBeNull();
    expect(bestAndHardest(courseRecords([1, 2, 3].map((n) => roundFact(n, eighteen([1], () => ({ par: null })))))[0]!.holes)).toBeNull();
  });
  it('leaves Ambrose out', () => {
    expect(courseRecords([roundFact(1, eighteen([0]), { format: 'ambrose' })])).toEqual([]);
    expect(topRecords([roundFact(1, eighteen([0]), { format: 'ambrose' })])).toEqual({ round: null, drive: null, putts: null, birdies: null });
  });
});

describe('the longest drive', () => {
  const drive = (n: number, lengthM: number, shot = {}, hole = {}) => roundFact(n, [holeFact(0, 4, { whole: true, shots: [shotFact({ lengthM, ...shot })], ...hole })]);
  it('takes only drives that can be trusted', () => {
    expect(longestDrive([drive(1, 210), drive(2, 231)])).toMatchObject({ metres: 231, hole: 1, round: { id: 'r2' } });
    // A forgotten shot after it, a rough position, a ball in the water, a par 3, and further than anyone hits it.
    expect(longestDrive([drive(1, 210), drive(2, 240, {}, { whole: false }), drive(3, 240, { unsureM: 30 }), drive(4, 240, { unsureM: null }), drive(5, 240, { after: 'water' }), drive(6, 240, {}, { par: 3 }), drive(7, 420)])).toMatchObject({ metres: 210 });
    expect(longestDrive([drive(1, 210, { lengthM: null })])).toBeNull();
    expect(longestDrive([])).toBeNull();
  });
  it('doubts one far past the usual', () => {
    expect(longestDrive([200, 205, 210, 198, 214, 340].map((m, n) => drive(n, m)))).toMatchObject({ metres: 214 });
  });
});

it('finds the best round, putts and birdies anywhere', () => {
  const putts = (n: number) => eighteen([1], (i) => ({ putts: i < n ? 1 : 2 }));
  const all = [
    roundFact(1, putts(2)), roundFact(2, putts(5), { courseName: 'Kea Park' }), roundFact(3, eighteen([-1, 1, 1, 1, 1, 1])), roundFact(4, eighteen([0]).slice(0, 9), { layout: 'front' }),
  ];
  expect(topRecords(all)).toMatchObject({ round: { over: 12, round: { id: 'r3' } }, putts: { putts: 31, courseName: 'Kea Park' }, birdies: { count: 3, round: { id: 'r3' } }, drive: null });
  expect(birdiesIn(all[2]!)).toBe(3);
});
