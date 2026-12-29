import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Option } from '../src/caddie/calculator.ts';
import type { Choice } from '../src/caddie/caddie.ts';
import { buildScene, type Scene, type Surface } from '../src/caddie/scene.ts';
import { sideView, sideWords, stretches } from '../src/caddie/side.ts';
import { buildCourse } from '../src/course/edits.ts';
import { decodeTerrain } from '../src/course/terrain.ts';
import { simulate } from '../src/flight/physics.ts';
import { bearing, distanceM, localFrame, type LngLat } from '../src/geo/geo.ts';
import { scaleOf } from '../src/ui/play/SidePicture.tsx';
import { treeSource } from '../src/caddie/trees.ts';
import { UNITS } from '../src/ui/units.ts';
import { BALL, block, made, spot } from './made-scene.ts';
import { readPack } from './packs.ts';

/** The brief's 7-iron: 129 m on the flat, 22.5 m high. */
const f = simulate({ ballSpeedMph: 104, launchDeg: 19, spinRpm: 6699 }, undefined, { pathStep: 0.1 });
const path = f.path.flatMap((x, i): [number, number][] => (i % 3 ? [] : [[x, f.path[i + 2]!]]));
const option: Option = { clubId: '7i', name: '7-iron', size: 'full', carry: 129, finish: 134, past: 0, drift: 0, apex: 22.5, landingDeg: 44, estimate: false, path };
const choice = (deg = 0): Pick<Choice, 'option' | 'lands'> => ({ option, lands: { at: spot(134), alongM: 8, acrossM: 8, bearing: deg } });
const seen = (s: Scene, flag: LngLat = spot(140)) => sideView(s, BALL, choice(), flag)!;

describe('the shot from the side', () => {
  it('on the level: climbs, comes down and stops where the club says', () => {
    const v = seen(made());
    expect(v.apex.heightM).toBeCloseTo(22.5, 0);
    expect(v.apex.alongM).toBeGreaterThan(60);
    expect(Math.abs(v.landing.alongM - 129)).toBeLessThan(1);
    expect(v.landing.heightM).toBeCloseTo(0, 1);
    expect(v.finish).toEqual({ alongM: 134, heightM: 0 });
    expect(v.flag!.alongM).toBeCloseTo(140, 0);
    expect(v.ground.every((g) => g.heightM === 0 && g.treeM === 0)).toBe(true);
    expect(v.ground.at(-1)!.alongM).toBeGreaterThan(150);
  });
  it('always comes down on the ground that is drawn', () => {
    for (const pct of [-20, -8, 8, 20]) {
      const v = seen(made({ ground: (_, on) => (on * pct) / 100 }));
      const [m, h] = v.flight.at(-1)!;
      expect(Math.abs(h - (m * pct) / 100), `${pct}%`).toBeLessThan(0.4);
      expect(v.landing.alongM > 129).toBe(pct < 0);
      for (const [x, z] of v.flight) expect(z).toBeGreaterThan((x * pct) / 100 - 1.7);
    }
  });
  it('shows the trees under it and by how much it clears', () => {
    const v = seen(made({ trees: block(10, [55, 65]) }));
    expect(v.ground.filter((g) => g.treeM > 0).map((g) => g.alongM)).toEqual([56, 58, 60, 62, 64]);
    expect(v.trees.verdict).toBe('clear');
    expect(v.trees.over!.ballM - v.trees.over!.heightM).toBeGreaterThan(5);
  });
  it('leaves out a flag the shot goes nowhere near', () => {
    expect(seen(made(), spot(300)).flag).toBeNull();
    expect(seen(made(), spot(100, 90)).flag).toBeNull();
  });
  it('without laser heights the ground is level, no height is given to trees, and it says so', () => {
    const v = seen(made({ ground: null, surface: (_, on) => (on > 50 && on < 90 ? 'trees' : 'rough') }));
    expect(v.hills).toBe(false);
    expect(v.ground.every((g) => g.heightM === 0 && g.treeM === 0)).toBe(true);
    expect(stretches(v, 'trees')).toEqual([{ on: 'trees', from: 49, to: 89 }]);
    expect(sideWords(v, '7-iron', UNITS.metres)).not.toMatch(/level with you/);
  });
  it('names what is on the way, once for each stretch', () => {
    const on = (_: number, y: number): Surface => (y > 60 && y < 80 ? 'water' : y > 120 && y < 126 ? 'bunker' : y > 100 && y < 110 ? 'bunker' : 'fairway');
    expect(stretches(seen(made({ surface: on })), 'water', 'bunker').map((s) => s.on)).toEqual(['water', 'bunker', 'bunker']);
  });
  it('is in words as well', () => {
    expect(sideWords(seen(made({ ground: (_, on) => (on > 135 ? 4 : 0) })), '7-iron', UNITS.metres)).toBe(
      '7-iron from the side. It climbs to 23\u00a0m, 80\u00a0m away, and lands 129\u00a0m away at 44 degrees. The flag is 140\u00a0m away, 4\u00a0m above you.',
    );
  });
  it('still has a picture right on the edge of the hole’s ground, with nothing known behind the ball', () => {
    for (const on of [-79, 250]) {
      const v = sideView(made(), spot(on), choice(), spot(on + 130))!;
      const { minX, maxX } = scaleOf(v);
      expect(minX).toBe(-6);
      expect(maxX).toBeGreaterThan(v.finish.alongM);
      expect(v.ground.every((g) => Number.isFinite(g.heightM) && g.treeM === 0 && g.on === 'rough')).toBe(true);
    }
  });
  it('is nothing off the edge of the hole', () => expect(sideView(made(), spot(-500), choice(), spot(100))).toBeNull());
});

