import { beforeAll, describe, expect, it } from 'vitest';
import { measuredAir } from '../src/bag/estimate.ts';
import type { Club } from '../src/bag/model.ts';
import { tuneClub, type SwingSize } from '../src/caddie/calibrate.ts';
import { onSlope } from '../src/caddie/stance.ts';
import { patternOf, spreadOf } from '../src/caddie/spread.ts';
import { speedForCarry } from '../src/flight/clubs.ts';
import { airDensity, pressureAt, simulate, type Ground } from '../src/flight/physics.ts';
import { roll, runOut } from '../src/flight/roll.ts';
import type { RangeSession } from '../src/range/types.ts';
import { chance } from '../src/round/simulate.ts';
import { FEW, learn, swingKey, type Learned } from '../src/stats/learn.ts';
import { asPutIn, clubWords, leftOutWords, shotsWords, sidesWords, suggestionWords } from '../src/stats/learnWords.ts';
import { level, levelRange, swung } from '../src/stats/level.ts';
import { middleOf } from '../src/stats/middle.ts';
import type { RoundFacts, ShotFact } from '../src/stats/types.ts';
import { withScatter } from '../src/store/learned.ts';
import { UNITS } from '../src/ui/units.ts';
import { chooseShot } from '../src/caddie/caddie.ts';
import { recommend, tuneBag } from '../src/caddie/calculator.ts';
import { madeUp, mid, question, TEE, type Golfer } from './caddieHelp.ts';
import { withDistance } from '../src/range/numbers.ts';
import { madePlayer, madeRounds, seasonsOf } from './madeRounds.ts';

const me = madePlayer(18);
const club = (id: string): Club => me.clubs.find((c) => c.id === id)!;
const u = UNITS.metres;

const DAY = 24 * 3_600_000;
let n = 0;
/** A shot from the fairway on a calm day, that went `lengthM` over the ground. */
const shot = (id: string, lengthM: number, more: Partial<ShotFact> = {}): ShotFact => ({
  id: `s${n++}`, at: n, clubId: id, clubName: club(id)?.name ?? id, size: 'full', lie: 'fairway', after: 'green', leftM: lengthM, nextM: 5, lengthM, unsureM: 3,
  target: { distanceM: lengthM, longM: 0, rightM: 0 }, climbM: 0, landPct: 0, byTrees: false, stance: { upPct: 0, rightPct: 0 },
  wind: { helpKmh: 0, acrossKmh: 0, source: 'forecast' }, tempC: 15, altitudeM: 0, part: 'approach', advised: null, penalties: 0, ...more,
});
/** A few shots to each round, a day apart. */
const rounds = (shots: ShotFact[], each = 4, format: RoundFacts['format'] = 'stroke'): RoundFacts[] =>
  Array.from({ length: Math.ceil(shots.length / each) }, (_, i) => ({
    id: `r${i}`, startedAt: i * DAY, format, holes: [{ unmarked: 0, shots: shots.slice(i * each, (i + 1) * each).map((s, k) => ({ ...s, at: i * DAY + k })) }],
  }) as unknown as RoundFacts);
const bell = (next: () => number) => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
/** What a club carries, turned into where the ball stops on level ground. */
const totalFor = (id: string, carryM: number): number => carryM * (1 + swung(club(id), 'full', me.bag, 0)!.run);
const some = (count: number, carryM: number, { scatterM = 7, id = '7i', seed = 'a', rightM = 0, sideM = 8 } = {}): ShotFact[] => {
  const next = chance(`learn/${seed}`);
  return Array.from({ length: count }, () => {
    const lengthM = totalFor(id, carryM + scatterM * bell(next));
    return shot(id, lengthM, { target: { distanceM: 135, longM: lengthM - 135, rightM: rightM + sideM * bell(next) } });
  });
};
const ask = (facts: RoundFacts[], range: RangeSession[] = [], more = {}): Learned => learn(me.bag, me.clubs, facts, range, more);
const all = (l: Learned, id = '7i', size: SwingSize = 'full') => l.records.find((r) => r.clubId === id && r.size === size && r.lie === null);

