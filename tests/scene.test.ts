import { describe, expect, it } from 'vitest';
import { beyond, buildScene, canopyAt, cellAt, groundAlong, heightAt, ON, surfaceAt, SURFACES } from '../src/caddie/scene.ts';
import { sampleTerrain } from '../src/course/terrain.ts';
import { bearing, localFrame } from '../src/geo/geo.ts';
import { toNZTM } from '../src/geo/nztm.ts';
import { box, madeUp, onCourse, realHole, spot, up } from './caddieHelp.ts';

describe('what is on the ground', () => {
  it('has one number for each kind, in the order the grid keeps them', () => {
    expect(ON).toEqual(Object.fromEntries(SURFACES.map((s, i) => [s, i])));
  });
  it('has every shape where the map has it, the smaller ones on top', () => {
    const { scene } = madeUp(300, [box('bunker', 180, 190, 5, 15), box('water', 200, 230, 30, 50), box('wood', 100, 160, -60, -30), box('scrub', 170, 180, -60, -30), box('out_of_bounds', 0, 300, 55, 70), box('building', 240, 250, -40, -30)]);
    const at = (m: number, right: number) => surfaceAt(scene, up(m, right));
    expect([at(0, 0), at(100, 0), at(300, 0), at(185, 10), at(215, 40), at(130, -45), at(175, -45), at(150, 60), at(245, -35), at(100, 30)]).toEqual([
      'tee', 'fairway', 'green', 'bunker', 'water', 'trees', 'trees', 'out', 'building', 'rough',
    ]);
    expect(at(1000, 0)).toBeNull();
    expect(scene.known).toEqual({ fairways: true, bunkers: true, water: true, outOfBounds: true, trees: 'map', greenOutline: true, treesFrom: null });
  });
  it('a creek drawn as a line is wet, and a hole in a lake is dry', () => {
    const lake = box('water', 100, 160, -50, 50);
    lake.geometry.coordinates.push([up(120, -10), up(120, 10), up(140, 10), up(140, -10), up(120, -10)]);
    const { scene } = madeUp(300, [{ id: 's', kind: 'stream', geometry: { type: 'LineString', coordinates: [up(220, -60), up(220, 60)] } }, lake]);
    expect(surfaceAt(scene, up(220, 25))).toBe('water');
    expect(surfaceAt(scene, up(215, 0))).toBe('fairway');
    expect(surfaceAt(scene, up(130, 0))).toBe('fairway');
    expect(surfaceAt(scene, up(110, 0))).toBe('water');
  });
  it('says what isn’t mapped and not that there is none', () => {
    const { scene } = madeUp(300, [], { fairway: false });
    expect(scene.known).toMatchObject({ fairways: false, bunkers: false, water: false, outOfBounds: false, trees: 'none' });
    expect(surfaceAt(scene, up(150, 0))).toBe('rough');
    expect(scene.ground).toBeNull();
    expect(scene.canopy).toBeNull();
  });
  it('is null for a hole with no line, and new when the player changes the course', () => {
    const { course, hole, scene } = madeUp(300);
    expect(buildScene(course, null, 'nothing')).toBeNull();
    expect(buildScene({ ...course, pack: { ...course.pack, holes: [{ ...hole, line: [up(0)] }] } }, null, 'h')).toBeNull();
    expect(buildScene(course, null, 'h')!.key).toBe(scene.key);
    expect(buildScene({ ...course, edits: [{ id: 'x', updatedAt: 5 } as never] }, null, 'h')!.key).not.toBe(scene.key);
  });
  it('off the edge of the course is out, but never beside a hole', () => {
    const { course } = madeUp(300);
    const small = [[[up(-50, -60), up(-50, 45), up(350, 45), up(350, -60), up(-50, -60)]]];
    const s = buildScene({ ...course, pack: { ...course.pack, boundary: small as never } }, null, 'h')!;
    expect(surfaceAt(s, up(150, 60))).toBe('out');
    expect(surfaceAt(s, up(150, 47))).toBe('rough'); // an outline is only so exact
    const tight = [[[up(-50, -10), up(-50, 10), up(350, 10), up(350, -10), up(-50, -10)]]];
    expect(surfaceAt(buildScene({ ...course, pack: { ...course.pack, boundary: tight as never } }, null, 'h')!, up(150, 38))).toBe('rough');
    expect(s.known.outOfBounds).toBe(false); // nobody has marked any
  });
  it('a wood, a path or a building past the edge of the course is off it too, with or without trees on it', () => {
    const { course } = madeUp(300, [box('wood', 60, 260, 55, 110), box('building', 100, 120, -74, -66), { id: 'p', kind: 'path', geometry: { type: 'LineString', coordinates: [up(150, 0), up(150, -110)] } }]);
    const pack = { ...course.pack, boundary: [[[up(-50, -60), up(-50, 45), up(350, 45), up(350, -60), up(-50, -60)]]] as never };
    const s = buildScene({ ...course, pack }, null, 'h')!;
    expect([surfaceAt(s, up(150, -30)), surfaceAt(s, up(150, -70)), surfaceAt(s, up(110, -70))]).toEqual(['path', 'out', 'out']);
    // And so is what is past the corner of the grid. With no edge drawn it is grass nobody has looked at.
    expect(beyond(s, s.west - 50, s.south - 50)).toBe(ON.out);
    expect(beyond(buildScene(course, null, 'h')!, s.west - 50, s.south - 50)).toBe(ON.rough);
    // With no laser the wood is all that says there are trees to get over.
    expect(surfaceAt(s, up(160, 65))).toBe('trees');
  });
});

