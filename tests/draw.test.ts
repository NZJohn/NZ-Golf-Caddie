import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  circle, closeRing, cornersOf, crosses, direction, isDrawn, join, lengthM, middleOf, nearestPoint, openRing, outline, placeFor, removeHole, removeShape, round,
  save, shapeAt, sideOf, sizeM, stepFor, tangled, tidy, whereOnHole, type Plan,
} from '../src/course/draw.ts';
import { editId, type Change, type CourseEdit } from '../src/course/mine.ts';
import type { CourseFeature, CoursePack } from '../src/course/types.ts';
import { distanceM, distToPolygon, localFrame, type LngLat, type XY } from '../src/geo/geo.ts';

const HERE: LngLat = [169.14, -44.7];
const frame = localFrame(HERE);
/** Points in metres east and north of one spot at Wānaka. */
const at = (...xy: XY[]): LngLat[] => xy.map((p) => frame.toLngLat(p));
const spot = (x: number, y: number): LngLat => frame.toLngLat([x, y]);
const pack = (id: string): CoursePack => JSON.parse(readFileSync(`data/courses/${id}.json`, 'utf8')) as CoursePack;

describe('outlines that run over themselves', () => {
  const square = at([0, 0], [10, 0], [10, 10], [0, 10]);
  it('lets a plain shape through, whichever way round it is drawn', () => {
    expect(tangled(square)).toBe(false);
    expect(tangled([...square].reverse())).toBe(false);
    expect(tangled(at([0, 0], [10, 0], [5, 8]))).toBe(false);
    expect(tangled(at([0, 0], [20, 0], [20, 20], [10, 3], [0, 20]))).toBe(false);
  });
  it('catches a bow tie', () => {
    expect(tangled(at([0, 0], [10, 10], [10, 0], [0, 10]))).toBe(true);
  });
  it('catches a new point whose line cuts across an earlier one', () => {
    const path = at([0, 0], [10, 0], [10, 10], [5, -5]);
    expect(crosses(path, false, 3)).toBe(true);
    expect(crosses(path.slice(0, 3), false, 2)).toBe(false);
  });
  it('catches the closing line, which only counts once the outline is finished', () => {
    // A hook: open it is fine, but joining the ends cuts through the middle.
    const hook = at([0, 0], [10, 0], [10, 10], [-10, 10], [-10, -10], [5, -10], [5, 5]);
    expect(crosses(at([0, 0], [10, 0], [10, 10], [5, 5]), false, 3)).toBe(false);
    expect(tangled(hook)).toBe(true);
  });
  it('catches going straight back over the last line, and landing on another point', () => {
    expect(crosses(at([0, 0], [10, 0], [4, 0]), false, 2)).toBe(true);
    expect(crosses(at([0, 0], [10, 0], [10, 10], [0, 0]), false, 3)).toBe(true);
  });
  it('carries straight on without complaint', () => {
    expect(crosses(at([0, 0], [10, 0], [20, 0]), false, 2)).toBe(false);
  });
  it('allows a repair to a shape that was already tangled somewhere else', () => {
    const bad = at([0, 0], [10, 10], [10, 0], [0, 10], [-30, 10], [-30, 0]);
    expect(tangled(bad)).toBe(true);
    expect(crosses(bad, true, 5)).toBe(false);
  });
  it('works across the 180° line, for the Chathams', () => {
    const ring: LngLat[] = [[179.9999, -44], [-179.9999, -44], [-179.9999, -43.9999], [179.9999, -43.9999]];
    expect(tangled(ring)).toBe(false);
    expect(sizeM(ring)[0]).toBeLessThan(30);
  });
  it('agrees with a slow check on random shapes', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const cut = (a: XY, b: XY, c: XY, d: XY) => {
      const s = (p: XY, q: XY, r: XY) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
      return s(a, b, c) !== s(a, b, d) && s(c, d, a) !== s(c, d, b);
    };
    let bad = 0;
    for (let k = 0; k < 500; k++) {
      const xy = Array.from({ length: 3 + Math.floor(rnd() * 5) }, (): XY => [rnd() * 50, rnd() * 50]);
      let slow = false;
      for (let i = 0; i < xy.length; i++)
        for (let j = i + 2; j < xy.length; j++) if (!(i === 0 && j === xy.length - 1)) slow ||= cut(xy[i]!, xy[i + 1]!, xy[j]!, xy[(j + 1) % xy.length]!);
      expect(tangled(at(...xy))).toBe(slow);
      bad += Number(slow);
    }
    expect(bad).toBeGreaterThan(50);
    expect(bad).toBeLessThan(450);
  });
});