describe('a shot worked back to a calm day on level ground', () => {
  const seven = club('7i');
  const k = swung(seven, 'full', me.bag, 0)!;
  /** A 7-iron that carries `carryM` on a calm day, hit in whatever is asked. The flight engine says where it goes. */
  const hit = (carryM: number, o: { help?: number; across?: number; up?: number; slope?: number; tempC?: number; altitudeM?: number; stance?: { upPct: number; rightPct: number } }): ShotFact => {
    const t = tuneClub(seven, me.bag)[0]!;
    const v = speedForCarry(t.swing, carryM, measuredAir(me.bag))!;
    const { up = 0, slope = 0, tempC = 15, altitudeM = 0, stance = { upPct: 0, rightPct: 0 } } = o;
    const ground: Ground = (x) => (up * Math.min(x, 100)) / 100 + Math.max(0, x - 100) * slope;
    const l = simulate(onSlope(t.swing(v), stance), { density: airDensity(tempC, pressureAt(altitudeM)), windAlong: (o.help ?? 0) / 3.6, windAcross: (o.across ?? 0) / 3.6 }, { ground }).landing!;
    const run = runOut(ground, l.carry, l.side, roll({ base: k.run * carryM, baseLandingDeg: k.landingDeg, landingDeg: l.landingDeg, firmness: 'normal', slope }));
    const lengthM = Math.hypot(l.carry, l.side) + run;
    return shot('7i', lengthM, { climbM: ground(lengthM, 0), landPct: slope * 100, stance, tempC, altitudeM, wind: { helpKmh: o.help ?? 0, acrossKmh: o.across ?? 0, source: 'forecast' } });
  };
  it.each([
    ['a calm day', {}],
    ['into the wind', { help: -25 }],
    ['down the wind', { help: 25 }],
    ['across the wind', { across: 25 }],
    ['up a hill', { up: 10 }],
    ['down a hill', { up: -14 }],
    ['up a hill into the wind', { up: 8, help: -20 }],
    ['a green that climbs', { slope: 0.08 }],
    ['ground that falls away', { slope: -0.08 }],
    ['cold air', { tempC: 3 }],
    ['thin air', { altitudeM: 400, tempC: 25 }],
    ['an uphill lie', { stance: { upPct: 12, rightPct: 0 } }],
    ['a downhill lie', { stance: { upPct: -12, rightPct: 0 } }],
    ['a side slope', { stance: { upPct: 0, rightPct: 15 } }],
  ])('%s', (_, o) => {
    for (const carryM of [118, 127, 135, 143]) expect(Math.abs(level(hit(carryM, o), k)!.carryM - carryM), `${carryM}`).toBeLessThan(1.3);
  });
  it('light rough takes a twentieth off, and that is given back', () => {
    const s = level(shot('7i', 128, { lie: 'lightRough' }), k)!;
    expect(s.fromLieM / s.carryM).toBeCloseTo(0.95, 2);
  });
  it('says so when there is less to go on', () => {
    const sure = level(shot('7i', 138), k)!.unsureM;
    for (const less of [{ wind: null }, { climbM: null }, { lie: null }, { tempC: null }, { unsureM: 9 }, { wind: { helpKmh: 30, acrossKmh: 0, source: 'forecast' as const } }])
      expect(level(shot('7i', 138, less), k)!.unsureM, JSON.stringify(less)).toBeGreaterThan(sure);
  });
  it('has nothing to say without a length', () => expect(level(shot('7i', 1, { lengthM: null }), k)).toBeNull());
});

