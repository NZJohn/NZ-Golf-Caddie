import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { join, save, type Plan } from '../src/course/draw.ts';
import { buildCourse } from '../src/course/edits.ts';
import { editId, type Course, type CourseEdit } from '../src/course/mine.ts';
import type { CoursePack, Hole } from '../src/course/types.ts';
import { distanceM, localFrame, type LngLat } from '../src/geo/geo.ts';
import { aboutHole, inOrder, nextNumber, ownEdits, placeWords, shapesOf, teesOf, toFix } from '../src/ui/courses/edit/about.ts';
import { canRemove, draftOf, finish, place, preview, removePoint, straighten, wordsFor, type Draft, type Outcome, type Tool } from '../src/ui/courses/edit/tools.ts';
import { UNITS } from '../src/ui/units.ts';

const pack = (id: string): CoursePack => JSON.parse(readFileSync(`data/courses/${id}.json`, 'utf8')) as CoursePack;
const wanaka = pack('wanaka-golf-club');
const castle = pack('castle-hill-golf-course-9-hole-rustic');
const m = UNITS.metres;

let n = 0;
const id = () => `t${++n}`;
/** Saves the way the store does. */
function saved(c: Course, p: Plan): Course {
  const all = new Map(c.edits.map((e) => [e.id, e]));
  for (const x of p.drops) all.delete(x);
  for (const x of p.changes) all.set(editId(c.id, x), { ...x, id: editId(c.id, x), courseId: c.id, updatedAt: ++n } as CourseEdit);
  return buildCourse(c.original, [...all.values()], []);
}
const start = (p: CoursePack) => buildCourse(p, [], []);
const holeNo = (c: Course, number: number): Hole => c.pack.holes.find((h) => h.number === number)!;
const plan = (o: Outcome): Plan => {
  if (!('plan' in o)) throw new Error(`Not saved: ${JSON.stringify(o)}`);
  return o.plan;
};
/** Presses the big button at each spot in turn. */
function draw(c: Course, tool: Tool, hole: string | null, spots: LngLat[]): { course: Course; draft: Draft | null; last: Outcome } {
  let d = draftOf(tool, hole);
  let last: Outcome = { draft: d };
  for (const p of spots) {
    last = place(c, d, p, null, id);
    if ('plan' in last) return { course: saved(c, last.plan), draft: last.draft, last };
    if ('no' in last) return { course: c, draft: d, last };
    d = last.draft;
  }
  return { course: c, draft: d, last };
}
/** Metres right of the hole's line and along it from the tee. */
const on = (h: Hole, along: number, right = 0): LngLat => {
  const f = localFrame(h.line[0]!);
  const [x, y] = f.toXY(h.line[1]!);
  const d = Math.hypot(x, y);
  return f.toLngLat([(x * along + y * right) / d, (y * along - x * right) / d]);
};

describe('a course with nothing on it', () => {
  it('gets a playable hole from a tee and a green', () => {
    const tee = castle.centre;
    const green = localFrame(tee).toLngLat([30, 200]);
    const { course, last } = draw(start(castle), { do: 'hole', number: 1 }, null, [tee, green]);
    expect(last).toMatchObject({ label: 'Hole 1 added' });
    const h = holeNo(course, 1);
    expect(h.lineLengthM).toBeCloseTo(202, 0);
    expect('hole' in last && last.hole).toBe(h.id);
    expect(nextNumber(course.pack.holes)).toBe(2);
    // Tee and green outlines are still missing, and the rest is not said to be absent.
    expect(toFix(course, h, m)).toEqual(['tee not mapped', 'green has no outline']);
    expect(aboutHole(course, h, m).find((a) => a.part === 'bunker')).toMatchObject({ state: 'unknown', text: 'None mapped' });
  });
  it('won’t take a green on top of the tee', () => {
    const { last } = draw(start(castle), { do: 'hole', number: 1 }, null, [castle.centre, localFrame(castle.centre).toLngLat([5, 5])]);
    expect(last).toHaveProperty('no');
  });
});

