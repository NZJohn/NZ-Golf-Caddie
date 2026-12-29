import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addDigit, cells, finished, firstEmpty, getCell, paste, readTyped, setCell, showCell, showTyped, step, type Cell, type CellField } from '../src/course/cardTyping.ts';
import { buildCourse } from '../src/course/edits.ts';
import { editId, type Change, type Course, type CourseEdit, type Scorecard, type ScorecardHole } from '../src/course/mine.ts';
import {
  cardHole, cardIssues, cardShapes, confirmMap, holeInfo, mapHasIndex, mapHole, mapTees, newCard, printed, remap, sayFact, setHole, shapeOf, setUnit, totals, unconfirmed, type CardStart,
} from '../src/course/scorecard.ts';
import type { CoursePack, Hole } from '../src/course/types.ts';

// Made-up courses and numbers. Nothing here is copied from a real card.
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const INDEX = [7, 13, 17, 1, 9, 15, 11, 3, 5, 8, 18, 2, 14, 6, 10, 16, 4, 12];
const METRES = [352, 471, 148, 389, 331, 162, 488, 365, 340, 347, 131, 402, 465, 358, 327, 155, 377, 493];

type Tags = Hole['byTee'];
const hole = (number: number | null, over: { par?: number; index?: number; line?: number; byTee?: Tags; id?: string } = {}): Hole =>
  ({
    id: over.id ?? `osm:w${number}`,
    number,
    par: over.par === undefined ? { value: null, source: 'none' } : { value: over.par, source: 'osm' },
    strokeIndex: over.index === undefined ? { value: null, source: 'none' } : { value: over.index, source: 'osm' },
    byTee: over.byTee ?? {},
    lineLengthM: over.line ?? 0,
  }) as Hole;
const course = (holes: Hole[], loops: [string, Hole[]][] = [], cards: Scorecard[] = []): Course => {
  const pack = { id: 'c', name: 'Made-up links', holes, loops: loops.map(([name, hs], i) => ({ id: `loop-${i + 1}`, name, holeIds: hs.map((h) => h.id) })) } as unknown as CoursePack;
  return { id: 'c', pack, original: pack, teeSpots: {}, cards, edits: [], orphans: [] };
};
const eighteen = (tags: (i: number) => Parameters<typeof hole>[1] = () => ({})) => PARS.map((_, i) => hole(i + 1, { line: METRES[i], ...tags(i) }));
const card = (over: Partial<Scorecard> = {}): Scorecard => ({
  id: 'k', courseId: 'c', loopId: 'loop-1', tee: 'White', colour: 'white', gender: 'men', rating: null, slope: null, updatedAt: 1,
  holes: PARS.map((par, i): ScorecardHole => ({ number: i + 1, par, strokeIndex: INDEX[i]!, lengthM: METRES[i]! })),
  ...over,
});
const nine = (index: (number | null)[]): Scorecard => card({ holes: card().holes.slice(0, 9).map((h, i) => ({ ...h, strokeIndex: index[i] ?? null })) });
const start = (c: Course, over: Partial<CardStart> = {}): CardStart => ({ id: 'n', shape: cardShapes(c)[0]!, tee: 'White', colour: 'white', gender: 'men', unit: 'metres', now: 5, ...over });
const texts = (c: Scorecard, on?: Course) => cardIssues(c, on).map((i) => i.text);

