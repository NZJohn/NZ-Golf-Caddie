import { describe, expect, it } from 'vitest';
import type { Course } from '../src/course/mine.ts';
import type { Terrain } from '../src/course/terrain.ts';
import type { CourseFeature, CoursePack, FeatureKind, Hole } from '../src/course/types.ts';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import { toNZTM } from '../src/geo/nztm.ts';
import { replay } from '../src/round/replay.ts';
import type { EventBody, HoleScore, Round, Shot } from '../src/round/types.ts';
import { factsOf } from '../src/stats/facts.ts';
import type { HoleFact, RoundFacts } from '../src/stats/types.ts';
import { diary } from './round.ts';
import { card, player } from './roundHelp.ts';

/*
 * A made-up course whose distances can be worked out on paper. `p(right, on)` is metres east and north of the 1st tee.
 *
 * 1: par 4, 360 m due north. A fairway 30 m wide from 120 to 330 m, a green 24 m square, and a bunker just right of it.
 * 2: par 3, 150 m due east, from (200, 0). A square green.
 * 3: par 5, 480 m due north from (600, 0). A green, and no fairway on the map.
 * The ground climbs 1 m in every 20 to the north, from 300 m at the 1st tee.
 */
const O: LngLat = [169.14, -44.69];
const f = localFrame(O);
const p = (right: number, on: number): LngLat => f.toLngLat([right, on]);
const box = (id: string, kind: FeatureKind, [w, s, e, n]: [number, number, number, number]): CourseFeature => ({ id, kind, geometry: { type: 'Polygon', coordinates: [[p(w, s), p(e, s), p(e, n), p(w, n), p(w, s)]] } });
const hole = (number: number, par: number, from: [number, number], to: [number, number], more: Partial<Hole> = {}): Hole => ({
  id: `h${number}`, number, courseName: null, name: null, par: { value: par, source: 'osm' }, strokeIndex: { value: null, source: 'none' }, byTee: {},
  line: [p(...from), p(...to)], lineLengthM: Math.hypot(to[0] - from[0], to[1] - from[1]), green: { featureId: `g${number}`, centre: p(...to), front: null, back: null, depthM: null },
  teeIds: [], fairwayIds: [], bunkerIds: [], waterIds: [], teeElevationM: null, greenElevationM: null, issues: [], ...more,
});
const square = (id: string, [x, y]: [number, number]) => box(id, 'green', [x - 12, y - 12, x + 12, y + 12]);
const [e0, n0] = toNZTM(O);
const GRID = { originE: e0 - 300, originN: n0 + 700, resolutionM: 5, width: 260, height: 180 };
const terrain: Terrain = {
  meta: { file: '', ...GRID, ground: { source: 'lidar-1m', coverage: 1, surveys: [], baseM: 0, unitM: 0.1 }, canopy: null, bytes: 0 },
  ground: new Float32Array(Array.from({ length: GRID.width * GRID.height }, (_, i) => 300 + (GRID.originN - (Math.floor(i / GRID.width) + 0.5) * 5 - n0) / 20)),
  canopy: null,
};
const pack: CoursePack = {
  schema: 1, id: 'c', name: 'Paper Links', builtAt: '', osmTimestamp: '', osmIds: [], centre: O, boundary: [], website: null,
  holes: [hole(1, 4, [0, 0], [0, 360], { fairwayIds: ['f1'], bunkerIds: ['b1'] }), hole(2, 3, [200, 0], [350, 0]), hole(3, 5, [600, 0], [600, 480])],
  loops: [{ id: 'l', name: '3 holes', holeIds: ['h1', 'h2', 'h3'] }],
  features: [square('g1', [0, 360]), square('g2', [350, 0]), square('g3', [600, 480]), box('f1', 'fairway', [-15, 120, 15, 330]), box('b1', 'bunker', [14, 350, 24, 370])],
  ambiguous: [], terrain: terrain.meta, attribution: [],
};
const course: Course = { id: 'c', pack, original: pack, teeSpots: {}, cards: [], edits: [], orphans: [] };

