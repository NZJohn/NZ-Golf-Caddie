import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CATALOGUE, newClub, type Bag, type Club } from '../src/bag/model.ts';
import { refreshEstimates } from '../src/bag/estimate.ts';
import { tuneClub } from '../src/caddie/calibrate.ts';
import { chooseShot } from '../src/caddie/caddie.ts';
import { tuneBag } from '../src/caddie/calculator.ts';
import { buildScene, canopyAt, surfaceAt } from '../src/caddie/scene.ts';
import { shortGame } from '../src/caddie/short.ts';
import { adviseShot, shotQuestion } from '../src/caddie/shot.ts';
import { patternOf, scatter } from '../src/caddie/spread.ts';
import { climb } from '../src/course/measure.ts';
import type { Course } from '../src/course/mine.ts';
import { decodeTerrain, type Terrain } from '../src/course/terrain.ts';
import { distanceM, localFrame, type LngLat } from '../src/geo/geo.ts';
import { onGreen } from '../src/round/practice.ts';
import { chance, finish, putts, troubleAt, walk, type PracticeSetup } from '../src/round/simulate.ts';
import type { Shot } from '../src/round/types.ts';
import { readPack } from './packs.ts';

const courseOf = (id: string): Course => {
  const pack = readPack(id);
  return { id, pack, original: pack, teeSpots: {}, cards: [], edits: [], orphans: [] };
};
const terrainOf = (c: Course): Terrain => decodeTerrain(gunzipSync(readFileSync(new URL(`../data/courses/${c.pack.terrain!.file}`, import.meta.url))), c.pack.terrain!);
const BAG: Bag = { id: 'b', name: 'Test', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 0 };
const CLUBS: Club[] = refreshEstimates(
  CATALOGUE.map((c, i) => ({ ...newClub('b', c, i, c.key, 0), ...(c.key === '7i' && { carry: { metres: 135, estimate: false } }), ...(c.kind === 'wedge' && { half: { metres: 0, estimate: true } }) })),
);
const club = (key: string): Club => CLUBS.find((c) => c.id === key)!;

const alexandra = courseOf('alexandra-golf-club');
const heights = terrainOf(alexandra);
const setup = (more: Partial<PracticeSetup> = {}): PracticeSetup => ({
  course: alexandra, terrain: null, bag: BAG, clubs: CLUBS, firmness: 'normal', windGrowsWithHeight: false, ...more,
});
const HOLE = alexandra.pack.holes.find((h) => h.number === 1)!;
const FROM = HOLE.line[0]!;
/** A spot this far from the 1st tee, along the hole. */
const ahead = (m: number, from: LngLat = FROM, to: LngLat = HOLE.green.centre): LngLat => {
  const f = localFrame(from);
  const [x, y] = f.toXY(to);
  const d = Math.hypot(x, y);
  return f.toLngLat([(x / d) * m, (y / d) * m]);
};
const shot = (id: string, more: Partial<Shot> = {}): Shot => ({
  id, hole: HOLE.id, from: FROM, accuracyM: 3, lie: 'fairway', clubId: '7i', clubName: '7-iron', size: 'full', target: ahead(138), advised: null, wind: null, tempC: null, end: null, provisional: false, dead: false, at: 0, ...more,
});
const many = (n: number, s: PracticeSetup, more: Partial<Shot> = {}) => Array.from({ length: n }, (_, i) => finish(shot(`shot ${i}`, more), s));
const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
const middle = (x: number[]) => [...x].sort((a, b) => a - b)[x.length >> 1]!;
const deviation = (x: number[]) => Math.sqrt(mean(x.map((v) => (v - mean(x)) ** 2)));
const carries = (list: ReturnType<typeof many>) => list.map((x) => distanceM(FROM, x.pitched));