describe('what to show for a hole', () => {
  const byTee: Tags = {
    blue: { strokeIndex: 6 }, 'men:blue': { par: 4 }, 'men:white': { par: 4, strokeIndex: 4 }, 'men:yellow': { par: 4, strokeIndex: 2 },
    'women:white': { par: 5, strokeIndex: 15 }, 'women:yellow': { par: 5, strokeIndex: 15 },
  };
  const holes = [hole(1, { byTee, line: 400 }), hole(2, { par: 3, index: 9, line: 150 }), hole(3)];
  const c = course(holes, [['3 mapped holes', holes]]);

  it('keeps men and women apart when no card is chosen', () => {
    const { par, strokeIndex } = holeInfo(c, 'osm:w1');
    expect(par).toMatchObject({ value: null, source: 'osm', varies: [{ label: 'Men', value: 4 }, { label: 'Women', value: 5 }] });
    expect(sayFact(par)).toBe('4 or 5');
    expect(strokeIndex.value).toBeNull();
    expect(strokeIndex.varies!.map((v) => `${v.label} ${v.value}`)).toEqual(['Blue, men 6', 'White, men 4', 'Yellow, men 2', 'White, women 15', 'Yellow, women 15']);
  });
  it('uses the plain tag, and says when nothing is known', () => {
    expect(holeInfo(c, 'osm:w2')).toEqual({ par: { value: 3, source: 'osm' }, strokeIndex: { value: 9, source: 'osm' }, lengthM: { value: 150, source: 'derived' } });
    expect(holeInfo(c, 'osm:w3')).toEqual({ par: { value: null, source: 'none' }, strokeIndex: { value: null, source: 'none' }, lengthM: { value: null, source: 'none' } });
    expect(holeInfo(c, 'gone').par.source).toBe('none');
    expect(sayFact(holeInfo(c, 'osm:w3').par)).toBe('');
  });
  it('reads the card first and fills its gaps from the same tee on the map', () => {
    const blank = (gender: 'men' | 'women', tee: string) => card({ gender, tee, colour: null, holes: [1, 2, 3].map((number) => ({ number, par: null, strokeIndex: null, lengthM: null })) });
    expect(holeInfo(c, 'osm:w1', blank('women', 'White'))).toMatchObject({ par: { value: 5, source: 'osm' }, strokeIndex: { value: 15, source: 'osm' } });
    expect(holeInfo(c, 'osm:w1', blank('men', 'Yellow')).strokeIndex.value).toBe(2);
    const mine = setHole(blank('men', 'White'), 1, 'par', 5);
    expect(holeInfo(c, 'osm:w1', mine).par).toEqual({ value: 5, source: 'user' });
    expect(holeInfo(c, 'osm:w1', { ...mine, holes: mine.holes.map((h) => ({ ...h, lengthM: 388 })) }).lengthM).toEqual({ value: 388, source: 'user' });
  });
  it('never borrows another tee’s stroke index or the other gender’s tee', () => {
    const at = (gender: 'men' | 'women', tee: string) => holeInfo(c, 'osm:w1', card({ gender, tee, colour: null, holes: [{ number: 1, par: null, strokeIndex: null, lengthM: null }] }));
    expect(at('men', 'Black')).toMatchObject({ par: { value: 4 }, strokeIndex: { value: null, source: 'none' } }); // par is the same from every men's tee
    expect(at('women', 'Blue')).toMatchObject({ par: { value: 5 }, strokeIndex: { value: null } }); // "blue" here is the men's blue
    expect(at('men', 'Blue').strokeIndex.value).toBe(6);
  });
  it('goes by the player’s own cards when none is chosen, if they agree', () => {
    const men = card({ id: 'm', holes: [{ number: 1, par: 4, strokeIndex: 3, lengthM: 380 }] });
    const women = card({ id: 'w', gender: 'women', holes: [{ number: 1, par: 5, strokeIndex: 3, lengthM: 350 }] });
    expect(holeInfo({ ...c, cards: [men] }, 'osm:w1')).toMatchObject({ par: { value: 4, source: 'user' }, lengthM: { value: 380, source: 'user' } });
    const both = holeInfo({ ...c, cards: [men, women] }, 'osm:w1');
    expect(both.par).toMatchObject({ value: null, varies: [{ value: 4 }, { value: 5 }] });
    expect(both.strokeIndex.value).toBe(3);
    expect(both.lengthM).toEqual({ value: 400, source: 'derived' });
  });
  it('lets a tag for one tee or for women beat the plain one', () => {
    const t = course([hole(1, { par: 4, index: 3, byTee: { women: { par: 5 }, 'men:red': { strokeIndex: 8 } } })]);
    const blank = { holes: [{ number: 1, par: null, strokeIndex: null, lengthM: null }] };
    expect(holeInfo(t, 'osm:w1', card({ gender: 'women', ...blank })).par.value).toBe(5);
    expect(holeInfo(t, 'osm:w1', card(blank))).toMatchObject({ par: { value: 4 }, strokeIndex: { value: 3 } });
    expect(holeInfo(t, 'osm:w1', card({ tee: 'Red', colour: 'red', ...blank })).strokeIndex.value).toBe(8);
    expect(holeInfo(t, 'osm:w1').par.varies).toMatchObject([{ label: 'Other tees', value: 4 }, { label: 'Women', value: 5 }]);
    expect(mapTees(t)).toEqual([{ tee: 'Red', colour: 'red', genders: ['men'] }]);
  });
  it('gives Wānaka’s first hole two pars', () => {
    const pack = JSON.parse(readFileSync('data/courses/wanaka-golf-club.json', 'utf8')) as CoursePack;
    const w: Course = { id: pack.id, pack, original: pack, teeSpots: {}, cards: [], edits: [], orphans: [] };
    expect(sayFact(holeInfo(w, pack.holes[0]!.id).par)).toBe('4 or 5');
    const par = (gender: 'men' | 'women') => totals(newCard(w, start(w, { gender }))).total.par;
    expect([par('men'), par('women')]).toEqual([70, 72]);
    expect(mapTees(w).map((t) => t.tee).sort()).toEqual(['Blue', 'White', 'Yellow']);
  });
});

