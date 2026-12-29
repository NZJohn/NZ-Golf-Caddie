import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CATALOGUE, newClub, type Bag, type Club } from '../src/bag/model.ts';
import { tuneBag } from '../src/caddie/calculator.ts';
import type { CaddieQuestion } from '../src/caddie/caddie.ts';
import { buildScene, type Scene } from '../src/caddie/scene.ts';
import { checkTrees, hitsTree, skyline, trackAlong, trackOf, treeSource, treeWords, type TreeLook, type Vary } from '../src/caddie/trees.ts';
import { treeAdvice, wayWords } from '../src/caddie/ways.ts';
import { buildCourse } from '../src/course/edits.ts';
import { decodeTerrain } from '../src/course/terrain.ts';
import { simulate, STILL_AIR } from '../src/flight/physics.ts';
import { bearing, localFrame, type LngLat } from '../src/geo/geo.ts';
import type { Lie } from '../src/round/types.ts';
import { UNITS } from '../src/ui/units.ts';
import { BALL, block, made, spot } from './made-scene.ts';
import { readPack } from './packs.ts';

const bag: Bag = { id: 'b', name: 'Test', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 0 };
const CARRY: Record<string, number> = { driver: 200, '3w': 180, '4h': 165, '5i': 152, '6i': 142, '7i': 132, '8i': 121, '9i': 110, pw: 99, gw: 86, sw: 71 };
const clubs: Club[] = CATALOGUE.filter((c) => CARRY[c.key]).map((c, i) => ({ ...newClub('b', c, i, c.key, 0), carry: { metres: CARRY[c.key]!, estimate: false } }));
const tuned = tuneBag(bag, clubs);
const path = (club: string, more = {}): number[] => simulate({ ...tuned.find((x) => x.club.id === club && x.t.size === 'full')!.t.launch, ...more }, STILL_AIR, { pathStep: 0.1 }).path;
const vary: Vary = { reach: 0.06, sideDeg: 3.5 };
const punched: Vary = { ...vary, low: true };
const look = (s: Scene, club: string, aim = 0, v = vary): TreeLook => checkTrees(skyline(s, BALL, 0), trackOf(path(club)), aim, v);
const m = UNITS.metres;