describe('fixing a hole', () => {
  const c = start(wanaka);
  const h = holeNo(c, 7);
  it('puts in a round bunker with two presses', () => {
    const middle = on(h, 100, 20);
    const { course } = draw(c, { do: 'round', kind: 'bunker' }, h.id, [middle, on(h, 104, 20)]);
    const now = holeNo(course, 7);
    const [bunker] = shapesOf(course, now, 'bunker');
    expect(bunker).toMatchObject({ kind: 'bunker', source: 'user' });
    expect(ownEdits(course, now)).toHaveLength(1);
    expect(aboutHole(course, now, m).find((a) => a.part === 'bunker')).toMatchObject({ state: 'ok', text: '1 mapped', mine: true });
    expect(placeWords(now, middle, m)).toBe('100\u00a0m from the tee, right');
  });
  it('draws an outline, tidies it, and refuses one that crosses itself', () => {
    const good = [on(h, 100, 10), on(h, 110, 10), on(h, 120, 10.1), on(h, 120, 20), on(h, 100, 20)];
    const { draft } = draw(c, { do: 'outline', kind: 'bunker' }, h.id, good);
    const done = finish(draft!, id);
    const change = plan(done).changes[0]!;
    expect((change.value as { geometry: { coordinates: LngLat[][] } }).geometry.coordinates[0]).toHaveLength(5); // four corners, closed
    expect(place(c, draft!, on(h, 95, 15), null, id)).toHaveProperty('draft');
    expect(place(c, draft!, on(h, 110, 0), null, id)).toHaveProperty('no');
    expect(finish(draftOf({ do: 'outline', kind: 'bunker' }, h.id), id)).toHaveProperty('no');
    expect(place(c, draft!, good[4]!, null, id)).toHaveProperty('no'); // same spot twice
  });
  it('moves the middle of the green, and the line follows', () => {
    const to = on(h, 1, 0);
    expect(place(c, draftOf({ do: 'middle' }, h.id), to, null, id)).toHaveProperty('no'); // that's the tee
    const near = localFrame(h.green.centre).toLngLat([4, 3]);
    const { course } = draw(c, { do: 'middle' }, h.id, [near]);
    const now = holeNo(course, 7);
    expect(distanceM(now.green.centre, near)).toBeLessThan(0.02);
    expect(distanceM(now.line.at(-1)!, near)).toBeLessThan(0.02);
  });
  it('sets the front and back, and says when they are the wrong way round', () => {
    const f = localFrame(h.green.centre);
    const [bx, by] = f.toXY(h.line.at(-2)!);
    const d = Math.hypot(bx, by);
    const towards = (x: number): LngLat => f.toLngLat([(bx * x) / d, (by * x) / d]);
    expect(place(c, draftOf({ do: 'front' }, h.id), towards(-12), null, id)).toHaveProperty('no');
    expect(place(c, draftOf({ do: 'back' }, h.id), towards(12), null, id)).toHaveProperty('no');
    const one = draw(c, { do: 'front' }, h.id, [towards(12)]).course;
    const two = draw(one, { do: 'back' }, h.id, [towards(-14)]).course;
    const now = holeNo(two, 7).green;
    expect(distanceM(now.front!, now.back!)).toBeCloseTo(26, 0);
  });
  it('marks a tee where someone stands, with how sure the phone was', () => {
    const o = place(c, draftOf({ do: 'tee', name: 'Red', colour: 'red' }, h.id), on(h, 3, 2), 4.2, id);
    const course = saved(c, plan(o));
    expect(teesOf(course, holeNo(course, 7)).find((t) => t.name === 'Red')).toMatchObject({ colour: 'red', spot: { accuracyM: 4.2 } });
  });
  it('adds, moves and removes a bend, and straightens', () => {
    const base = c.pack.holes.find((x) => x.line.length === 2)!;
    const tool: Tool = { do: 'line' };
    const bent = saved(c, plan(place(c, draftOf(tool, base.id), on(base, 80, 15), null, id)));
    const at = (course: Course) => course.pack.holes.find((x) => x.id === base.id)!;
    expect(at(bent).line).toHaveLength(3);
    const picked: Draft = { ...draftOf(tool, base.id), picked: 1 };
    expect(wordsFor(bent, picked).hint).toContain('Bend 1 of 1');
    expect(canRemove(bent, picked)).toBe(true);
    expect(canRemove(bent, { ...picked, picked: 0 })).toBe(false);
    const moved = saved(bent, plan(place(bent, picked, on(base, 90, 25), null, id)));
    expect(distanceM(at(moved).line[1]!, on(base, 90, 25))).toBeLessThan(0.02);
    expect(at(saved(moved, plan(removePoint(moved, picked)))).line).toHaveLength(2);
    expect(at(saved(moved, plan(straighten(moved, picked)))).line).toHaveLength(2);
    // Moving the end of the line moves the green with it.
    const end = localFrame(base.green.centre).toLngLat([6, 6]);
    const further = saved(bent, plan(place(bent, { ...picked, picked: 2 }, end, null, id)));
    expect(distanceM(at(further).green.centre, end)).toBeLessThan(0.02);
  });
  it('reshapes an outline one dot at a time', () => {
    const green = shapesOf(c, h, 'green')[0]!;
    const d: Draft = { ...draftOf({ do: 'reshape', kind: 'green', id: green.id }, h.id), picked: 0 };
    const was = (green.geometry as { coordinates: LngLat[][] }).coordinates[0]!;
    const out = localFrame(h.green.centre);
    const [x, y] = out.toXY(was[0]!);
    const to = out.toLngLat([x * 1.3, y * 1.3]);
    expect(preview(c, d, to)).toMatchObject({ closed: true, bad: false });
    const course = saved(c, plan(place(c, d, to, null, id)));
    const now = (shapesOf(course, holeNo(course, 7), 'green')[0]!.geometry as { coordinates: LngLat[][] }).coordinates[0]!;
    expect(now).toHaveLength(was.length);
    expect(distanceM(now[0]!, to)).toBeLessThan(0.02);
    expect(now.at(-1)).toEqual(now[0]);
    // Dragging a corner right across to the far side would tangle it.
    expect(place(c, d, out.toLngLat([-x * 2, -y * 2]), null, id)).toHaveProperty('no');
  });
});