describe('which holes a card is for', () => {
  const nines = eighteen().slice(0, 9);
  it('offers 18, or 9 once or twice round', () => {
    const all = eighteen();
    expect(cardShapes(course([...all, hole(19)], [['18 holes', all], ['Spare hole 19', [hole(19)]]])).map((s) => s.name)).toEqual(['18 holes']);
    expect(cardShapes(course(nines, [['9 holes', nines]])).map((s) => [s.name, s.numbers.length])).toEqual([['9 holes', 9], ['18 holes, going round twice', 18]]);
  });
  it('goes by number where holes are missing from the map', () => {
    const some = [...eighteen().slice(0, 8), ...eighteen().slice(12)];
    const split = course(some, [['8 mapped holes', some.slice(0, 8)], ['6 mapped holes', some.slice(8)]]);
    expect(cardShapes(split).map((s) => [s.loopId, s.name])).toEqual([['all', '18 holes'], ['all', '9 holes']]);
    const k = newCard(split, start(split));
    expect(mapHole(split, k, 14)?.id).toBe('osm:w14');
    expect(mapHole(split, k, 10)).toBeNull();
    expect(cardShapes(course([])).map((s) => s.name)).toEqual(['18 holes', '9 holes']);
    expect(cardShapes(course([hole(null, { id: 'a' })]))[0]!.name).toBe('9 holes');
  });
  it('matches both times round a nine', () => {
    const c = course(nines, [['9 holes', nines]]);
    const k = { ...newCard(c, start(c, { shape: cardShapes(c)[1]! })), holes: card().holes };
    expect(mapHole(c, k, 12)?.number).toBe(3);
    expect(cardHole(c, k, 'osm:w3', 2)?.number).toBe(12);
    expect(holeInfo(c, 'osm:w3', k).par.value).toBe(3);
    expect(holeInfo(c, 'osm:w3', k, 2).par.value).toBe(4);
  });
  it('leaves two holes with the same number alone', () => {
    const c = course([hole(1, { id: 'a', par: 4 }), hole(1, { id: 'b', par: 5 })]);
    expect(newCard(c, start(c)).holes[0]!.par).toBeNull();
  });
});