describe('one shot against the trees', () => {
  it('goes over what it clears and into what it doesn’t', () => {
    // A 7-iron is about 19 m up at 60 m.
    expect(look(made({ trees: block(10, [55, 65]) }), '7i').verdict).toBe('clear');
    expect(look(made({ trees: block(24, [55, 65]) }), '7i').verdict).toBe('blocked');
    const close = look(made({ trees: block(16.5, [55, 65]) }), '7i');
    expect(close.verdict).toBe('risky');
    expect(close.at!.ballM).toBeGreaterThan(close.at!.heightM);
  });
  it('says how high the ball is and by how much it clears', () => {
    const l = look(made({ trees: block(10, [55, 65]) }), '7i');
    const p = path('7i');
    const i = p.findIndex((x, k) => k % 3 === 0 && x >= l.at!.alongM);
    expect(l.at!.heightM).toBe(10);
    expect(Math.abs(l.at!.ballM - p[i + 2]!)).toBeLessThan(1);
  });
  it('a tree 5 m in front stops everything, and one 20 m off to the side stops nothing', () => {
    const near = made({ trees: block(9, [4, 9], [-3, 3]) });
    for (const club of ['driver', '7i', 'sw']) expect(look(near, club).verdict, club).toBe('blocked');
    const wide = made({ trees: block(20, [5, 60], [20, 40]) });
    for (const club of ['driver', '7i', 'sw']) expect(look(wide, club).verdict, club).toBe('clear');
  });
  it('trees down one side are a risk on that side', () => {
    const l = look(made({ trees: block(25, [60, 120], [4, 30]) }), '7i');
    expect(l).toMatchObject({ verdict: 'risky', side: 'right' });
    expect(look(made({ trees: block(25, [60, 120], [-30, -4]) }), '7i')).toMatchObject({ verdict: 'risky', side: 'left' });
    expect(l.share).toBeGreaterThan(0.12);
    expect(l.share).toBeLessThan(0.5);
  });
  it('is the same left and right', () => {
    for (const aim of [3, 8]) {
      const a = look(made({ trees: block(25, [60, 120], [4, 30]) }), '7i', aim);
      const b = look(made({ trees: block(25, [60, 120], [-30, -4]) }), '7i', -aim);
      expect(Math.abs(a.share - b.share)).toBeLessThan(0.02);
    }
  });
  it('aiming away from a tree clears it', () => {
    const s = made({ trees: block(30, [40, 60], [-6, 6]) });
    expect(look(s, '6i').verdict).toBe('blocked');
    expect(look(s, '6i', 18).verdict).toBe('clear');
    expect(look(s, '6i', -18).verdict).toBe('clear');
  });
  it('counts the ground the trees stand on', () => {
    const trees = block(8, [70, 80]);
    expect(look(made({ trees }), '7i').verdict).toBe('clear');
    expect(look(made({ trees, ground: (_, on) => Math.max(0, on * 0.2) }), '7i').verdict).toBe('blocked');
  });
  it('a wire or a pole across the line isn’t a tree', () => {
    expect(look(made({ trees: block(15, [60, 60.9]) }), '7i')).toMatchObject({ verdict: 'clear', at: null });
  });
  it('a tree over the ball is left out unless they say they are under it', () => {
    const trees = block(12, [-6, 5]);
    expect(look(made({ trees }), '7i').verdict).toBe('clear');
    const under = checkTrees(skyline(made({ trees }), BALL, 0, { underTrees: true }), trackOf(path('7i')), 0, vary);
    expect(under.verdict).not.toBe('clear');
  });
  it('a low one goes under the branches, and that is never called clear', () => {
    const low = trackOf(path('5i', { launchDeg: 5, ballSpeedMph: 80, spinRpm: 2800 }));
    const l = checkTrees(skyline(made({ trees: block(14, [8, 14]) }), BALL, 0), low, 0, punched);
    expect(l).toMatchObject({ verdict: 'risky', under: true });
    // Something short is a bush, and there is no going under one.
    expect(checkTrees(skyline(made({ trees: block(4, [8, 14]) }), BALL, 0), low, 0, punched).verdict).toBe('blocked');
  });
  it('not being sure where the ball is makes a clear line less so', () => {
    const s = made({ trees: block(12, [10, 16], [3, 9]) });
    expect(look(s, '7i', 0, { ...vary, accuracyM: 4 }).share).toBeGreaterThan(look(s, '7i').share + 0.05);
  });
  it('for judging many shots: where each one hits', () => {
    const sky = skyline(made({ trees: block(25, [50, 60]) }), BALL, 0);
    const t = trackAlong(path('7i').flatMap((x, i, all): [number, number][] => (i % 3 ? [] : [[x, all[i + 2]!]])));
    expect(hitsTree(sky, t, { turnDeg: 0 })).toBeGreaterThanOrEqual(50);
    expect(hitsTree(sky, t, { turnDeg: 0 })).toBeLessThan(56);
    expect(hitsTree(sky, t, { turnDeg: 0, reach: 0.35 })).toBeNull(); // comes down before it gets there
    expect(hitsTree(skyline(made(), BALL, 0), t, { turnDeg: 0 })).toBeNull();
  });
  it('with trees on the map alone it warns, and never says how tall', () => {
    const s = made({ ground: null, surface: (_, on) => (on > 50 && on < 90 ? 'trees' : 'rough') });
    const l = look(s, '7i');
    expect(l).toMatchObject({ verdict: 'risky', guessed: true });
    expect(treeWords(l, m)).toMatch(/How tall isn’t known/);
    expect(treeWords(l, m)).not.toMatch(/ m tall/);
    expect(treeSource(s.known)).toMatch(/from the map/);
  });
});