it('says so when the survey has trees in front of a tee that were left out, and only from there', () => {
  const pack = readPack('blenheim-golf-club');
  const t = decodeTerrain(gunzipSync(readFileSync(new URL(`../data/courses/${pack.terrain!.file}`, import.meta.url))), pack.terrain!);
  const from = (number: number, m: number) => {
    const h = pack.holes.find((x) => x.number === number)!;
    const s = buildScene(buildCourse(pack, [], []), t, h.id)!;
    const f = localFrame(h.line[0]!);
    const next = f.toXY(h.line[1]!);
    const at = f.toLngLat([(next[0] * m) / Math.hypot(...next), (next[1] * m) / Math.hypot(...next)]);
    const v = sideView(s, at, choice(bearing([0, 0], next)), h.green.centre)!;
    return treeSource(v.known, v.leftOut);
  };
  expect(from(3, 0)).toContain('left out');
  expect(from(3, 100)).not.toContain('left out');
  const bare = pack.holes.find((h) => !buildScene(buildCourse(pack, [], []), t, h.id)?.known.treesLeftOut)!;
  expect(from(bare.number!, 0)).not.toContain('left out');
});

it('on a real hole: Queenstown 7 climbs to its green', () => {
  const pack = readPack('queenstown-golf-club');
  const t = decodeTerrain(gunzipSync(readFileSync(new URL(`../data/courses/${pack.terrain!.file}`, import.meta.url))), pack.terrain!);
  const h = pack.holes.find((x) => x.number === 7)!;
  const s = buildScene(buildCourse(pack, [], []), t, h.id)!;
  const g = localFrame(h.green.centre);
  const from = g.toLngLat(g.toXY(h.line.at(-2)!).map((v) => (v * 125) / distanceM(h.green.centre, h.line.at(-2)!)) as [number, number]);
  const v = sideView(s, from, choice(bearing([0, 0], localFrame(from).toXY(h.green.centre))), h.green.centre)!;
  const climb = v.flag!.heightM;
  const cell = v.ground.find((x) => x.alongM >= v.flag!.alongM)!;
  expect(Math.abs(cell.heightM - climb)).toBeLessThan(0.5);
  expect(cell.on).toBe('green');
  expect(v.landing.heightM).toBeGreaterThan(Math.min(climb, 0) - 6);
});
