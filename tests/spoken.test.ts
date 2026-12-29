import { describe, expect, it } from 'vitest';
import { CATALOGUE } from '../src/bag/model.ts';
import { positionFilter } from '../src/course/fix.ts';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import { clubSaid, clubWords, farWords, greenSides, hasStopped, isNews, shortSaid, type ClubSaid, type Step } from '../src/ui/play/spoken.ts';
import { UNITS } from '../src/ui/units.ts';
import { buildCourse } from '../src/course/edits.ts';
import { readPack } from './packs.ts';

const m = UNITS.metres;
const yd = UNITS.yards;
const club = (more: Partial<ClubSaid> = {}): ClubSaid => ({
  best: { name: '7-iron', size: 'full', drift: 0 }, distanceM: 130, playsLikeM: 141, leavesM: null, guessed: false, notSure: false, sides: [-10, 12], atFlag: true, ...more,
});
const aiming = (drift: number, more: Partial<ClubSaid> = {}) => clubSaid(club({ best: { name: '7-iron', size: 'full', drift }, ...more }), m);

describe('clubs, said', () => {
  it('has a number in words before iron, wood and hybrid, so no voice can read the line as a minus', () => {
    expect(['7-iron', '3-wood', '4-hybrid', 'Pitching wedge', 'Driver', 'Putter', '10-iron'].map(clubWords)).toEqual(['Seven iron', 'Three wood', 'Four hybrid', 'Pitching wedge', 'Driver', 'Putter', 'Ten iron']);
  });
  it('has nothing odd left in it for any club there is to add', () => {
    for (const c of CATALOGUE) expect(clubWords(c.name), c.name).toMatch(/^[A-Z][a-z]+( [a-z]+)*$/);
  });
  it('leaves a name of the player’s own as they wrote it', () => {
    expect(clubWords('52° wedge')).toBe('52 degree wedge');
    expect(clubWords('Old Faithful')).toBe('Old Faithful');
    expect(clubWords('17-wood')).toBe('17-wood');
    expect(clubWords('')).toBe('');
  });
});

describe('the board, said', () => {
  it('is the club, what it plays like and where to aim', () => {
    expect(aiming(0)).toBe('Seven iron. Plays 141. Aim at the flag.');
    expect(aiming(6)).toBe('Seven iron. Plays 141. Aim 6 metres left.');
    expect(aiming(-6)).toBe('Seven iron. Plays 141. Aim 6 metres right.');
  });
  it('names the edge of the green when that is where to aim', () => {
    expect(aiming(9)).toBe('Seven iron. Plays 141. Aim left edge of the green.');
    expect(aiming(-13)).toBe('Seven iron. Plays 141. Aim right edge of the green.');
    // Well outside it, inside it, no outline, or a flag right beside that edge.
    expect(aiming(16)).toContain('16 metres left');
    expect(aiming(-9)).toContain('9 metres right');
    expect(aiming(10, { sides: null })).toContain('10 metres left');
    expect(aiming(3, { sides: [-3, 20] })).toContain('3 metres left');
    expect(aiming(10, { atFlag: false })).toContain('10 metres left');
  });
  it('is in yards for a player who thinks in yards, and one of them is only one', () => {
    expect(clubSaid(club({ best: { name: '3-wood', size: 'full', drift: 20 } }), yd)).toBe('Three wood. Plays 154. Aim 22 yards left.');
    expect(farWords(141, m)).toBe('141 metres');
    expect(farWords(1, m)).toBe('1 metre');
    expect(farWords(0.9144, yd)).toBe('1 yard');
  });
  it('says what is left when it isn’t at the flag, and a smaller swing', () => {
    expect(clubSaid(club({ best: { name: 'Driver', size: 'full', drift: 0 }, leavesM: 149, atFlag: false }), m)).toBe('Driver. Leaves about 149 metres. Aim straight.');
    expect(clubSaid(club({ best: { name: 'Gap wedge', size: 'threeQuarter', drift: 0 }, playsLikeM: 66 }), m)).toBe('Gap wedge. Three-quarter swing. Plays 66. Aim at the flag.');
  });
  it('sounds like a guess when it is one', () => {
    expect(aiming(0, { guessed: true })).toContain('Plays about 141');
    expect(aiming(0, { playsLikeM: null })).toContain('130 metres');
    expect(aiming(0, { playsLikeM: null, guessed: true })).toContain('About 130 metres');
    expect(aiming(0, { notSure: true })).toMatch(/Not sure\.$/);
  });
  it('says where to land a short one', () => {
    const s = { clubName: 'Sand wedge', kind: 'chip', carryM: 16, ontoM: 7, sideM: 0 } as const;
    expect(shortSaid(s, m)).toBe('Sand wedge. Chip. Land it about 7 metres onto the green.');
    expect(shortSaid({ ...s, sideM: -2 }, m)).toBe('Sand wedge. Chip. Land it about 7 metres onto the green, 2 metres left.');
    expect(shortSaid({ ...s, kind: 'bump', ontoM: -1 }, m)).toBe('Sand wedge. Bump and run. Land it about 1 metre short of the green.');
    expect(shortSaid({ ...s, ontoM: 0.2 }, m)).toBe('Sand wedge. Chip. Land it on the edge of the green.');
    expect(shortSaid({ ...s, ontoM: null }, m)).toBe('Sand wedge. Chip. Land it about 16 metres away.');
    expect(shortSaid({ ...s, clubName: 'Putter', kind: 'putt' }, m)).toBe('Putter. Putt from here.');
  });
  it('never has a sign, a short unit or a fraction for a voice to trip on', () => {
    for (const size of ['full', 'threeQuarter', 'half'] as const)
      for (const c of CATALOGUE)
        for (const u of [m, yd]) expect(clubSaid(club({ best: { name: c.name, size, drift: -7 }, leavesM: size === 'half' ? 88 : null, notSure: true }), u)).toMatch(/^[A-Za-z0-9 .,]+(-quarter swing)?[A-Za-z0-9 .,]*$/);
  });
});

