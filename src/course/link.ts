/**
 * Works out which green, tees, bunkers, fairways and water belong to which hole. Used when a pack is
 * built from the map, and again on the phone when the player changes something.
 */
import type { Box, LngLat, LocalFrame, Polygon, XY } from '../geo/geo.ts';
import { boxOf, centroid, chordThrough, dist, distToPolygon, lineLength, nearestOnLine, pointInPolygon } from '../geo/geo.ts';
import type { AmbiguousAssignment, CourseFeature, FeatureKind, Green, Hole, HoleIssue, Loop } from './types.ts';

/** How far from the end of the hole line a green outline can be and still belong to it. */
export const GREEN_REACH = 30;
const TEE_REACH = 60;
/** A tee tagged with the hole's number is believed out to here. Beyond it the tag is probably wrong. */
const TAGGED_TEE_REACH = 150;
const BUNKER_REACH = 70;
const WATER_REACH = 60;
const STREAM_REACH = 35;

/** Whole numbers only. "4;5" (two courses sharing a hole) is not a single par, so it stays missing. */
export function num(v: string | undefined, min: number, max: number): number | null {
  if (v === undefined || !/^\d+$/.test(v.trim())) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
}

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

export const parts = (v: string | undefined): string[] => (v ?? '').split(/[;,/&]/).map((s) => s.trim()).filter(Boolean);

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
export function valueFor(tag: string | undefined, k: number, count: number, min: number, max: number): number | null {
  const list = parts(tag);
  if (list.length === 1) return num(list[0], min, max);
  return list.length === count ? num(list[k], min, max) : null;
}

/** Colours on a tee. "white;yellow" is one tee block used for both. */
export const teeColours = (f: CourseFeature): string[] => parts(f.tags?.tee).map((c) => c.toLowerCase());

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

/** Distance from a tee to the end of the hole line, following the line. */
export function lengthFrom(tee: XY, line: XY[]): number {
  const n = nearestOnLine(tee, line);
  return n.along < 1 ? dist(tee, line[0]!) + lineLength(line) : lineLength(line) - n.along;
}

interface Area {
  id: string;
  poly: Polygon<XY>;
  centre: XY;
  /** From the centre to the furthest corner. */
  radius: number;
  box: Box;
}

const areasOf = (features: CourseFeature[], kinds: FeatureKind[], f: LocalFrame): Area[] =>
  features.flatMap((x) => {
    if (!kinds.includes(x.kind) || x.geometry.type !== 'Polygon') return [];
    const poly = x.geometry.coordinates.map((r) => r.map(f.toXY));
    const centre = centroid(poly[0]!);
    return [{ id: x.id, poly, centre, radius: Math.max(...poly[0]!.map((p) => dist(p, centre))), box: boxOf(poly[0]!) }];
  });

const pointGap = (b: Box, [x, y]: XY): number => Math.hypot(Math.max(0, b.minX - x, x - b.maxX), Math.max(0, b.minY - y, y - b.maxY));
/** Never more than the real distance, so a quick no here saves the slow sum. */
const boxGap = (a: Box, b: Box): number =>
  Math.hypot(Math.max(0, a.minX - b.maxX, b.minX - a.maxX), Math.max(0, a.minY - b.maxY, b.minY - a.maxY));
/** Added to every quick check, so rounding never makes it say no by a hair. */
const SLACK = 1;

/** Closest approach between a polygon and a line, checked at the vertices of both. Infinity past `reach`. */
function gap(a: Area, line: XY[], box: Box, reach: number): number {
  if (boxGap(a.box, box) > reach + SLACK || nearestOnLine(a.centre, line).distance - a.radius > reach + SLACK) return Infinity;
  let best = Infinity;
  for (const p of a.poly[0]!) if (pointGap(box, p) <= reach + SLACK) best = Math.min(best, nearestOnLine(p, line).distance);
  for (const p of line) if (pointGap(a.box, p) <= reach + SLACK) best = Math.min(best, distToPolygon(p, a.poly));
  return best <= reach ? best : Infinity;
}

/** Whether two lines come within reach of each other, looking every 5 m along the second. */
function linesMeet(a: XY[], b: XY[], box: Box, reach: number): boolean {
  const pieces: XY[][] = [];
  for (let i = 1; i < a.length; i++) {
    const piece = [a[i - 1]!, a[i]!];
    if (boxGap(boxOf(piece), box) <= reach + SLACK) pieces.push(piece);
  }
  if (!pieces.length) return false;
  const n = Math.max(1, Math.ceil(lineLength(b) / 5));
  for (let i = 0; i <= n; i++) {
    const p = along(b, i / n);
    if (pieces.some((x) => nearestOnLine(p, x).distance <= reach)) return true;
  }
  return false;
}