describe('the middle of the good ones', () => {
  const usual = { scatterM: 8, bad: 0.17 };
  const seen = (...m: number[]) => m.map((x) => ({ m: x, wild: 1, unsureM: 2 }));
  it('takes no notice of one caught badly in six', () => {
    const m = middleOf(seen(134, 138, 129, 136, 131, 92), usual)!;
    expect(m.m).toBeGreaterThan(131);
    expect(m.good).toEqual([true, true, true, true, true, false]);
  });
  it('nor of the wrong club written down', () => {
    const m = middleOf(seen(134, 138, 129, 136, 131, 190), usual)!;
    expect(m.m).toBeLessThan(136);
    expect(m.good.at(-1)).toBe(false);
  });
  it('says how unsure it is, and gets surer with more', () => {
    const next = chance('middle');
    const many = Array.from({ length: 80 }, () => 130 + 8 * bell(next));
    expect(middleOf(seen(...many.slice(0, 6)), usual)!.unsureM).toBeGreaterThan(2.5);
    const m = middleOf(seen(...many), usual)!;
    expect(m.unsureM).toBeLessThan(1.3);
    expect(Math.abs(m.m - 130)).toBeLessThan(2.5);
  });
});

describe('which shots count', () => {
  const good = some(20, 135);
  it('a full swing from a fair lie does', () => {
    const r = all(ask(rounds(good)))!;
    expect(r).toMatchObject({ shots: 20, leftOut: 0, range: 0 });
    expect(Math.abs(r.carryM - 135)).toBeLessThan(4);
    expect(r.totalM).toBeGreaterThan(r.carryM);
  });
  const short: [string, Partial<ShotFact>][] = [
    ['one that found water', { after: 'water', penalties: 1 }],
    ['one that a tree may have stopped', { after: 'lightRough', byTrees: true }],
    ['one that ended under trees', { after: 'trees' }],
    ['a rough position', { unsureM: 22 }],
    ['one out of long grass', { lie: 'heavyRough' }],
    ['one from under trees, which may have been a punch', { lie: 'trees' }],
    ['one hit at something near', { target: { distanceM: 80, longM: 2, rightM: 0 } }],
  ];
  it.each(short)('not %s', (_, how) => {
    const odd = Array.from({ length: 10 }, () => shot('7i', 82, how));
    const r = all(ask(rounds([...good, ...odd])))!;
    expect(r.shots).toBe(20);
    expect(r.carryM).toBeCloseTo(all(ask(rounds(good)))!.carryM, 0);
  });
  it('a chip, saved with no size of swing, is no swing at all', () => {
    expect(all(ask(rounds(Array.from({ length: 20 }, () => shot('pw', 20, { size: null, part: 'short' })))), 'pw')).toBeUndefined();
  });
  it('one that finished somewhere on the green counts as that, or only the misses would be left', () => {
    const next = chance('green');
    const hits = Array.from({ length: 60 }, () => totalFor('7i', 135 + 8 * bell(next)));
    const [on, off] = [hits.filter((m) => m > 125 && m < 151), hits.filter((m) => m <= 125 || m >= 151)];
    const missed = off.map((m) => shot('7i', m, { after: 'lightRough', target: { distanceM: 138, longM: m - 138, rightM: 9 } }));
    const green = on.map(() => shot('7i', 0, { lengthM: null, unsureM: null, target: null, green: { frontM: 125, backM: 151, leftM: -12, rightM: 12, climbM: 0 } }));
    const [r, only] = [all(ask(rounds([...missed, ...green])))!, all(ask(rounds(missed)))!];
    expect(Math.abs(r.carryM - 135)).toBeLessThan(3);
    expect(Math.abs(only.carryM - 135)).toBeGreaterThan(Math.abs(r.carryM - 135));
    expect(r.tally).toMatchObject({ green: green.length, sides: missed.length });
    expect(r.points).toHaveLength(r.shots - green.length);
    expect(Math.abs(r.rightM)).toBeLessThan(Math.abs(only.rightM));
  });
  it('with no putts on the card nobody knows which ones reached the green, so nothing is suggested', () => {
    const short = some(40, 122);
    const open = Array.from({ length: 12 }, () => shot('7i', 0, { lengthM: null, unsureM: null, target: null, after: null, leftM: 138 }));
    expect(ask(rounds(short)).suggestions).toHaveLength(1);
    const l = ask(rounds([...short, ...open]));
    expect(l.suggestions).toEqual([]);
    expect(all(l)).toMatchObject({ unknown: 12, more: null });
    expect(leftOutWords(all(l)!)).toContain('12 more may have reached the green');
  });
  it('a stroke nobody marked could be hiding in the one that reached the green', () => {
    const facts = rounds(good).map((r) => ({ ...r, holes: r.holes.map((h) => ({ ...h, unmarked: 1 })) }));
    expect(all(ask(facts))).toBeUndefined();
  });
  it('nor an Ambrose, where the next shot is from the best ball of the team', () => {
    expect(ask(rounds(good, 4, 'ambrose')).records).toEqual([]);
  });
  it('nor a club that has gone from the bag, or the putter', () => {
    expect(ask(rounds([shot('gone', 100), shot('putter', 5)])).records).toEqual([]);
  });
  it('a ball that was lost still went a long way wide', () => {
    const lost = Array.from({ length: 6 }, () => shot('7i', 1, { lengthM: null, target: null, after: 'lost', penalties: 1 }));
    const [without, with_] = [all(ask(rounds(good)))!, all(ask(rounds([...good, ...lost])))!];
    expect(with_.sideM).toBeGreaterThan(without.sideM);
    expect(with_.shots).toBe(without.shots);
  });
  it('a half swing is kept apart from a full one', () => {
    const half = Array.from({ length: 12 }, (_, i) => shot('pw', 66 + (i % 5), { size: 'half' }));
    const l = ask(rounds([...half, ...some(8, 98, { id: 'pw' })]));
    expect(all(l, 'pw', 'half')!.carryM).toBeLessThan(72);
    expect(all(l, 'pw')!.carryM).toBeGreaterThan(90);
  });
  it('by lie, it is what the club does from there', () => {
    const rough = some(12, 128, { seed: 'rough' }).map((s) => ({ ...s, lie: 'lightRough' as const }));
    const l = ask(rounds([...good, ...rough]));
    const from = (lie: string) => l.records.find((r) => r.clubId === '7i' && r.lie === lie)!;
    expect(from('fairway').carryM).toBeGreaterThan(from('lightRough').carryM + 3);
    expect(from('lightRough').shots + from('fairway').shots).toBe(all(l)!.shots);
  });
});