const PLAYED = [1, 2, 3].map((n) => ({ key: `h${n}`, holeId: `h${n}`, lap: 1 as const, number: n }));
const ROUND: Round = {
  id: 'r1', courseId: 'c', courseName: 'Paper Links', holes: PLAYED, players: [player('Ana', 18, { handicapIndex: 18 })], cards: [card({ pars: [4, 3, 5], index: [1, 3, 2] })],
  format: 'stroke', net: true, bagId: 'b', competition: false, practice: false, startedAt: 5, finishedAt: null, updatedAt: 77,
};
let ids = 0;
/** A shot marked at a place, by a phone that says it is within 3 m. */
const hit = (at: [number, number], more: Partial<Shot> = {}, hole = 'h1'): EventBody => ({
  kind: 'shot',
  shot: {
    id: `s${++ids}`, hole, from: p(...at), accuracyM: 3, lie: 'fairway', clubId: '7i', clubName: '7-iron', size: 'full', target: null, advised: null,
    wind: null, tempC: null, end: null, provisional: false, dead: false, at: ids, ...more,
  },
});
const tee = (more: Partial<Shot> = {}): EventBody => hit([0, 0], { lie: 'tee', clubId: 'd', clubName: 'Driver', ...more });
const putt = (at: [number, number], more: Partial<Shot> = {}): EventBody => hit(at, { lie: 'green', clubId: 'p', clubName: 'Putter', ...more });
const card1 = (strokes: number | null, putts: number | null = 2, penalties = 0, more: Partial<HoleScore> = {}, on = 'h1'): EventBody => ({ kind: 'score', hole: on, player: 'Ana', score: { strokes, putts, penalties, pickedUp: false, ...more } });
const penalty = (why: 'lost' | 'outOfBounds' | 'water' | 'unplayable' | 'other', strokes = 1): EventBody => ({ kind: 'penalty', hole: 'h1', why, strokes, at: null });

function facts(bodies: EventBody[], { round = {}, on = course, heights = terrain, end = true }: { round?: Partial<Round>; on?: Course | null; heights?: Terrain | null; end?: boolean } = {}): RoundFacts {
  const d = diary();
  for (const b of [...bodies, ...(end ? [{ kind: 'finish' } as const] : [])]) d.add(b);
  return factsOf(replay({ ...ROUND, ...round }, d.events), on, heights)!;
}
/** The 1st hole of a round where this is all that happened. */
const first = (bodies: EventBody[], more?: Parameters<typeof facts>[1]): HoleFact => facts(bodies, more).holes[0]!;
const near = (n: number | null | undefined, to: number, by = 0.15) => expect(Math.abs(n! - to), `${n} is about ${to}`).toBeLessThanOrEqual(by);

