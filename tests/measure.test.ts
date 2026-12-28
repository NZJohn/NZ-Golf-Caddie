import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  clearMiddle,
  climb,
  courseView,
  fitView,
  goodHeights,
  greenView,
  groundAt,
  holeBearing,
  holeClimb,
  holeName,
  holeOrder,
  holeView,
  limits,
  metresPerPixel,
  numberSpots,
  shapeOf,
  toGreen,
  trouble,
  type Space,
  type View,
} from '../src/course/measure.ts';
import { buildCourse } from '../src/course/edits.ts';
import type { Course, CourseEdit } from '../src/course/mine.ts';
import { decodeTerrain } from '../src/course/terrain.ts';
import type { CoursePack, Hole } from '../src/course/types.ts';
import { distanceM, localFrame, type LngLat } from '../src/geo/geo.ts';

const pack = (id: string) => JSON.parse(readFileSync(`data/courses/${id}.json`, 'utf8')) as CoursePack;
const ids = (JSON.parse(readFileSync('data/courses/index.json', 'utf8')) as { id: string }[]).map((c) => c.id);
const asCourse = (p: CoursePack, edits: CourseEdit[] = []): Course => ({ id: p.id, pack: p, original: p, teeSpots: {}, cards: [], edits, orphans: [] });
const terrain = (p: CoursePack) => decodeTerrain(new Uint8Array(gunzipSync(readFileSync(`data/courses/${p.terrain!.file}`))), p.terrain!);
const wanaka = pack('wanaka-golf-club');

/** Where a point lands on the screen, worked out the way the map does it (Web Mercator), not the way fitView does. */
function onScreen(v: View, s: Space, p: LngLat): [x: number, y: number] {
  const size = 512 * 2 ** v.zoom;
  const m = ([lng, lat]: LngLat) => [((lng + 180) / 360) * size, (0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)) * size] as const;
  const [cx, cy] = m(v.center);
  const [px, py] = m(p);
  const a = (-v.bearing * Math.PI) / 180;
  const [dx, dy] = [px - cx, py - cy];
  return [s.width / 2 + dx * Math.cos(a) - dy * Math.sin(a), s.height / 2 + dx * Math.sin(a) + dy * Math.cos(a)];
}
const PHONES: Record<string, Space> = {
  small: { width: 320, height: 568, top: 70, right: 76, bottom: 250, left: 16 },
  usual: { width: 390, height: 844, top: 110, right: 84, bottom: 280, left: 16 },
  sideways: { width: 320, height: 360, top: 60, right: 70, bottom: 20, left: 16 },
};

