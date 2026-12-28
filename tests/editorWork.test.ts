/** What a player has done on a course has to survive files from other people, new maps, and their own Undo. */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { isCourseEdit } from '../src/course/check.ts';
import { removeHole, removeShape, save as set, sideOf, stepFor, type Plan, type Step } from '../src/course/draw.ts';
import { buildCourse, linksAsMapped } from '../src/course/edits.ts';
import { toGreen } from '../src/course/measure.ts';
import { editId, isMine, mapLine, type Change, type Course, type CourseEdit } from '../src/course/mine.ts';
import { exportCourse, readShared } from '../src/course/share.ts';
import type { CoursePack, Geometry, Hole } from '../src/course/types.ts';
import { orphanChoices, stamp } from '../src/course/update.ts';
import { distanceM, localFrame, type LngLat } from '../src/geo/geo.ts';
import { dropEdits, getCourse, saveEdits } from '../src/store/courses.ts';
import { db } from '../src/store/db.ts';
import { onHole, ownEdits, sameAs, teesOf } from '../src/ui/courses/edit/about.ts';
import { draftOf, movesPoints, place, pointsOf, type Draft, type Tool } from '../src/ui/courses/edit/tools.ts';
import { restore } from '../src/ui/courses/edit/visit.ts';
import { readPack } from './packs.ts';

const wanaka = readPack('wanaka-golf-club');
const castleHill = readPack('castle-hill-golf-course-9-hole-rustic');
/** A nine played twice, so the 3rd and the 12th are one line on the map. */
const twice = readPack('gibbston-valley-golf-club');

let clock = 1000;
/** Saves the way the store does. */
function commit(c: Course, p: Plan, again = false): Course {
  const s = stepFor(c.id, c.edits, p, '', null, (clock += 1000), again);
  if (!s) return c;
  const edits = new Map(c.edits.map((e) => [e.id, e]));
  for (const [id, e] of Object.entries(s.after)) {
    const old = edits.get(id);
    if (e) edits.set(id, { ...e, updatedAt: old && JSON.stringify(old.value) === JSON.stringify(e.value) ? old.updatedAt : e.updatedAt, was: stamp(c.original, e) } as CourseEdit);
    else edits.delete(id);
  }
  return buildCourse(c.original, [...edits.values()], c.cards);
}
const start = (p: CoursePack, ...changes: Change[]): Course => commit(buildCourse(p, [], []), set(...changes));
const take = (c: Course, changes: Change[]): Course => commit(c, set(...changes));
const step = (p: LngLat, x: number, y: number): LngLat => localFrame(p).toLngLat([x, y]);
const square = (p: LngLat, r: number): Geometry => ({ type: 'Polygon', coordinates: [[[-r, -r], [r, -r], [r, r], [-r, r], [-r, -r]].map(([x, y]) => step(p, x!, y!))] });
const no = (c: { pack: CoursePack }, n: number): Hole => c.pack.holes.find((h) => h.number === n)!;
const greenAt = (h: Hole, x: number, y = 0): Change => ({ field: 'green', target: h.id, value: { centre: step(h.green.centre, x, y), front: null, back: null } });
const fields = (l: Change[]) => l.map((c) => [c.field, c.target]);
const plain = (text: string): string => JSON.stringify({ ...(JSON.parse(text) as object), golfCaddie: undefined });

