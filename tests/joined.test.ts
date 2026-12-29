import { describe, expect, it } from 'vitest';
import type { CaddieAnswer, CaddieQuestion, Choice } from '../src/caddie/caddie.ts';
import { eitherSide, goesTo, offLineM, sameSetup, stillHolds, withSmart } from '../src/caddie/joined.ts';
import type { ShotAdvice } from '../src/caddie/shot.ts';
import { besideWords, chanceWords, shareWords, unmappedWords, whereWords } from '../src/caddie/words.ts';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import { UNITS } from '../src/ui/units.ts';

const BALL: LngLat = [168.7, -45];
const at = localFrame(BALL).toLngLat;
const FLAG = at([0, 130]);
const ask = (more: Partial<CaddieQuestion> = {}, setup: Partial<CaddieQuestion['setup']> = {}): CaddieQuestion => ({
  setup: { from: BALL, target: FLAG, lie: 'fairway', wind: null, tempC: null, pressureHpa: null, firmness: 'normal', windGrowsWithHeight: false, laserM: null, competition: false, accuracyM: 4, ...setup },
  distanceM: 130, ground: null, climbM: null, altitudeM: null, rough: [], scene: 'hole', flag: FLAG, strategy: 'normal', strokes: null, favouriteM: null, ...more,
});
const NONE = { rough: 0, fairway: 0, green: 0, tee: 0, bunker: 0, water: 0, trees: 0, out: 0, path: 0, building: 0 };
const choice = (clubId: string, past: number, more: Partial<Choice> = {}): Choice => ({
  option: { clubId, name: clubId, size: 'full', carry: 120 + past, finish: 130 + past, past, drift: 3, apex: 25, landingDeg: 40, estimate: false, path: [] },
  aimDeg: 0, aim: at([-5, 130]), lands: { at: at([-4, 128]), alongM: 11, acrossM: 8, bearing: 358 }, chances: { ...NONE, green: 1 }, strokes: 3, trees: { verdict: 'clear', at: null }, layUp: false, risk: null, ...more,
});
const answer = (best: Choice, others: Choice[], more: Partial<CaddieAnswer> = {}): CaddieAnswer => ({ best, others, confidence: 'high', why: '', missing: [], ...more });
const KNOWN = { fairways: true, bunkers: true, water: true, outOfBounds: false, trees: 'laser', greenOutline: true, treesFrom: '2021' } as const;

describe('how long a smart answer stays up', () => {
  it('lasts a few steps, and further when the GPS is rough', () => {
    expect(stillHolds(ask(), ask({}, { from: at([0, 10]) }))).toBe(true);
    expect(stillHolds(ask(), ask({}, { from: at([0, 14]) }))).toBe(false);
    expect(stillHolds(ask(), ask({}, { from: at([0, 14]), accuracyM: 20 }))).toBe(true);
  });
  it('ends when the player moves the target, but not when it moves along with them', () => {
    const mine = { picked: true };
    expect(stillHolds(ask(mine), ask(mine, { target: at([8, 130]) }))).toBe(false);
    expect(stillHolds(ask(mine), ask(mine, { from: at([0, 8]), target: at([0, 140]) }))).toBe(true);
    expect(stillHolds(ask(), ask(mine, { target: at([8, 130]) }))).toBe(false);
  });
  it('lasts when the app moves its own target, to the flag and back on a hole nearly in reach', () => {
    expect(stillHolds(ask({}, { target: at([0, 95]) }), ask())).toBe(true);
    expect(stillHolds(ask(), ask({}, { target: at([0, 95]) }))).toBe(true);
    expect(stillHolds(ask(), ask({ flag: at([0, 122]) }, { target: at([0, 122]) }))).toBe(false); // the player moved the flag
  });
  it('knows a shot that differs only in where it is from and to', () => {
    const a = ask().setup;
    expect(sameSetup(a, { ...a, from: at([0, 50]), target: at([20, 90]), tempC: 9, accuracyM: 12 })).toBe(true);
    expect(sameSetup(a, { ...a, lie: 'heavyRough' })).toBe(false);
    expect(sameSetup(a, { ...a, wind: { kmh: 20, fromDeg: 0, source: 'player' } })).toBe(false);
  });
  it('ends when anything else about the shot changes, and not over what was said before', () => {
    expect(stillHolds(ask(), ask({}, { lie: 'heavyRough' }))).toBe(false);
    expect(stillHolds(ask(), ask({}, { wind: { kmh: 10, fromDeg: 0, source: 'player' } }))).toBe(false);
    expect(stillHolds(ask(), ask({}, { wind: { kmh: 10, fromDeg: 0, source: 'forecast' }, tempC: 12 }))).toBe(true);
    expect(stillHolds(ask(), ask({}, { laserM: 140 }))).toBe(false);
    expect(stillHolds(ask(), ask({ strategy: 'safe' }))).toBe(false);
    expect(stillHolds(ask(), ask({ picked: true }))).toBe(false);
    expect(stillHolds(ask(), ask({ scene: 'another' }))).toBe(false);
    expect(stillHolds(ask({ picked: false }), ask({ was: { clubId: '7i', size: 'full' } }))).toBe(true);
  });
});