describe('fitting a hole to the screen', () => {
  it.each(Object.entries(PHONES))('keeps every hole of every course clear of the buttons: %s', (_, s) => {
    for (const id of ids) {
      const p = pack(id);
      for (const h of p.holes) {
        const v = holeView(p, h, s);
        const points = [...h.line, h.green.centre, ...(h.green.front ? [h.green.front, h.green.back!] : [])];
        for (const q of points) {
          const [x, y] = onScreen(v, s, q);
          expect(x, `${id} ${h.id}`).toBeGreaterThan(s.left - 2);
          expect(x, `${id} ${h.id}`).toBeLessThan(s.width - s.right + 2);
          expect(y, `${id} ${h.id}`).toBeGreaterThan(s.top - 2);
          expect(y, `${id} ${h.id}`).toBeLessThan(s.height - s.bottom + 2);
        }
        const [tee, green] = [onScreen(v, s, h.line[0]!), onScreen(v, s, h.green.centre)];
        expect(green[1], 'green above the tee').toBeLessThan(tee[1]);
        expect(Math.abs(green[0] - tee[0]), 'green straight above the tee').toBeLessThan(2);
      }
    }
  });
  it('uses the room there is', () => {
    const s = PHONES.usual!;
    const h = wanaka.holes[0]!;
    const v = holeView(wanaka, h, s);
    const y = [...h.line, h.green.back!].map((p) => onScreen(v, s, p)[1]);
    expect(Math.max(...y) - Math.min(...y)).toBeGreaterThan((s.height - s.top - s.bottom) * 0.8);
  });
  it('comes in close on a green, but not past what a photo can show', () => {
    for (const h of wanaka.holes) {
      const v = greenView(wanaka, h, PHONES.usual!);
      expect(v.zoom).toBeLessThanOrEqual(20);
      expect(v.zoom).toBeGreaterThan(18);
      expect(v.bearing).toBeCloseTo(holeBearing(h));
    }
  });
  it('shows a course with no holes by its boundary, and one point without going wrong', () => {
    const p = pack('castle-hill-golf-course-9-hole-rustic');
    const s = PHONES.usual!;
    for (const q of p.boundary[0]![0]!) {
      const [x, y] = onScreen(courseView(p, s), s, q);
      expect(x).toBeGreaterThan(s.left - 2);
      expect(y).toBeLessThan(s.height - s.bottom + 2);
    }
    expect(fitView([[169, -44.7]], 0, s).zoom).toBeCloseTo(19.5);
  });
  it('knows how big a pixel is', () => expect(metresPerPixel(17, -45)).toBeCloseTo(0.4223, 3));
  it('knows what is in the middle of the clear part, however the map is turned', () => {
    for (const s of Object.values(PHONES))
      for (const h of wanaka.holes) {
        const v = holeView(wanaka, h, s);
        const [x, y] = onScreen(v, s, clearMiddle(v.center, v.zoom, v.bearing, s));
        expect(x).toBeCloseTo((s.left + s.width - s.right) / 2, 0);
        expect(y).toBeCloseTo((s.top + s.height - s.bottom) / 2, 0);
      }
  });
  it('never has to move a hole that has just been fitted', () => {
    for (const id of ids) {
      const p = pack(id);
      const [w, s, e, n] = limits(p);
      for (const h of p.holes) {
        const v = holeView(p, h, PHONES.usual!);
        const [lng, lat] = clearMiddle(v.center, v.zoom, v.bearing, PHONES.usual!);
        expect(lng > w && lng < e && lat > s && lat < n, `${id} ${h.id}`).toBe(true);
      }
    }
  });
  it('lets the map move over the course and no further', () => {
    const [w, s, e, n] = limits(wanaka);
    for (const h of wanaka.holes) for (const [lng, lat] of h.line) expect(lng > w && lng < e && lat > s && lat < n).toBe(true);
    expect(distanceM([w, s], [e, n])).toBeLessThan(3500);
  });
});

describe('hole numbers on the map', () => {
  it('stay on their own hole and apart from each other', () => {
    for (const id of ids) {
      const p = pack(id);
      const spots = numberSpots(p.holes);
      expect(spots.size).toBe(new Set(p.holes.map((h) => h.id)).size);
    }
    const at = [...numberSpots(wanaka.holes).values()];
    let least = Infinity;
    at.forEach((a, i) => at.slice(i + 1).forEach((b) => (least = Math.min(least, distanceM(a, b)))));
    expect(least).toBeGreaterThan(45);
  });
});