describe('facts about a hole played as it should be', () => {
  // Driver 210 m to the middle of the fairway, 145 m on to 5 m short of the flag, two putts. Wind from the north at 18 km/h.
  const wind = { kmh: 18, fromDeg: 0, source: 'forecast' as const };
  const hole = first([
    tee({ target: p(0, 200), wind, tempC: 12, advised: { clubId: 'd', size: 'full', playsLikeM: 214 } }),
    hit([5, 210], { target: p(0, 360), wind: { ...wind, fromDeg: 270 }, advised: { clubId: '6i', size: 'full', playsLikeM: 155 } }),
    putt([3, 355]),
    putt([0, 359.5]),
    card1(4),
  ]);
  it('adds up the hole', () => {
    expect(hole).toMatchObject({ key: 'h1', number: 1, par: 4, strokeIndex: 1, lengthM: 300, strokes: 4, putts: 2, penalties: 0, gets: 1, gir: true, fairway: 'hit', upAndDown: null, sandSave: null, whole: true, toGreen: true, unmarked: 0, flag: 'guess', pickedUp: false });
    expect(hole.shots.map((s) => s.part)).toEqual(['driving', 'approach', 'putting', 'putting']);
    expect(hole.shots.map((s) => s.after)).toEqual(['fairway', 'green', 'green', 'holed']);
  });
  it('measures the tee shot from where the next one was hit', () => {
    const [s] = hole.shots;
    near(s!.leftM, 360);
    near(s!.nextM, Math.hypot(5, 150));
    near(s!.lengthM, Math.hypot(5, 210));
    // 3 m at each end is 4.2 m together, and two thirds of that along the shot.
    near(s!.unsureM, 2.8);
    near(s!.target!.distanceM, 200);
    near(s!.target!.longM, 10);
    near(s!.target!.rightM, 5);
    near(s!.climbM, 10.5, 0.4);
    expect(s!.altitudeM).toBe(300);
    expect(s).toMatchObject({ clubName: 'Driver', size: 'full', lie: 'tee', tempC: 12, advised: { clubId: 'd', size: 'full' }, wind: { helpKmh: -18, acrossKmh: 0, source: 'forecast' }, penalties: 0 });
  });
  it('and the approach against its own target, with the wind from the left', () => {
    const s = hole.shots[1]!;
    near(s.target!.distanceM, Math.hypot(5, 150));
    // The way to the target leans 1.9° left of north, so 5 m short and 3 m right of the flag is 4.9 short and 3.2 right.
    near(s.target!.longM, -4.9, 0.25);
    near(s.target!.rightM, 2.8, 0.25);
    near(s.wind!.acrossKmh, 18, 0.1);
    near(s.wind!.helpKmh, -0.6, 0.1);
    expect(s.advised).toEqual({ clubId: '6i', size: 'full' });
  });
  it('the last putt goes in', () => {
    const s = hole.shots[3]!;
    expect([s.nextM, s.after]).toEqual([0, 'holed']);
    near(s.leftM, 0.5);
    near(s.lengthM, 0.5);
  });
});

describe('the round', () => {
  it('is null for practice, and until it is finished', () => {
    const d = diary();
    d.add(card1(4));
    expect(factsOf(replay(ROUND, d.events), course, terrain)).toBeNull();
    d.add({ kind: 'finish' });
    expect(factsOf(replay(ROUND, d.events), course, terrain)).not.toBeNull();
    expect(factsOf(replay({ ...ROUND, practice: true }, d.events), course, terrain)).toBeNull();
  });
  it('carries the tees, the handicap and what was played', () => {
    expect(facts([card1(5), card1(3, 1, 0, {}, 'h2'), card1(6, 3, 1, {}, 'h3')])).toMatchObject({
      id: 'r1', madeFrom: '77', courseId: 'c', courseName: 'Paper Links', startedAt: 5, competition: false, format: 'stroke', bagId: 'b',
      tees: { cardId: 'white', name: 'White', gender: 'men', rating: 70.4, slope: 125 }, handicapIndex: 18, courseHandicap: 18, layout: '1,2,3', strokes: 14, par: 12, putts: 6,
    });
  });
  it('has no total with a hole missing or picked up, and says why', () => {
    const r = facts([card1(5, null), card1(null, null, 0, { pickedUp: true }, 'h2')]);
    expect([r.strokes, r.putts, r.par]).toEqual([null, null, 12]);
    expect(r.holes.map((h) => [h.strokes, h.pickedUp])).toEqual([[5, false], [null, true], [null, false]]);
    expect(r.missing).toEqual([
      'There is no score on 1 hole, so there is no total.',
      'You picked up on 1 hole, so there is no total.',
      'Putts weren’t noted on 1 hole.',
      'No shots were marked on 2 holes.',
      'The map has no fairway on 1 hole, so fairways hit aren’t counted there. You can draw it under Courses.',
    ]);
  });
  it('knows a front nine from a course of nine, whichever tee they started on', () => {
    const holes = (n: number, from = 1) => Array.from({ length: n }, (_, i) => ({ key: `x${i + from}`, holeId: `x${i + from}`, lap: 1 as const, number: i + from }));
    const layout = (h: Round['holes'], cards = [card()]) => facts([], { round: { holes: h, cards } }).layout;
    const nine = [card({ pars: Array(9).fill(4) })];
    expect(layout(holes(18))).toBe('18');
    expect(layout([...holes(18).slice(9), ...holes(18).slice(0, 9)])).toBe('18');
    expect(layout(holes(9))).toBe('front');
    expect(layout(holes(9), nine)).toBe('nine');
    expect(layout(holes(9, 10))).toBe('back');
    expect(layout([...holes(9), ...holes(9).map((h) => ({ ...h, key: `${h.key}@2`, lap: 2 as const }))], nine)).toBe('nine twice');
    expect(layout(holes(6, 4))).toBe('4,5,6,7,8,9');
  });
  it('keeps the two times round a nine apart', () => {
    const holes = [...PLAYED, ...PLAYED.map((h) => ({ ...h, key: `${h.key}@2`, lap: 2 as const }))];
    const r = facts([tee(), hit([0, 200]), card1(4, 2), hit([0, 0], { lie: 'tee' }, 'h1@2'), card1(6, 2, 0, {}, 'h1@2')], { round: { holes } });
    expect(r.holes.map((h) => [h.key, h.holeId, h.strokes, h.par, h.shots.length])).toEqual([
      ['h1', 'h1', 4, 4, 2], ['h2', 'h2', null, 3, 0], ['h3', 'h3', null, 5, 0], ['h1@2', 'h1', 6, 4, 1], ['h2@2', 'h2', null, 3, 0], ['h3@2', 'h3', null, 5, 0],
    ]);
  });
});