describe('a file from another player', () => {
  const [third, twelfth] = [no({ pack: twice }, 3), no({ pack: twice }, 12)];
  const h = no({ pack: wanaka }, 5);
  /** Only what the player has to say yes to. */
  const asks = (mine: Course, ...theirs: Change[]): unknown[] => {
    const got = readShared(exportCourse(start(mine.original, ...theirs), 'mine'), mine);
    expect(got.changes).toEqual([]);
    return fields(got.replacing.changes);
  };
  it('asks before moving a green that the player moved from the other hole on that line', () => {
    expect(asks(start(twice, greenAt(third, 20)), greenAt(twelfth, -20))).toEqual([['green', twelfth.id]]);
  });
  it('asks before changing a hole the player drew, even where they changed another part of it', () => {
    const drawn: Change = { field: 'hole', target: 'user:1', value: { number: 19, line: [wanaka.centre, step(wanaka.centre, 0, 200)] } };
    const line: Change = { field: 'line', target: 'user:1', value: [step(wanaka.centre, 60, 0), step(wanaka.centre, 60, 200)] };
    const number: Change = { field: 'number', target: 'user:1', value: 20 };
    expect(asks(start(wanaka, drawn), drawn, line, number)).toEqual([['number', 'user:1'], ['line', 'user:1']].sort());
  });
  it('asks before a whole hole takes the place of the player’s number', () => {
    expect(asks(start(wanaka, { field: 'number', target: h.id, value: 19 }), { field: 'hole', target: h.id, value: { number: 7, line: h.line } })).toEqual([['hole', h.id]]);
  });
  it('asks before a green outline moves the middle that the player placed', () => {
    const outline: Change = { field: 'shape', target: h.green.featureId!, value: { kind: 'green', geometry: square(step(h.green.centre, -20, 0), 8) } };
    expect(asks(start(wanaka, greenAt(h, 5)), outline)).toEqual([['shape', h.green.featureId]]);
    // One around that spot changes nothing the player did.
    const around: Change = { ...outline, value: { kind: 'green', geometry: square(step(h.green.centre, 5, 0), 12) } };
    expect(readShared(exportCourse(start(wanaka, around), 'mine'), start(wanaka, greenAt(h, 5))).replacing.changes).toEqual([]);
  });
  it('asks when the map has given the thing the player changed a new id since', () => {
    const b = wanaka.features.find((x) => x.kind === 'bunker')!;
    const mine = start(wanaka, { field: 'shape', target: b.id, value: { kind: 'bunker', geometry: square(step(h.green.centre, 60, 0), 3) } });
    const newer = structuredClone(wanaka);
    newer.features.find((x) => x.id === b.id)!.id = `${b.id}/2`;
    const theirs = exportCourse(start(newer, { field: 'shape', target: `${b.id}/2`, value: { kind: 'bunker', geometry: square(step(h.green.centre, 90, 0), 3) } }), 'mine');
    const got = readShared(theirs, buildCourse(newer, mine.edits, []));
    expect([fields(got.changes), fields(got.replacing.changes)]).toEqual([[], [['shape', `${b.id}/2`]]]);
  });
  it('knows a tee by its name, however the file writes its key', () => {
    const tee = (x: number): Change => ({ field: 'tee', target: h.id, key: 'white', value: { name: 'White', colour: 'white', point: step(h.line[0]!, x, 0), accuracyM: null } });
    const text = exportCourse(start(wanaka, tee(5)), 'mine').replace('"key":"white"', '"key":"WHITE "');
    expect(fields(readShared(text, start(wanaka, tee(0))).replacing.changes)).toEqual([['tee', h.id]]);
  });
  it('never saves what would make the player’s next backup unreadable', () => {
    const tee: Change = { field: 'tee', target: h.id, key: 'white', value: { name: 'White', colour: 'white', point: h.line[0]!, accuracyM: null } };
    const text = exportCourse(start(wanaka, tee), 'mine');
    expect(() => readShared(text.replace('"name":"White","colour"', '"name":"\\u202e","colour"'), start(wanaka))).toThrow('damaged');
    const many = Array.from({ length: 4999 }, (_, i): LngLat => step(h.green.centre, 9 * Math.cos(i / 800), 9 * Math.sin(i / 800)));
    const big = exportCourse(start(wanaka, { field: 'shape', target: 'user:b', value: { kind: 'bunker', geometry: { type: 'Polygon', coordinates: [many] } } }), 'mine');
    expect(() => readShared(big, start(wanaka))).toThrow('damaged');
  });
});