describe('a card after the player changes the map', () => {
  const pack = (id: string) => JSON.parse(readFileSync(`data/courses/${id}.json`, 'utf8')) as CoursePack;
  const change = (courseId: string, c: Change): CourseEdit => ({ ...c, id: editId(courseId, c), courseId, updatedAt: 1 });
  const w = pack('wanaka-golf-club');
  const full = card({ courseId: w.id, holes: card().holes.map((h) => ({ ...h, lengthM: Math.round(w.holes[h.number - 1]!.lineLengthM) })) });

  it.each([1, 5, 9, 10, 14, 18])('hole %i losing its number leaves the other holes with what was typed', (n) => {
    const c = buildCourse(w, [change(w.id, { field: 'number', target: w.holes[n - 1]!.id, value: null })], [full]);
    for (let i = 1; i <= 18; i++) expect(mapHole(c, full, i)?.number ?? null, `hole ${i}`).toBe(i === n ? null : i);
    for (const h of c.pack.holes) {
      if (h.number === null) continue;
      expect(holeInfo(c, h.id)).toMatchObject({ par: { value: PARS[h.number - 1], source: 'user' }, strokeIndex: { value: INDEX[h.number - 1], source: 'user' }, lengthM: { source: 'user' } });
    }
    expect(texts(full, c).filter((t) => /map measures/.test(t))).toEqual([]);
    expect(cardShapes(c).map((s) => s.name)).toEqual(['18 holes', '9 holes']);
  });
  it('an 18 with its back nine half mapped is not a nine played twice', () => {
    const t = pack('te-anau-golf-club');
    const spare = t.holes.find((h) => h.number === null)!;
    const c = buildCourse(t, [change(t.id, { field: 'number', target: spare.id, value: 9 })], []);
    expect(c.pack.loops.map((l) => l.name)).toEqual(['9 holes', '6 mapped holes']);
    expect(cardShapes(c).map((s) => [s.loopId, s.name])).toEqual([['all', '18 holes'], ['all', '9 holes']]);
    const k = newCard(c, start(c));
    expect([mapHole(c, k, 9)?.id, mapHole(c, k, 10), mapHole(c, k, 13)?.number]).toEqual([spare.id, null, 13]);
  });
  it('a card typed before the map was mended still counts as one for that round', () => {
    const t = pack('te-anau-golf-club');
    const early = newCard({ ...course([]), pack: t }, start({ ...course([]), pack: t }));
    expect(early.loopId).toBe('all');
    const edits = t.holes.filter((h) => h.number === null).map((h, i) => change(t.id, { field: 'number', target: h.id, value: 9 + i }));
    const c = buildCourse(t, edits, [early]);
    expect(cardShapes(c).map((s) => [s.loopId, s.name])).toEqual([['loop-1', '18 holes']]);
    expect(shapeOf(early, cardShapes(c))?.loopId).toBe('loop-1');
    expect(shapeOf({ ...early, holes: early.holes.slice(0, 9) }, cardShapes(c))).toBeUndefined();
  });
  it('a nine beside a full 18 can still be played twice', () => {
    const long = eighteen();
    const short = eighteen().slice(0, 9).map((h) => ({ ...h, id: `short${h.number}` }));
    const stray = hole(15, { id: 'stray' });
    const c = course([...long, ...short, stray], [['18 holes A', long], ['9 holes B', short], ['1 mapped hole', [stray]]]);
    expect(cardShapes(c).map((s) => s.name)).toEqual(['18 holes A', '9 holes B', '9 holes B, going round twice']);
    expect(mapHole(c, card({ loopId: 'loop-2' }), 12)?.id).toBe('short3');
  });
});