describe('practice shots', () => {
  it('always finishes the same shot in the same place, and different shots in different places', () => {
    expect(finish(shot('a'), setup())).toEqual(finish(shot('a'), setup()));
    expect(finish(shot('a'), setup()).at).not.toEqual(finish(shot('b'), setup()).at);
    const n = Array.from({ length: 20_000 }, chance('x'));
    expect(mean(n)).toBeCloseTo(0.5, 1);
    expect(Math.min(...n)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...n)).toBeLessThan(1);
  });

  it('scatters round the club’s own carry just as the caddie counts on, poor strikes and all', () => {
    const list = many(600, setup()).filter((x) => !x.tree);
    const t = tuneClub(club('7i'), BAG)[0]!;
    const p = patternOf({ club: club('7i'), size: 'full', carryM: t.carry, handicap: BAG.handicap, lieSpread: 1, accuracyM: null });
    const theirs = scatter(p, 600);
    const [long, wide] = [0, 1].map((k) => Array.from({ length: 600 }, (_, i) => theirs[2 * i + k]!));
    expect(Math.abs(middle(carries(list)) - (135 + middle(long!)))).toBeLessThan(1.5);
    expect(Math.abs(mean(carries(list)) - (135 + mean(long!)))).toBeLessThan(1.5);
    expect(Math.abs(mean(list.map((x) => x.sideM)))).toBeLessThan(1);
    expect(deviation(carries(list)) / deviation(long!)).toBeGreaterThan(0.88);
    expect(deviation(carries(list)) / deviation(long!)).toBeLessThan(1.12);
    expect(deviation(list.map((x) => x.sideM)) / deviation(wide!)).toBeGreaterThan(0.88);
    expect(deviation(list.map((x) => x.sideM)) / deviation(wide!)).toBeLessThan(1.15);
  });

  it('goes further downwind, shorter into it, and aims off for a crosswind', () => {
    const f = localFrame(FROM);
    const [x, y] = f.toXY(HOLE.green.centre);
    const up = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
    const wind = (turn: number) => ({ wind: { kmh: 20, fromDeg: (up + turn) % 360, source: 'forecast' as const } });
    const still = mean(carries(many(200, setup())));
    expect(mean(carries(many(200, setup(), wind(0)))) - still).toBeLessThan(-9);
    expect(mean(carries(many(200, setup(), wind(180)))) - still).toBeGreaterThan(5);
    expect(Math.abs(mean(many(200, setup(), wind(90)).map((q) => q.sideM)))).toBeLessThan(2.5);
  });

  it('flies over the real ground: shorter up a hill and longer down it', () => {
    const hilly = courseOf('queenstown-golf-club');
    const t = terrainOf(hilly);
    const flat = setup({ course: hilly });
    const real = setup({ course: hilly, terrain: t });
    let up = 0;
    let down = 0;
    for (const h of hilly.pack.holes) {
      const from = h.line[0]!;
      const target = ahead(138, from, h.line[1] ?? h.green.centre);
      const rise = climb(t, from, target);
      if (rise === null || Math.abs(rise) < 5) continue;
      const one = { from, target };
      const change = mean(many(60, real, one).map((q) => distanceM(from, q.pitched))) - mean(many(60, flat, one).map((q) => distanceM(from, q.pitched)));
      if (rise > 0) {
        up++;
        expect(change).toBeLessThan(-rise * 0.4);
      } else {
        down++;
        expect(change).toBeGreaterThan(-rise * 0.3);
      }
    }
    expect(up).toBeGreaterThan(0);
    expect(down).toBeGreaterThan(0);
  });

  it('never loses the ball, whatever the club, lie, distance or edge of the map', () => {
    const edge = alexandra.pack.boundary[0]![0]!;
    let n = 0;
    for (const from of [FROM, HOLE.green.centre, edge[0]!, edge[Math.floor(edge.length / 2)]!])
      for (const clubId of [...CLUBS.map((c) => c.id), null, 'gone'])
        for (const m of [0, 0.3, 4, 45, 190]) {
          const q = finish(shot(`n${n++}`, { from, target: m ? ahead(m, from, alexandra.pack.centre) : null, clubId, size: clubId === 'sw' ? 'half' : 'full' }), setup({ terrain: heights }));
          expect(q.at.every(Number.isFinite)).toBe(true);
          expect(q.distanceM).toBeLessThan(330);
          if (q.trouble) expect(q.drop!.every(Number.isFinite)).toBe(true);
          else expect(q.drop).toBeNull();
        }
  });

  it('swings to suit a short shot, and plays by feel without a bag', () => {
    const chip = many(200, setup(), { clubId: 'sw', target: ahead(15) });
    expect(Math.abs(mean(chip.map((q) => q.distanceM)) - 15)).toBeLessThan(1);
    expect(Math.max(...chip.map((q) => q.distanceM))).toBeLessThan(22);
    const none = many(200, setup({ bag: null, clubs: [] }), { clubId: null, target: ahead(100) });
    expect(Math.abs(mean(none.map((q) => q.distanceM)) - 100)).toBeLessThan(4);
  });

  it('takes the lie into account', () => {
    const rough = many(200, setup(), { lie: 'heavyRough' });
    expect(middle(carries(rough))).toBeGreaterThan(102);
    expect(middle(carries(rough))).toBeLessThan(114);
    // And the player's own figures for it, if they changed ours.
    expect(middle(carries(many(200, setup({ lies: { heavyRough: { carry: 0.5, spin: 1, spread: 1 } } }), { lie: 'heavyRough' })))).toBeLessThan(75);
    expect(deviation(rough.map((q) => q.sideM))).toBeGreaterThan(1.15 * deviation(many(200, setup()).map((q) => q.sideM)));
  });
});