describe('a file from another map tool', () => {
  const tee = castleHill.centre;
  const green = step(tee, 0, 300);
  const thing = (properties: object, geometry: object) => ({ type: 'Feature', properties, geometry });
  it('marks tees and greens on holes that come in the same file, and has nothing more to give the second time', () => {
    const text = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        thing({ golf: 'tee', tee: 'blue', ref: '1' }, { type: 'Point', coordinates: step(tee, 4, 2) }),
        thing({ role: 'green front', hole: 'user:x', ref: '1' }, { type: 'Point', coordinates: step(green, 0, -9) }),
        { ...thing({ golf: 'hole', ref: '1' }, { type: 'LineString', coordinates: [tee, green] }), id: 'user:x' },
      ],
    });
    const got = readShared(text, start(castleHill));
    expect([got.words, got.ignored]).toEqual([['Adds hole 1', 'Sets the green on hole 1', 'Marks 1 tee'], []]);
    const now = take(start(castleHill), got.changes);
    expect(distanceM(no(now, 1).green.front!, step(green, 0, -9))).toBeLessThan(0.1);
    expect(Object.values(now.teeSpots).flat().map((t) => t.name)).toEqual(['Blue']);
    expect(readShared(text, now)).toMatchObject({ changes: [], words: [], ignored: [], replacing: { changes: [] } });
  });
  it('doesn’t bring back what the player took off, or undo what they moved, just because the map has it', () => {
    const map = plain(exportCourse(start(wanaka)));
    const h = no({ pack: wanaka }, 7);
    const mine = start(wanaka, { field: 'hole', target: no({ pack: wanaka }, 18).id, value: null }, { field: 'shape', target: h.bunkerIds[0] ?? h.fairwayIds[0]!, value: null }, { field: 'number', target: h.id, value: 19 }, greenAt(h, 30));
    expect(readShared(map, mine)).toMatchObject({ changes: [], replacing: { changes: [] } });
    // Changed by someone since, so it is worth asking about.
    const theirs = plain(exportCourse(start(wanaka, { field: 'line', target: no({ pack: wanaka }, 18).id, value: [step(no({ pack: wanaka }, 18).line[0]!, 30, 0), no({ pack: wanaka }, 18).line.at(-1)!] })));
    const got = readShared(theirs, mine);
    expect([got.words, got.replacing.words]).toEqual([[], ['Puts back hole 18']]);
  });
  it('is turned away when it holds more than a course could', () => {
    const features = Array.from({ length: 5200 }, (_, i) => thing({ golf: 'bunker' }, square(step(tee, (i % 80) * 12, Math.floor(i / 80) * 12), 2)));
    expect(() => readShared(JSON.stringify({ type: 'FeatureCollection', features }), start(castleHill))).toThrow('too big');
  });
});