describe('fairways', () => {
  const after = (at: [number, number], more: Partial<Shot> = {}, hole?: Parameters<typeof facts>[1]) => first([tee(), hit(at, { lie: 'lightRough', ...more }), putt([0, 355]), card1(4)], hole).fairway;
  it('go by the map', () => {
    expect(after([10, 200], { lie: 'fairway' })).toBe('hit');
    expect(after([-20, 200])).toBe('left');
    expect(after([20, 200])).toBe('right');
    expect(after([3, 100]), 'short of it, in the middle').toBe('missed');
    expect(after([0, 357], { lie: 'green' }), 'on the green in one').toBe('hit');
    expect(after([16, 355], { lie: 'greensideBunker' })).toBe('right');
  });
  it('unless the player said something else', () => {
    expect(after([18, 200], { lie: 'fairway' })).toBe('hit');
    expect(after([10, 200], { lie: 'heavyRough' })).toBe('right');
  });
  it('are missed by a ball that is gone', () => {
    for (const why of ['lost', 'outOfBounds'] as const) expect(first([tee(), penalty(why), tee(), hit([0, 200]), putt([0, 355]), card1(6, 2, 1)]).fairway).toBe('missed');
    expect(first([tee(), penalty('water'), hit([0, 200]), putt([0, 355]), card1(5, 2, 1)]).fairway).toBe('missed');
  });
  it('are not counted by lost balls alone where the map has none', () => {
    const r = facts([hit([600, 0], { lie: 'tee' }, 'h3'), { ...penalty('lost'), hole: 'h3' } as EventBody, hit([600, 0], { lie: 'tee' }, 'h3'), hit([600, 200], {}, 'h3'), card1(8, 2, 1, {}, 'h3')]);
    expect(r.holes[2]).toMatchObject({ fairway: null, shots: [{ after: 'lost' }, {}, {}] });
  });
  it('are not known for a par 3, with no fairway on the map, with the tee shot not marked, or with nothing after it', () => {
    const r = facts([
      hit([200, 0], { lie: 'tee' }, 'h2'), hit([330, 0], {}, 'h2'), card1(3, 1, 0, {}, 'h2'),
      hit([600, 0], { lie: 'tee' }, 'h3'), hit([600, 200], {}, 'h3'), hit([640, 400], { lie: 'fairway' }, 'h3'), card1(5, 2, 0, {}, 'h3'),
    ]);
    expect(r.holes.map((h) => h.fairway)).toEqual([null, null, null]);
    expect(first([hit([0, 200]), card1(4)]).fairway).toBeNull();
    expect(first([tee(), card1(4)]).fairway).toBeNull();
    expect(first([tee(), hit([0, 200]), card1(4)], { on: null }).fairway).toBeNull();
  });
});

