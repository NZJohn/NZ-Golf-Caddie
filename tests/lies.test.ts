import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CATALOGUE, newClub } from '../src/bag/model.ts';
import { canHit, effectOf, guessLie, LIE_EFFECTS } from '../src/caddie/lies.ts';
import { shotReason } from '../src/caddie/words.ts';
import { buildCourse } from '../src/course/edits.ts';
import type { Course } from '../src/course/mine.ts';
import { decodeTerrain, sampleTerrain } from '../src/course/terrain.ts';
import type { CourseFeature, CoursePack, FeatureKind } from '../src/course/types.ts';
import { centroid, dist, distToPolygon, localFrame, pointInPolygon, type LngLat, type XY } from '../src/geo/geo.ts';
import { toNZTM } from '../src/geo/nztm.ts';
import { LIES, type Lie } from '../src/round/types.ts';
import { UNITS } from '../src/ui/units.ts';
import { packIds, readPack } from './packs.ts';

const club = (key: string) => newClub('b', CATALOGUE.find((c) => c.key === key)!, 0, key, 0);
const from = (lie: Lie) => CATALOGUE.map((c) => c.key).filter((k) => canHit(club(k), lie));

describe('which clubs suit a lie', () => {
  it('leaves the driver on the tee unless the player hits it off the ground', () => {
    expect(from('tee')).toContain('driver');
    expect(from('fairway')).not.toContain('driver');
    expect(canHit({ ...club('driver'), offGround: true }, 'fairway')).toBe(true);
    expect(canHit({ ...club('driver'), offGround: true }, 'heavyRough')).toBe(false);
  });
  it('goes by what the player says about rough', () => {
    expect(from('lightRough')).not.toContain('5w');
    expect(canHit({ ...club('5w'), fromRough: true }, 'lightRough')).toBe(true);
    expect(canHit({ ...club('6i'), fromRough: false }, 'lightRough')).toBe(false);
  });
  it('wants loft in deep grass and sand, and a putter on the green', () => {
    expect(from('heavyRough')).toEqual(['3h', '4h', '5h', '5i', '6i', '7i', '8i', '9i', 'pw', 'gw', 'sw', 'lw']);
    expect(from('fairwayBunker')).toEqual(['3i', '4i', '5i', '6i', '7i', '8i', '9i', 'pw', 'gw', 'sw', 'lw']);
    expect(from('greensideBunker')).toEqual(['pw', 'gw', 'sw', 'lw']);
    expect(from('green')).toEqual(['putter']);
  });
  it('has an estimate for every lie, and the player’s own beats it', () => {
    for (const l of LIES) expect(LIE_EFFECTS[l]).toBeDefined();
    const mine = { heavyRough: { carry: 0.6, spin: 1, spread: 2 } };
    expect(effectOf('heavyRough', mine).carry).toBe(0.6);
    expect(effectOf('lightRough', mine)).toBe(LIE_EFFECTS.lightRough);
  });
});