describe('starting a card', () => {
  const all = eighteen((i) => ({ par: PARS[i]! }));
  const c = course(all, [['18 holes', all]]);
  it('marks what came from the map until it is changed or checked', () => {
    const k = newCard(c, start(c));
    expect(k.holes[1]).toEqual({ number: 2, par: 5, strokeIndex: null, lengthM: null, fromMap: ['par'] });
    expect(unconfirmed(k)).toEqual(['par']);
    expect(holeInfo(c, 'osm:w2', k).par.source).toBe('osm');
    expect(setHole(k, 2, 'par', 4).holes[1]).toEqual({ number: 2, par: 4, strokeIndex: null, lengthM: null });
    expect(setHole(k, 2, 'lengthM', 400).holes[1]!.fromMap).toEqual(['par']);
    const sure = confirmMap(k, 'par');
    expect(unconfirmed(sure)).toEqual([]);
    expect(sure.holes.map((h) => h.par)).toEqual(PARS);
    expect(holeInfo(c, 'osm:w2', sure).par.source).toBe('user');
  });
  it('takes par and stroke index from another card, and asks only for lengths', () => {
    const k = newCard(c, start(c, { tee: 'Yellow', like: card() }));
    expect(k.holes.map((h) => h.strokeIndex)).toEqual(INDEX);
    expect(k.holes.every((h) => h.lengthM === null)).toBe(true);
    expect(firstEmpty(k, 'down')).toEqual({ field: 'lengthM', number: 1 });
    expect(k).toMatchObject({ tee: 'Yellow', id: 'n', rating: null });
  });
  it('a copy never takes the other tee’s numbers that only came from the map', () => {
    const t = [1, 2, 3].map((n) => hole(n, { byTee: { 'men:white': { par: 4, strokeIndex: n }, 'men:yellow': { par: 4, strokeIndex: n + 10 }, 'women:yellow': { par: 5 } } }));
    const m = course(t);
    const shape = { loopId: 'all', numbers: [1, 2, 3] };
    const white = setHole(newCard(m, start(m, { shape })), 2, 'strokeIndex', 7); // hole 2 is off the paper card
    const copy = (over: Partial<CardStart>) => newCard(m, start(m, { shape, like: white, ...over })).holes;
    expect(copy({ tee: 'Yellow', colour: 'yellow' }).map((h) => [h.strokeIndex, h.fromMap])).toEqual([[11, ['par', 'strokeIndex']], [7, ['par']], [13, ['par', 'strokeIndex']]]);
    expect(copy({ tee: 'Black', colour: 'black' }).map((h) => [h.par, h.strokeIndex])).toEqual([[4, null], [4, 7], [4, null]]);
    expect(copy({ tee: 'Yellow', colour: 'yellow', gender: 'women' }).map((h) => [h.par, h.strokeIndex])).toEqual([[5, null], [5, 7], [5, null]]);
  });
  it('asks the map again when the card turns out to be for women, but keeps what was typed', () => {
    const t = [1, 2].map((n) => hole(n, { byTee: { 'men:white': { par: 4, strokeIndex: n }, 'women:white': { par: 5 } } }));
    const w = course(t);
    const men = setHole(newCard(w, start(w, { shape: { loopId: 'all', numbers: [1, 2, 3] } })), 2, 'par', 3);
    expect(remap(w, { ...men, gender: 'women' }).holes).toEqual([
      { number: 1, par: 5, strokeIndex: null, lengthM: null, fromMap: ['par'] },
      { number: 2, par: 3, strokeIndex: null, lengthM: null },
      { number: 3, par: null, strokeIndex: null, lengthM: null },
    ]);
  });
  it('knows when the map has this tee’s own stroke index', () => {
    const t = [hole(1, { byTee: { 'men:white': { strokeIndex: 5 } } })];
    expect(mapHasIndex(course(t), start(course(t)))).toBe(true);
    expect(mapHasIndex(course(t), start(course(t), { tee: 'Blue', colour: 'blue' }))).toBe(false);
  });
  it('uses the 9-hole stroke index only for a round of nine', () => {
    const t = eighteen((i) => ({ byTee: { white: { strokeIndex: INDEX[i]!, strokeIndex9: (i % 9) + 1 } } })).slice(0, 9);
    const n = course(t, [['9 holes', t]]);
    const [once, twice] = cardShapes(n).map((shape) => newCard(n, start(n, { shape })));
    expect(once!.holes[4]!.strokeIndex).toBe(5);
    expect(twice!.holes[4]!.strokeIndex).toBe(INDEX[4]);
    expect(twice!.holes[13]!.strokeIndex).toBeNull();
  });
});

describe('adding up', () => {
  it('gives out, in and total as the card prints them', () => {
    const t = totals(card());
    expect([t.out!.par, t.in!.par, t.total.par]).toEqual([36, 36, 72]);
    expect([t.out!.length, t.in!.length, t.total.length]).toEqual([3046, 3055, 6101]);
    expect(t.total.parDone && t.total.lengthDone).toBe(true);
  });
  it('adds up what there is so far, and has no out or in for nine', () => {
    const t = totals(setHole(card(), 3, 'lengthM', null));
    expect(t.out).toMatchObject({ length: 2898, lengthDone: false, parDone: true });
    expect(totals(nine(INDEX))).toMatchObject({ out: null, in: null, total: { par: 36 } });
    expect(totals(card({ holes: [{ number: 1, par: null, strokeIndex: null, lengthM: null }] })).total.par).toBeNull();
  });
  it('gives every typed yard back exactly, and adds them exactly', () => {
    let yards = 0;
    let k = card({ unit: 'yards' });
    for (let n = 80; n <= 660; n++) {
      k = setCell(k, { field: 'lengthM', number: 4 }, n);
      expect(getCell(k, { field: 'lengthM', number: 4 })).toBe(n);
    }
    METRES.forEach((n, i) => {
      yards += n + 7;
      k = setCell(k, { field: 'lengthM', number: i + 1 }, n + 7);
    });
    expect(totals(k).total.length).toBe(yards);
    expect(totals(k).total.lengthM).toBeCloseTo(yards * 0.9144, 6);
  });
  it('keeps the typed numbers when the card turns out to be in yards', () => {
    const k = setUnit(card(), 'yards');
    expect(k.holes.map((h) => printed(k, h.lengthM!))).toEqual(METRES);
    expect(k.holes[0]!.lengthM).toBeCloseTo(352 * 0.9144, 9);
    expect(setUnit(k, 'metres').holes.map((h) => Math.round(h.lengthM!))).toEqual(METRES);
  });
});

