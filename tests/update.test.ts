import { describe, expect, it } from 'vitest';
import { isChange } from '../src/course/check.ts';
import { addHoleChange, buildCourse, linksAsMapped } from '../src/course/edits.ts';
import { editId, type Change, type Course, type CourseEdit } from '../src/course/mine.ts';
import type { CoursePack, FeatureKind, Geometry, Hole } from '../src/course/types.ts';
import { orphanChoices, stamp, type Choice } from '../src/course/update.ts';
import { distanceM, localFrame, type LngLat, type XY } from '../src/geo/geo.ts';
import { packIds, readPack } from './packs.ts';

const map1 = readPack('wanaka-golf-club');
let clock = 1000;
const save = (pack: CoursePack, ...changes: Change[]): CourseEdit[] => {
  const updatedAt = (clock += 1000);
  return changes.map((c) => ({ ...c, id: editId(pack.id, c), courseId: pack.id, updatedAt, was: stamp(pack, c) }));
};
/** The same course from newer map data. */
const update = (from: CoursePack, change: (p: CoursePack) => void): CoursePack => {
  const p = structuredClone(from);
  p.osmTimestamp = `2027-0${++updates}-01T00:00:00Z`;
  change(p);
  const { links, ambiguous } = linksAsMapped(p);
  p.holes = p.holes.map((h) => ({ ...h, ...links.get(h.id)!, issues: [...links.get(h.id)!.issues, ...h.issues.filter((i) => i.startsWith('no-') && !i.includes('outline'))] }));
  p.ambiguous = ambiguous;
  return p;
};
let updates = 0;
/** What the app does with an answer. */
const answer = (c: Course, choice: Choice): Course => {
  expect(choice.save.every(isChange)).toBe(true);
  const saved = save(c.original, ...choice.save);
  const gone = new Set([...choice.drop, ...saved.map((e) => e.id)]);
  return buildCourse(c.original, [...c.edits.filter((e) => !gone.has(e.id)), ...saved], c.cards);
};
const num = (c: { pack: CoursePack }, n: number): Hole => c.pack.holes.find((h) => h.number === n)!;
const h7 = map1.holes.find((h) => h.number === 7)!;
const step = (p: LngLat, x: number, y: number): LngLat => localFrame(p).toLngLat([x, y]);
const square = (p: LngLat, r: number): Geometry => {
  const s: XY[] = [[-r, -r], [r, -r], [r, r], [-r, r], [-r, -r]];
  return { type: 'Polygon', coordinates: [s.map(localFrame(p).toLngLat)] };
};
const shape = (target: string, kind: FeatureKind, geometry: Geometry): Change => ({ field: 'shape', target, value: { kind, geometry } });
const shiftOutline = (g: Geometry, x: number, y: number): Geometry => ({ type: 'Polygon', coordinates: (g as { coordinates: LngLat[][] }).coordinates.map((r) => r.map((p) => step(p, x, y))) });
const feature = (p: CoursePack, id: string) => p.features.find((x) => x.id === id)!;
/** Nothing left to ask, now or the next time. */
const settled = (c: Course): void => {
  expect(orphanChoices(c)).toEqual([]);
  const later = update(c.original, () => undefined);
  expect(orphanChoices(buildCourse(later, c.edits, []))).toEqual([]);
};

const greenMoved: Change = { field: 'green', target: h7.id, value: { centre: step(h7.green.centre, 50, 0), front: null, back: null } };

