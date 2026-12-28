import type { LngLat, LocalFrame, Polygon, XY } from '../../src/geo/geo.ts';
import {
  centroid,
  chordThrough,
  dist,
  distToPolygon,
  lineLength,
  localFrame,
  nearestOnLine,
  pointInPolygon,
} from '../../src/geo/geo.ts';
import type {
  AmbiguousAssignment,
  CourseFeature,
  FeatureKind,
  Green,
  Hole,
  HoleIssue,
  Loop,
  Sourced,
} from '../../src/course/types.ts';
import type { GolfFeature } from './facilities.ts';
import { osmId } from './osm.ts';

/** How far from the end of the hole line a green outline can be and still belong to it. */
const GREEN_REACH = 30;
const TEE_REACH = 60;
/** A tee tagged with the hole's number is believed out to here. Beyond it the tag is probably wrong. */
const TAGGED_TEE_REACH = 150;
const BUNKER_REACH = 70;
const WATER_REACH = 60;
const STREAM_REACH = 35;

/** Whole numbers only. "4;5" (two courses sharing a hole) is not a single par, so it stays missing. */
function num(v: string | undefined, min: number, max: number): number | null {
  if (v === undefined || !/^\d+$/.test(v.trim())) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
}
const fromOsm = (value: number | null): Sourced<number> => ({ value, source: value === null ? 'none' : 'osm' });

const TEE_KEY = /^(par|handicap|dist)(:9)?:([a-z_][a-z_: ]*)$/;

export function perTee(tags: Record<string, string>): Hole['byTee'] {
  const out: Hole['byTee'] = {};
  for (const [k, v] of Object.entries(tags)) {
    const m = TEE_KEY.exec(k);
    if (!m) continue;
    const tee = (out[m[3]!] ??= {});
    if (m[2]) {
      const h = m[1] === 'handicap' ? num(v, 1, 18) : null;
      if (h !== null) tee.strokeIndex9 = h;
    } else if (m[1] === 'par') {
      const p = num(v, 3, 7);
      if (p !== null) tee.par = p;
    } else if (m[1] === 'handicap') {
      const h = num(v, 1, 18);
      if (h !== null) tee.strokeIndex = h;
    } else {
      const d = Number.parseFloat(v);
      if (Number.isFinite(d)) tee.dist = d;
    }
  }
  return out;
}

const parts = (v: string | undefined): string[] => (v ?? '').split(/[;,/&]/).map((s) => s.trim()).filter(Boolean);

/**
 * Hole numbers for one line. "3;12" or "3 / 12" means a nine played twice, so the line is
 * both the 3rd and the 12th. Labels such as "6A" are not numbers and are left for the player.
 */
export function holeNumbers(tags: Record<string, string>): number[] {
  const refs = parts(tags.ref).map((p) => num(p, 1, 36));
  if (refs.length) return refs.includes(null) ? [] : (refs as number[]);
  const m = /^(?:hole\s*)?#?(\d{1,2})$/i.exec((tags.name ?? '').trim());
  const n = m ? num(m[1], 1, 36) : null;
  return n === null ? [] : [n];
}

/** The k-th value when a tag lists one per hole number, the single value when it has one, else missing. */
function valueFor(tag: string | undefined, k: number, count: number, min: number, max: number): number | null {
  const list = parts(tag);
  if (list.length === 1) return num(list[0], min, max);
  return list.length === count ? num(list[k], min, max) : null;
}

interface Area {
  id: string;
  poly: Polygon<XY>;
  centre: XY;
}

const areasOf = (features: CourseFeature[], kinds: FeatureKind[], f: LocalFrame): Area[] =>
  features.flatMap((x) => {
    if (!kinds.includes(x.kind) || x.geometry.type !== 'Polygon') return [];
    const poly = x.geometry.coordinates.map((r) => r.map(f.toXY));
    return [{ id: x.id, poly, centre: centroid(poly[0]!) }];
  });

/** Closest approach between a polygon and a line, checked at the vertices of both. */
function gap(poly: Polygon<XY>, line: XY[]): number {
  let best = Math.min(...poly[0]!.map((p) => nearestOnLine(p, line).distance));
  for (const p of line) best = Math.min(best, distToPolygon(p, poly));
  return best;
}

/** Closest approach of two lines, sampled every 5 m. */
function lineGap(a: XY[], b: XY[]): number {
  const n = Math.max(1, Math.ceil(lineLength(b) / 5));
  let best = Infinity;
  for (let i = 0; i <= n; i++) best = Math.min(best, nearestOnLine(along(b, i / n), a).distance);
  return best;
}