describe('order and names', () => {
  it('goes round the loops, then the spare holes, with nothing twice or left out', () => {
    for (const id of ids) {
      const p = pack(id);
      const order = holeOrder(p).map((h) => h.id);
      expect(new Set(order)).toEqual(new Set(p.holes.map((h) => h.id)));
      expect(order.length).toBe(new Set(order).size);
    }
    expect(holeOrder(wanaka).map((h) => h.number)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(holeOrder(pack('otago-golf-club')).at(-1)!.number).toBe(19);
  });
  it('says which loop when two holes have the same number', () => {
    expect(holeName(wanaka, wanaka.holes[3]!)).toBe('Hole 4');
    const twice = ids.map(pack).find((p) => p.loops.length > 1 && p.holes.some((h, i) => h.number !== null && p.holes.findIndex((x) => x.number === h.number) !== i))!;
    const numbers = twice.holes.map((h) => h.number);
    const h = twice.holes.find((x, i) => x.number !== null && numbers.indexOf(x.number) !== i)!;
    expect(holeName(twice, h)).toMatch(/^Hole \d+, ./);
    expect(holeName(wanaka, { ...wanaka.holes[0]!, number: null })).toBe('Unnumbered hole');
  });
});

/** A hole running due north, with a round green 20 m across centred 300 m from the tee. */
const f = localFrame([169, -44.7]);
const at = (x: number, y: number) => f.toLngLat([x, y]);
const ring = Array.from({ length: 73 }, (_, i) => at(10 * Math.sin((i * Math.PI) / 36), 300 + 10 * Math.cos((i * Math.PI) / 36)));
const square = (x: number, y: number, r: number) => [[at(x - r, y - r), at(x + r, y - r), at(x + r, y + r), at(x - r, y + r), at(x - r, y - r)]];
const northern: Hole = {
  ...wanaka.holes[0]!,
  id: 'h',
  number: 1,
  line: [at(0, 0), at(0, 300)],
  green: { featureId: 'g', centre: at(0, 300), front: at(0, 290), back: at(0, 310), depthM: 20 },
  teeIds: [],
  fairwayIds: [],
  bunkerIds: ['left', 'right'],
  waterIds: ['creek'],
};
const small: CoursePack = {
  ...wanaka,
  holes: [northern],
  loops: [],
  boundary: [square(0, 150, 250)],
  features: [
    { id: 'g', kind: 'green', geometry: { type: 'Polygon', coordinates: [ring] } },
    { id: 'left', kind: 'bunker', geometry: { type: 'Polygon', coordinates: square(-20, 200, 5) } },
    { id: 'right', kind: 'bunker', geometry: { type: 'Polygon', coordinates: square(15, 295, 3) } },
    { id: 'creek', kind: 'stream', geometry: { type: 'LineString', coordinates: [at(-50, 100), at(50, 110)] } },
  ],
};

describe('distances to the green', () => {
  it('gives front, centre and back along the line from where you stand', () => {
    const c = asCourse(small);
    const tee = toGreen(c, northern, at(0, 0));
    expect(tee.front).toBeCloseTo(290, 0);
    expect(tee.centre).toBeCloseTo(300, 1);
    expect(tee.back).toBeCloseTo(310, 0);
    // From out to the side the front of the green is a different place.
    const side = toGreen(c, northern, at(100, 300));
    expect([side.front, side.centre, side.back].map(Math.round as (n: number | null) => number)).toEqual([90, 100, 110]);
    const past = toGreen(c, northern, at(0, 350));
    expect(Math.round(past.front!)).toBe(40);
  });
  it('gives only the centre with no outline, and when you are on the green', () => {
    const bare = { ...northern, green: { featureId: null, centre: at(0, 300), front: null, back: null, depthM: null } };
    expect(toGreen(asCourse({ ...small, holes: [bare] }), bare, at(0, 0))).toMatchObject({ front: null, back: null, onGreen: false });
    expect(toGreen(asCourse(small), northern, at(3, 296))).toMatchObject({ front: null, back: null, onGreen: true });
  });
  it('uses a front and back the player placed, whatever the outline says', () => {
    const h = { ...northern, green: { ...northern.green, front: at(0, 280), back: at(0, 320) } };
    const edit = { field: 'green', target: 'h', value: h.green, id: 'e', courseId: 'c', updatedAt: 1 } as CourseEdit;
    const d = toGreen(asCourse({ ...small, holes: [h] }, [edit]), h, at(0, 0));
    expect([Math.round(d.front!), Math.round(d.back!)]).toEqual([280, 320]);
  });
  it('uses the points the player placed for both holes, where one green is played twice', () => {
    const twice = pack('tokarahi-golf-club');
    const [first, tenth] = [1, 10].map((n) => twice.holes.find((h) => h.number === n)!) as [Hole, Hole];
    expect(tenth.green.centre).toEqual(first.green.centre);
    const front = localFrame(first.green.centre).toLngLat([3, -25]);
    const edit: CourseEdit = { field: 'green', target: first.id, value: { centre: first.green.centre, front, back: null }, id: 'e', courseId: twice.id, updatedAt: 1 };
    const c = buildCourse(twice, [edit], []);
    for (const id of [first.id, tenth.id]) {
      const h = c.pack.holes.find((x) => x.id === id)!;
      expect(h.green.front, id).toEqual(front);
      expect(toGreen(c, h, h.line[0]!).front, id).toBeCloseTo(distanceM(h.line[0]!, front), 1);
    }
  });
  it('agrees with the pack on real holes: front before centre before back', () => {
    const c = asCourse(wanaka);
    for (const h of wanaka.holes) {
      const d = toGreen(c, h, h.line[0]!);
      expect(d.front! < d.centre && d.centre < d.back!, h.id).toBe(true);
      expect(d.back! - d.front!).toBeLessThan(60);
      expect(d.centre).toBeLessThan(h.lineLengthM + 10);
    }
  });
});

describe('heights', () => {
  const t = terrain(wanaka);
  it('reads the same tee and green heights as the pack', () => {
    for (const h of wanaka.holes) {
      expect(Math.abs(groundAt(t, h.line[0]!)! - h.teeElevationM!)).toBeLessThan(0.3);
      expect(Math.abs(climb(t, h.line[0]!, h.green.centre)! - holeClimb(wanaka, h, null)!)).toBeLessThan(0.5);
    }
    expect(holeClimb(wanaka, wanaka.holes[0]!, null)).toBeCloseTo(-5.4, 1);
  });
  it('works out the climb itself when a tee has been moved', () => {
    const h = { ...wanaka.holes[0]!, teeElevationM: null };
    expect(holeClimb(wanaka, h, null)).toBeNull();
    expect(holeClimb(wanaka, h, t)).toBeCloseTo(-5.4, 0);
  });
  it('says nothing from the rough 8 m model, or off the edge', () => {
    const p = pack('cromwell-golf-club');
    expect(goodHeights(p)).toBe(false);
    expect(holeClimb(p, p.holes[0]!, terrain(p))).toBeNull();
    expect(climb(t, wanaka.holes[0]!.line[0]!, [168, -44])).toBeNull();
  });
});

describe('a hole in words', () => {
  it('tells a dogleg from a straight hole', () => {
    expect(shapeOf(northern)).toBe('straight');
    expect(shapeOf({ ...northern, line: [at(0, 0), at(0, 200), at(-80, 300)] })).toBe('left');
    expect(shapeOf({ ...northern, line: [at(0, 0), at(0, 200), at(80, 300)] })).toBe('right');
    expect(shapeOf({ ...northern, line: [at(0, 0), at(50, 100), at(-50, 200), at(50, 300)] })).toBe('both');
    expect(shapeOf(wanaka.holes[0]!)).toBe('right'); // heads south, then turns towards the west
  });
  it('puts bunkers and water on the right side, in order from the tee', () => {
    expect(trouble(small, northern).map((x) => [x.kind, x.side, x.atGreen, Math.round(x.from), Math.round(x.to)])).toEqual([
      ['water', 'across', false, 100, 110],
      ['bunker', 'left', false, 195, 205],
      ['bunker', 'right', true, 292, 298],
    ]);
  });
  it('says water is across only when the hole goes over it, and where', () => {
    const water = (coordinates: LngLat[]) => {
      const { kind, side, over, atGreen, from, to } = trouble({ ...small, features: [{ id: 'creek', kind: 'stream', geometry: { type: 'LineString', coordinates } }] }, northern)[0]!;
      return { kind, side, atGreen, from: Math.round(from), to: Math.round(to), over: over && [Math.round(over.from), Math.round(over.to)] };
    };
    // Down the right, then round behind the green to the other side. Nobody has to hit over that.
    expect(water([at(40, 20), at(40, 330), at(-10, 340)])).toEqual({ kind: 'water', side: 'right', atGreen: false, from: 20, to: 300, over: null });
    // Down the right, then over the hole at 120 m and away.
    expect(water([at(40, 300), at(40, 120), at(-40, 120)])).toEqual({ kind: 'water', side: 'across', atGreen: false, from: 120, to: 300, over: [120, 120] });
    expect(water([at(-20, 310), at(20, 310)]).side).toBe('both'); // straight behind the green
    // Real ones: the lake beside Queenstown's 5th, and a creek that runs beside Wairau Valley's 1st and crosses once.
    const lake = pack('queenstown-golf-club');
    expect(trouble(lake, lake.holes.find((h) => h.number === 5)!).filter((x) => x.kind === 'water').map((x) => x.side)).not.toContain('across');
    const creek = pack('wairau-valley-golf-club');
    const [crossing] = trouble(creek, creek.holes.find((h) => h.number === 1)!).filter((x) => x.side === 'across' && x.kind === 'water');
    expect(crossing!.over!.from).toBeCloseTo(234, 0);
    expect(crossing!.over!.to - crossing!.over!.from).toBeLessThan(1);
  });
  it('copes with every hole of every course', () => {
    for (const id of ids) {
      const p = pack(id);
      for (const h of p.holes) for (const x of trouble(p, h)) expect(x.from >= 0 && x.to <= h.lineLengthM + 1 && x.from <= x.to, `${id} ${h.id}`).toBe(true);
    }
  });
});