describe('in words', () => {
  it.each<[string, Scene, string, string]>([
    ['clear', made({ trees: block(10, [55, 65]) }), '7i', 'Clears the trees 56\u00a0m away by about 9\u00a0m.'],
    ['blocked', made({ trees: block(24, [55, 65]) }), '7i', 'Trees in the way 56\u00a0m away, about 24\u00a0m tall. The ball is only about 19\u00a0m up there.'],
  ])('%s', (_, s, club, words) => expect(treeWords(look(s, club), m)).toBe(words));
  it('speaks of the trees under the flight before the ones beside it', () => {
    const both = (x: number, on: number) => block(12, [40, 50])(x, on) || block(25, [100, 118], [3, 30])(x, on);
    expect(treeWords(look(made({ trees: both }), '7i'), m)).toMatch(/^Clears the trees 4\d\u00a0m away by about \d\u00a0m\. Trees on the right, 1\d\d\u00a0m away\. One that strays right could catch them\.$/);
    expect(treeWords(look(made({ trees: block(25, [60, 100], [4, 30]) }), '7i'), m)).toMatch(/^Trees on the right, \d+\u00a0m away\. One that strays right/);
  });
  it('says the year, and that trees change', () => {
    expect(treeSource(made().known)).toBe('Trees are from a laser survey in 2021. They grow, and some get felled.');
    expect(treeSource({ ...made().known, trees: 'none' })).toBe('Trees aren’t mapped here.');
  });
  it('has nothing to say with nothing there', () => expect(treeWords(look(made(), '7i'), m)).toBeNull());
});

const ask = (s: Scene, target: LngLat, lie: Lie = 'lightRough', more = {}): CaddieQuestion => ({
  setup: { from: BALL, target, lie, wind: null, tempC: 15, pressureHpa: 1013.25, firmness: 'normal', windGrowsWithHeight: false, laserM: null, competition: false, ...more },
  distanceM: 0, ground: null, climbM: null, altitudeM: 0, rough: [], scene: s.key, flag: target, strategy: 'normal', strokes: null, favouriteM: null,
});
const ways = (s: Scene, on: number, lie: Lie = 'lightRough') => treeAdvice(ask(s, spot(on), lie), s, bag, tuned)!;