export interface BuiltHoles {
  holes: Hole[];
  loops: Loop[];
  ambiguous: AmbiguousAssignment[];
  /** Greens, tees, bunkers and fairways that no hole claimed. */
  unassigned: string[];
}

export function buildHoles(raw: GolfFeature[], features: CourseFeature[], centre: LngLat): BuiltHoles {
  const f = localFrame(centre);
  const greens = areasOf(features, ['green'], f);
  const tees = areasOf(features, ['tee'], f);
  const fairways = areasOf(features, ['fairway'], f);
  const bunkers = areasOf(features, ['bunker'], f);
  const waters = areasOf(features, ['water', 'water_hazard', 'lateral_water_hazard'], f);
  const teePoints = features
    .filter((x) => x.kind === 'tee' && x.geometry.type === 'Point')
    .map((x) => ({ id: x.id, centre: f.toXY(x.geometry.coordinates as LngLat) }));

  const nearest = (list: Area[], p: XY) =>
    list.map((a) => ({ a, d: distToPolygon(p, a.poly) })).sort((x, y) => x.d - y.d);

  interface Work {
    hole: Hole;
    tags: Record<string, string>;
    numbers: number[];
    line: XY[];
  }
  const work: Work[] = [];
  const ambiguous: AmbiguousAssignment[] = [];

  for (const r of raw) {
    if (r.kind !== 'hole' || r.geometry.type !== 'LineString') continue;
    const tags = r.element.tags ?? {};
    let line = r.geometry.coordinates.map(f.toXY);
    const issues: HoleIssue[] = [];
    const id = osmId(r.element);

    // A line drawn green to tee has a green at its start and a tee, not a green, at its end.
    const startGreen = nearest(greens, line[0]!)[0]?.d ?? Infinity;
    const endGreen = nearest(greens, line.at(-1)!)[0]?.d ?? Infinity;
    const startTee = nearest(tees, line[0]!)[0]?.d ?? Infinity;
    const endTee = nearest(tees, line.at(-1)!)[0]?.d ?? Infinity;
    if (startGreen <= 10 && endGreen > GREEN_REACH && endTee < startTee) {
      line = [...line].reverse();
      issues.push('line-drawn-backwards');
    }

    const end = line.at(-1)!;
    const before = line.at(-2) ?? line[0]!;
    const near = nearest(greens, end).filter((x) => x.d <= GREEN_REACH);
    const hit = near[0];
    if (hit && hit.d > 0 && near[1] && near[1].d - hit.d < 10) {
      issues.push('ambiguous-green');
      ambiguous.push({
        featureId: hit.a.id,
        kind: 'green',
        assignedTo: id,
        alternatives: near.slice(1, 3).map((x) => x.a.id),
        note: `Hole line stops ${hit.d.toFixed(0)} m from this green and ${near[1].d.toFixed(0)} m from another`,
      });
    }
    let green: Green;
    if (hit) {
      const dir: XY = [hit.a.centre[0] - before[0], hit.a.centre[1] - before[1]];
      const chord = chordThrough(hit.a.poly[0]!, hit.a.centre, dir);
      green = {
        featureId: hit.a.id,
        centre: f.toLngLat(hit.a.centre),
        front: chord ? f.toLngLat(chord.enter) : null,
        back: chord ? f.toLngLat(chord.exit) : null,
        depthM: chord ? dist(chord.enter, chord.exit) : null,
      };
    } else {
      green = { featureId: null, centre: f.toLngLat(end), front: null, back: null, depthM: null };
      issues.push('no-green-outline');
    }

    const lineLengthM = lineLength(line);
    if (lineLengthM < 50 || lineLengthM > 650) issues.push('length-implausible');

    work.push({
      line,
      tags,
      numbers: holeNumbers(tags),
      hole: {
        id,
        number: null,
        courseName: tags['golf:course:name'] ?? null,
        name: tags.name && !/^(hole\s*)?#?\d+$/i.test(tags.name.trim()) ? tags.name : null,
        par: fromOsm(null),
        strokeIndex: fromOsm(null),
        byTee: perTee(tags),
        line: line.map(f.toLngLat),
        lineLengthM,
        green,
        teeIds: [],
        fairwayIds: [],
        bunkerIds: [],
        waterIds: [],
        teeElevationM: null,
        greenElevationM: null,
        issues,
      },
    });
  }

  const claimed = new Set<string>(work.flatMap((w) => (w.hole.green.featureId ? [w.hole.green.featureId] : [])));

  // Tees: a tagged hole number wins. Otherwise the nearest hole start, though forward tees
  // may sit a little way down the line.
  const teeRefs = new Map(features.filter((x) => x.kind === 'tee').map((x) => [x.id, holeNumbers({ ref: x.tags?.ref ?? '' })]));
  for (const t of [...tees, ...teePoints]) {
    const refs = teeRefs.get(t.id) ?? [];
    const named = work.filter((w) => w.numbers.some((k) => refs.includes(k)) && nearestOnLine(t.centre, w.line).distance <= TAGGED_TEE_REACH);
    if (named.length) {
      // At a multi-course club several holes share a number, so take the closest start for each.
      for (const k of refs) {
        const owner = named.filter((w) => w.numbers.includes(k)).sort((a, b) => dist(t.centre, a.line[0]!) - dist(t.centre, b.line[0]!))[0];
        if (owner && !owner.hole.teeIds.includes(t.id)) owner.hole.teeIds.push(t.id);
      }
      claimed.add(t.id);
      continue;
    }
    const ranked = work
      .map((w) => {
        const n = nearestOnLine(t.centre, w.line);
        const early = n.along <= Math.max(TEE_REACH, w.hole.lineLengthM * 0.35);
        return { w, d: Math.min(dist(t.centre, w.line[0]!), early ? n.distance : Infinity) };
      })
      .filter((x) => x.d <= TEE_REACH)
      .sort((a, b) => a.d - b.d);
    const best = ranked[0];
    if (!best) continue;
    best.w.hole.teeIds.push(t.id);
    claimed.add(t.id);
    // Two holes sharing one tee block, or the same tee used on both loops of a nine.
    for (const other of ranked.slice(1)) {
      const shared = dist(other.w.line[0]!, best.w.line[0]!) < 5;
      if (shared) other.w.hole.teeIds.push(t.id);
      else if (other.d - best.d < 10) {
        ambiguous.push({
          featureId: t.id,
          kind: 'tee',
          assignedTo: best.w.hole.id,
          alternatives: [other.w.hole.id],
          note: `Tee is ${best.d.toFixed(0)} m from one hole and ${other.d.toFixed(0)} m from another`,
        });
      }
    }
  }
  for (const w of work) if (!w.hole.teeIds.length) w.hole.issues.push('no-tee-outline');

  // Fairways: every hole whose line runs across one. Shared fairways keep all their holes.
  for (const a of fairways) {
    const users = work.filter((w) => {
      const n = 20;
      for (let i = 1; i < n; i++) if (pointInPolygon(along(w.line, i / n), a.poly)) return true;
      return false;
    });
    if (users.length) claimed.add(a.id);
    for (const w of users) w.hole.fairwayIds.push(a.id);
  }

  const hazards = (list: Area[], kind: FeatureKind, reach: number, key: 'bunkerIds' | 'waterIds') => {
    for (const a of list) {
      const ranked = work.map((w) => ({ w, d: gap(a.poly, w.line) })).filter((x) => x.d <= reach);
      // Beside someone's green beats beside someone else's line.
      for (const r of ranked) {
        const g = greens.find((x) => x.id === r.w.hole.green.featureId);
        const toGreen = g ? gap(a.poly, [...g.poly[0]!]) : gap(a.poly, [r.w.line.at(-1)!]);
        r.d = Math.min(r.d, toGreen <= 25 ? toGreen * 0.5 : Infinity);
      }
      ranked.sort((x, y) => x.d - y.d);
      const best = ranked[0];
      if (!best) continue;
      claimed.add(a.id);
      // A hazard can be in play from two holes. Keep every hole it is genuinely close to.
      for (const r of ranked) if (r === best || r.d <= 35) r.w.hole[key].push(a.id);
      const second = ranked[1];
      if (kind === 'bunker' && second && second.d > 35 && second.d - best.d < 10) {
        ambiguous.push({
          featureId: a.id,
          kind,
          assignedTo: best.w.hole.id,
          alternatives: [second.w.hole.id],
          note: `Bunker is ${best.d.toFixed(0)} m from one hole and ${second.d.toFixed(0)} m from another`,
        });
      }
    }
  };
  hazards(bunkers, 'bunker', BUNKER_REACH, 'bunkerIds');
  hazards(waters, 'water', WATER_REACH, 'waterIds');

  // Streams and drains are lines, not areas. One that crosses or runs beside a hole is in play.
  for (const s of features) {
    if (s.kind !== 'stream' || s.geometry.type !== 'LineString') continue;
    const line = s.geometry.coordinates.map(f.toXY);
    for (const w of work) if (lineGap(line, w.line) <= STREAM_REACH) w.hole.waterIds.push(s.id);
  }

  const holes = work
    .flatMap(({ hole, tags, numbers }) =>
      (numbers.length ? numbers : [null]).map((number, k): Hole => {
        const n = Math.max(1, numbers.length);
        const par = fromOsm(valueFor(tags.par, k, n, 3, 7));
        const strokeIndex = fromOsm(valueFor(tags.handicap, k, n, 1, 18));
        const tees = Object.values(hole.byTee);
        const issues = [...hole.issues];
        if (number === null) issues.push('no-number');
        if (par.value === null && !tees.some((t) => t.par)) issues.push('no-par');
        if (strokeIndex.value === null && !tees.some((t) => t.strokeIndex)) issues.push('no-stroke-index');
        // Names can be listed per number too, e.g. "Totara;Rimu".
        const names = parts(tags.name);
        return {
          ...hole,
          id: numbers.length > 1 ? `${hole.id}#${number}` : hole.id,
          number,
          name: names.length > 1 && names.length === n ? names[k]! : hole.name,
          par,
          strokeIndex,
          issues,
        };
      }),
    )
    .sort((a, b) => (a.number ?? 99) - (b.number ?? 99));
  // Links made while a line was one hole now point at the first hole played along it.
  for (const a of ambiguous) {
    const fix = (id: string) => holes.find((h) => h.id === id || h.id.startsWith(`${id}#`))?.id ?? id;
    a.assignedTo = fix(a.assignedTo);
    a.alternatives = a.alternatives.map(fix);
  }
  const byNumber = new Map<number, Hole[]>();
  for (const h of holes) if (h.number !== null) byNumber.set(h.number, [...(byNumber.get(h.number) ?? []), h]);
  for (const list of byNumber.values()) if (list.length > 1) for (const h of list) h.issues.push('duplicate-number');

  const unassigned = [...greens, ...tees, ...fairways, ...bunkers].map((a) => a.id).filter((id) => !claimed.has(id));
  return { holes, loops: buildLoops(holes, f), ambiguous, unassigned };
}

