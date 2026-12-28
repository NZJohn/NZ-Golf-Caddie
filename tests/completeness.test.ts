import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bigGaps, completeness, coursePar, mainHoles, sayHoles } from '../src/course/completeness.ts';
import { addHoleChange, buildCourse } from '../src/course/edits.ts';
import { editId, type Change, type Course, type CourseEdit, type Scorecard } from '../src/course/mine.ts';
import { shippedCourses } from '../src/course/shipped.ts';
import type { CoursePack } from '../src/course/types.ts';

const DIR = new URL('../data/courses/', import.meta.url);
const read = (id: string): CoursePack => JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8')) as CoursePack;
const course = (pack: CoursePack | string, extra: Partial<Course> = {}): Course => {
  const p = typeof pack === 'string' ? read(pack) : pack;
  return { id: p.id, pack: p, original: p, teeSpots: {}, cards: [], edits: [], orphans: [], ...extra };
};
const gap = (c: Course, id: string) => completeness(c).gaps.find((g) => g.id === id);
const said = (c: Course) => completeness(c).gaps.map((g) => `${g.label}: ${g.detail}`);
const card = (c: Course, change: Partial<Scorecard> = {}): Scorecard => ({
  id: 'c1',
  courseId: c.id,
  loopId: c.pack.loops[0]?.id ?? 'all',
  tee: 'White',
  colour: 'white',
  gender: 'men',
  holes: (c.pack.holes.length ? mainHoles(c) : Array.from({ length: 9 }, () => null)).map((_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1, lengthM: 340 })),
  rating: 70.1,
  slope: 121,
  updatedAt: 1,
  ...change,
});

it('says which holes in as few words as it can', () => {
  expect(sayHoles([])).toBe('');
  expect(sayHoles([7])).toBe('7');
  expect(sayHoles([12, 4, 7])).toBe('4, 7 and 12');
  expect(sayHoles([1, 2, 5, 6, 7, 8])).toBe('1, 2 and 5 to 8');
  expect(sayHoles([9, 10, 11, 12])).toBe('9 to 12');
});

describe('every South Island course', () => {
  const ids = readdirSync(DIR).filter((f) => f.endsWith('.json') && !['index.json', 'photos.json'].includes(f)).map((f) => f.slice(0, -5));
  const all = ids.map((id) => ({ id, course: course(id), c: completeness(course(id)) }));

  it('gets a score from 0 to 100 that adds up', () => {
    expect(all).toHaveLength(164);
    for (const { id, c } of all) {
      expect(c.score, id).toBeGreaterThanOrEqual(0);
      expect(c.score, id).toBeLessThanOrEqual(100);
      expect(c.parts.reduce((s, p) => s + p.of, 0), id).toBe(100);
      for (const p of c.parts) expect(p.points <= p.of && p.points >= 0, `${id} ${p.label}`).toBe(true);
      expect(Math.abs(c.parts.reduce((s, p) => s + p.points, 0) - c.score), id).toBeLessThan(1);
    }
  });
  it('says why whenever points are missing, in words fit to show', () => {
    for (const { id, c } of all) {
      if (c.score < 100) expect(c.gaps.length, id).toBeGreaterThan(0);
      for (const g of c.gaps) {
        expect(g.detail, id).toMatch(/\S/);
        expect(`${g.label} ${g.detail}`, id).not.toMatch(/undefined|null|NaN|no bunkers|\s\s/i);
        // Everything that can be fixed says where, and a fact has nowhere to go.
        expect(!!g.fix, `${id} ${g.id}`).toBe(g.kind !== 'fact');
      }
    }
  });
  it('sends every fix to a hole that exists', () => {
    for (const { id, course: k, c } of all) {
      for (const { fix } of c.gaps) if (fix?.screen === 'edit' && fix.sub) expect(k.pack.holes.some((h) => h.id === fix.sub), id).toBe(true);
    }
  });
  it('agrees with the course list about the big gaps', () => {
    for (const s of shippedCourses('https://example.org/').list()) {
      const { c, course: k } = all.find((x) => x.id === s.id)!;
      expect(s.numbered, s.id).toBe(k.pack.holes.filter((h) => h.number !== null).length);
      expect(bigGaps(s).includes('Outline only'), s.id).toBe(c.mapped === 0);
      expect(bigGaps(s).includes('Rough heights only'), s.id).toBe(c.gaps.some((g) => g.id === 'heights'));
      expect(bigGaps(s).includes('Holes not numbered'), s.id).toBe(c.mapped > 0 && !c.playable && c.gaps.some((g) => g.id === 'numbers' && g.detail.startsWith('All')));
    }
  });
});