describe('two holes on one line', () => {
  const c = start(twice);
  const [third, twelfth] = [no(c, 3), no(c, 12)];
  it('keeps the green for the one that is left', () => {
    const mine = start(twice, greenAt(third, 20));
    const gone = commit(mine, removeHole(twice.id, mine.edits, third.id, true));
    expect(no(gone, 12)).toEqual(no(mine, 12));
    expect(no(gone, 3)).toBeUndefined();
    const both = commit(gone, removeHole(twice.id, gone.edits, twelfth.id));
    expect(both.edits.map((e) => [e.field, e.value])).toEqual([['hole', null], ['hole', null]]);
  });
  it('goes back to the map on both when a line changed on one is put back', () => {
    const o = place(c, { ...draftOf({ do: 'line' }, third.id), picked: third.line.length - 1 }, step(third.green.centre, 25, 0), null, () => 'x');
    const moved = commit(c, 'plan' in o ? o.plan : set());
    expect(no(moved, 12).line).not.toEqual(twelfth.line);
    expect(commit(moved, { changes: [], drops: ownEdits(moved, no(moved, 3)).flatMap((e) => sameAs(moved, e)) }).pack).toBe(twice);
  });
  it('measures to the same front and back from either', () => {
    const mine = start(twice, { field: 'green', target: third.id, value: { centre: third.green.centre, front: third.green.front, back: step(third.green.centre, 5, 5) } });
    expect(toGreen(mine, no(mine, 12), third.line[0]!)).toEqual(toGreen(mine, no(mine, 3), third.line[0]!));
  });
  it('still finds a hole’s changes after the map splits its line in two', () => {
    const id = mapLine(third.id);
    const single = { ...twice, holes: twice.holes.filter((h) => h.number! < 10).map((h) => ({ ...h, id: mapLine(h.id) })) };
    const mine = start(single, { field: 'tee', target: id, key: 'red', value: { name: 'Red', colour: 'red', point: third.line[0]!, accuracyM: null } });
    const now = buildCourse(twice, mine.edits, []);
    expect(teesOf(now, no(now, 3)).some((t) => t.spot)).toBe(true);
    expect(now.edits.filter((e) => onHole(now, e, third.id))).toHaveLength(1);
    expect(now.edits.filter((e) => onHole(now, e, twelfth.id))).toHaveLength(0);
    expect(ownEdits(now, no(now, 3))).toHaveLength(1);
  });
});

describe('the edges of a green that moves', () => {
  const c = start(wanaka);
  const h = no(c, 5);
  const f = localFrame(h.green.centre);
  const [x, y] = f.toXY(h.line.at(-2)!);
  /** Metres short of the green as the map has it. */
  const short = (m: number): LngLat => f.toLngLat([(x * m) / Math.hypot(x, y), (y * m) / Math.hypot(x, y)]);
  const press = (on: Course, tool: Tool, spot: LngLat, more: Partial<Draft> = {}): Course => {
    const o = place(on, { ...draftOf(tool, h.id), ...more }, spot, null, () => 'x');
    if (!('plan' in o)) throw new Error(JSON.stringify(o));
    return commit(on, o.plan);
  };
  const inTurn = (on: Course): boolean => {
    const g = toGreen(on, no(on, 5), short(150));
    return (g.front ?? -Infinity) < g.centre && g.centre < (g.back ?? Infinity);
  };
  const edged = press(press(c, { do: 'front' }, short(8)), { do: 'back' }, short(-8));
  it('never puts the front past the middle', () => {
    expect(inTurn(edged)).toBe(true);
    const moved = press(edged, { do: 'middle' }, short(12));
    expect(inTurn(moved)).toBe(true);
    expect(no(moved, 5).green.back).toEqual(no(edged, 5).green.back);
    // A small move keeps both.
    const nudged = press(edged, { do: 'middle' }, short(2));
    expect([no(nudged, 5).green.front, no(nudged, 5).green.back]).toEqual([no(edged, 5).green.front, no(edged, 5).green.back]);
  });
  it('are dropped when the end of the hole line goes somewhere else', () => {
    const moved = press(edged, { do: 'line' }, short(50), { picked: h.line.length - 1 });
    expect(inTurn(moved)).toBe(true);
    expect(no(moved, 5).green).toMatchObject({ front: null, back: null });
  });
});

