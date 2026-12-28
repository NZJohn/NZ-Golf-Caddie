import type { LngLat } from '../../src/geo/geo.ts';
import { localFrame } from '../../src/geo/geo.ts';
import {
  buildLoops,
  byNumber,
  drawnBackwards,
  holeNumbers,
  linkHoles,
  parts,
  perTee,
  sameNumber,
  valueFor,
  valueIssues,
  type HoleLine,
} from '../../src/course/link.ts';
import type { AmbiguousAssignment, CourseFeature, Hole, Loop, Sourced } from '../../src/course/types.ts';
import type { GolfFeature } from './facilities.ts';
import { osmId } from './osm.ts';

export { holeNumbers, lengthFrom, perTee, teeColours } from '../../src/course/link.ts';

const fromOsm = (value: number | null): Sourced<number> => ({ value, source: value === null ? 'none' : 'osm' });

export interface BuiltHoles {
  holes: Hole[];
  loops: Loop[];
  ambiguous: AmbiguousAssignment[];
  /** Greens, tees, bunkers and fairways that no hole claimed. */
  unassigned: string[];
}

export function buildHoles(raw: GolfFeature[], features: CourseFeature[], centre: LngLat): BuiltHoles {
  const f = localFrame(centre);
  const backwards = drawnBackwards(features, f);
  const tagsOf: Record<string, string>[] = [];
  const lines: HoleLine[] = raw.flatMap((r) => {
    if (r.kind !== 'hole' || r.geometry.type !== 'LineString') return [];
    const tags = r.element.tags ?? {};
    const line = r.geometry.coordinates.map(f.toXY);
    const flip = backwards(line);
    tagsOf.push(tags);
    return [{ id: osmId(r.element), numbers: holeNumbers(tags), line: flip ? line.reverse() : line, issues: flip ? ['line-drawn-backwards'] : [] }];
  });
  const { links, ambiguous, unassigned } = linkHoles(lines, features, f);

  const holes = lines
    .flatMap(({ id, numbers, line }, i) => {
      const tags = tagsOf[i]!;
      const link = links[i]!;
      const n = Math.max(1, numbers.length);
      // Names can be listed per number too, e.g. "Totara;Rimu".
      const names = parts(tags.name);
      const name = tags.name && !/^(hole\s*)?#?\d+$/i.test(tags.name.trim()) ? tags.name : null;
      return (numbers.length ? numbers : [null]).map((number, k): Hole => {
        const own = {
          number,
          par: fromOsm(valueFor(tags.par, k, n, 3, 7)),
          strokeIndex: fromOsm(valueFor(tags.handicap, k, n, 1, 18)),
          byTee: perTee(tags),
        };
        return {
          id: numbers.length > 1 ? `${id}#${number}` : id,
          number,
          courseName: tags['golf:course:name'] ?? null,
          name: names.length > 1 && names.length === n ? names[k]! : name,
          par: own.par,
          strokeIndex: own.strokeIndex,
          byTee: own.byTee,
          line: line.map(f.toLngLat),
          lineLengthM: link.lineLengthM,
          green: link.green,
          teeIds: link.teeIds,
          fairwayIds: link.fairwayIds,
          bunkerIds: link.bunkerIds,
          waterIds: link.waterIds,
          teeElevationM: null,
          greenElevationM: null,
          issues: [...link.issues, ...valueIssues(own)],
        };
      });
    })
    .sort(byNumber);
  // Links made while a line was one hole now point at the first hole played along it.
  for (const a of ambiguous) {
    const fix = (id: string) => holes.find((h) => h.id === id || h.id.startsWith(`${id}#`))?.id ?? id;
    a.assignedTo = fix(a.assignedTo);
    a.alternatives = a.alternatives.map(fix);
  }
  for (const h of sameNumber(holes)) h.issues.push('duplicate-number');
  return { holes, loops: buildLoops(holes, f), ambiguous, unassigned };
}