const nearest = (list: Area[], p: XY, reach = Infinity) =>
  list
    .flatMap((a) => (pointGap(a.box, p) > reach + SLACK ? [] : [{ a, d: distToPolygon(p, a.poly) }]))
    .filter((x) => x.d <= reach)
    .sort((x, y) => x.d - y.d);

/** One line on the map, before it is known what belongs to it. */
export interface HoleLine {
  id: string;
  /** Every number the map gives this line. */
  numbers: number[];
  /** Tee to green. */
  line: XY[];
  /** Lines with the same name are one line on the map that has been split, so they share what is beside them. */
  twin?: string;
  /** The green's middle and edges where the player has said so. */
  green?: { centre: XY; front: XY | null; back: XY | null };
  issues: HoleIssue[];
}

export interface HoleLinks {
  green: Green;
  lineLengthM: number;
  teeIds: string[];
  fairwayIds: string[];
  bunkerIds: string[];
  waterIds: string[];
  issues: HoleIssue[];
}

export interface Linked {
  /** In the same order as the lines given. */
  links: HoleLinks[];
  ambiguous: AmbiguousAssignment[];
  /** Greens, tees, bunkers and fairways that no hole claimed. */
  unassigned: string[];
}

/** A line drawn green to tee has a green at its start and a tee, not a green, at its end. */
export function drawnBackwards(features: CourseFeature[], f: LocalFrame): (line: XY[]) => boolean {
  const greens = areasOf(features, ['green'], f);
  const tees = areasOf(features, ['tee'], f);
  const d = (list: Area[], p: XY) => nearest(list, p)[0]?.d ?? Infinity;
  return (line) =>
    d(greens, line[0]!) <= 10 && d(greens, line.at(-1)!) > GREEN_REACH && d(tees, line.at(-1)!) < d(tees, line[0]!);
}