it('keeps the number and the bends of a hole when the player keeps theirs', async () => {
  const tee = castleHill.centre;
  const green = step(tee, 0, 250);
  const open = async (): Promise<Course> => (await getCourse(castleHill.id))!;
  await db.packs.put({ id: castleHill.id, pack: castleHill });
  await open();
  await saveEdits(castleHill.id, [{ field: 'hole', target: 'user:1', value: { number: 1, line: [tee, green] } }]);
  await new Promise((r) => setTimeout(r, 5));
  await saveEdits(castleHill.id, [{ field: 'number', target: 'user:1', value: 4 }, { field: 'line', target: 'user:1', value: [tee, step(tee, 30, 120), green] }]);
  const newer: CoursePack = { ...castleHill, osmTimestamp: '2031-01-01T00:00:00Z', holes: [{ ...structuredClone(no({ pack: wanaka }, 1)), id: 'osm:w1', number: 4, line: [tee, green], teeIds: [], bunkerIds: [], fairwayIds: [], waterIds: [] }] };
  await db.packs.put({ id: castleHill.id, pack: newer });
  const [q] = orphanChoices(await open());
  await new Promise((r) => setTimeout(r, 5));
  expect(q!.text).toBe('You added hole 4, and now the map has it too.');
  await saveEdits(castleHill.id, q!.mine!.save);
  await dropEdits(q!.mine!.drop);
  const now = await open();
  expect(orphanChoices(now)).toEqual([]);
  expect(now.pack.holes.map((h) => [h.id, h.number, h.line.length])).toEqual([['user:1', 4, 3]]);
  // And it doesn't ask again the next time.
  expect(orphanChoices(buildCourse({ ...newer, osmTimestamp: '2032-01-01T00:00:00Z' }, now.edits, []))).toEqual([]);
});

it('goes back to exactly how it was, with the green’s middle still later than its outline', async () => {
  const h = no({ pack: wanaka }, 5);
  const target = h.green.featureId!;
  const outline = (x: number): Change => ({ field: 'shape', target, value: { kind: 'green', geometry: square(step(h.green.centre, x, 0), 8) } });
  const at = (updatedAt: number, c: Change): CourseEdit => ({ ...c, id: editId(wanaka.id, c), courseId: wanaka.id, updatedAt, was: stamp(wanaka, c) });
  const middle = at(2000, greenAt(h, 14));
  const [old, moved] = [at(1000, outline(0)), at(3000, outline(-20))];
  await db.packs.put({ id: wanaka.id, pack: wanaka });
  await db.courseEdits.bulkPut([middle, moved]);
  await restore({ label: 'Point moved', hole: null, before: { [old.id]: old }, after: { [old.id]: moved } }, 'before');
  const now = (await getCourse(wanaka.id))!;
  expect(no(now, 5).green.centre).toEqual((middle.value as { centre: LngLat }).centre);
});

// ---- At random ----

let seed = 7;
const r = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)]!;
let ids = 0;
/** One thing a player might do, as the buttons would do it. Null when it was refused. */
function anything(c: Course): { plan: Plan; label: string } | null {
  const h = c.pack.holes.length ? pick(c.pack.holes) : null;
  const x = r();
  const draw = (t: Tool, near: LngLat): { plan: Plan; label: string } | null => {
    let d = draftOf(t, t.do === 'hole' ? null : h!.id);
    for (let i = 0; i < 8; i++) {
      const { points } = pointsOf(c, d);
      if (movesPoints(t)) {
        d = { ...d, picked: r() < 0.3 ? null : Math.floor(r() * points.length) };
        near = points[d.picked ?? 0]!;
      }
      const reach = t.do === 'hole' ? 500 : 16;
      const o = place(c, d, step(near, (r() - 0.5) * reach, (r() - 0.5) * reach), null, () => `n${++ids}`);
      if ('plan' in o) return { plan: o.plan, label: `${o.label} (${h?.number})` };
      if ('draft' in o) d = o.draft;
    }
    return null;
  };
  if (!h || x < 0.1) return draw({ do: 'hole', number: 1 + Math.floor(r() * 19) }, c.pack.centre);
  if (x < 0.18) return { plan: removeHole(c.id, c.edits, h.id, c.pack.holes.some((y) => y !== h && mapLine(y.id) === mapLine(h.id))), label: `delete ${h.number}` };
  if (x < 0.28) {
    const o = pick(c.pack.holes);
    return o === h ? null : { plan: set({ field: 'number', target: h.id, value: o.number }, { field: 'number', target: o.id, value: h.number }), label: `swap ${h.number} and ${o.number}` };
  }
  if (x < 0.34 && h.bunkerIds.length) return { plan: removeShape(c.edits, pick(h.bunkerIds)), label: 'bunker off' };
  if (x < 0.38 && h.green.featureId) return { plan: removeShape(c.edits, h.green.featureId), label: 'green off' };
  const g = h.green.featureId;
  const t = pick<Tool>([{ do: 'tee', name: 'Red', colour: 'red' }, { do: 'start' }, { do: 'middle' }, { do: 'middle' }, { do: 'front' }, { do: 'back' }, { do: 'line' }, { do: 'round', kind: 'green' }, { do: 'round', kind: 'bunker' }, ...(g ? [{ do: 'reshape', kind: 'green', id: g } as const] : [])]);
  return draw(t, t.do === 'start' || t.do === 'tee' ? h.line[0]! : h.green.centre);
}
const some = (c: Course, n: number, log: string[]): Course => {
  for (let i = 0; i < n; i++) {
    const a = anything(c);
    if (!a) continue;
    log.push(a.label);
    c = commit(c, a.plan);
  }
  return c;
};
const seen = (c: Course): string => JSON.stringify([c.pack.holes, c.pack.features, c.pack.loops, c.teeSpots]);

