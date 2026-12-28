import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { CATALOGUE, newClub, type Bag, type Club } from '../src/bag/model.ts';
import { tuneBag } from '../src/caddie/calculator.ts';
import { adviseShot, shotQuestion, type ShotSetup } from '../src/caddie/shot.ts';
import { buildCourse } from '../src/course/edits.ts';
import { decodeTerrain } from '../src/course/terrain.ts';
import { readPack } from './packs.ts';

const bag: Bag = { id: 'b', name: 'Test', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 0 };
const CARRY: Record<string, number> = {
  driver: 200, '3w': 180, '4h': 165, '5i': 152, '6i': 142, '7i': 132, '8i': 121, '9i': 110, pw: 99, gw: 86, sw: 71,
};
const clubs: Club[] = CATALOGUE.filter((c) => CARRY[c.key] || c.key === 'putter').map((c, i) => ({
  ...newClub('b', c, i, c.key, 0),
  carry: CARRY[c.key] ? { metres: CARRY[c.key]!, estimate: false } : null,
}));
const tuned = tuneBag(bag, clubs);
const load = (id: string) => {
  const pack = readPack(id);
  const meta = pack.terrain!;
  const terrain = decodeTerrain(new Uint8Array(gunzipSync(readFileSync(new URL(`../data/courses/${meta.file}`, import.meta.url)))), meta);
  return { course: buildCourse(pack, [], []), terrain };
};
const SETUP: Omit<ShotSetup, 'from' | 'target'> = {
  lie: 'fairway', wind: null, tempC: 15, pressureHpa: 1013.25, firmness: 'normal', windGrowsWithHeight: false, laserM: null, competition: false,
};

describe('advice over real ground', () => {
  const { course, terrain } = load('wanaka-golf-club');
  it('gives a club on every hole', () => {
    for (const h of course.pack.holes) {
      const from = h.line[0]!;
      const q = shotQuestion(course, terrain, { ...SETUP, from, target: h.green.centre, lie: 'tee' });
      const a = adviseShot(q, bag, tuned);
      if (process.env.SEE) console.log(h.number, a.kind, Math.round(a.distanceM), a.kind === 'advice' && [a.climbM!.toFixed(1), a.answer.verdict, a.answer.best.name, a.answer.best.past.toFixed(1), a.answer.playsLike?.total.toFixed(1)].join(' '));
      expect(a.kind).toBe('advice');
    }
  });
  it('holds nothing but the distance in a competition', () => {
    const h = course.pack.holes[0]!;
    const q = shotQuestion(course, terrain, { ...SETUP, from: h.line[0]!, target: h.green.centre, competition: true });
    expect([q.ground, q.climbM, q.altitudeM]).toEqual([null, null, null]);
    expect(adviseShot(q, bag, tuned)).toEqual({ kind: 'distance', distanceM: q.distanceM });
  });
});
