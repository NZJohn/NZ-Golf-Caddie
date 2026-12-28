import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCourse } from '../src/course/edits.ts';
import type { Course, Gender, Scorecard } from '../src/course/mine.ts';
import type { CoursePack } from '../src/course/types.ts';
import { headline } from '../src/round/headline.ts';
import { replay } from '../src/round/replay.ts';
import { formatNeeds, holesOf, known, makeRound, NO_CARD, runs, tees, usualTee, type Plan } from '../src/round/setup.ts';
import type { EventBody, Player, Round, RoundEvent } from '../src/round/types.ts';

const DIR = new URL('../data/courses/', import.meta.url);
const load = (id: string, cards: Scorecard[] = []): Course => buildCourse(JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8')) as CoursePack, [], cards);
const IDS = (JSON.parse(readFileSync(new URL('index.json', DIR), 'utf8')) as { id: string }[] | { courses: { id: string }[] });
const ALL = (Array.isArray(IDS) ? IDS : IDS.courses).map((c) => c.id);
const wanaka = load('wanaka-golf-club');
const nine = load('amuri-golf-club');
const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);

const card = (loopId: string, n: number, change: Partial<Scorecard> = {}): Scorecard => ({
  id: `card-${change.tee ?? 'White'}-${change.gender ?? 'men'}-${n}`, courseId: 'x', loopId, tee: 'White', colour: 'white', gender: 'men', rating: 70, slope: 120, updatedAt: 1,
  holes: upTo(n).map((number) => ({ number, par: 4, strokeIndex: number, lengthM: 300 })), ...change,
});
const player = (change: Partial<Player> = {}): Player => ({ id: 'p1', name: 'Me', me: true, gender: 'men', cardId: null, handicapIndex: null, courseHandicap: null, ...change });
const plan = (course: Course, change: Partial<Plan> = {}): Plan => ({ course, run: runs(course)[0]!, start: 1, format: 'stroke', net: false, players: [player()], bagId: null, competition: false, practice: false, ...change });

describe('which holes to play', () => {
  it('offers 18 and each nine of a course of 18', () => {
    expect(runs(wanaka).map((r) => [r.short, r.numbers[0], r.numbers.length])).toEqual([['18', 1, 18], ['Front 9', 1, 9], ['Back 9', 10, 9]]);
  });
  it('offers nine, once or twice round, on a course of nine', () => {
    expect(runs(nine).map((r) => [r.short, r.numbers.length])).toEqual([['9', 9], ['18, twice round', 18]]);
  });
  it('plays a nine twice as 18 holes with a key each', () => {
    const holes = holesOf(nine, runs(nine)[1]!, 1);
    expect(holes.map((h) => h.number)).toEqual(upTo(18));
    expect(new Set(holes.map((h) => h.key)).size).toBe(18);
    expect(holes[9]).toEqual({ key: `${holes[0]!.holeId}@2`, holeId: holes[0]!.holeId, lap: 2, number: 10 });
  });
  it('starts anywhere and comes back round to it', () => {
    expect(holesOf(wanaka, runs(wanaka)[0]!, 7).map((h) => h.number)).toEqual([...upTo(18).slice(6), ...upTo(6)]);
    expect(holesOf(wanaka, runs(wanaka)[2]!, 12).map((h) => h.number)).toEqual([12, 13, 14, 15, 16, 17, 18, 10, 11]);
    expect(holesOf(nine, runs(nine)[1]!, 14).map((h) => h.lap)).toEqual([2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2]);
  });
  it('works on every course there is, and never plays a hole twice by accident', () => {
    const none: string[] = [];
    for (const id of ALL) {
      const course = load(id);
      const list = runs(course);
      expect(list.length, id).toBeGreaterThan(0);
      expect(new Set(list.map((r) => r.id)).size, id).toBe(list.length);
      const holes = holesOf(course, list[0]!, list[0]!.numbers[0]!);
      if (!holes.length) none.push(id);
      for (const r of list) {
        const all = holesOf(course, r, r.numbers[0]!);
        expect(new Set(all.map((h) => h.key)).size, `${id} ${r.id}`).toBe(all.length);
        expect(all.every((h) => course.pack.holes.some((x) => x.id === h.holeId)), id).toBe(true);
        expect(tees(course, r).at(-1)!.id, id).toBe(NO_CARD);
      }
      if (course.pack.loops.some((l) => l.holeIds.length === 18)) expect(holes, id).toHaveLength(18);
    }
    // Outlines, and one whose nine holes have no numbers.
    expect(none.length, none.join()).toBeLessThanOrEqual(8);
  });
  it('plays all 18 at Te Anau, whose map comes in pieces', () => {
    const c = load('te-anau-golf-club');
    expect(holesOf(c, runs(c)[0]!, 1)).toHaveLength(18);
  });
});