it('with no club to go by, never goes further than a person could', () => {
  const far = { clubId: null, clubName: null, size: null, target: ahead(440) };
  const most = (list: ReturnType<typeof many>) => Math.max(...list.map((x) => x.distanceM));
  expect(most(many(60, setup(), far))).toBeLessThan(1.4 * Math.max(...CLUBS.map((c) => c.carry?.metres ?? 0)));
  for (const s of [setup({ bag: null, clubs: [] }), setup({ clubs: CLUBS.map((c) => ({ ...c, carry: null })) })]) {
    const list = many(60, s, far);
    expect(most(list)).toBeLessThan(250);
    expect(middle(list.map((x) => x.distanceM))).toBeGreaterThan(120);
  }
});

describe('water and the edge of the course', () => {
  const clearwater = courseOf('clearwater-golf-club');
  const trouble = troubleAt(clearwater);
  it('stops at water, and gives a dry drop on the near side', () => {
    let wet = 0;
    for (const h of clearwater.pack.holes)
      for (let i = 0; i < 30; i++) {
        const from = h.line[0]!;
        const q = finish(shot(`${h.id} ${i}`, { from, target: h.line[1] ?? h.green.centre, clubId: 'driver', lie: 'tee' }), setup({ course: clearwater }));
        if (q.trouble !== 'water') continue;
        wet++;
        expect(trouble(q.at)).toBe('water');
        expect(trouble(q.drop!)).not.toBe('water');
        expect(distanceM(from, q.drop!)).toBeLessThan(distanceM(from, q.at));
      }
    expect(wet).toBeGreaterThan(10);
  });
  it('never calls a tee, green or hole line off the course, on any course', () => {
    for (const id of ['clearwater-golf-club', 'alexandra-golf-club', 'wanaka-golf-club', 'te-anau-golf-club', 'otago-golf-club', 'frankton-golf-centre']) {
      const c = courseOf(id);
      const at = troubleAt(c);
      for (const h of c.pack.holes) for (const p of [...h.line, h.green.centre]) expect(at(p)).not.toBe('out');
    }
  });
  // Rakaia's 16th has a wood on the map across the edge of the course, with no trees left in it. The caddie took that for grass
  // and aimed there, and a practice round sent every ball back for ever.
  it.each([['rakaia-golf-club', 16], ['arrowtown-golf-club', 3], ['otakou-golf-club', 5]])('goes off the course where the caddie says it would: %s %i', (id, number) => {
    const c = courseOf(id);
    const s = buildScene(c, terrainOf(c), c.pack.holes.find((h) => h.number === number)!.id)!;
    const at = troubleAt(c);
    const f = localFrame(s.origin);
    let [n, off] = [0, 0];
    for (let i = 0; i < s.surface.length; i += 97) {
      const p = f.toLngLat([s.west + ((i % s.columns) + 0.5) * s.stepM, s.south + (Math.floor(i / s.columns) + 0.5) * s.stepM]);
      n++;
      off += +((at(p) === 'out') !== (surfaceAt(s, p) === 'out'));
    }
    expect(off / n).toBeLessThan(0.002);
  });
  it('is never sent somewhere off the course to get out of trees, even past the edge of the grid', () => {
    const c = courseOf('pleasant-point-golf-club');
    const t = terrainOf(c);
    const h = c.pack.holes.find((x) => x.number === 12)!;
    const s = buildScene(c, t, h.id)!;
    const from: LngLat = [171.15823861347866, -44.259211684026376];
    const setup = { from, target: h.green.centre, lie: 'trees' as const, wind: null, tempC: 15, pressureHpa: null, firmness: 'normal' as const, windGrowsWithHeight: false, laserM: null, competition: false, accuracyM: 3 };
    const { best } = chooseShot({ ...shotQuestion(c, t, setup), scene: s.key, flag: h.green.centre, strategy: 'normal', strokes: null, favouriteM: null }, s, BAG, tuneBag(BAG, CLUBS))!;
    expect(troubleAt(c)(best.lands.at)).toBeNull();
    expect(best.chances.out).toBeLessThan(0.3);
  });
  it('never calls a mapped fairway off the course, however its edge was drawn', () => {
    const c = courseOf('arrowtown-golf-club');
    const [x, y] = c.pack.centre;
    const far = (dx: number, dy: number): LngLat => [x + 0.03 + dx, y + dy];
    expect(troubleAt(c)(far(0, 0))).toBe('out');
    const pack = { ...c.pack, features: [...c.pack.features, { id: 'new', kind: 'fairway' as const, geometry: { type: 'Polygon' as const, coordinates: [[far(-0.001, -0.001), far(0.001, -0.001), far(0.001, 0.001), far(-0.001, 0.001), far(-0.001, -0.001)]] } }] };
    expect(troubleAt({ ...c, pack })(far(0, 0))).toBeNull();
  });
  it('sends an out of bounds ball back to where it was hit', () => {
    const f = localFrame(alexandra.pack.centre);
    const far = f.toLngLat([5000, 5000]);
    const from = f.toLngLat([4900, 4900]);
    const q = finish(shot('x', { from, target: far }), setup());
    expect(q.trouble).toBe('out');
    expect(q.drop).toEqual(from);
  });
});