describe('tidying', () => {
  it('drops points on a line and keeps the corners', () => {
    const messy = at([0, 0], [5, 0.1], [10, 0], [10, 5], [10, 10], [5, 9.9], [0, 10], [0, 4]);
    expect(tidy(messy, true)).toEqual([messy[0], messy[2], messy[4], messy[6]]);
    expect(tidy(at([0, 0], [5, 0.1], [10, 0], [20, 5]), false)).toHaveLength(3);
  });
  it('keeps a small bunker of real corners, and never goes below three', () => {
    const bunker = circle(HERE, spot(4, 0), 8);
    expect(tidy(bunker, true)).toEqual(bunker);
    expect(tidy(at([0, 0], [5, 0.01], [10, 0]), true)).toHaveLength(3);
    expect(tidy(at([0, 0], [5, 0.01]), false)).toHaveLength(2);
  });
  it('keeps every dropped point within the limit on real outlines', () => {
    const rings = pack('christchurch-golf-club').features.flatMap((f) => (f.kind === 'bunker' || f.kind === 'green') && f.geometry.type === 'Polygon' ? [openRing(f.geometry.coordinates[0]!)] : []);
    expect(rings.length).toBeGreaterThan(80);
    let dropped = 0;
    for (const ring of rings) {
      const out = tidy(ring, true, 0.25);
      dropped += ring.length - out.length;
      const f = localFrame(ring[0]!);
      const edge = closeRing(out).map((p) => f.toXY(p));
      for (const p of ring) {
        let off = Infinity;
        for (let i = 1; i < edge.length; i++) off = Math.min(off, distToPolygon(f.toXY(p), [[edge[i - 1]!, edge[i]!, edge[i - 1]!]]));
        expect(off).toBeLessThanOrEqual(0.2501);
      }
      if (!tangled(ring)) expect(tangled(out)).toBe(false);
    }
    expect(dropped).toBeGreaterThan(0);
  });
});

describe('finding and adding points', () => {
  const square = at([0, 0], [10, 0], [10, 10], [0, 10]);
  it('finds the nearest point within reach', () => {
    expect(nearestPoint(square, spot(9, 1), 3)).toBe(1);
    expect(nearestPoint(square, spot(5, 5), 3)).toBeNull();
    expect(nearestPoint([], HERE)).toBeNull();
  });
  it('puts a new point on the nearest stretch', () => {
    expect(placeFor(square, true, spot(5, -1))).toBe(1);
    expect(placeFor(square, true, spot(-1, 5))).toBe(4); // the closing side
    expect(placeFor(at([0, 0], [100, 0], [100, 100]), false, spot(98, 50))).toBe(2);
  });
  it('makes a round outline through the point on the edge', () => {
    const ring = circle(HERE, spot(3, 4));
    for (const p of ring) expect(distanceM(HERE, p)).toBeCloseTo(5, 1);
    expect(distanceM(ring[0]!, spot(3, 4))).toBeLessThan(0.02);
    expect(tangled(ring)).toBe(false);
  });
  it('opens and closes a ring', () => {
    const ring = closeRing(square);
    expect(ring).toHaveLength(5);
    expect(ring[4]).toEqual(ring[0]);
    expect(openRing(ring)).toEqual(square);
    expect(closeRing(ring)).toEqual(ring);
    expect(closeRing([])).toEqual([]);
  });
  it('rounds to a centimetre', () => {
    const p: LngLat = [169.123456789, -44.987654321];
    expect(distanceM(p, round(p))).toBeLessThan(0.01);
  });
});

describe('where things are', () => {
  // 200 m north, then a bend to the right for 100 m east.
  const line = at([0, 0], [0, 200], [100, 200]);
  it('gives the distance along the hole and the side', () => {
    expect(whereOnHole(line, spot(-20, 150))).toMatchObject({ side: 'left' });
    expect(whereOnHole(line, spot(-20, 150))!.fromTeeM).toBeCloseTo(150, 0);
    expect(whereOnHole(line, spot(15, 100))).toMatchObject({ side: 'right' });
    expect(whereOnHole(line, spot(80, 220))).toMatchObject({ side: 'left' });
    expect(whereOnHole(line, spot(80, 220))!.toGreenM).toBeCloseTo(20, 0);
    expect(whereOnHole(line, spot(1, 100))!.side).toBe('on the line');
    expect(whereOnHole([HERE], HERE)).toBeNull();
  });
  it('gives a compass direction', () => {
    expect(direction(HERE, spot(0, 50))).toBe('north');
    expect(direction(HERE, spot(-50, -50))).toBe('south-west');
    expect(direction(HERE, spot(-1, 50))).toBe('north');
  });
  it('measures', () => {
    expect(lengthM(line)).toBeCloseTo(300, 1);
    expect(sizeM(line).map(Math.round)).toEqual([200, 100]);
    expect(distanceM(middleOf(line), spot(50, 100))).toBeLessThan(0.1);
  });
  it('picks the smaller of two shapes under a finger, then the nearest within reach', () => {
    const poly = (id: string, pts: LngLat[]): CourseFeature => ({ id, kind: 'bunker', geometry: { type: 'Polygon', coordinates: [closeRing(pts)] } });
    const big = poly('big', at([0, 0], [100, 0], [100, 100], [0, 100]));
    const small = poly('small', at([40, 40], [50, 40], [50, 50], [40, 50]));
    const stream: CourseFeature = { id: 'stream', kind: 'stream', geometry: { type: 'LineString', coordinates: at([200, 0], [200, 100]) } };
    const all = [big, small, stream];
    expect(shapeAt(all, spot(45, 45), 0)?.id).toBe('small');
    expect(shapeAt(all, spot(10, 10), 0)?.id).toBe('big');
    expect(shapeAt(all, spot(104, 50), 5)?.id).toBe('big');
    expect(shapeAt(all, spot(197, 50), 5)?.id).toBe('stream');
    expect(shapeAt(all, spot(150, 50), 5)).toBeNull();
  });
  it('finds a corner list for every shape in every course', () => {
    const all = readdirSync('data/courses').flatMap((f) => (f.endsWith('.terrain.bin.gz') ? [f.replace('.terrain.bin.gz', '')] : []));
    expect(all.length).toBeGreaterThan(150);
    for (const f of all) for (const x of pack(f).features) expect(cornersOf(x.geometry).length).toBeGreaterThan(0);
  });
});