describe('tees', () => {
  const loop = wanaka.pack.loops[0]!.id;
  it('takes par and stroke index from the map for each of its tees', () => {
    const list = tees(wanaka, runs(wanaka)[0]!);
    const men = list.find((t) => t.label === 'White, men')!;
    const women = list.find((t) => t.label === 'White, women')!;
    expect([men.from, men.card!.holes[0]!.par, women.card!.holes[0]!.par]).toEqual(['map', 4, 5]);
    expect(men.card!.holes[0]!.fromMap).toContain('par');
  });
  it('puts a card the player typed first, in place of the map for those tees', () => {
    const typed = card(loop, 18, { gender: 'women' });
    const list = tees(load('wanaka-golf-club', [typed]), runs(wanaka)[0]!);
    expect(list[0]).toMatchObject({ id: typed.id, from: 'card', label: 'White, women' });
    expect(list.filter((t) => t.label === 'White, women')).toHaveLength(1);
    expect(list.some((t) => t.label === 'White, men' && t.from === 'map')).toBe(true);
  });
  it('plays a front nine off the card of 18, so its stroke indexes still mean something', () => {
    const front = tees(load('wanaka-golf-club', [card(loop, 18)]), runs(wanaka)[1]!)[0]!;
    expect(front.card!.holes).toHaveLength(18);
  });
  it('lets a card of nine go round twice, and leaves it out of the 18 of a full course', () => {
    const c = load('amuri-golf-club', [card(nine.pack.loops[0]!.id, 9)]);
    expect(tees(c, runs(c)[1]!)[0]!.from).toBe('card');
    const w = load('wanaka-golf-club', [card(loop, 9)]);
    expect(tees(w, runs(w)[0]!)[0]!.from).toBe('map');
  });
  it('goes by what the player played last', () => {
    const list = tees(wanaka, runs(wanaka)[0]!);
    const last = (tee: string, gender: Gender) => usualTee(list, { cardId: 'gone', tee, gender }).label;
    expect(last('Yellow', 'women')).toBe('Yellow, women');
    expect(last('Red', 'women')).toMatch(/, women$/);
    expect(usualTee(list, null)).toBe(list[0]);
  });
});

describe('a round', () => {
  it('keeps the cards as they are today, each once', () => {
    const list = tees(wanaka, runs(wanaka)[0]!);
    const [a, b] = [list.find((t) => t.label === 'White, men')!, list.find((t) => t.label === 'Yellow, women')!];
    const r = makeRound(plan(wanaka, { players: [player({ cardId: a.id }), player({ id: 'p2', me: false, name: ' Ana ', cardId: b.id }), player({ id: 'p3', me: false, name: 'Tui', cardId: a.id })] }), 'r1', 5);
    expect(r.cards.map((c) => c.id)).toEqual([a.id, b.id]);
    expect(r.players.map((p) => [p.name, p.cardId])).toEqual([['Me', a.id], ['Ana', b.id], ['Tui', a.id]]);
    expect(r).toMatchObject({ id: 'r1', courseId: wanaka.id, startedAt: 5, updatedAt: 5, finishedAt: null });
  });
  it('is never a competition when it is only practice', () => {
    expect(makeRound(plan(wanaka, { competition: true, practice: true }), 'r', 0)).toMatchObject({ competition: false, practice: true });
  });
  it('has no card when none is picked', () => {
    expect(makeRound(plan(wanaka, { players: [player({ cardId: NO_CARD })] }), 'r', 0)).toMatchObject({ cards: [], players: [{ cardId: null }] });
  });
  it('says when a game needs other players', () => {
    expect([formatNeeds('match', 1), formatNeeds('match', 2), formatNeeds('match', 3), formatNeeds('skins', 1), formatNeeds('stableford', 1)].map(Boolean)).toEqual([true, false, true, true, false]);
  });
});