describe('a change to suggest', () => {
  it('not from a few shots, and it says how many more', () => {
    const l = ask(rounds(some(9, 124, { scatterM: 5 }), 2));
    expect(l.suggestions).toEqual([]);
    expect(all(l)!.more).toBeGreaterThan(0);
  });
  it('once there are plenty, from different days', () => {
    const plenty = some(40, 125);
    expect(ask(rounds(plenty, 20)).suggestions).toEqual([]);
    const [s] = ask(rounds(plenty)).suggestions;
    expect(s).toMatchObject({ clubId: '7i', size: 'full' });
    expect(s!.shots).toBeGreaterThan(35);
    expect(s!.fromM).toBeCloseTo(135, 1);
    expect(Math.abs(s!.toM - 125)).toBeLessThan(3);
  });
  it('says the number that goes in the bag, in yards as well', () => {
    const yards = UNITS.yards;
    for (const carry of [118, 118.5, 119, 119.5, 120, 120.5, 121, 121.5]) {
      const [s] = ask(rounds(some(60, carry))).suggestions;
      const after = withDistance(club('7i'), 'full', Math.round(s!.toM)); // as `takeSuggestions` does
      expect(suggestionWords(club('7i'), asPutIn(s!), yards), `${s!.toM}\u00a0m`).toContain(`averaging ${yards.show(after.carry!.metres)},`);
    }
  });
  it('not when the change is too small to matter, however many shots', () => {
    const l = ask(rounds(some(80, 132)));
    expect(l.suggestions).toEqual([]);
    expect(all(l)!.more).toBeNull();
  });
  it('after a no, only when newer shots say the same by themselves', () => {
    const plenty = rounds(some(60, 125));
    const at = (round: number) => ({ no: { [swingKey('7i', 'full')]: round * DAY } });
    expect(ask(plenty, [], at(14)).suggestions).toEqual([]);
    expect(ask(plenty, [], at(2)).suggestions).toHaveLength(1);
    // The rest of what is known about the club doesn't change.
    expect(all(ask(plenty, [], at(14)))).toEqual(all(ask(plenty)));
  });
  describe('not when something could be wrong the same way for all of them', () => {
    const says = (shots: ShotFact[]) => ask(rounds(shots)).suggestions.map((s) => s.clubId);
    const into = (kmh: number | null) => (s: ShotFact): ShotFact => ({ ...s, wind: kmh === null ? null : { helpKmh: -kmh, acrossKmh: 0, source: 'forecast' } });
    it('a home course with half the wind the forecast has', () => {
      // Always into it, by the forecast. They went as far as a 135 m club does into 15 km/h, and not into 30.
      const went = some(50, 135 * 0.91);
      expect(says(went.map(into(15)))).toEqual([]);
      expect(says(went.map(into(30)))).toEqual([]);
      // A club that is well short is still found, in any wind.
      expect(says(some(50, 135 * 0.8).map(into(15)))).toEqual(['7i']);
    });
    it('no forecast, or no heights', () => {
      const short = some(50, 128);
      expect(says(short)).toEqual(['7i']);
      expect(says(short.map(into(null)))).toEqual([]);
      expect(says(short.map((s) => ({ ...s, climbM: null, landPct: null })))).toEqual([]);
      const far = some(50, 108);
      expect(says(far.map((s) => ({ ...into(null)(s), climbM: null, landPct: null })))).toEqual(['7i']);
    });
    it('ground that was soft or firm all season, for a club that runs a long way', () => {
      const drives = (share: number) => some(60, 200 * share, { id: 'driver', scatterM: 9 }).map((s) => ({ ...s, target: null, lie: 'tee' as const, part: 'driving' as const }));
      expect([says(drives(0.95)), says(drives(1.05))]).toEqual([[], []]);
      // And its page says how little is known.
      expect(all(ask(rounds(drives(0.95))), 'driver')!.unsureM).toBeGreaterThan(6);
      expect(all(ask(rounds(drives(1))), 'driver')!.unsureM).toBeLessThan(4);
      expect(says(drives(0.9))).toEqual(['driver']);
    });
  });
  it('after a new number, only newer shots count, and for the number suggested too', () => {
    const both = rounds([...some(40, 127), ...some(40, 146, { seed: 'new' })]);
    const clubs = (round: number) => me.clubs.map((c) => (c.id === '7i' ? { ...c, setAt: { full: round * DAY } } : c));
    const says = (round: number) => learn(me.bag, clubs(round), both, []);
    const [s] = says(10).suggestions;
    expect(Math.abs(s!.toM - 146)).toBeLessThan(3);
    expect(says(18).suggestions).toEqual([]);
  });
  it('a usual miss that is short is allowed for already', () => {
    const clubs = me.clubs.map((c) => (c.id === '7i' ? { ...c, miss: 'short' as const } : c));
    const [with_, without] = [learn(me.bag, clubs, rounds(some(60, 131)), []), ask(rounds(some(60, 131)))];
    expect([with_.suggestions, without.suggestions]).toEqual([[], []]);
    expect(learn(me.bag, clubs, rounds(some(60, 125)), []).suggestions[0]!.toM).toBeGreaterThan(ask(rounds(some(60, 125))).suggestions[0]!.toM + 2);
  });
});