describe('guessing the lie from the map', () => {
  const HERE: LngLat = [169.14, -44.69];
  const f = localFrame(HERE);
  const square = (kind: FeatureKind, id: string, [x, y]: XY, half: number): CourseFeature => ({
    id, kind, geometry: { type: 'Polygon', coordinates: [([[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]] as XY[]).map(([a, b]) => f.toLngLat([x + a * half, y + b * half]))] },
  });
  const at = (x: number, y: number): LngLat => f.toLngLat([x, y]);
  const make = (features: CourseFeature[], fairwayIds: string[]): Course => ({
    pack: { features, holes: [{ id: 'h', line: [at(0, 0), at(0, 300)], teeIds: [], fairwayIds, green: { featureId: 'g', centre: at(0, 300) } }] } as unknown as CoursePack,
    teeSpots: {},
  }) as unknown as Course;
  const all = [square('green', 'g', [0, 300], 12), square('fairway', 'f', [0, 200], 20), square('bunker', 'b1', [25, 300], 5), square('bunker', 'b2', [40, 150], 5), square('wood', 'w', [-60, 150], 15), square('rough', 'r', [60, 60], 10)];
  const course = make(all, ['f']);
  const guess = (x: number, y: number, first = false, c = course) => guessLie(c, 'h', at(x, y), null, first);
  it('reads the shapes', () => {
    expect(guess(3, 305)).toEqual({ lie: 'green', sure: true });
    expect(guess(5, 205)).toEqual({ lie: 'fairway', sure: true });
    expect(guess(25, 301)).toEqual({ lie: 'greensideBunker', sure: true });
    expect(guess(40, 151)).toEqual({ lie: 'fairwayBunker', sure: true });
    expect(guess(-60, 150)).toEqual({ lie: 'trees', sure: false });
    expect(guess(60, 60)).toEqual({ lie: 'lightRough', sure: true });
  });
  it('off a mapped fairway is likely rough, and with none mapped the middle is likely fairway', () => {
    expect(guess(30, 120)).toEqual({ lie: 'lightRough', sure: false });
    const bare = make([all[0]!], []);
    expect(guess(8, 120, false, bare)).toEqual({ lie: 'fairway', sure: false });
    expect(guess(40, 120, false, bare)).toEqual({ lie: 'lightRough', sure: false });
  });
  it('the first shot is from the tee, unless the player is nowhere near it', () => {
    expect(guess(20, 15, true)).toEqual({ lie: 'tee', sure: true });
    expect(guess(5, 205, true)).toEqual({ lie: 'fairway', sure: true });
    expect(guess(2, 3)).not.toMatchObject({ lie: 'tee' });
  });

  it('holds on every course: tees, greens and bunkers', () => {
    for (const id of packIds) {
      const real = buildCourse(readPack(id), [], []);
      for (const h of real.pack.holes) {
        expect(guessLie(real, h.id, h.line[0]!, null, true).lie).toBe('tee');
        const g = real.pack.features.find((x) => x.id === h.green.featureId)?.geometry;
        if (g?.type !== 'Polygon') continue;
        const near = localFrame(h.green.centre);
        if (pointInPolygon([0, 0], g.coordinates.map((r) => r.map(near.toXY)))) expect(guessLie(real, h.id, h.green.centre, null, false).lie, `${id} ${h.number}`).toBe('green');
        for (const b of h.bunkerIds) {
          const s = real.pack.features.find((x) => x.id === b)!.geometry;
          if (s.type !== 'Polygon') continue;
          const poly = s.coordinates.map((r) => r.map(near.toXY));
          const mid = centroid(poly[0]!);
          if (!pointInPolygon(mid, poly)) continue;
          const away = distToPolygon(mid, g.coordinates.map((r) => r.map(near.toXY)));
          const { lie } = guessLie(real, h.id, near.toLngLat(mid), null, false);
          if (away < 29) expect(lie).toBe('greensideBunker');
          if (away > 31 && dist(mid, [0, 0]) > 43) expect(lie).toBe('fairwayBunker');
        }
      }
    }
  });
  it('another hole’s green isn’t somewhere to putt from', () => {
    const real = buildCourse(readPack('queenstown-golf-club'), [], []);
    const [h, other] = [real.pack.holes[0]!, real.pack.holes[4]!];
    expect(guessLie(real, other.id, other.green.centre, null, false)).toEqual({ lie: 'green', sure: true });
    expect(guessLie(real, h.id, other.green.centre, null, false)).toEqual({ lie: 'fairway', sure: false });
  });
  it('sees tall trees in the survey', () => {
    const pack = readPack('queenstown-golf-club');
    const t = decodeTerrain(new Uint8Array(gunzipSync(readFileSync(new URL(`../data/courses/${pack.terrain!.file}`, import.meta.url)))), pack.terrain!);
    const real = buildCourse(pack, [], []);
    const h = pack.holes[0]!;
    const near = localFrame(h.line[0]!);
    let seen = 0;
    for (let x = -200; x <= 200; x += 11) {
      for (let y = -200; y <= 200; y += 11) {
        const p = near.toLngLat([x, y]);
        const tall = sampleTerrain(t, 'canopy', ...toNZTM(p)) >= 3;
        const { lie } = guessLie(real, h.id, p, t, false);
        if (lie === 'trees') expect(tall || guessLie(real, h.id, p, null, false).lie === 'trees').toBe(true);
        if (tall && !['green', 'fairway', 'fairwayBunker', 'greensideBunker'].includes(lie)) {
          expect(lie).toBe('trees');
          seen++;
        }
      }
    }
    expect(seen).toBeGreaterThan(20);
  });
});

describe('why a shot plays as it does', () => {
  const say = (s: Partial<Parameters<typeof shotReason>[1]>, air = 0) =>
    shotReason({ playsLike: { total: 0, lie: 0, elevation: 0, wind: 0, air } }, { climbM: 0, windKmh: 0, windFromDeg: 0, lie: 'fairway', ...s }, UNITS.metres);
  it('is one short sentence of what matters', () => {
    expect(say({ climbM: 6, windKmh: 20 })).toBe('Uphill 6\u00a0m and into the wind.');
    expect(say({ climbM: -8.4, windKmh: 12, windFromDeg: 180, lie: 'heavyRough' }, 2)).toBe('Downhill 8\u00a0m, downwind, from heavy rough and in heavy, cold air.');
    expect(say({ climbM: 6, slope: 'off a side slope' })).toBe('Uphill 6\u00a0m and off a side slope.');
    expect(say({ climbM: 6, windKmh: 20, slope: 'off a side slope' }, -2)).toBe('Uphill 6\u00a0m, into the wind and off a side slope.');
    expect(say({})).toBe('Level.');
    expect(say({ climbM: null })).toBe('');
    expect(say({ climbM: null, lie: 'fairwayBunker' })).toBe('Out of sand.');
  });
  it('brings the air in only where nothing else counts for more', () => {
    const with_ = (elevation: number, wind: number, air: number) =>
      shotReason({ playsLike: { total: 0, lie: 0, elevation, wind, air } }, { climbM: elevation, windKmh: Math.abs(wind) * 2, windFromDeg: 0, lie: 'fairway' }, UNITS.metres);
    expect(with_(5, 0, -2)).toBe('Uphill 5\u00a0m.');
    expect(with_(3, 14, -2)).toBe('Uphill 3\u00a0m and into the wind.');
    // "130\u00a0m, plays 129. Uphill 1\u00a0m." would look like a mistake.
    expect(with_(1, 0, -2)).toBe('Uphill 1\u00a0m and in warm or thin air.');
    // And so would this: 5 up and 4 down with the wind, and the air takes 3 more off.
    expect(with_(5, -4, -3)).toMatch(/^Uphill 5\u00a0m, .* and in warm or thin air\.$/);
    expect(with_(0, 0, -2)).toBe('In warm or thin air.');
    expect(with_(0, 0, -1)).toBe('Level.');
  });
});