describe('on real holes', () => {
  it.each([['wanaka-golf-club', 1], ['akaroa-golf-club', 6], ['clearwater-golf-club', 16]])('%s %i has the survey’s heights and trees', (id, number) => {
    const { hole, scene, terrain } = realHole(id, number);
    const f = localFrame(scene.origin);
    let seen = 0;
    for (let m = 0; m < hole.lineLengthM; m += 23)
      for (const right of [-55, -20, 0, 20, 55]) {
        const p = spot(hole, m, right);
        const [x, y] = f.toXY(p);
        const want = sampleTerrain(terrain!, 'ground', ...toNZTM(p));
        if (Number.isNaN(want)) continue;
        expect(Math.abs(heightAt(scene, x, y) - want)).toBeLessThan(0.35);
        const tree = sampleTerrain(terrain!, 'canopy', ...toNZTM(p));
        if (tree > 12 && canopyAt(scene, x, y) > 6) seen++;
      }
    expect(seen).toBeGreaterThan(id === 'akaroa-golf-club' ? 3 : 0);
    expect(scene.ground!.every(Number.isFinite)).toBe(true);
    const deg = bearing([0, 0], scene.green);
    const far = Math.hypot(...scene.green);
    expect(groundAlong(scene, [0, 0], deg)(far, 0)).toBeCloseTo(heightAt(scene, ...scene.green) - heightAt(scene, 0, 0), 2);
    expect(scene.known.trees).toBe('laser');
    expect(scene.known.treesFrom).toMatch(/^20\d\d/);
    expect(SURFACES[scene.surface[cellAt(scene, ...scene.green)]!]).toBe('green');
  });
  it('without a laser survey claims no heights', () => {
    const { scene } = realHole('cromwell-golf-club', 4);
    expect(scene.ground).toBeNull();
    expect(scene.known.trees).not.toBe('laser');
  });
  it('fits every hole of a course, small enough to send', () => {
    const { course, terrain } = onCourse('clearwater-golf-club');
    for (const h of course.pack.holes) {
      const s = buildScene(course, terrain, h.id)!;
      expect(s.surface.length).toBe(s.columns * s.rows);
      expect(s.surface.length).toBeLessThan(425_000);
      expect(s.stepM).toBeLessThan(1.3);
    }
  });
});