describe('the smart club on the plain board', () => {
  const plain = {
    kind: 'advice', distanceM: 130, climbM: 5, missing: ['No forecast'],
    answer: { problem: null, verdict: 'ok', best: choice('7i', 0).option, spread: { depth: 1, side: 1 }, longer: null, shorter: null, playsLike: { total: 137, elevation: 7, wind: 0, air: 0, lie: 0 } },
  } satisfies ShotAdvice;
  it('takes the clubs next to it, whatever order they come in, and never the same club twice', () => {
    const s = answer(choice('7i', 1), [choice('pw', -30), choice('7i', 5), choice('5i', 20), choice('8i', -9), choice('6i', 10)]);
    const { shorter, longer } = eitherSide(s);
    expect([shorter?.option.clubId, longer?.option.clubId]).toEqual(['8i', '6i']);
    expect(eitherSide(answer(choice('7i', 1), []))).toEqual({ shorter: null, longer: null });
  });
  it('keeps how far it is and what it plays like, and takes the club, the aim and the scatter', () => {
    const got = withSmart(plain, answer(choice('8i', -2), []), ask(), null);
    expect(got).toMatchObject({ distanceM: 130, climbM: 5, missing: ['No forecast'], answer: { best: { clubId: '8i', past: -2 }, playsLike: { total: 137 }, spread: { depth: 11, side: 8 } } });
    expect(got.answer.best.drift).toBeCloseTo(5, 1); // aims left, so the ball would go right
  });
  it('doesn’t aim off by less than anyone could', () => {
    const aimed = (x: number) => withSmart(plain, answer(choice('8i', -2, { aim: at([x, 130]) }), []), ask(), null).answer.best.drift;
    expect(aimed(1.5)).toBe(0);
    expect(aimed(3)).toBeCloseTo(-3, 1);
  });
  it('measures from where the club goes, on a hole out of reach', () => {
    const goes = at([0, 125]);
    const to = (m: number) => ({ lands: { at: at([0, m]), alongM: 11, acrossM: 8, bearing: 0 } });
    const got = withSmart(plain, answer(choice('8i', -2, to(125)), [choice('7i', 9, to(135))]), ask(), goes);
    expect(got.answer.best.past).toBeCloseTo(0, 1);
    expect(got.answer.longer!.past).toBeCloseTo(10, 1);
  });
  it('has somewhere else to go when it isn’t a shot at the flag, but never when the player chose the target', () => {
    const chip = choice('9i', -100, { aimDeg: -60, lands: { at: at([-30, 20]), alongM: 8, acrossM: 6, bearing: 300 } });
    expect(goesTo(answer(choice('7i', 0), []), ask(), false)).toBeNull();
    expect(goesTo(answer(choice('7i', 0), []), ask(), true)).toEqual(at([-4, 128]));
    expect(goesTo(answer(chip, []), ask(), false)).toEqual(chip.lands.at);
    expect(goesTo(answer(chip, []), ask({ picked: true }), false)).toBeNull();
  });
  it('knows left from right', () => {
    expect(offLineM(BALL, FLAG, at([-5, 130]))).toBeCloseTo(-5, 1);
    expect(offLineM(BALL, FLAG, at([10, 65]))).toBeCloseTo(20, 1);
    expect(offLineM(BALL, BALL, FLAG)).toBe(0);
  });
});

describe('chances in words', () => {
  it('never says none or all of them', () => {
    expect([0, 0.02, 0.04, 0.58, 0.96, 1].map(shareWords)).toEqual(['under 5%', 'under 5%', 'about 5%', 'about 60%', 'about 95%', 'over 95%']);
  });
  it('says the green when that is what they are playing at, or the fairway, and nothing the map can’t say', () => {
    const c = { ...NONE, green: 0.05, fairway: 0.6, rough: 0.35 };
    expect(chanceWords(c, KNOWN, true)).toBe('About 5% hit the green');
    expect(chanceWords(c, KNOWN, false)).toBe('About 65% hit the fairway');
    expect(chanceWords(c, { ...KNOWN, fairways: false }, false)).toBeNull();
    expect(chanceWords(c, { ...KNOWN, greenOutline: false }, true)).toBeNull();
    expect(whereWords(c, { ...KNOWN, fairways: false }).map(([label]) => label)).toEqual(['Fairway', 'Fairway or rough', 'On the green']);
  });
  it('says what isn’t mapped, in one line', () => {
    expect(unmappedWords(KNOWN)).toBeNull();
    expect(unmappedWords({ ...KNOWN, water: false })).toBe('Not mapped here: water');
    expect(unmappedWords({ ...KNOWN, fairways: false, water: false, trees: 'none' })).toBe('Not mapped here: fairway, water and trees');
  });
  it('says what the clubs either side would do', () => {
    expect(besideWords(-9, 'Front bunker in play.', UNITS.metres)).toBe('9\u00a0m short, front bunker in play');
    expect(besideWords(0, null, UNITS.metres)).toBe('right on it');
  });
});