describe('greens, up and downs, and sand', () => {
  it('counts the green from the score', () => {
    const gir = (strokes: number, putts: number | null, on = 'h1') => facts([card1(strokes, putts, 0, {}, on)]).holes.find((h) => h.key === on)!.gir;
    expect([gir(4, 2), gir(5, 3), gir(4, 1), gir(5, 2), gir(2, 0), gir(3, 0), gir(4, null)]).toEqual([true, true, false, false, true, false, null]);
    expect([gir(3, 2, 'h2'), gir(5, 2, 'h3'), gir(6, 2, 'h3')]).toEqual([true, true, false]);
  });
  it('or from the marks, where every one was marked and nobody noted the putts', () => {
    expect(first([tee(), hit([0, 210]), putt([0, 355]), putt([0, 359]), card1(4, null)]).gir).toBe(true);
    expect(first([tee(), hit([0, 210]), hit([0, 330]), putt([0, 359]), card1(4, null)]).gir).toBe(false);
    expect(first([tee(), hit([0, 210]), putt([0, 355]), card1(4, null)]).gir).toBeNull();
  });
  it('and a hole that was picked up missed its green, if enough was marked to say so', () => {
    const up = card1(null, null, 0, { pickedUp: true });
    expect(first([tee(), hit([0, 100]), hit([0, 180]), up]).gir).toBe(false);
    expect(first([tee(), up]).gir).toBeNull();
  });
  it('an up and down is two or fewer from within 50 m, having missed the green', () => {
    // Short of the green with the second, 30 m away. A chip and a putt, then a chip and two.
    const chip = [tee(), hit([0, 200]), hit([0, 330], { size: null, clubId: 'pw' })];
    expect(first([...chip, putt([0, 358]), card1(4, 1)])).toMatchObject({ gir: false, upAndDown: true, sandSave: null, whole: true });
    expect(first([...chip, putt([0, 350]), putt([0, 359]), card1(5, 2)])).toMatchObject({ gir: false, upAndDown: false });
    expect(first([...chip, card1(3, 0)]), 'holed from off the green').toMatchObject({ gir: false, upAndDown: true });
    // The putts needn't be marked: the card has them.
    expect(first([...chip, card1(4, 1)])).toMatchObject({ upAndDown: true, whole: false, toGreen: true });
    // From 60 m is no chance at one, and nor is it when a shot was forgotten.
    expect(first([tee(), hit([0, 200]), hit([0, 300]), putt([0, 355]), card1(4, 1)]).upAndDown).toBeNull();
    expect(first([...chip, card1(5, 1)]).upAndDown).toBeNull();
    // Reaching the green in three on a par 5 is a green hit, so nothing was saved.
    const five = facts([hit([600, 0], { lie: 'tee' }, 'h3'), hit([600, 220], {}, 'h3'), hit([600, 440], {}, 'h3'), hit([600, 478], { lie: 'green' }, 'h3'), card1(4, 1, 0, {}, 'h3')]).holes[2]!;
    expect(five).toMatchObject({ gir: true, upAndDown: null });
  });
  it('a sand save is the same from the bunker, and one left in it is not', () => {
    const sand = (at: [number, number]) => hit(at, { lie: 'greensideBunker', clubId: 'sw', size: null });
    expect(first([tee(), hit([0, 200]), sand([18, 360]), putt([2, 360]), card1(4, 1)])).toMatchObject({ sandSave: true, upAndDown: true });
    expect(first([tee(), hit([0, 200]), sand([18, 360]), sand([16, 360]), putt([2, 360]), card1(5, 1)])).toMatchObject({ sandSave: false, upAndDown: false });
    expect(first([tee(), hit([0, 200]), sand([18, 360]), sand([16, 360]), card1(null, null, 0, { pickedUp: true })])).toMatchObject({ sandSave: false, upAndDown: false });
  });
});