describe('at a range', () => {
  const session = (i: number, carryM: number, count: number): RangeSession => {
    const next = chance(`range/${i}`);
    return {
      id: `g${i}`, bagId: 'b', startedAt: i * DAY, finishedAt: i * DAY + 1, ballShare: 0.1, tempC: null, altitudeM: null, wind: null, note: '', updatedAt: 0,
      shots: Array.from({ length: count }, (_, k) => ({ id: `${i}-${k}`, at: i * DAY + k, clubId: '7i', clubName: '7-iron', size: 'full' as const, carryM: k % 9 === 8 ? 40 : Math.round(0.9 * (carryM + 6 * bell(next))), rightM: null, mishit: k % 9 === 8 })),
    };
  };
  it('the shorter range ball is allowed for, and mishits are left out', () => {
    const r = all(ask([], [session(0, 135, 27)]))!;
    expect(Math.abs(r.carryM - 135)).toBeLessThan(3.5);
    expect(r).toMatchObject({ shots: 24, range: 24, leftOut: 3 });
    expect(levelRange({ ...session(0, 135, 1).shots[0]!, carryM: 121.5 }, session(0, 1, 1), swung(club('7i'), 'full', me.bag, 0)!, 1)!.carryM).toBeCloseTo(135, 0);
  });
  it('one bucket is one day with one lot of balls, so it changes nothing by itself', () => {
    expect(ask([], [session(0, 122, 60)]).suggestions).toEqual([]);
  });
  it('and it says nothing about how they scatter on a course', () => {
    expect(ask([], [session(0, 135, 40)]).spreads).toEqual([]);
    const played = rounds(some(20, 135));
    expect(ask(played, [session(0, 135, 40)]).spreads[0]!.shots).toBe(ask(played).spreads[0]!.shots);
  });
});