describe('one course at a time', () => {
  it('Wānaka has everything but a card, because par by tee counts', () => {
    const c = completeness(course('wanaka-golf-club'));
    expect(c).toMatchObject({ score: 90, playable: true, holes: 18, mapped: 18 });
    expect(c.gaps.map((g) => g.id)).toEqual(['card']);
    expect(coursePar(course('wanaka-golf-club'))).toEqual([{ label: 'Par, men', par: 70 }, { label: 'Par, women', par: 72 }]);
    expect(coursePar(course('christchurch-golf-club'))).toEqual([{ label: 'Par', par: 72 }]);
    expect(coursePar(course('the-hills'))).toEqual([]);
  });
  it('gives no par for the course while some of its holes aren’t on the map', () => {
    const c = read('christchurch-golf-club');
    const gone = { field: 'hole', target: c.holes[4]!.id, value: null } as const;
    const less = buildCourse(c, [{ ...gone, id: editId(c.id, gone), courseId: c.id, updatedAt: 1 }], []);
    expect(completeness(less)).toMatchObject({ holes: 18, mapped: 17 });
    expect(coursePar(less)).toEqual([]);
  });
  it('Christchurch needs a stroke index, and says for which holes', () => {
    expect(said(course('christchurch-golf-club'))).toContain('Stroke index: All 18 holes');
    expect(gap(course('christchurch-golf-club'), 'strokeIndex')?.fix).toEqual({ screen: 'cards', sub: 'new' });
  });
  it('Castle Hill has only an outline', () => {
    const c = completeness(course('castle-hill-golf-course-9-hole-rustic'));
    expect(c).toMatchObject({ score: 5, playable: false, holes: 0, mapped: 0 });
    expect(c.gaps[0]).toMatchObject({ label: 'No holes mapped', fix: { screen: 'edit', sub: null } });
  });
  it('a card for a course with no holes on the map counts for what it says', () => {
    const k = course('castle-hill-golf-course-9-hole-rustic');
    const c = completeness({ ...k, cards: [card(k)] });
    expect(c).toMatchObject({ holes: 9, mapped: 0, playable: false, score: 5 + 10 + 12 + 8 });
    expect(c.gaps.map((g) => g.id)).toEqual(['holes', 'bunkers']);
  });
  it('one hole drawn on an outline is not a course, with or without a card', () => {
    const pack = read('castle-hill-golf-course-9-hole-rustic');
    const [x, y] = pack.centre;
    const drawn = (n: number, cards: Scorecard[] = []) =>
      buildCourse(pack, Array.from({ length: n }, (_, i): CourseEdit => {
        const c = addHoleChange(i + 1, [x + i / 1000, y], [x + i / 1000, y + 0.003], `user:${i}`);
        return { ...c, id: editId(pack.id, c), courseId: pack.id, updatedAt: 1 };
      }), cards);
    const nine = card(course(pack), { loopId: 'all' });
    expect(completeness(drawn(1))).toMatchObject({ playable: false, holes: 1, mapped: 1 });
    expect(said(drawn(1))[0]).toBe('Only 1 hole mapped: Most courses have 9 or 18. If there are more, you can add them.');
    expect(completeness(drawn(1)).score).toBeLessThan(15);
    // The card says there are nine.
    expect(completeness(drawn(3, [nine]))).toMatchObject({ playable: false, holes: 9, mapped: 3 });
    expect(said(drawn(3, [nine]))[0]).toBe('Holes not mapped: 4 to 9');
    expect(coursePar(drawn(3, [nine]))).toEqual([]);
    expect(completeness(drawn(9, [nine]))).toMatchObject({ playable: true, holes: 9, mapped: 9 });
    expect(coursePar(drawn(9, [nine]))).toEqual([{ label: 'Par', par: 36 }]);
    // Going round twice doesn't make it eighteen holes.
    const twice = { ...nine, holes: Array.from({ length: 18 }, (_, i) => ({ ...nine.holes[0]!, number: i + 1 })) };
    expect(completeness(drawn(9, [twice]))).toMatchObject({ playable: true, holes: 9, mapped: 9 });
  });
  it('Te Anau has four holes with no number, and says which numbers are free', () => {
    const c = completeness(course('te-anau-golf-club'));
    expect(c).toMatchObject({ holes: 18, mapped: 18, playable: false });
    expect(c.gaps[0]).toMatchObject({ label: 'Holes with no number', detail: '4 holes, and there is no 9 to 12' });
  });
  it('sends a hole that only lacks its number to the editor, not to a card that is already full', () => {
    const t = course('te-anau-golf-club');
    const full = card(t, { loopId: 'all' });
    expect(gap({ ...t, cards: [full] }, 'par')?.fix).toEqual({ screen: 'edit', sub: t.pack.holes.find((h) => h.number === null)!.id });
    const partly = { ...full, id: 'c2', holes: full.holes.map((h) => ({ ...h, par: h.number === 3 ? null : 4 })) };
    expect(gap({ ...t, cards: [full, partly] }, 'par')?.fix).toEqual({ screen: 'cards', sub: 'c2' });
    expect(gap(t, 'par')?.fix).toEqual({ screen: 'cards', sub: 'new' });
  });
  it('spare holes don’t count against a course', () => {
    expect(mainHoles(course('otago-golf-club')).map((h) => h.number)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(completeness(course('otago-golf-club')).gaps.map((g) => g.id)).toEqual(['strokeIndex', 'card']);
    expect(completeness(course('taieri-lakes-golf-club'))).toMatchObject({ holes: 18, playable: true });
    expect(gap(course('taieri-lakes-golf-club'), 'extra')).toMatchObject({ kind: 'check' });
    expect(said(course('port-chalmers-golf-club'))).toContain('An extra hole with no number: It may be a spare or for practice.');
  });
  it('two holes with one number are pointed out, and are a fault only where another number is missing', () => {
    expect(gap(course('highfield-golf-club'), 'twice')).toMatchObject({ detail: '15', kind: 'check' });
    expect(completeness(course('highfield-golf-club')).playable).toBe(true);
    expect(gap(course('waikaka-golf-club'), 'twice')).toMatchObject({ detail: '3. There is no 4', kind: 'missing' });
    expect(completeness(course('waikaka-golf-club')).playable).toBe(false);
  });
  it('rough heights are a fact and not a job to do', () => {
    expect(gap(course('cromwell-golf-club'), 'heights')).toMatchObject({ kind: 'fact', fix: null });
  });
});

describe('what the player adds', () => {
  const base = course('christchurch-golf-club');
  it('a full card fills par, stroke index and lengths', () => {
    const c = completeness({ ...base, cards: [card(base)] });
    expect(c.score).toBe(100);
    expect(c.gaps).toEqual([]);
  });
  it('a card that isn’t finished says what it lacks and links to itself', () => {
    const half = card(base, { slope: null });
    half.holes = half.holes.map((h) => (h.number > 14 ? { ...h, lengthM: null, strokeIndex: null } : h));
    const c = completeness({ ...base, cards: [half] });
    expect(c.gaps.map((g) => [g.id, g.detail, g.fix])).toEqual([
      ['strokeIndex', 'Holes 15 to 18', { screen: 'cards', sub: 'c1' }],
      ['card', 'Lengths for 15 to 18 and slope', { screen: 'cards', sub: 'c1' }],
    ]);
    expect(c.score).toBeLessThan(97);
  });
  it('a tee set by standing on it counts', () => {
    const k = course('port-chalmers-golf-club');
    const before = completeness(k);
    const [first, ...rest] = mainHoles(k);
    const spot = { name: 'White', colour: 'white' as const, point: first!.line[0]!, accuracyM: 4 };
    const one = completeness({ ...k, teeSpots: { [first!.id]: [spot] } });
    expect(one.gaps.find((g) => g.id === 'tees')?.detail).toBe('Holes 2 to 9');
    expect(one.score).toBeGreaterThan(before.score);
    expect(completeness({ ...k, teeSpots: Object.fromEntries([first!, ...rest].map((h) => [h.id, [spot]])) }).gaps.some((g) => g.id === 'tees')).toBe(false);
  });
  const edited = (id: string, changes: Change[]): Course =>
    buildCourse(read(id), changes.map((c): CourseEdit => ({ ...c, id: editId(id, c), courseId: id, updatedAt: 1 })), []);
  it('numbering the four holes at Te Anau makes it ready for a round', () => {
    const none = read('te-anau-golf-club').holes.filter((h) => h.number === null);
    const c = completeness(edited('te-anau-golf-club', none.map((h, i) => ({ field: 'number', target: h.id, value: 9 + i }))));
    expect(c).toMatchObject({ playable: true, holes: 18, mapped: 18 });
    expect(c.gaps.some((g) => g.id === 'numbers')).toBe(false);
  });
  it('adding nine holes to an outline makes it ready for a round, with the rest still to do', () => {
    const { centre } = read('castle-hill-golf-course-9-hole-rustic');
    const at = (i: number): [number, number] => [centre[0] + i * 0.001, centre[1]];
    const changes = Array.from({ length: 9 }, (_, i): Change => ({ field: 'hole', target: `user:${i}`, value: { number: i + 1, line: [at(i), [at(i)[0], centre[1] + 0.003]] } }));
    const c = completeness(edited('castle-hill-golf-course-9-hole-rustic', changes));
    expect(c).toMatchObject({ playable: true, holes: 9, mapped: 9, score: 45 });
    expect(c.gaps.map((g) => g.id)).toEqual(['par', 'greens', 'strokeIndex', 'tees', 'card', 'bunkers']);
  });
  it('taking a hole away is noticed', () => {
    const pack = structuredClone(base.pack);
    pack.holes = pack.holes.filter((h) => h.number !== 7);
    const c = completeness(course(pack));
    expect(c).toMatchObject({ playable: false, holes: 18, mapped: 17 });
    expect(c.gaps[0]).toMatchObject({ label: 'Hole not mapped', detail: '7', fix: { screen: 'edit' } });
  });
  it('one bunker is enough to say that bunkers are mapped', () => {
    const k = course('lake-hawea-golf-club');
    expect(gap(k, 'bunkers')).toMatchObject({ label: 'Bunkers not mapped', kind: 'check' });
    const pack = { ...k.pack, features: [...k.pack.features, { id: 'user:1', kind: 'bunker' as const, geometry: { type: 'Point' as const, coordinates: k.pack.centre } }] };
    expect(gap(course(pack), 'bunkers')).toBeUndefined();
  });
  it('a club with three nines, each starting at 1, isn’t full of repeats', () => {
    const nines = [0, 1, 2].flatMap((n) => base.pack.holes.slice(0, 9).map((h) => ({ ...h, id: `${h.id}/${n}` })));
    const loops = [0, 1, 2].map((n) => ({ id: `loop-${n}`, name: `Nine ${n}`, holeIds: nines.slice(n * 9, n * 9 + 9).map((h) => h.id) }));
    const c = completeness(course({ ...base.pack, holes: nines, loops }));
    expect(c).toMatchObject({ holes: 27, mapped: 27, playable: true });
    expect(c.gaps.some((g) => g.id === 'twice')).toBe(false);
  });
});