describe('the sides of a green, from where they stand', () => {
  const course = buildCourse(readPack('queenstown-golf-club'), [], []);
  it('are either side of its middle, and swap over from behind', () => {
    let seen = 0;
    for (const hole of course.pack.holes) {
      const f = localFrame(hole.green.centre);
      const at = f.toXY(hole.line.at(-2)!);
      const d = Math.hypot(...at);
      const from = f.toLngLat([(at[0] / d) * 120, (at[1] / d) * 120]);
      const behind = f.toLngLat([(-at[0] / d) * 120, (-at[1] / d) * 120]);
      const [a, b] = [greenSides(course, hole, from, hole.green.centre), greenSides(course, hole, behind, hole.green.centre)];
      if (!a || !b) continue;
      seen++;
      expect(a[0]).toBeLessThan(-2);
      expect(a[1]).toBeGreaterThan(2);
      expect(a[1] - a[0]).toBeLessThan(70);
      expect(Math.abs(a[0] + b[1])).toBeLessThan(5);
    }
    expect(seen).toBeGreaterThan(9);
  });
  it('aren’t there without an outline, or from the green itself', () => {
    const hole = course.pack.holes.find((h) => h.green.featureId)!;
    expect(greenSides(course, { ...hole, green: { ...hole.green, featureId: null } }, hole.line[0]!, hole.green.centre)).toBeNull();
    expect(greenSides(course, null, hole.line[0]!, hole.green.centre)).toBeNull();
    expect(greenSides(course, hole, hole.green.centre, hole.green.centre)).toBeNull();
  });
});

describe('what is worth saying unasked', () => {
  const was = { shot: 'h1/1', answer: '7i/full', distanceM: 130 };
  it('is a new shot, another club, or another distance, and never the same again', () => {
    expect(isNews(null, was)).toBe(true);
    expect(isNews(was, { ...was })).toBe(false);
    expect(isNews(was, { ...was, distanceM: 137 })).toBe(false);
    expect(isNews(was, { ...was, distanceM: 141 })).toBe(true);
    expect(isNews(was, { ...was, distanceM: 141 }, 15)).toBe(false);
    expect(isNews(was, { ...was, answer: '8i/full' })).toBe(true);
    expect(isNews(was, { ...was, shot: 'h1/2' })).toBe(true);
  });
});

describe('whether they have stopped', () => {
  /** A phone whose error wanders, as a real one's does. */
  const phone = (seed: number, accuracyM: number) => {
    let s = seed;
    const chance = () => ((s = (s * 48271) % 2147483647) / 2147483647) * 2 - 1;
    let [x, y] = [chance() * accuracyM * 0.7, chance() * accuracyM * 0.7];
    return () => ((x = x * 0.985 + chance() * 0.25 * (accuracyM / 5)), (y = y * 0.985 + chance() * 0.25 * (accuracyM / 5)), [x, y] as const);
  };
  /** The first second it would speak, for someone walking at this speed and stopping after so many seconds. */
  const speaks = (seed: number, metresASecond: number, stopsAfter: number, speed: boolean, accuracyM = 5): number | null => {
    const f = localFrame([169.1, -44.7]);
    const filter = positionFilter();
    const error = phone(seed, accuracyM);
    const steps: Step[] = [];
    for (let t = 0; t < 60; t++) {
      const [ex, ey] = error();
      const at: LngLat = f.toLngLat([Math.min(t, stopsAfter) * metresASecond + ex, ey]);
      const p = filter.add({ at, accuracyM, time: t * 1000 + 1, speed: speed ? (t <= stopsAfter ? metresASecond : 0) : null });
      if (p) steps.push(p);
      if (hasStopped(steps)) return t;
    }
    return null;
  };
  it('takes a few seconds in one place', () => {
    for (let seed = 1; seed < 60; seed++) for (const speed of [true, false]) expect(speaks(seed, 0, 0, speed), `seed ${seed}`).toBeLessThanOrEqual(9);
  });
  it('isn’t so of someone who takes the phone out on the way', () => {
    for (const walk of [0.7, 1, 1.3, 4]) {
      let early = 0;
      for (let seed = 1; seed < 100; seed++) for (const speed of [true, false]) if (speaks(seed, walk, 25, speed)! < 25) early++;
      expect(early, `${walk} metres a second`).toBe(0);
    }
  });
  it('is so again soon after they get there', () => {
    for (let seed = 1; seed < 60; seed++) for (const speed of [true, false]) {
      const at = speaks(seed, 1.3, 25, speed)!;
      expect(at - 25, `seed ${seed}`).toBeLessThanOrEqual(14);
    }
  });
});