describe('the scatter handed to the caddie', () => {
  const guess = patternOf({ club: club('7i'), size: 'full', carryM: 1, handicap: 18, lieSpread: 1, accuracyM: null });
  const spread = (count: number, scatterM: number, more = {}) => ask(rounds(some(count, 135, { scatterM, sideM: 3, ...more }))).spreads.find((s) => s.clubId === '7i')!;
  it('starts as the guess from the handicap and becomes their own', () => {
    const steps = [2, 10, 40, 80].map((count) => spread(count, 3).depth);
    expect(steps[0]).toBeGreaterThan(0.75 * guess.depthM);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeLessThan(steps[i - 1]!);
    expect(steps[3]).toBeLessThan(0.5 * guess.depthM);
  });
  it('knows which way they leak, a little less than it looks when there are few', () => {
    expect(spread(8, 7, { rightM: 10 }).right * 135).toBeLessThan(8);
    expect(spread(80, 7, { rightM: 10 }).right * 135).toBeGreaterThan(8);
  });
  it('is only used from enough shots, and nothing else about a club changes', () => {
    const l = ask(rounds([...some(20, 135), ...some(FEW - 3, 110, { id: '9i' })]));
    const after = withScatter(me.clubs, l);
    expect(after.filter((c) => c.scatter).map((c) => c.id)).toEqual(['7i']);
    expect(after.map(({ scatter: _, ...c }) => c)).toEqual(me.clubs);
    expect(withScatter(me.clubs, null)).toBe(me.clubs);
    expect(withScatter(me.clubs, ask([]))).toBe(me.clubs);
    expect(spreadOf(after.find((c) => c.id === '7i')!, 135, 18).shots).toBe(l.spreads.find((s) => s.clubId === '7i')!.shots);
  });
});

describe('the caddie going by it', () => {
  const { course, hole, scene } = madeUp(mid.clubs.find((c) => c.id === '7i')!.carry!.metres + 4);
  const with_ = (own: { depth: number; side: number; right: number }): Golfer => {
    const clubs = mid.clubs.map((c) => ({ ...c, scatter: { clubId: c.id, bad: 0.17, shots: 40, ...own } }));
    return { ...mid, clubs, tuned: tuneBag(mid.bag, clubs) };
  };
  const says = (who: Golfer) => chooseShot(question(course, null, hole, scene, TEE, { lie: 'tee', who }), scene, who.bag, who.tuned)!.best;
  const usual = { depth: 0.076, side: 0.081, right: 0 };
  it('aims further left for someone who leaks right', () => {
    const [straight, leaks] = [says(with_(usual)), says(with_({ ...usual, right: 0.07 }))];
    expect(leaks.aimDeg).toBeLessThan(straight.aimDeg - 2);
    expect(leaks.aimDeg).toBeGreaterThan(straight.aimDeg - 6);
  });
  it('gives someone who scatters less a better chance of the green', () => {
    const [wide, tidy] = [says(with_(usual)), says(with_({ depth: 0.04, side: 0.04, right: 0 }))];
    expect(tidy.chances.green).toBeGreaterThan(wide.chances.green + 0.2);
  });
  it('and the calculator shows whose scatter it is', () => {
    const c = { distance: 132, height: 0, windKmh: 0, windFromDeg: 0, tempC: 15, altitudeM: 0, firmness: 'normal' as const, from: 'ground' as const, aimFor: 'land' as const, windGrowsWithHeight: false };
    const [own, guess] = [with_({ ...usual, side: 0.05 }), mid].map((g) => recommend(g.bag, g.tuned, c));
    if (own!.problem !== null || guess!.problem !== null) throw new Error('no answer');
    expect(own!.spread).toMatchObject({ shots: 40 });
    expect(own!.spread.side).toBeCloseTo(0.05 * own!.best.carry, 5);
    expect(guess!.spread).not.toHaveProperty('shots');
  });
});