/** Colours on a tee. "white;yellow" is one tee block used for both. */
export const teeColours = (f: CourseFeature): string[] => parts(f.tags?.tee).map((c) => c.toLowerCase());

/** Distance from a tee to the end of the hole line, following the line. */
export function lengthFrom(tee: XY, line: XY[]): number {
  const n = nearestOnLine(tee, line);
  return n.along < 1 ? dist(tee, line[0]!) + lineLength(line) : lineLength(line) - n.along;
}

/** Point at a fraction of the way along a line. */
export function along(line: XY[], fraction: number): XY {
  let left = lineLength(line) * fraction;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const len = dist(a, b);
    if (left <= len && len > 0) {
      const t = left / len;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    left -= len;
  }
  return line.at(-1)!;
}

/**
 * Loops: with one line per number this is just the holes in order. When numbers repeat
 * (27 and 36-hole clubs), follow the shortest walk from each green to the next tee to
 * keep each course together.
 */
export function buildLoops(holes: Hole[], f: LocalFrame): Loop[] {
  const numbered = holes.filter((h) => h.number !== null);
  if (!numbered.length) return [];
  const courses = [...new Set(numbered.map((h) => h.courseName))];
  if (courses.length > 1) {
    return courses
      .flatMap((c) => buildLoops(numbered.filter((h) => h.courseName === c), f).map((l) => ({ ...l, name: c ? `${c}: ${l.name}` : l.name })))
      .map((l, i) => ({ ...l, id: `loop-${i + 1}` }));
  }
  const left = new Set(numbered);
  const loops: Loop[] = [];
  while (left.size) {
    const start = [...left].sort((a, b) => a.number! - b.number!)[0]!;
    const run = [start];
    left.delete(start);
    let cur = start;
    // A round stops at 18. Anything numbered 19 or more is a third nine or a spare hole.
    while (cur.number !== 18) {
      const next = [...left].filter((h) => h.number === cur.number! + 1);
      if (!next.length) break;
      const from = f.toXY(cur.line.at(-1)!);
      next.sort((a, b) => dist(from, f.toXY(a.line[0]!)) - dist(from, f.toXY(b.line[0]!)));
      cur = next[0]!;
      run.push(cur);
      left.delete(cur);
    }
    loops.push({ id: `loop-${loops.length + 1}`, name: '', holeIds: run.map((h) => h.id) });
  }
  const main = loops.filter((l) => l.holeIds.length >= 9);
  loops.forEach((l) => {
    const n = l.holeIds.length;
    const k = main.length > 1 && n >= 9 ? ` ${String.fromCharCode(65 + main.indexOf(l))}` : '';
    const first = holes.find((h) => h.id === l.holeIds[0])!.number!;
    if (first > 18 && n < 9) l.name = n === 1 ? `Spare hole ${first}` : `Spare holes ${first}–${first + n - 1}`;
    else l.name = n === 18 || n === 9 ? `${n} holes${k}` : `${n} mapped hole${n === 1 ? '' : 's'}${k}`;
  });
  return loops;
}
