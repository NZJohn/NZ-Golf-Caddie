import { describe, expect, it } from 'vitest';
import { CATALOGUE, newClub, type Bag, type Club } from '../src/bag/model.ts';
import { windParts } from '../src/caddie/wind.ts';
import { numbersFor, numbersOf, offerFor } from '../src/range/numbers.ts';
import { newSession } from '../src/range/session.ts';
import type { RangeSession, RangeShot } from '../src/range/types.ts';
import { allowedWords, ballWords, clubStory, headline, offerWords, soFar, windFrom } from '../src/range/words.ts';
import { UNITS } from '../src/ui/units.ts';

const m = UNITS.metres;
const bag: Bag = { id: 'b', name: 'Mine', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 };
const club = (key: string, metres: number | null, estimate = false, name?: string): Club => {
  const c = newClub('b', CATALOGUE.find((x) => x.key === key)!, 0, key, 1);
  return { ...c, ...(name && { name }), carry: metres === null ? null : { metres, estimate } };
};
let n = 0;
const ball = (carryM: number, more: Partial<RangeShot> = {}): RangeShot => ({ id: `x${++n}`, at: n * 30_000, clubId: '7i', clubName: '7-iron', size: 'full', carryM, rightM: null, mishit: false, ...more });
const around = (at: number, howMany = 8, more: Partial<RangeShot> = {}) => [-7, -4, -2, -1, 1, 2, 4, 7].slice(0, howMany).map((d) => ball(at + d, more));
const say = (shots: RangeShot[], clubs: Club[], more: Partial<RangeSession> = {}) => {
  const s = { ...newSession('s', 'b', 1), shots, ballShare: 0, ...more };
  const offers = numbersOf(shots).map((x) => offerFor(x, s, clubs, bag));
  return { ...headline(s, offers, m), rows: offers.map((o) => offerWords(o, m)) };
};

describe('what is said first', () => {
  it('the club furthest from what the bag says', () => {
    const got = say([...around(128), ...around(100, 8, { clubId: 'pw', clubName: 'Pitching wedge' })], [club('7i', 135), club('pw', 80)]);
    expect(got).toMatchObject({ title: 'Your pitching wedge carries 100, not\u00a080', offer: { toM: 100 }, rows: ['Your bag says 135.', 'Your bag says 80.'] });
    expect(got.text).toMatch(/^From 8 good balls, give or take \d\u00a0m\.$/);
  });
  it('a distance the bag only guessed at, or never had', () => {
    expect(say(around(128), [club('7i', 135, true)])).toMatchObject({ title: 'Your 7-iron carries about 128\u00a0m', text: expect.stringContaining('Your bag only had an estimate.'), rows: ['Your bag has 135, an estimate.'] });
    expect(say(around(128), [club('7i', null)])).toMatchObject({ title: 'Your 7-iron carries about 128\u00a0m', text: expect.stringContaining('Your bag had no distance.') });
  });
  it('that the bag is right', () => {
    expect(say(around(134), [club('7i', 135)])).toMatchObject({ title: 'Your bag is about right', offer: null, rows: ['Your bag says 135. Too close to tell apart.'] });
  });
  it('nothing about a distance from too few, only how many more', () => {
    expect(say(around(128, 7), [club('7i', 135)])).toEqual({ title: '7 balls, 1 club', text: '1 more good ball with your 7-iron would be enough to set its distance.', offer: null, rows: ['1 more good ball to set a distance.'] });
    expect(say([ball(0, { mishit: true })], [club('7i', 135)])).toMatchObject({ title: '1 ball, 1 club', offer: null });
    expect(say([], [])).toMatchObject({ title: '0 balls, 0 clubs', text: '', offer: null });
  });
  it('a name of the player’s own keeps its capital, and a club that has gone gets nothing', () => {
    expect(say(around(128, 8, { clubName: 'Old Faithful' }), [club('7i', 135, false, 'Old Faithful')]).title).toBe('Your Old Faithful carries 128, not\u00a0135');
    expect(say(around(128), [])).toMatchObject({ offer: null, rows: ['It isn’t in your bag any more.'] });
  });
  it('never says it knows a distance to nothing', () => {
    expect(say([...Array(8)].map(() => ball(110)), [club('7i', 135)]).text).toBe('From 8 good balls, give or take 1\u00a0m.');
  });
});

describe('while they hit', () => {
  it.each<[RangeShot[], string]>([
    [[ball(0, { mishit: true })], '1 mishit so far.'],
    [[ball(120)], '1 good ball. 4 more to show the middle one.'],
    [[ball(120), ball(120)], '2 good balls, both 120\u00a0m. 3 more to show the middle one.'],
    [around(120, 4), '4 good balls, 113 to 119\u00a0m. 1 more to show the middle one.'],
    [around(120, 5), 'Middle 118\u00a0m from 5 good balls.'],
  ])('%#', (balls, want) => expect(soFar(numbersFor(balls), m)).toBe(want));
  it('one ball, however it was given', () => {
    expect([ball(127), ball(127, { side: 'left' }), ball(127, { rightM: -4 }), ball(127, { rightM: 0 }), ball(0, { mishit: true }), ball(40, { mishit: true, side: 'left' })].map((b) => ballWords(b, m)))
      .toEqual(['127\u00a0m', '127\u00a0m, left', '127\u00a0m, 4\u00a0m left', '127\u00a0m, straight', 'Mishit', 'Mishit, 40\u00a0m']);
  });
  it('the words beside the drawing say all that it shows', () => {
    const shots = [...around(120, 6, { side: 'right' }), ball(118, { side: 'left' }), ball(121), ball(30, { mishit: true })];
    expect(clubStory(numbersFor(shots), m)).toMatch(/^The middle one of 8 good balls landed at \d+\u00a0m\. About two in three landed within \d\u00a0m of that\. 1 left, 0 straight, 6 right\. 1 mishit left out\.$/);
  });
});

describe('the day', () => {
  it('the wind goes back on the ring where it was', () => {
    for (let from = 0; from < 360; from += 15) {
      const w = windParts(25, from);
      expect(windFrom({ helpKmh: w.along * 3.6, acrossKmh: w.across * 3.6 })).toEqual([25, from]);
    }
  });
  it('in a row', () => {
    const s = { ballShare: 0.05, tempC: null, altitudeM: null, wind: null };
    expect(allowedWords(s, m)).toBe('5% short');
    expect(allowedWords({ ballShare: 0, tempC: 8, altitudeM: 300, wind: { helpKmh: 10, acrossKmh: 0 } }, m)).toBe('Own balls, downwind, 8°, 300\u00a0m up');
  });
});