describe('who has played before', () => {
  const round = (id: string, at: number, players: Player[], courseId = 'here', cards: Scorecard[] = []): Round => ({ ...makeRound(plan(wanaka), id, at), courseId, players, cards });
  it('has each person once, as they were last time', () => {
    const list = known(
      [
        round('old', 1, [player({ handicapIndex: 20 }), player({ id: 'a', me: false, name: 'Ana', handicapIndex: 9 })]),
        round('new', 2, [player({ name: 'Rangi', handicapIndex: 18 }), player({ id: 'b', me: false, name: 'ana ', handicapIndex: 8 })], 'there'),
      ],
      'here',
    );
    expect(list.map((k) => [k.name, k.me, k.handicapIndex])).toEqual([['Rangi', true, 18], ['ana ', false, 8]]);
  });
  it('knows which tees they play here, even if they played somewhere else since', () => {
    const list = known([round('there', 2, [player()], 'there'), round('here', 1, [player({ cardId: 'card-Blue-men-18' })], 'here', [card('x', 18, { tee: 'Blue' })])], 'here');
    expect(list[0]).toMatchObject({ cardId: 'card-Blue-men-18', tee: 'Blue' });
  });
});

describe('a round in a few words', () => {
  const two = [player({ cardId: 'card-White-men-18' }), player({ id: 'p2', me: false, name: 'Ana', cardId: 'card-White-men-18' })];
  const at = (change: Partial<Round>, scores: [string, (number | null)[]][]) => {
    const r: Round = { ...makeRound(plan(wanaka), 'r', 0), players: [two[0]!], cards: [card('x', 18)], ...change };
    let n = 0;
    const events = scores.flatMap(([who, list]) =>
      list.map((strokes, i): RoundEvent => {
        const body: EventBody = { kind: 'score', hole: r.holes[i]!.key, player: who, score: { strokes, putts: null, penalties: 0, pickedUp: strokes === null } };
        return { ...body, id: `e${++n}`, roundId: 'r', n, at: n };
      }),
    );
    return headline(replay(r, events));
  };
  const all = (v: number) => Array.from({ length: 18 }, () => v);
  it('gives the total of a whole round against par', () => {
    expect(at({}, [['p1', all(5)]])).toEqual({ big: '90', small: '18 over' });
    expect(at({}, [['p1', all(4)]])).toEqual({ big: '72', small: 'level par' });
  });
  it('says how far they got', () => {
    expect(at({}, [['p1', [5, 4]]])).toEqual({ big: '9', small: 'after 2 holes' });
    expect(at({}, [])).toEqual({ big: null, small: null });
  });
  it('says so when they picked up, since that leaves no total', () => {
    expect(at({}, [['p1', [...all(5).slice(0, 17), null]]]).small).toBe('1 picked up');
  });
  it('gives Stableford points', () => {
    expect(at({ format: 'stableford' }, [['p1', all(5)]])).toEqual({ big: '18 pts', small: null });
  });
  it('tells a match from their side of it', () => {
    const match = (mine: number[], theirs: number[]) => at({ format: 'match', players: two }, [['p1', mine], ['p2', theirs]]);
    expect(match([4, 4], [5, 5])).toEqual({ big: '2 up', small: '16 to play' });
    expect(match([5, 5], [4, 4])).toEqual({ big: '2 down', small: '16 to play' });
    expect(match([4], [4])).toEqual({ big: 'All square', small: '17 to play' });
    expect(match(all(4).slice(0, 10), all(5).slice(0, 10))).toEqual({ big: '10 and 8', small: 'Won' });
  });
});