describe('things worth checking', () => {
  const all = eighteen();
  const c = course(all, [['18 holes', all]]);
  it('is quiet about a good card', () => {
    expect(texts(card({ rating: 71.2, slope: 121 }), c)).toEqual([]);
    expect(texts(card({ gender: 'women', holes: card().holes.map((h) => ({ ...h, lengthM: h.lengthM! * 0.86 })) }), c)).toEqual([]);
  });
  it('asks about odd pars, but takes them', () => {
    expect(texts(setHole(card(), 2, 'par', 7))).toContain('Hole 2 is down as par 7, which is unusual.');
    expect(texts(setHole(setHole(card(), 2, 'par', 6), 2, 'lengthM', 640))).toEqual([]);
  });
  it('finds repeated and unused stroke indexes', () => {
    expect(texts(setHole(card(), 9, 'strokeIndex', 7))).toEqual(['Stroke index 7 is on holes 1 and 9. No hole has 5.']);
    const two = setHole(setHole(card(), 9, 'strokeIndex', 7), 10, 'strokeIndex', 2);
    expect(texts(two)).toEqual(['Stroke index 7 is on holes 1 and 9.', 'Stroke index 2 is on holes 10 and 12.', 'No hole has stroke index 5 and 8.']);
    expect(texts(setHole(card(), 9, 'strokeIndex', 21))).toContain('Hole 9 has stroke index 21. They only go from 1 to 18.');
  });
  it('accepts every way of numbering a nine', () => {
    const none = (index: number[]) => expect(texts(nine(index))).toEqual([]);
    none([4, 1, 9, 2, 6, 8, 5, 3, 7]);
    none([7, 1, 17, 3, 11, 15, 9, 5, 13]);
    none([8, 2, 18, 4, 12, 16, 10, 6, 14]);
    none([7, 13, 17, 1, 9, 15, 11, 3, 4].map((v, i) => (i === 0 ? 8 : v))); // two even: no clear pattern
    expect(texts(nine([7, 1, 17, 4, 11, 15, 9, 5, 13]))).toEqual(['Hole 4 has stroke index 4, but the others are all odd.']);
    expect(texts(nine([4, 1, 9, 2, 6, 8, 5, 3, 17]))).toEqual(['Hole 9 has stroke index 17, but the others are all from 1 to 9.']);
    expect(texts(nine([4, 1, 9, 2, 6, 8, 5, 3, 4]))).toEqual(['Stroke index 4 is on holes 1 and 9.']);
  });
  it('accepts 1 to 9 printed twice for a nine played twice', () => {
    const one = [4, 1, 9, 2, 6, 8, 5, 3, 7];
    expect(texts(card({ holes: card().holes.map((h, i) => ({ ...h, strokeIndex: one[i % 9]! })) }))).toEqual([]);
  });
  it('says what is missing in one line for each column', () => {
    const k = setHole(setHole(setHole(card(), 5, 'par', null), 6, 'par', null), 7, 'strokeIndex', null);
    expect(texts(k)).toEqual(['Holes 5 and 6 have no par.', 'Hole 7 has no stroke index.']);
    expect(texts(card({ holes: card().holes.map((h) => ({ ...h, lengthM: null })) }))).toEqual(['No lengths yet.']);
    expect(cardIssues(k).every((i) => i.missing)).toBe(true);
  });
  it('asks about lengths that don’t suit the par or the map', () => {
    expect(texts(setHole(card(), 4, 'lengthM', 138), c)).toEqual(['Hole 4: 138\u00a0m is short for a par 4.']);
    expect(texts(setHole(card(), 3, 'lengthM', 348), c)).toEqual(['Hole 3: 348\u00a0m is long for a par 3.']);
    expect(texts(setHole(card(), 1, 'lengthM', 253), c)).toEqual(['Hole 1: the map measures about 352\u00a0m, not 253\u00a0m. It may be a different tee.']);
    expect(texts(setUnit(setHole(card(), 4, 'lengthM', 138), 'yards'))).toEqual(['Hole 4: 138\u00a0yd is short for a par 4.']);
  });
  it('says it once when most lengths are wrong', () => {
    const shifted = card({ holes: card().holes.map((h, i) => ({ ...h, par: null, lengthM: METRES[(i + 1) % 18]! })) });
    const map = cardIssues(shifted, c).filter((i) => /map/.test(i.text));
    expect(map).toHaveLength(1);
    expect(map[0]!.holes!.length).toBeGreaterThan(3);
    expect(map[0]!.text).toMatch(/^\d+ lengths are a long way from what the map measures\. /);
  });
  it('doesn’t nag about forward tees, which are shorter on every hole', () => {
    const forward = card({ holes: card().holes.map((h) => ({ ...h, lengthM: h.lengthM! * 0.8 })) });
    expect(texts(forward, c).filter((t) => /map/.test(t))).toEqual([]);
  });
  it('spots a card in yards entered as metres', () => {
    const k = card({ holes: card().holes.map((h) => ({ ...h, lengthM: Math.round(h.lengthM! / 0.9144) })) });
    expect(texts(k, c)).toEqual(['These lengths come out about 9% longer than the map. Is the card in yards?']);
    expect(texts(setUnit(k, 'yards'), c)).toEqual([]);
    // A back tee is longer too, but not by the same share each time.
    const backTee = card({ holes: card().holes.map((h, i) => ({ ...h, lengthM: h.lengthM! + 8 + (i % 4) * 8 })) });
    expect(cardIssues(backTee, c).filter((i) => i.field === 'unit')).toEqual([]);
  });
  it('checks the rating and slope', () => {
    expect(texts(card({ rating: 41.5, slope: 160 }))).toEqual(['A rating of 41.5 is unusual for 18 holes.', 'Slope is always from 55 to 155, not 160.']);
    expect(texts({ ...nine([4, 1, 9, 2, 6, 8, 5, 3, 7]), rating: 34.6, slope: 113 })).toEqual([]);
  });
});