describe('ways past them', () => {
  it('none are offered when nothing is in the way', () => expect(ways(made(), 130).ways).toEqual([]));
  it('over: the longest club that clears', () => {
    const s = made({ trees: block(13, [40, 50]) });
    const { straight, ways: w } = ways(s, 150);
    expect(straight.look.verdict).toBe('blocked');
    const over = w.find((x) => x.kind === 'over')!;
    expect(clubs.find((c) => c.id === over.clubId)!.loft).toBeGreaterThan(clubs.find((c) => c.id === straight.clubId)!.loft);
    expect(look(s, over.clubId).verdict).toBe('clear');
    expect(wayWords(over, m)[1]).toMatch(/clears them, and stops about \d+\u00a0m short/);
  });
  it('round: whichever side is nearer', () => {
    const { ways: w } = ways(made({ trees: block(30, [40, 60], [-20, 5]) }), 140);
    expect(w[0]).toMatchObject({ kind: 'around' });
    expect(w[0]!.aimDeg).toBeGreaterThan(0);
    expect(ways(made({ trees: block(30, [40, 60], [-5, 20]) }), 140).ways[0]!.aimDeg).toBeLessThan(0);
  });
  it('round on the side with the fairway, when it is as near either way', () => {
    for (const side of [-1, 1]) {
      const s = made({ trees: block(30, [40, 60], [-6, 6]), surface: (x) => (x * side > 5 ? 'fairway' : 'rough') });
      const w = ways(s, 140).ways.find((x) => x.kind === 'around')!;
      expect(Math.sign(w.aimDeg)).toBe(side);
    }
  });
  it('never round into water', () => {
    const s = made({ trees: block(30, [40, 60], [-20, 5]), surface: (x) => (x > 12 ? 'water' : 'rough') });
    for (const w of ways(s, 140).ways) if (w.kind === 'around') expect(w.aimDeg).toBeLessThan(0);
  });
  it('under: a punch, but not through a whole wood', () => {
    const { ways: w } = ways(made({ trees: block(25, [6, 14]) }), 140);
    const under = w.find((x) => x.kind === 'under')!;
    expect(under.lowToM).toBeLessThanOrEqual(16);
    expect(under.finishM).toBeGreaterThan(50);
    expect(under.finishM).toBeLessThan(130);
    expect(ways(made({ trees: block(25, [10, 60]) }), 140).ways.some((x) => x.kind === 'under')).toBe(false);
  });
  it('out: back to the fairway when every way on is shut', () => {
    const s = made({ trees: (x, y) => (y > 10 || x < -8 ? 20 : 0), surface: (x, y) => (x > 25 && y < 10 ? 'fairway' : y > 10 || x < -8 ? 'trees' : 'rough') });
    const { ways: w } = ways(s, 150);
    expect(w.map((x) => x.kind)).toEqual(['out']);
    expect(w[0]!.aimDeg).toBeGreaterThan(60);
    expect(wayWords(w[0]!, m)[1]).toMatch(/punched low, (out to|back and to) the right/);
  });
  it('says nothing in a competition, on a green, or where no trees are known', () => {
    const s = made({ trees: block(16, [40, 50]) });
    expect(treeAdvice(ask(s, spot(150), 'fairway', { competition: true }), s, bag, tuned)).toBeNull();
    expect(treeAdvice(ask(s, spot(150), 'green'), s, bag, tuned)).toBeNull();
    const none = made({ ground: null, known: { trees: 'none' } });
    expect(treeAdvice(ask(none, spot(150)), none, bag, tuned)).toBeNull();
  });
});

describe('real trees, checked against the aerial photos', () => {
  const at = (id: string, no: number, from?: LngLat) => {
    const pack = readPack(id);
    const t = decodeTerrain(gunzipSync(readFileSync(new URL(`../data/courses/${pack.terrain!.file}`, import.meta.url))), pack.terrain!);
    const h = pack.holes.find((x) => x.number === no)!;
    const s = buildScene(buildCourse(pack, [], []), t, h.id)!;
    const ball = from ?? h.line[0]!;
    return { s, h, ball, go: (club: string, to: LngLat, off = 0) => checkTrees(skyline(s, ball, bearing([0, 0], localFrame(ball).toXY(to))), trackOf(path(club)), off, vary) };
  };
  it('Clearwater 2: a row of 12 m trees 44 m out are in a hybrid’s way and not a 9-iron’s', () => {
    const { h, go } = at('clearwater-golf-club', 2, [172.58543, -43.44901]);
    expect(go('driver', h.green.centre).verdict).toBe('blocked');
    const [hybrid, six, nine] = ['4h', '6i', '9i'].map((c) => go(c, h.green.centre));
    expect(hybrid!.share).toBeGreaterThan(six!.share);
    expect(nine!.verdict).toBe('clear');
    expect(hybrid!.at!.heightM).toBeGreaterThan(10);
  });
  it('Akaroa 12: the drive has to go left of the trees at 60 m', () => {
    const { h, go } = at('akaroa-golf-club', 12);
    expect(go('driver', h.line[1]!, 3).share).toBeGreaterThan(go('driver', h.line[1]!, -5).share);
  });
  it('Wānaka 1: nothing between the tee and the fairway', () => {
    const { h, go } = at('wanaka-golf-club', 1);
    expect(go('driver', h.line[1]!).verdict).toBe('clear');
  });
});
