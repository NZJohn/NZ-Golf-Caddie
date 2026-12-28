import { describe, expect, it } from 'vitest';
import { linksAsMapped } from '../src/course/edits.ts';
import { buildLoops, linkHoles } from '../src/course/link.ts';
import type { CourseFeature } from '../src/course/types.ts';
import { distanceM, localFrame, type LngLat, type XY } from '../src/geo/geo.ts';
import { packIds, readPack } from './packs.ts';

/**
 * Victoria Lake is exactly as far from the 1st at Hagley as from the 13th, which share their last stretch. Only
 * one of them gets it, and which one depends on the order the holes come in. `buildCourse` allows for this.
 */
const DEAD_HEATS = ['hagley-golf-club osm:w1558071863 waterIds', 'hagley-golf-club osm:w358719389 waterIds'];

describe('the shared rules give the same links the packs were built with', () => {
  it(`for every hole in all ${packIds.length} packs`, () => {
    const odd: string[] = [];
    let holes = 0;
    for (const id of packIds) {
      const p = readPack(id);
      const { links, ambiguous } = linksAsMapped(p);
      if (JSON.stringify(ambiguous) !== JSON.stringify(p.ambiguous)) odd.push(`${id} ambiguous`);
      if (JSON.stringify(buildLoops(p.holes, localFrame(p.centre))) !== JSON.stringify(p.loops)) odd.push(`${id} loops`);
      for (const h of p.holes) {
        holes++;
        const l = links.get(h.id)!;
        const say = (what: string, ok: boolean) => ok || odd.push(`${id} ${h.id} ${what}`);
        for (const k of ['teeIds', 'fairwayIds', 'bunkerIds', 'waterIds'] as const) say(k, l[k].join() === h[k].join());
        say('length', Math.abs(l.lineLengthM - h.lineLengthM) < 0.03);
        say('green', l.green.featureId === h.green.featureId);
        say('depth', (l.green.depthM === null) === (h.green.depthM === null) && Math.abs((l.green.depthM ?? 0) - (h.green.depthM ?? 0)) < 0.05);
        for (const k of ['centre', 'front', 'back'] as const) {
          const [a, b] = [l.green[k], h.green[k]];
          say(k, a && b ? distanceM(a, b) < 0.03 : a === b);
        }
        const found = h.issues.filter((i) => !['no-number', 'no-par', 'no-stroke-index', 'duplicate-number'].includes(i));
        say('issues', l.issues.join() === found.join());
      }
    }
    expect(packIds).toHaveLength(164);
    expect(holes).toBeGreaterThan(2400);
    expect(odd.sort()).toEqual(DEAD_HEATS);
  });
});

describe('two holes along one line', () => {
  const f = localFrame([170, -45] as LngLat);
  const area = (id: string, kind: CourseFeature['kind'], x: number, y: number, r: number, tags?: Record<string, string>): CourseFeature => {
    const s: XY[] = [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r], [x - r, y - r]];
    return { id, kind, geometry: { type: 'Polygon', coordinates: [s.map(f.toLngLat)] }, ...(tags ? { tags } : {}) };
  };
  const line: XY[] = [[0, 0], [0, 300]];

  it('share what is beside them, also when one has been moved a little', () => {
    const features = [area('g', 'green', 0, 300, 10), area('t', 'tee', 0, 0, 4, { ref: '3' }), area('b', 'bunker', 50, 150, 4)];
    const { links } = linkHoles(
      [
        { id: 'w1#3', twin: 'w1', numbers: [3], line, issues: [] },
        { id: 'w1#12', twin: 'w1', numbers: [12], line: [[6, 10], [0, 300]], issues: [] },
      ],
      features,
      f,
    );
    for (const l of links) expect([l.green.featureId, l.teeIds, l.bunkerIds]).toEqual(['g', ['t'], ['b']]);
  });
});