describe('putting', () => {
  const average = (m: number, hcp: number | null) => mean(Array.from({ length: 4000 }, (_, i) => putts(m, hcp, `p${i}`)));
  it('takes more putts from further away, and fewer for a better player', () => {
    const far = [0.2, 1, 2, 4, 8, 15, 30].map((m) => average(m, 20));
    expect(far).toEqual([...far].sort((a, b) => a - b));
    expect(far[0]).toBeLessThan(1.05);
    expect(far.at(-1)).toBeGreaterThan(2.3);
    expect(average(3, 0)).toBeLessThan(average(3, 36));
    for (const m of [0, 0.5, 30, 80]) expect([1, 2, 3]).toContain(putts(m, null, 'x'));
  });
});

it('walks along a line in small steps and arrives', () => {
  const steps = walk(HOLE.line, 5);
  expect(steps[0]).toEqual(HOLE.line[0]);
  expect(steps.at(-1)).toEqual(HOLE.line.at(-1));
  for (let i = 1; i < steps.length; i++) expect(distanceM(steps[i - 1]!, steps[i]!)).toBeLessThan(5.1);
  expect(walk([FROM], 5)).toEqual([FROM]);
});

it('agrees with the advice about where the club goes, on average, up and down hills and in wind', () => {
  const hilly = courseOf('queenstown-golf-club');
  const terrain = terrainOf(hilly);
  const tuned = tuneBag(BAG, CLUBS);
  const s = setup({ course: hilly, terrain });
  const off: number[] = [];
  for (const [i, h] of hilly.pack.holes.entries()) {
    const from = h.line[0]!;
    const target = ahead(Math.min(170, distanceM(from, h.line[1] ?? h.green.centre)), from, h.line[1] ?? h.green.centre);
    const wind = { kmh: (i * 7) % 30, fromDeg: i * 40, source: 'forecast' as const };
    const q = shotQuestion(hilly, terrain, { from, target, lie: 'tee', wind, tempC: 12, pressureHpa: null, firmness: 'normal', windGrowsWithHeight: false, laserM: null, competition: false });
    const a = adviseShot(q, BAG, tuned);
    if (a.kind !== 'advice') continue;
    const { best } = a.answer;
    const list = many(120, s, { from, target, clubId: best.clubId, size: best.size, lie: 'tee', wind, tempC: 12 }).filter((x) => !x.trouble && !x.tree);
    if (list.length < 100) continue; // the ones that miss the water or the trees would be a biased lot
    // Where it lands: rough takes the run off a ball, and each ball finds its own.
    // Poor strikes come up short, so the middle one does too. The same shots on level ground say by how much.
    const { t } = tuned.find((x) => x.club.id === best.clubId && x.t.size === best.size)!;
    const level = middle(carries(many(120, setup(), { clubId: best.clubId, size: best.size, lie: 'tee' }).filter((x) => !x.tree))) - t.carry;
    off.push(middle(list.map((x) => distanceM(from, x.pitched))) - best.carry - level);
  }
  expect(off.length).toBeGreaterThan(9);
  expect(Math.max(...off.map(Math.abs))).toBeLessThan(4);
  expect(Math.abs(mean(off))).toBeLessThan(1);
});

it('stops balls in tall trees just in front of them', () => {
  const course = courseOf('christchurch-golf-club');
  const terrain = terrainOf(course);
  let tried = 0;
  for (const h of course.pack.holes) {
    const scene = buildScene(course, terrain, h.id)!;
    const f = localFrame(h.green.centre);
    const frame = localFrame(scene.origin);
    for (let a = 0; a < 360 && tried < 4; a += 10) {
      const out = (m: number): LngLat => f.toLngLat([m * Math.sin(a), m * Math.cos(a)]);
      const wall = Array.from({ length: 14 }, (_, i) => canopyAt(scene, ...frame.toXY(out(100 - i)))).filter((x) => x > 10).length;
      if (wall < 11 || surfaceAt(scene, out(110)) === 'trees') continue;
      tried++;
      const list = many(80, setup({ course, terrain }), { hole: h.id, from: out(110), target: h.green.centre, lie: 'fairway', clubId: '5i' });
      expect(list.filter((x) => x.tree && x.distanceM < 45).length).toBeGreaterThan(56);
    }
  }
  expect(tried).toBeGreaterThan(1);
});