describe('a nine played twice', () => {
  it('moves the green and the line of both holes, and puts both back', () => {
    const c = start(pack('tarras-golf-club'));
    const h = c.pack.holes.find((x) => x.id.includes('#'))!;
    const twin = c.pack.holes.find((x) => x.id !== h.id && x.id.split('#')[0] === h.id.split('#')[0])!;
    const to = localFrame(h.green.centre).toLngLat([5, 0]);
    const course = saved(c, plan(place(c, draftOf({ do: 'middle' }, h.id), to, null, id)));
    for (const x of [h, twin]) expect(distanceM(course.pack.holes.find((y) => y.id === x.id)!.green.centre, to)).toBeLessThan(0.02);
    // From the other hole it is still the one change, so putting that hole back undoes it for both.
    const other = course.pack.holes.find((x) => x.id === twin.id)!;
    const again = saved(course, plan(place(course, draftOf({ do: 'middle' }, twin.id), h.green.centre, null, id)));
    expect(again.edits).toHaveLength(1);
    expect(saved(course, { changes: [], drops: ownEdits(course, other).map((e) => e.id) }).pack).toBe(c.pack);
    const bend = place(c, draftOf({ do: 'line' }, h.id), on(h, 80, 15), null, id);
    expect(plan(bend).changes.map((x) => x.target).sort()).toEqual([h.id, twin.id].sort());
  });
});

describe('every hole in the South Island’s richest and plainest courses', () => {
  it('can be described, and put back to exactly how it was', () => {
    for (const p of [wanaka, pack('christchurch-golf-club'), pack('te-anau-golf-club'), pack('otago-golf-club'), pack('cromwell-golf-club')]) {
      const c = start(p);
      for (const h of c.pack.holes) {
        expect(aboutHole(c, h, m)).toHaveLength(8);
        expect(ownEdits(c, h)).toEqual([]);
        inOrder(h, shapesOf(c, h, 'bunker'));
      }
      const h = c.pack.holes[0]!;
      const changed = saved(c, join(save({ field: 'number', target: h.id, value: 99 }), save({ field: 'line', target: h.id, value: [h.line[0]!, h.green.centre] })));
      const now = changed.pack.holes.find((x) => x.id === h.id)!;
      const back = saved(changed, { changes: [], drops: ownEdits(changed, now).map((e) => e.id) });
      expect(back.pack).toBe(p);
    }
  });
});
