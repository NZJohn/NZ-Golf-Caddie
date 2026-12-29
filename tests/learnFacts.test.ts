/** The parts of a shot's facts that learning needs: the slope underfoot, the ground it came down on, trees beside it, and a green nobody marked. */
import { beforeAll, describe, expect, it } from 'vitest';
import { stanceAt } from '../src/caddie/stance.ts';
import { buildScene } from '../src/caddie/scene.ts';
import { bearing, distanceM, localFrame } from '../src/geo/geo.ts';
import type { ShotFact } from '../src/stats/types.ts';
import { madeOn, madePlayer, madeRounds, type MadeRound } from './madeRounds.ts';

const COURSE = 'queenstown-golf-club';
const { course, terrain } = madeOn(COURSE);
let rounds: MadeRound[];
beforeAll(() => void (rounds = madeRounds(madePlayer(18), 6, 'learn-facts', { courses: [COURSE], marks: 'none', gpsM: 0 })), 30_000);
/** Each shot, where it really was hit from and where it really finished. */
const shots = () =>
  rounds.flatMap((r) => r.facts.holes.flatMap((h, i) => {
    const real = r.real[i]!;
    return h.shots.map((s, k) => ({ s, hole: h.holeId, target: r.state.shots.find((x) => x.id === s.id)!.target!, from: real.from[k]!, end: real.from[k + 1], lands: real.lies[k + 1] }));
  }));

describe('what learning needs to know of a shot', () => {
  it('one that finished on the green, with the putts not marked, has the green’s near and far edge either side of where it was', () => {
    const on = shots().filter((x) => x.s.green);
    expect(on.length).toBeGreaterThan(40);
    const inside = on.filter(({ s, from, end }) => {
      const far = distanceM(from, end!);
      return far > s.green!.frontM - 1 && far < s.green!.backM + 1;
    });
    // The edges are along the line to its middle, and a green isn't a square.
    expect(inside.length / on.length).toBeGreaterThan(0.85);
    for (const { s, from, target } of on) {
      expect(s).toMatchObject({ after: 'green', lengthM: null, target: null });
      expect(s.green!.leftM).toBeLessThan(s.green!.rightM);
      expect(s.green!.frontM).toBeLessThan(distanceM(from, target) + 25);
    }
  });
  it('and no other has', () => {
    for (const { s } of shots()) if (s.lengthM !== null || s.after !== 'green') expect(s.green ?? null).toBeNull();
    const marked = madeRounds(madePlayer(18), 1, 'learn-facts-marked', { courses: [COURSE] })[0]!.facts;
    expect(marked.holes.flatMap((h) => h.shots).filter((s) => s.green)).toEqual([]);
  });
  it('the slope underfoot is the one the caddie reads there', () => {
    const scenes = new Map(course.pack.holes.map((h) => [h.id, buildScene(course, terrain, h.id)!]));
    let slopes = 0;
    let far = 0;
    for (const { s, hole, from, target } of shots().filter((x) => x.s.lie !== null)) {
      const caddie = stanceAt(scenes.get(hole)!, from, bearing([0, 0], localFrame(from).toXY(target)), { lie: s.lie!, accuracyM: 1 });
      if (!caddie || !s.stance) {
        expect(s.stance ?? null).toBe(caddie);
        continue;
      }
      slopes += +(Math.hypot(caddie.upPct, caddie.rightPct) > 0);
      far += +(Math.hypot(caddie.upPct - s.stance.upPct, caddie.rightPct - s.stance.rightPct) > 4);
    }
    expect(slopes).toBeGreaterThan(100);
    expect(far / slopes).toBeLessThan(0.08);
  });
  it('where there is no survey, slopes and trees aren’t known', () => {
    const { course: flat, terrain: none } = madeOn('cromwell-golf-club');
    expect(flat.pack.terrain!.ground.source).not.toBe('lidar-1m');
    const facts = madeRounds(madePlayer(18), 1, 'no-survey', { courses: ['cromwell-golf-club'] })[0]!.facts;
    const hit = facts.holes.flatMap((h) => h.shots).filter((s: ShotFact) => s.part !== 'putting' && s.lie !== 'tee' && s.lengthM !== null);
    for (const s of hit) expect([s.landPct, s.stance, s.climbM]).toEqual([null, null, null]);
    expect(none).not.toBeNull();
  });
  it('a ball that ended beside trees says so', () => {
    const all = shots().filter((x) => x.s.lengthM !== null && x.s.part !== 'short');
    const under = all.filter((x) => x.lands === 'trees');
    expect(under.length).toBeGreaterThan(5);
    expect(under.filter((x) => x.s.byTrees).length / under.length).toBeGreaterThan(0.9);
    expect(all.filter((x) => !x.s.byTrees).length).toBeGreaterThan(50);
  });
});