describe('saving and undoing', () => {
  const C = 'test';
  const store = (edits: CourseEdit[], p: Plan): CourseEdit[] => {
    const m = new Map(edits.map((e) => [e.id, e]));
    for (const c of p.changes) m.set(editId(C, c), { ...c, id: editId(C, c), courseId: C, updatedAt: 9 });
    for (const id of p.drops) m.delete(id);
    return [...m.values()].map((e) => ({ ...e, updatedAt: 0 })).sort((a, b) => a.id.localeCompare(b.id));
  };
  const line: Change = { field: 'line', target: 'osm:w1', value: at([0, 0], [0, 100]) };
  const bunker = outline('user:a', 'bunker', circle(HERE, spot(5, 0)));

  it('goes there and back for adding, changing and dropping', () => {
    let edits: CourseEdit[] = [];
    const seen = [edits];
    const steps = [];
    const plans: Plan[] = [
      save(line),
      bunker,
      save({ ...line, value: at([0, 0], [0, 200]) } as Change),
      join(outline('user:a', 'bunker', circle(HERE, spot(9, 0))), save({ field: 'number', target: 'osm:w1', value: 4 })),
      { changes: [], drops: [editId(C, line)] },
      removeShape(store(edits, bunker), 'user:a'),
    ];
    for (const p of plans) {
      const s = stepFor(C, edits, p, 'x', null, 1)!;
      steps.push(s);
      edits = store(edits, p);
      seen.push(edits);
    }
    expect(edits.map((e) => e.field)).toEqual(['number']);
    for (let i = steps.length - 1; i >= 0; i--) {
      edits = store(edits, sideOf(steps[i]!, 'before'));
      expect(edits).toEqual(seen[i]);
    }
    for (let i = 0; i < steps.length; i++) {
      edits = store(edits, sideOf(steps[i]!, 'after'));
      expect(edits).toEqual(seen[i + 1]);
    }
  });
  it('can save the same thing again, to say that it still holds', () => {
    const edits = store([], save(line));
    const s = stepFor(C, edits, save(line), 'x', null, 5, true)!;
    expect(s.after[editId(C, line)]).toMatchObject({ value: line.value, updatedAt: 5 });
    expect(s.before[editId(C, line)]).toEqual(edits[0]);
  });
  it('is not a step when nothing changes', () => {
    const edits = store([], save(line));
    expect(stepFor(C, edits, save(line), 'x', null, 1)).toBeNull();
    expect(stepFor(C, [], { changes: [], drops: ['test|line|gone'] }, 'x', null, 1)).toBeNull();
  });
  it('forgets a drawn shape, and remembers that one from the map was removed', () => {
    const edits = store([], bunker);
    expect(removeShape(edits, 'user:a')).toEqual({ changes: [], drops: [`${C}|shape|user:a`] });
    expect(removeShape(edits, 'osm:w5')).toEqual({ changes: [{ field: 'shape', target: 'osm:w5', value: null }], drops: [] });
    expect(isDrawn('user:a')).toBe(true);
  });
  it('takes a hole’s other changes with it', () => {
    const edits = store(store([], save(line, { field: 'number', target: 'osm:w1', value: 3 })), bunker);
    const p = removeHole(C, edits, 'osm:w1');
    expect(p.changes).toEqual([{ field: 'hole', target: 'osm:w1', value: null }]);
    expect(p.drops.sort()).toEqual([`${C}|line|osm:w1`, `${C}|number|osm:w1`]);
    const back = store(store(edits, p), sideOf(stepFor(C, edits, p, 'x', null, 1)!, 'before'));
    expect(back).toEqual(edits);
  });
  it('keeps the inside edges of a shape when its outside is redrawn', () => {
    const old: CourseFeature = { id: 'osm:r1', kind: 'water', name: 'Tarn', geometry: { type: 'Polygon', coordinates: [closeRing(circle(HERE, spot(50, 0))), closeRing(circle(HERE, spot(5, 0)))] } };
    const c = outline('osm:r1', 'water', circle(HERE, spot(60, 0)), old).changes[0] as Extract<Change, { field: 'shape' }>;
    expect(c.value).toMatchObject({ kind: 'water', name: 'Tarn' });
    expect((c.value!.geometry as { coordinates: LngLat[][] }).coordinates).toHaveLength(2);
  });
});