describe('random work', () => {
  it.each([[wanaka, 3], [twice, 7], [castleHill, 40]])('can be undone and done again, one step at a time: $id', (pack, rounds) => {
    for (let k = 0; k < rounds; k++) {
      let c = start(pack);
      const log: string[] = [];
      const done: { s: Step; before: string; after: string }[] = [];
      const undone: typeof done = [];
      const go = (s: Step, to: 'before' | 'after') => {
        const { changes, drops } = sideOf(s, to);
        const gone = new Set([...drops, ...changes.map((e) => e.id)]);
        c = buildCourse(pack, [...c.edits.filter((e) => !gone.has(e.id)), ...changes], []);
      };
      for (let i = 0; i < 40; i++) {
        const x = r();
        const last = x < 0.3 ? done.pop() : x < 0.42 ? undone.pop() : undefined;
        if (last) {
          go(last.s, x < 0.3 ? 'before' : 'after');
          log.push(`${x < 0.3 ? 'undo' : 'redo'} ${last.s.label}`);
          expect(seen(c) === (x < 0.3 ? last.before : last.after), log.join(' > ')).toBe(true);
          (x < 0.3 ? undone : done).push(last);
          continue;
        }
        const a = anything(c);
        const s = a && stepFor(pack.id, c.edits, a.plan, a.label, null, (clock += 1000));
        if (!s) continue;
        const before = seen(c);
        go(s, 'after');
        log.push(s.label);
        done.push({ s, before, after: seen(c) });
        undone.length = 0;
        expect(c.edits.every(isCourseEdit)).toBe(true);
      }
    }
  });

  /** What of this player's work looks different. Null where all of it is as it was. */
  function lost(mine: Course, now: Course): string | null {
    const near = (a: LngLat | null, b: LngLat | null): boolean => a === b || (!!a && !!b && distanceM(a, b) < 0.5);
    for (const e of mine.edits) {
      const [a, b] = [mine, now].map((c) => c.pack.holes.find((h) => h.id === e.target));
      if (e.field === 'shape') {
        const [x, y] = [mine, now].map((c) => c.pack.features.find((f) => f.id === e.target)?.geometry);
        if (JSON.stringify(x) !== JSON.stringify(y)) return e.id;
      } else if (!a !== !b) return e.id;
      else if (!a || !b) continue;
      else if (e.field === 'tee' && e.value && !now.teeSpots[b.id]?.some((t) => JSON.stringify(t) === JSON.stringify(e.value))) return e.id;
      else if ((e.field === 'number' || e.field === 'hole') && a.number !== b.number) return e.id;
      else if ((e.field === 'line' || e.field === 'hole') && a.line.slice(0, -1).some((p, i) => !near(p, b.line[i] ?? null))) return e.id;
      else if (e.field === 'green' && !near(a.green.centre, b.green.centre)) return e.id;
    }
    return null;
  }
  it.each([[wanaka, 10], [twice, 24], [castleHill, 60]])('is never lost to someone else’s random work: $id', (pack, rounds) => {
    for (let k = 0; k < rounds; k++) {
      const log: string[] = [];
      // Often both have loaded the same file before.
      const both = some(start(pack), k % 2 ? 3 : 0, log);
      log.push('| ME');
      const me = some(both, 5, log);
      log.push('| MATE');
      const mate = some(both, 5, log);
      const text = exportCourse(mate, k % 3 ? 'mine' : 'course');
      for (const file of k % 2 && mate.pack.holes.length ? [text, plain(text)] : [text]) {
        let got;
        try {
          got = readShared(file, me);
        } catch (e) {
          expect((e as Error).message).toBe('There’s nothing about golf in that file.');
          continue;
        }
        const now = take(me, got.changes);
        expect(lost(me, now), log.join(' > ')).toBeNull();
        expect(readShared(file, now).changes, log.join(' > ')).toEqual([]);
      }
    }
  });

  it('always comes to an end of questions when the map changes, whatever the answers', () => {
    const shift = (g: Geometry, m: number): Geometry => (g.type === 'Polygon' ? { type: g.type, coordinates: g.coordinates.map((q) => q.map((p) => step(p, m, m))) } : g);
    for (let k = 0; k < 24; k++) {
      const log: string[] = [];
      const mine = some(start(k % 3 ? twice : wanaka), 5, log);
      const map = structuredClone(mine.original);
      map.osmTimestamp = `2031-${k}`;
      for (const e of mine.edits) {
        const x = r();
        const f = map.features.find((y) => y.id === e.target);
        const h = map.holes.find((y) => y.id === e.target);
        if (isMine(e.target) && e.field === 'shape' && e.value && x < 0.6) map.features.push({ id: `osm:new${++ids}`, kind: e.value.kind, geometry: shift(e.value.geometry, 1) });
        if (isMine(e.target) && e.field === 'hole' && e.value && x < 0.6) map.holes.push({ ...structuredClone(mine.original.holes[0]!), id: `osm:new${++ids}`, number: e.value.number, line: e.value.line });
        if (f && x < 0.3) f.geometry = shift(f.geometry, 9);
        else if (f && x < 0.6) map.features = map.features.filter((y) => y !== f);
        else if (f) f.id = `osm:new${++ids}`;
        if (h && x < 0.3) h.id = `osm:new${++ids}`;
        else if (h && x < 0.5) map.holes = map.holes.filter((y) => y !== h);
        else if (h && x < 0.7) h.number = 1 + Math.floor(r() * 18);
        else if (h) h.line = h.line.map((p) => step(p, 12, 0));
      }
      const { links, ambiguous } = linksAsMapped(map);
      const pack = { ...map, ambiguous, holes: map.holes.map((h) => ({ ...h, ...links.get(h.id)! })) };
      const now = buildCourse(pack, mine.edits, []);
      for (const way of ['mine', 'map', 'both', 'any'] as const) {
        let c = now;
        for (let n = 0; orphanChoices(c).length; n++) {
          expect(n, `${way}: ${log.join(' > ')}`).toBeLessThan(30);
          const q = orphanChoices(c)[0]!;
          const a = way === 'any' ? pick([q.map, q.mine ?? q.map, q.both ?? q.map]) : (q[way] ?? q.mine ?? q.map);
          c = commit(c, { changes: a.save, drops: a.drop }, true);
          expect(c.edits.every(isCourseEdit)).toBe(true);
        }
      }
    }
  });
});