describe('seasons of rounds by golfers whose real distances are known', () => {
  const SIZE = 20;
  const off = { '7i': { carryM: 120, rightM: 12 }, driver: { carryM: 180 } };
  let [right, wrong]: RoundFacts[][] = [];
  beforeAll(() => {
    right = madeRounds(me, 48, 'learn-right').map((r) => r.facts);
    wrong = madeRounds(madePlayer(18, { really: off }), 60, 'learn-wrong', { courses: ['chisholm-park-golf'] }).map((r) => r.facts);
  }, 60_000);
  it('a bag that is right is left alone', () => {
    const found = seasonsOf(right!, SIZE, 24, 'learn').flatMap((season) => ask(season).suggestions);
    expect(found).toEqual([]);
  }, 30_000);
  it('one that is wrong is put right, near enough', () => {
    const l = ask(wrong!);
    expect(l.suggestions.map((s) => s.clubId).sort()).toEqual(['7i', 'driver']);
    for (const s of l.suggestions) expect(Math.abs(s.toM - off[s.clubId as '7i' | 'driver'].carryM), `${s.clubId} ${s.toM}`).toBeLessThan(5);
    expect(all(l)!.miss).toContain('right');
  }, 30_000);
  it('and the scatter comes out like the one they really have', () => {
    for (const s of ask(right!).spreads.filter((x) => x.shots > 40)) {
      const real = patternOf({ club: club(s.clubId), size: 'full', carryM: 1, handicap: 18, lieSpread: 1, accuracyM: null });
      expect(s.depth / real.depthM, `${s.clubId} long or short`).toBeGreaterThan(0.75);
      expect(s.depth / real.depthM, `${s.clubId} long or short`).toBeLessThan(1.3);
      expect(s.side / real.sideM, `${s.clubId} to the side`).toBeGreaterThan(0.75);
      expect(s.side / real.sideM, `${s.clubId} to the side`).toBeLessThan(1.3);
    }
  });
});

describe('in words', () => {
  const s = { clubId: '7i', size: 'full' as const, fromM: 135, toM: 127.3, shots: 34, unsureM: 1.8 };
  it('as the brief has it', () => {
    expect(suggestionWords(club('7i'), s, u)).toBe('Your 7-iron is averaging 127, not 135.');
    expect(suggestionWords({ ...club('7i'), carry: { metres: 135, estimate: true } }, s, u)).toBe('Your 7-iron is averaging 127. The estimate was 135.');
    expect(suggestionWords(club('pw'), { ...s, size: 'half' }, UNITS.yards)).toBe('Your half pitching wedge is averaging 139, not 148.');
    expect(shotsWords(34, 1.8, u)).toBe('From 34 good shots. Give or take 2\u00a0m.');
  });
  it('names stay names', () => {
    expect(clubWords('PXG 7', 'full')).toBe('PXG 7');
    expect(clubWords('Driver', 'full')).toBe('driver');
    expect(clubWords('Pitching wedge', 'threeQuarter')).toBe('¾ pitching wedge');
  });
  it('counts, and no shares of a handful', () => {
    const r = all(ask(rounds([shot('7i', 138, { target: { distanceM: 135, longM: 3, rightM: 9 } }), shot('7i', 138, { target: { distanceM: 135, longM: 3, rightM: -1 } })])))!;
    expect(sidesWords(r)).toBe('Of 2 with a target, 0 finished left, 1 straight and 1 right.');
    expect(r.miss).toBeNull();
  });
});