describe('balls that went missing', () => {
  it('a lost ball costs its stroke and one more, and is played again from the same place', () => {
    const h = first([tee(), penalty('lost'), tee(), hit([0, 210]), putt([0, 355]), putt([0, 359]), card1(6, 2, 1)]);
    expect(h).toMatchObject({ whole: true, gir: false, penalties: 1 });
    const [lost, again] = h.shots;
    expect(lost).toMatchObject({ after: 'lost', lengthM: null, unsureM: null, target: null, climbM: null, penalties: 1, part: 'driving' });
    near(lost!.leftM, 360);
    near(lost!.nextM, 360);
    expect(again).toMatchObject({ after: 'fairway', penalties: 0, part: 'driving' });
    near(again!.lengthM, 210);
  });
  it('is off the tee again even where the app didn’t say so, as in a competition or for a ball put on the map', () => {
    const second = (more: Partial<Shot>) => first([tee({ lie: null }), penalty('outOfBounds'), hit([2, 3], more), hit([0, 210]), card1(6, 2, 1)]).shots[1]!;
    expect(second({ lie: null })).toMatchObject({ lie: 'tee', part: 'driving' });
    expect(second({ lie: 'fairway', accuracyM: null })).toMatchObject({ lie: 'tee', part: 'driving' });
    // Topped into the grass just in front, and the player said so.
    expect(second({ lie: 'heavyRough' })).toMatchObject({ lie: 'heavyRough', part: 'approach' });
  });
  it('a ball in the water is dropped, and the drop isn’t how far it went', () => {
    const h = first([tee(), hit([0, 200]), penalty('water'), hit([0, 310]), putt([0, 355]), card1(5, 1, 1)]);
    expect(h.whole).toBe(true);
    expect(h.shots[1]).toMatchObject({ after: 'water', lengthM: null, penalties: 1 });
    near(h.shots[1]!.nextM, 50);
    near(h.shots[0]!.lengthM, 200);
    expect(h.upAndDown, 'a chip and a putt').toBe(true);
  });
  it('an unplayable one was found, but nobody says where', () => {
    const h = first([tee(), hit([0, 200]), penalty('unplayable'), hit([30, 300]), putt([0, 355]), card1(5, 1, 1)]);
    expect(h.shots[1]).toMatchObject({ after: null, lengthM: null, penalties: 1 });
  });
  it('another penalty leaves the ball where it was, but two strokes can be a drop a long way off', () => {
    const with_ = (strokes: number) => first([tee(), hit([0, 200]), penalty('other', strokes), hit([0, 330]), putt([0, 355]), card1(4 + strokes, 1, strokes)]);
    near(with_(1).shots[1]!.lengthM, 130);
    expect(with_(2).shots[1]).toMatchObject({ lengthM: null, after: null, penalties: 2 });
    expect(with_(2).upAndDown).toBe(true);
    expect(first([tee(), penalty('other', 2), hit([0, 200]), putt([0, 355]), card1(6, 2, 2)]).fairway).toBeNull();
  });
  it('with a provisional played, the first is lost and the second is a drive like any other', () => {
    const h = first([tee(), tee({ provisional: true }), { kind: 'provisional', hole: 'h1', use: 'keep' }, hit([-20, 190], { lie: 'lightRough' }), putt([0, 355]), card1(5, 1, 1)]);
    expect(h.shots.map((s) => [s.after, s.penalties, s.lengthM === null])).toEqual([['lost', 1, true], ['lightRough', 0, false], ['green', 0, false], ['holed', 0, false]]);
    expect(h).toMatchObject({ whole: true, fairway: 'missed' });
  });
  it('with the first ball found, the provisional was never hit', () => {
    const h = first([tee(), tee({ provisional: true }), { kind: 'provisional', hole: 'h1', use: 'leave' }, hit([20, 190], { lie: 'lightRough' }), putt([0, 355]), card1(4, 2)]);
    expect(h.shots).toHaveLength(3);
    near(h.shots[0]!.lengthM, Math.hypot(20, 190));
    expect(h).toMatchObject({ whole: false, toGreen: true, unmarked: 0, fairway: 'right' });
  });
  it('and with nobody having said which, the hole tells no whole story', () => {
    expect(first([tee(), tee({ provisional: true }), hit([0, 190]), card1(4, 2)])).toMatchObject({ whole: false, toGreen: false });
  });
});