it('plays a chip as the caddie says to: it lands on the green and runs on', () => {
  const course = courseOf('wanaka-golf-club');
  const terrain = terrainOf(course);
  const h = course.pack.holes.find((x) => x.number === 16)!;
  const f = localFrame(h.green.centre);
  const back = h.line.map(f.toXY).findLast((p) => Math.hypot(...p) > 20)!;
  const d = Math.hypot(...back);
  const from = f.toLngLat([(back[0] / d) * 27, (back[1] / d) * 27]);
  const flag = h.green.centre;
  const said = shortGame(course, terrain, h, { from, flag, lie: 'fairway', clubs: [club('sw')], handicap: BAG.handicap, firmness: 'normal', competition: false })!.best;
  const list = many(300, setup({ course, terrain }), { hole: h.id, from, target: flag, clubId: 'sw', size: null, lie: 'fairway' });
  expect(Math.abs(middle(list.map((x) => distanceM(from, x.pitched))) - said.carryM)).toBeLessThan(1);
  expect(middle(list.map((x) => distanceM(x.at, flag)))).toBeLessThan(5);
  expect(list.filter((x) => onGreen(course, h, x.at)).length).toBeGreaterThan(240);
  // A few are fat or thin.
  expect(Math.max(...list.map((x) => distanceM(x.at, flag)))).toBeGreaterThan(8);
});

it('finds the green, the sand and the trees about as often as the caddie says it will', () => {
  const tuned = tuneBag(BAG, CLUBS);
  const seen: string[] = [];
  for (const [id, numbers] of [['wanaka-golf-club', [3, 7, 12]], ['christchurch-golf-club', [2, 9]], ['queenstown-golf-club', [4, 11]]] as const) {
    const course = courseOf(id);
    const terrain = terrainOf(course);
    for (const h of course.pack.holes.filter((x) => (numbers as readonly number[]).includes(x.number!))) {
      const f = localFrame(h.green.centre);
      const back = h.line.map(f.toXY).findLast((p) => Math.hypot(...p) > 60) ?? f.toXY(h.line[0]!);
      const d = Math.hypot(...back);
      const from = f.toLngLat([(back[0] / d) * 125, (back[1] / d) * 125]);
      const flag = h.green.centre;
      const scene = buildScene(course, terrain, h.id)!;
      const q = shotQuestion(course, terrain, { from, target: flag, lie: 'lightRough', wind: { kmh: 12, fromDeg: 200, source: 'forecast' }, tempC: 14, pressureHpa: null, firmness: 'normal', windGrowsWithHeight: false, laserM: null, competition: false });
      const said = chooseShot({ ...q, scene: scene.key, flag, strategy: 'normal', strokes: null, favouriteM: null }, scene, BAG, tuned);
      if (!said) continue;
      const { best } = said;
      const list = many(200, setup({ course, terrain }), { hole: h.id, from, target: best.lands.at, clubId: best.option.clubId, size: best.option.size, lie: 'lightRough', wind: { kmh: 12, fromDeg: 200, source: 'forecast' }, tempC: 14 });
      const share = (is: (x: (typeof list)[number]) => boolean) => list.filter(is).length / list.length;
      const at = (kind: string) => share((x) => !x.tree && surfaceAt(scene, x.at) === kind);
      seen.push(`${id} ${h.number} ${best.option.name}: green ${at('green').toFixed(2)} said ${best.chances.green.toFixed(2)}, sand ${at('bunker').toFixed(2)} said ${best.chances.bunker.toFixed(2)}, trees ${share((x) => x.tree).toFixed(2)} said ${best.chances.trees.toFixed(2)}`);
      expect(Math.abs(at('green') - best.chances.green), seen.at(-1)).toBeLessThan(0.14);
      expect(Math.abs(at('bunker') - best.chances.bunker), seen.at(-1)).toBeLessThan(0.1);
      expect(Math.abs(share((x) => x.tree) + at('trees') - best.chances.trees), seen.at(-1)).toBeLessThan(0.12);
    }
  }
  expect(seen.length).toBeGreaterThan(5);
});