export function linkHoles(lines: HoleLine[], features: CourseFeature[], f: LocalFrame): Linked {
  const greens = areasOf(features, ['green'], f);
  const tees = areasOf(features, ['tee'], f);
  const fairways = areasOf(features, ['fairway'], f);
  const bunkers = areasOf(features, ['bunker'], f);
  const waters = areasOf(features, ['water', 'water_hazard', 'lateral_water_hazard'], f);
  const teePoints = features
    .filter((x) => x.kind === 'tee' && x.geometry.type === 'Point')
    .map((x) => ({ id: x.id, centre: f.toXY(x.geometry.coordinates as LngLat) }));

  const ambiguous: AmbiguousAssignment[] = [];
  const claimed = new Set<string>();

  const work = lines.map((h) => {
    const { line } = h;
    const issues = [...h.issues];
    const end = line.at(-1)!;
    const before = line.at(-2) ?? line[0]!;
    let green: Green;
    let outline: Area | undefined;
    if (h.green) {
      // The player has said where it is. An outline only counts if it is around that spot.
      const { centre } = h.green;
      outline = greens.find((g) => pointInPolygon(centre, g.poly));
      const chord = outline && chordThrough(outline.poly[0]!, centre, [centre[0] - before[0], centre[1] - before[1]]);
      const front = h.green.front ?? chord?.enter ?? null;
      const back = h.green.back ?? chord?.exit ?? null;
      green = {
        featureId: outline?.id ?? null,
        centre: f.toLngLat(centre),
        front: front && f.toLngLat(front),
        back: back && f.toLngLat(back),
        depthM: front && back ? dist(front, back) : null,
      };
    } else {
      const near = nearest(greens, end, GREEN_REACH);
      const hit = near[0];
      if (hit && hit.d > 0 && near[1] && near[1].d - hit.d < 10) {
        issues.push('ambiguous-green');
        ambiguous.push({
          featureId: hit.a.id,
          kind: 'green',
          assignedTo: h.id,
          alternatives: near.slice(1, 3).map((x) => x.a.id),
          note: `Hole line stops ${hit.d.toFixed(0)} m from this green and ${near[1].d.toFixed(0)} m from another`,
        });
      }
      outline = hit?.a;
      if (outline) {
        const { centre } = outline;
        const chord = chordThrough(outline.poly[0]!, centre, [centre[0] - before[0], centre[1] - before[1]]);
        green = {
          featureId: outline.id,
          centre: f.toLngLat(centre),
          front: chord ? f.toLngLat(chord.enter) : null,
          back: chord ? f.toLngLat(chord.exit) : null,
          depthM: chord ? dist(chord.enter, chord.exit) : null,
        };
      } else green = { featureId: null, centre: f.toLngLat(end), front: null, back: null, depthM: null };
    }
    if (outline) claimed.add(outline.id);
    else issues.push('no-green-outline');

    const lineLengthM = lineLength(line);
    if (lineLengthM < 50 || lineLengthM > 650) issues.push('length-implausible');
    const links: HoleLinks = { green, lineLengthM, teeIds: [], fairwayIds: [], bunkerIds: [], waterIds: [], issues };
    return { id: h.id, twin: h.twin ?? h.id, numbers: h.numbers, line, box: boxOf(line), outline, links };
  });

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
        for (const w of work) if (owner && w.twin === owner.twin && !w.links.teeIds.includes(t.id)) w.links.teeIds.push(t.id);
      }
      claimed.add(t.id);
      continue;
    }
    const ranked = work
      .map((w) => {
        const n = nearestOnLine(t.centre, w.line);
        const early = n.along <= Math.max(TEE_REACH, w.links.lineLengthM * 0.35);
        return { w, d: Math.min(dist(t.centre, w.line[0]!), early ? n.distance : Infinity) };
      })
      .filter((x) => x.d <= TEE_REACH)
      .sort((a, b) => a.d - b.d);
    const best = ranked[0];
    if (!best) continue;
    best.w.links.teeIds.push(t.id);
    claimed.add(t.id);
    // Two holes sharing one tee block, or the same tee used on both loops of a nine.
    for (const other of ranked.slice(1)) {
      const shared = other.w.twin === best.w.twin || dist(other.w.line[0]!, best.w.line[0]!) < 5;
      if (shared) other.w.links.teeIds.push(t.id);
      else if (other.d - best.d < 10) {
        ambiguous.push({
          featureId: t.id,
          kind: 'tee',
          assignedTo: best.w.id,
          alternatives: [other.w.id],
          note: `Tee is ${best.d.toFixed(0)} m from one hole and ${other.d.toFixed(0)} m from another`,
        });
      }
    }
  }
  for (const w of work) if (!w.links.teeIds.length) w.links.issues.push('no-tee-outline');

  // Fairways: every hole whose line runs across one. Shared fairways keep all their holes.
  const steps = work.map((w) => Array.from({ length: 19 }, (_, i) => along(w.line, (i + 1) / 20)));
  for (const a of fairways) {
    const users = work.filter((w, i) => boxGap(a.box, w.box) <= SLACK && steps[i]!.some((p) => pointInPolygon(p, a.poly)));
    if (users.length) claimed.add(a.id);
    for (const w of users) w.links.fairwayIds.push(a.id);
  }

  const hazards = (list: Area[], kind: FeatureKind, reach: number, key: 'bunkerIds' | 'waterIds') => {
    for (const a of list) {
      const ranked = work.flatMap((w) => {
        const d = gap(a, w.line, w.box, reach);
        if (d > reach) return [];
        // Beside someone's green beats beside someone else's line.
        const green = w.outline ? w.outline.poly[0]! : [w.line.at(-1)!];
        const toGreen = gap(a, green, w.outline?.box ?? boxOf(green), 25);
        return [{ w, d: Math.min(d, toGreen * 0.5) }];
      });
      ranked.sort((x, y) => x.d - y.d);
      const best = ranked[0];
      if (!best) continue;
      claimed.add(a.id);
      // A hazard can be in play from two holes. Keep every hole it is genuinely close to.
      const keep = ranked.filter((r) => r === best || r.d <= 35 || r.w.twin === best.w.twin);
      for (const r of keep) r.w.links[key].push(a.id);
      const second = ranked.find((r) => r.w.twin !== best.w.twin);
      if (kind === 'bunker' && second && second.d > 35 && second.d - best.d < 10) {
        ambiguous.push({
          featureId: a.id,
          kind,
          assignedTo: best.w.id,
          alternatives: [second.w.id],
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
    for (const w of work) if (linesMeet(line, w.line, w.box, STREAM_REACH)) w.links.waterIds.push(s.id);
  }

  const unassigned = [...greens, ...tees, ...fairways, ...bunkers].map((a) => a.id).filter((id) => !claimed.has(id));
  return { links: work.map((w) => w.links), ambiguous, unassigned };
}

/** What is missing from the hole's own values, to go after what linking found. */
export function valueIssues(h: Pick<Hole, 'number' | 'par' | 'strokeIndex' | 'byTee'>): HoleIssue[] {
  const tees = Object.values(h.byTee);
  const out: HoleIssue[] = [];
  if (h.number === null) out.push('no-number');
  if (h.par.value === null && !tees.some((t) => t.par)) out.push('no-par');
  if (h.strokeIndex.value === null && !tees.some((t) => t.strokeIndex)) out.push('no-stroke-index');
  return out;
}

export const byNumber = (a: Hole, b: Hole): number => (a.number ?? 99) - (b.number ?? 99);

/** Holes that share a number with another one. */
export function sameNumber(holes: Hole[]): Hole[] {
  const count = new Map<number, number>();
  for (const h of holes) if (h.number !== null) count.set(h.number, (count.get(h.number) ?? 0) + 1);
  return holes.filter((h) => h.number !== null && count.get(h.number)! > 1);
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