describe('marks that don’t match the card', () => {
  it('no putts marked: the last shot found the green, and no more is known of it', () => {
    const h = first([tee(), hit([0, 210]), card1(4, 2)]);
    expect(h).toMatchObject({ whole: false, toGreen: true, unmarked: 0 });
    expect(h.shots[1]).toMatchObject({ after: 'green', nextM: null, lengthM: null });
  });
  it('the first putt marked: that is where the approach finished', () => {
    const h = first([tee(), hit([0, 210]), putt([0, 352]), card1(5, 3)]);
    expect(h).toMatchObject({ whole: false, toGreen: true });
    near(h.shots[1]!.lengthM, 142);
    near(h.shots[1]!.nextM, 8);
    expect(h.shots[2]).toMatchObject({ after: 'green', nextM: null, lengthM: null });
  });
  it('a shot was forgotten', () => {
    const h = first([tee(), hit([0, 340]), putt([0, 355]), card1(4, 1)]);
    expect(h).toMatchObject({ whole: false, toGreen: false, unmarked: 1 });
    expect(h.shots.at(-1)!.after).toBeNull();
  });
  it('one was marked too many', () => {
    expect(first([tee(), hit([0, 200]), hit([0, 202]), putt([0, 355]), card1(3, 1)])).toMatchObject({ whole: false, unmarked: -1 });
  });
  it('the penalty is on the card and was never tapped', () => {
    expect(first([tee(), hit([0, 200]), putt([0, 355]), card1(4, 1, 1)])).toMatchObject({ whole: false, toGreen: false, unmarked: 0, penalties: 1 });
  });
  it('a chip from the edge that the phone took for a putt', () => {
    // 1 m inside the edge. The card says one putt, or that the two after it weren't marked.
    const edge = hit([0, 349], { lie: 'green', edge: true, clubId: 'pw', size: null });
    const chip = first([tee(), hit([0, 200]), edge, putt([0, 359]), card1(4, 1)]);
    expect(chip).toMatchObject({ whole: true, upAndDown: true, gir: false });
    expect(chip.shots[2]).toMatchObject({ part: 'short', lie: 'fairway' });
    expect(chip.shots[1]!.after).toBe('fairway');
    expect(first([tee(), hit([0, 200]), edge, card1(5, 2)])).toMatchObject({ toGreen: true, whole: false, upAndDown: false });
    // And a real putt from there stays one.
    expect(first([tee(), hit([0, 200]), edge, putt([0, 359]), card1(4, 2)]).shots[2]).toMatchObject({ part: 'putting', lie: 'green' });
  });
  it('a putt that the phone took for a chip', () => {
    // 1 m outside the edge of the map's green, with 3 m of accuracy, and the card says two putts.
    const h = first([tee(), hit([0, 200]), hit([0, 347]), putt([0, 359]), card1(4, 2)]);
    expect(h).toMatchObject({ whole: true, gir: true, unmarked: 0 });
    expect(h.shots[2]).toMatchObject({ part: 'putting', lie: 'green' });
    // From 10 m out it can't have been, so a mark is one too many.
    expect(first([tee(), hit([0, 200]), hit([0, 338]), putt([0, 359]), card1(4, 2)])).toMatchObject({ whole: false, unmarked: -1 });
  });
  it('what was undone never happened', () => {
    const d = diary();
    d.add(tee());
    const wrong = d.add(hit([0, 100]));
    d.add({ kind: 'undo', event: wrong });
    d.add(hit([0, 210]));
    d.add(card1(4, 2));
    d.add({ kind: 'finish' });
    near(factsOf(replay(ROUND, d.events), course, terrain)!.holes[0]!.shots[0]!.lengthM, 210);
  });
});