/** Types a run of digits the way the screen does, and says what landed where. */
function type(k: Scorecard, from: Cell, keys: string, order: 'down' | 'across' = 'down') {
  let cell: Cell | null = from;
  let digits = '';
  for (const key of keys) {
    if (!cell) break;
    if (key === '>') {
      const v = readTyped(cell.field, digits);
      if (v !== null) k = setCell(k, cell, v);
    } else {
      digits = addDigit(cell.field, digits, key);
      if (!finished(k, cell, digits)) continue;
      k = setCell(k, cell, readTyped(cell.field, digits));
    }
    digits = '';
    cell = step(k, order, cell, 1);
  }
  return { card: k, cell, digits };
}
const empty = card({ holes: card().holes.map(({ number }) => ({ number, par: null, strokeIndex: null, lengthM: null })) });

describe('typing a card in', () => {
  it('fills 18 holes with one key for a par and three for a length', () => {
    const par = type(empty, { field: 'par', number: 1 }, PARS.join(''));
    expect(par.cell).toEqual({ field: 'strokeIndex', number: 1 });
    const len = type(par.card, { field: 'lengthM', number: 1 }, METRES.join(''));
    expect(len.card.holes.map((h) => h.lengthM)).toEqual(METRES);
    const done = type(len.card, { field: 'rating', number: null }, '712121');
    expect(done.card).toMatchObject({ rating: 71.2, slope: 121 });
    expect(done.cell).toBeNull();
  });
  it('goes across each hole for those who read a card that way', () => {
    expect(cells(empty, 'across').slice(0, 4)).toEqual([{ field: 'par', number: 1 }, { field: 'strokeIndex', number: 1 }, { field: 'lengthM', number: 1 }, { field: 'par', number: 2 }]);
    const { card: k } = type(empty, { field: 'par', number: 1 }, '47352513>471', 'across');
    expect(k.holes.slice(0, 2)).toEqual([{ number: 1, par: 4, strokeIndex: 7, lengthM: 352 }, { number: 2, par: 5, strokeIndex: 13, lengthM: null }]);
  });
  it('waits for more only when more can come', () => {
    const done = (field: CellField, digits: string, k = empty) => finished(k, { field, number: 1 }, digits);
    expect([done('strokeIndex', '1'), done('strokeIndex', '2'), done('strokeIndex', '12')]).toEqual([false, true, true]);
    const taken = { ...empty, holes: empty.holes.map((h, i) => ({ ...h, strokeIndex: i > 0 && i < 10 ? i + 9 : null })) };
    expect(done('strokeIndex', '1', taken)).toBe(true);
    expect(['9', '95', '60', '15', '152'].map((d) => done('lengthM', d))).toEqual([false, true, false, false, true]);
    expect(['9', '98', '12', '121'].map((d) => done('slope', d))).toEqual([false, true, false, true]);
  });
  it('drops keys that can’t be part of the number', () => {
    expect(addDigit('lengthM', '', '0')).toBe('');
    expect(addDigit('lengthM', '10', '5')).toBe('105');
    expect(addDigit('strokeIndex', '1', '9')).toBe('1');
    expect(addDigit('par', '', 'x')).toBe('');
  });
  it('keeps a finished-looking number when moving on, and drops a stray digit', () => {
    expect([readTyped('lengthM', '3'), readTyped('lengthM', '62'), readTyped('rating', '71'), readTyped('rating', '7'), readTyped('slope', '9'), readTyped('strokeIndex', '1')]).toEqual([null, 62, 71, null, null, 1]);
  });
  it('puts the point in a rating', () => {
    expect(['6', '69', '698'].map((d) => showTyped('rating', d))).toEqual(['6', '69.', '69.8']);
    expect(showCell({ ...empty, rating: 70 }, { field: 'rating', number: null })).toBe('70.0');
  });
  it('takes a pasted column, block or long row', () => {
    const col = paste(empty, { field: 'par', number: 1 }, PARS.join('\n'))!;
    expect(col.card.holes.map((h) => h.par)).toEqual(PARS);
    const block = paste(empty, { field: 'par', number: 2 }, '5\t13\t471\n3\t17\t148')!;
    expect(block.filled).toBe(6);
    expect(block.card.holes[2]).toEqual({ number: 3, par: 3, strokeIndex: 17, lengthM: 148 });
    expect(paste(empty, { field: 'lengthM', number: 1 }, METRES.join(' '))!.card.holes.map((h) => h.lengthM)).toEqual(METRES);
    // Off a sheet with headings and the out, in and total, which aren't holes.
    const totalled = (v: number[], sum: (x: number[]) => number) => [...v.slice(0, 9), sum(v.slice(0, 9)), ...v.slice(9), sum(v.slice(9)), sum(v)];
    const add = (v: number[]) => v.reduce((a, b) => a + b, 0);
    expect(paste(empty, { field: 'par', number: 1 }, `Par\n${totalled(PARS, add).join('\n')}`)!.card.holes.map((h) => h.par)).toEqual(PARS);
    expect(paste(empty, { field: 'lengthM', number: 1 }, totalled(METRES, add).join('\t'))!.card.holes.map((h) => h.lengthM)).toEqual(METRES);
    const rows = PARS.map((p, i) => [p, INDEX[i], METRES[i]].join('\t'));
    const sheet = paste(empty, { field: 'par', number: 1 }, ['Par\tIndex\tMetres', ...rows.slice(0, 9), 'Out\t36\t\t3046', ...rows.slice(9)].join('\n'))!;
    expect(sheet.card.holes).toEqual(card().holes);
    // A hole with nothing in it keeps its place.
    expect(paste(empty, { field: 'par', number: 1 }, '4\n-\n3\n\n5\n0\n4')!.card.holes.slice(0, 7).map((h) => h.par)).toEqual([4, null, 3, null, 5, null, 4]);
    expect(paste(empty, { field: 'par', number: 1 }, 'hello')).toBeNull();
    expect(paste(empty, { field: 'rating', number: null }, '69.8')!.card.rating).toBe(69.8);
    expect(paste(empty, { field: 'slope', number: null }, '121')!.card.slope).toBe(121);
    // A phone number, a date and a total.
    for (const text of ['0211234567', '2026', '5902']) for (const field of ['rating', 'slope'] as const) expect(paste(empty, { field, number: null }, text), text).toBeNull();
    expect(paste(empty, { field: 'par', number: 17 }, '4\n5\n3')!.filled).toBe(2);
  });
});