describe('when the map is updated', () => {
  it('asks nothing if the things the player changed are as they were', () => {
    const edits = save(
      map1,
      greenMoved,
      { field: 'number', target: map1.holes[2]!.id, value: 19 },
      { field: 'line', target: map1.holes[3]!.id, value: [step(map1.holes[3]!.line[0]!, 9, 9), ...map1.holes[3]!.line.slice(1)] },
      { field: 'hole', target: map1.holes[17]!.id, value: null },
      { field: 'shape', target: map1.holes[0]!.bunkerIds[0]!, value: null },
      shape('user:b', 'bunker', square(step(h7.green.centre, 0, 60), 4)),
    );
    const map2 = update(map1, (p) => {
      // A mapper nudged the green by half a metre, and redrew something else.
      feature(p, h7.green.featureId!).geometry = shiftOutline(feature(p, h7.green.featureId!).geometry, 0.5, 0);
      p.features = p.features.filter((x) => x.kind !== 'tree');
    });
    const c = buildCourse(map2, edits, []);
    expect(c.orphans).toEqual([]);
    expect(num(c, 7).green.centre).toEqual(greenMoved.value && (greenMoved as { value: { centre: LngLat } }).value.centre);
  });

  it('asks when the green the player moved has a new one on the map', () => {
    const map2 = update(map1, (p) => {
      feature(p, h7.green.featureId!).geometry = shiftOutline(feature(p, h7.green.featureId!).geometry, 0, 20);
    });
    const c = buildCourse(map2, save(map1, greenMoved), []);
    const [q, ...more] = orphanChoices(c);
    expect(more).toEqual([]);
    expect(q).toMatchObject({ hole: 7, text: 'You moved the green on hole 7, but the map now has a new one.', mine: { label: 'Keep mine' }, map: { label: 'Use the map’s' } });
    // Theirs stays until they answer.
    expect(num(c, 7).green.source).toBe('user');
    const mine = answer(c, q!.mine!);
    expect(num(mine, 7).green.source).toBe('user');
    settled(mine);
    const theirs = answer(c, q!.map);
    expect(theirs.edits).toEqual([]);
    expect(theirs.pack).toBe(map2);
  });

  it('asks nothing when the map has caught up with the player', () => {
    const map2 = update(map1, (p) => {
      feature(p, h7.green.featureId!).geometry = shiftOutline(feature(p, h7.green.featureId!).geometry, 50, 1);
      num({ pack: p }, 7).line.splice(-1, 1, step(h7.green.centre, 50, 0));
    });
    expect(buildCourse(map2, save(map1, greenMoved), []).orphans).toEqual([]);
  });

  it('asks once about a hole that was drawn again, and moves every change across', () => {
    const map2 = update(map1, (p) => {
      num({ pack: p }, 7).id = 'osm:w999';
    });
    const spot: Change = { field: 'tee', target: h7.id, key: 'white', value: { name: 'White', colour: 'white', point: h7.line[0]!, accuracyM: null } };
    const c = buildCourse(map2, save(map1, greenMoved, spot), []);
    expect(c.orphans).toHaveLength(2);
    expect(c.pack).toBe(map2);
    const qs = orphanChoices(c);
    expect(qs.map((q) => q.text)).toEqual(['Hole 7 has been drawn again on the map. You had changed its green and the white tee.']);
    const mine = answer(c, qs[0]!.mine!);
    expect(num(mine, 7).id).toBe('osm:w999');
    expect(num(mine, 7).green.source).toBe('user');
    expect(mine.teeSpots['osm:w999']).toHaveLength(1);
    settled(mine);
    expect(answer(c, qs[0]!.map).pack).toBe(map2);
  });

  it('can keep a hole that has gone from the map', () => {
    const map2 = update(map1, (p) => {
      p.holes = p.holes.filter((h) => h.number !== 7);
    });
    const c = buildCourse(map2, save(map1, greenMoved), []);
    const [q] = orphanChoices(c);
    expect(q!.text).toBe('Hole 7 has gone from the map. You had changed its green.');
    const mine = answer(c, q!.mine!);
    expect(num(mine, 7)).toMatchObject({ source: 'user', green: { source: 'user' } });
    expect(mine.pack.loops[0]!.holeIds).toHaveLength(18);
    expect(distanceM(num(mine, 7).line[0]!, h7.line[0]!)).toBeLessThan(0.1);
    settled(mine);
    settled(answer(c, q!.map));
  });

  it('asks about shapes that were redrawn, renamed or removed', () => {
    const [redrawn, renamed, removed, both] = map1.features.filter((x) => x.kind === 'bunker').slice(0, 4).map((x) => x.id) as [string, string, string, string];
    const nudge = (id: string): Change => shape(id, 'bunker', shiftOutline(feature(map1, id).geometry, 6, 0));
    const edits = save(map1, nudge(redrawn), nudge(renamed), nudge(removed), { field: 'shape', target: both, value: null });
    const map2 = update(map1, (p) => {
      feature(p, redrawn).geometry = shiftOutline(feature(p, redrawn).geometry, 0, 9);
      feature(p, renamed).geometry = shiftOutline(feature(p, renamed).geometry, 5, 0);
      feature(p, renamed).id = 'osm:w998';
      p.features = p.features.filter((x) => x.id !== removed && x.id !== both);
    });
    const c = buildCourse(map2, edits, []);
    const qs = orphanChoices(c);
    expect(qs.map((q) => q.text.replace(/ on hole \d+/, '')).sort()).toEqual([
      'You changed a bunker, and the map has drawn it again since.',
      'You changed a bunker, but it has gone from the map.',
      'You changed a bunker, but the map now draws it differently.',
    ]);
    const n = c.pack.features.filter((x) => x.kind === 'bunker').length;
    let mine = c;
    for (const q of qs) mine = answer(mine, q.mine!);
    expect(mine.pack.features.filter((x) => x.kind === 'bunker')).toHaveLength(n + 1);
    settled(mine);
    let theirs = c;
    for (const q of qs) theirs = answer(theirs, q.map);
    expect(theirs.pack).toBe(map2);
  });

  it('asks before a bunker taken off comes back', () => {
    const id = h7.bunkerIds[0] ?? map1.features.find((x) => x.kind === 'bunker')!.id;
    const map2 = update(map1, (p) => {
      feature(p, id).geometry = shiftOutline(feature(p, id).geometry, 0, 12);
    });
    const c = buildCourse(map2, save(map1, { field: 'shape', target: id, value: null }), []);
    const [q] = orphanChoices(c);
    expect(q!.text).toMatch(/^You took off a bunker( on hole \d+)?, but the map has changed it since\.$/);
    expect([q!.mine!.label, q!.map.label]).toEqual(['Leave it off', 'Put it back']);
    settled(answer(c, q!.mine!));
  });

  it('asks when the map gains something the player had drawn, and shows only theirs until then', () => {
    const empty = readPack('castle-hill-golf-course-9-hole-rustic');
    const tee = empty.centre;
    const green = step(tee, 0, 250);
    const edits = save(empty, addHoleChange(1, tee, green, 'user:1'), shape('user:b', 'bunker', square(step(green, 12, 0), 4)));
    const map2 = update(empty, (p) => {
      const like = structuredClone(map1.holes[0]!);
      p.holes = [{ ...like, id: 'osm:w1', number: 1, line: [step(tee, 4, 4), step(green, 3, 0)] }];
      p.features = [
        { id: 'osm:w2', kind: 'bunker', geometry: square(step(green, 13, 1), 4) },
        { id: 'osm:w3', kind: 'green', geometry: square(green, 8) },
      ];
    });
    const c = buildCourse(map2, edits, []);
    expect(c.pack.holes.map((h) => h.id)).toEqual(['user:1']);
    expect(c.pack.features.map((x) => x.id)).toEqual(['user:b', 'osm:w3']);
    const qs = orphanChoices(c);
    expect(qs.map((q) => q.text).sort()).toEqual(['You added hole 1, and now the map has it too.', 'You drew a bunker on hole 1, and now the map has one there too.']);
    const [hole, bunker] = [qs.find((q) => q.text.includes('added'))!, qs.find((q) => q.text.includes('drew'))!];
    const mine = answer(answer(c, hole.mine!), bunker.mine!);
    expect(mine.pack.holes.map((h) => h.id)).toEqual(['user:1']);
    settled(mine);
    const both = answer(c, hole.both!);
    expect(both.pack.holes).toHaveLength(2);
    const theirs = answer(answer(c, hole.map), bunker.map);
    expect(theirs.pack).toBe(map2);
  });

  it('does not ask about something drawn over what was already there', () => {
    const b = map1.features.find((x) => x.kind === 'bunker')!;
    const c = buildCourse(update(map1, () => undefined), save(map1, shape('user:b', 'bunker', b.geometry)), []);
    expect(c.orphans).toEqual([]);
  });

  it('follows a hole whose id changes because the map learns it is played twice', () => {
    const p = readPack('gibbston-valley-golf-club');
    const a = p.holes.find((h) => h.number === 3)!;
    const single = update(p, (x) => {
      x.holes = x.holes.filter((h) => (h.number ?? 99) < 10).map((h) => ({ ...h, id: h.id.split('#')[0]! }));
    });
    const green: Change = { field: 'green', target: a.id, value: { centre: step(a.green.centre, 3, 0), front: null, back: null } };
    const c = buildCourse(single, save(p, green), []);
    expect(c.orphans).toEqual([]);
    expect(num(c, 3).green.source).toBe('user');
    const back = buildCourse(p, save(single, { ...green, target: a.id.split('#')[0]! }), []);
    expect(back.orphans).toEqual([]);
    expect(num(back, 3).green.source).toBe('user');
    expect(num(back, 12).green.source).toBeUndefined();
  });

  it('asks when the player’s number and the map’s new one differ', () => {
    const map2 = update(map1, (p) => {
      num({ pack: p }, 7).number = 9;
      p.holes.find((h) => h.number === 9 && h.id !== h7.id)!.number = 7;
    });
    const c = buildCourse(map2, save(map1, { field: 'number', target: h7.id, value: 8 }), []);
    expect(orphanChoices(c).map((q) => q.text)).toEqual(['You changed the number of hole 7 to 8, but the map now says 9.']);
    expect(buildCourse(map2, save(map1, { field: 'number', target: h7.id, value: 9 }), []).orphans).toEqual([]);
  });

  it('never breaks on changes to a course that has nothing in common, and offers a way out of each', () => {
    for (const other of packIds.filter((_, i) => i % 20 === 0).map(readPack)) {
      const bunker = map1.features.find((x) => x.kind === 'bunker')!;
      const edits = save(map1, greenMoved, { field: 'number', target: h7.id, value: 3 }, shape(bunker.id, 'bunker', bunker.geometry), { field: 'line', target: 'user:lost', value: h7.line });
      const old = edits.map(({ was: _, ...e }) => e as CourseEdit);
      for (const list of [edits, old]) {
        let c = buildCourse(other, list, []);
        expect(orphanChoices(c)).toHaveLength(3);
        for (const q of orphanChoices(c)) c = answer(c, q.map);
        expect(c.edits).toEqual([]);
        c = buildCourse(other, list, []);
        for (const q of orphanChoices(c)) if (q.mine) c = answer(c, q.mine);
        expect(orphanChoices(c).every((q) => !q.mine)).toBe(true);
      }
    }
  });
});