describe('the flag', () => {
  it('is where it was that day', () => {
    const left = (pin: EventBody[]) => first([...pin, tee(), hit([0, 200]), card1(4)]);
    const at = left([{ kind: 'pin', hole: 'h1', pin: { where: 'placed', at: p(0, 368) } }]);
    near(at.shots[1]!.leftM, 168);
    expect(at.flag).toBe('placed');
    // A sixth of the way in from the front edge, which is at 348.
    const front = left([{ kind: 'pin', hole: 'h1', pin: { where: 'front' } }]);
    near(front.shots[1]!.leftM, 152);
    expect(front.flag).toBe('part');
  });
});

describe('what isn’t there', () => {
  const play = [tee({ target: p(0, 200) }), hit([4, 210]), putt([0, 355]), putt([0, 359]), card1(4)];
  it('no course: lengths are still known, and the rest is missing', () => {
    const r = facts(play, { on: null, heights: null });
    const [s] = r.holes[0]!.shots;
    near(s!.lengthM, 210);
    near(s!.target!.longM, 10);
    expect(s).toMatchObject({ leftM: null, nextM: null, climbM: null, altitudeM: null, part: 'driving' });
    expect(r.holes[0]).toMatchObject({ gir: true, fairway: null, upAndDown: null, par: 4, whole: true });
    expect(r.missing[0]).toBe('The course isn’t on this phone, so distances to the flag, fairways and climbs are missing.');
  });
  it('no laser survey: no climbs, whatever the contours say', () => {
    const rough: Terrain = { ...terrain, meta: { ...terrain.meta, ground: { ...terrain.meta.ground, source: 'contour-8m' } } };
    const r = facts(play, { on: { ...course, pack: { ...pack, terrain: rough.meta } }, heights: rough });
    expect(r.holes[0]!.shots[0]).toMatchObject({ climbM: null, altitudeM: 300 });
    expect(r.missing[0]).toBe('There is no laser survey of this course, so climbs are missing.');
    expect(facts(play, { heights: null }).missing[0]).toBe('The heights of this course couldn’t be read, so climbs are missing.');
  });
  it('no card: par comes from the map, and a hole that has none stays without', () => {
    const none = { cards: [], players: [player('Ana', null, { cardId: null })] };
    const r = facts(play, { round: none });
    expect(r.holes.map((h) => h.par)).toEqual([4, 3, 5]);
    expect(r).toMatchObject({ par: 12, tees: { cardId: null, name: null, rating: null } });
    near(r.holes[0]!.lengthM, 360);
    const bare = facts(play, { round: none, on: null });
    expect(bare.par).toBeNull();
    expect(bare.holes[0]).toMatchObject({ par: null, gir: null, fairway: null });
    expect(bare.missing).toContain('There is no par for any hole.');
  });
  it('a hole that isn’t on the map has scores and no distances', () => {
    const holes = [{ key: 'card:1', holeId: 'card:1', lap: 1 as const, number: 1 }];
    const h = facts([hit([0, 0], { lie: 'tee' }, 'card:1'), hit([0, 200], {}, 'card:1'), card1(4, 2, 0, {}, 'card:1')], { round: { holes } }).holes[0]!;
    expect(h).toMatchObject({ par: 4, strokes: 4, gir: true, fairway: null, toGreen: true });
    expect(h.shots.map((s) => s.leftM)).toEqual([null, null]);
    near(h.shots[0]!.lengthM, 200);
  });
  it('a spot put on the map by hand', () => {
    const [one, two] = first([tee({ accuracyM: null }), hit([0, 200], { accuracyM: null }), hit([0, 340]), card1(5)]).shots;
    expect(one!.unsureM).toBeNull();
    near(two!.unsureM, 3.3);
  });
  it('a competition: no advice, and the map says what the ball was lying on', () => {
    const h = first([tee({ lie: null }), hit([4, 210], { lie: null }), hit([30, 330], { lie: null }), putt([0, 355]), card1(5, 2)], { round: { competition: true } });
    expect(h.shots.map((s) => [s.lie, s.advised])).toEqual([['tee', null], ['fairway', null], ['lightRough', null], ['green', null]]);
    expect(h).toMatchObject({ fairway: 'hit', whole: false, toGreen: true });
  });
});
