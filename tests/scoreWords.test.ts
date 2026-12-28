import { describe, expect, it } from 'vitest';
import { bestAndWorst, cardNotes, headline, holeLabel, holesLabel, sayAgainstPar, sayResult, sayStrokes, sayTally, standings } from '../src/round/scoreWords.ts';
import { fromMarks, onEdge } from '../src/round/marks.ts';
import { scoreRound } from '../src/round/scoring.ts';
import type { RoundState } from '../src/round/types.ts';
import { card, INDEX, PARS, played, player, round, twice } from './roundHelp.ts';
import { readPack } from './packs.ts';
import { aRound, aShot, diary } from './round.ts';
import { replay } from '../src/round/replay.ts';

const EIGHTY_EIGHT = [5, 6, 3, 6, 5, 4, 4, 5, 6, 5, 4, 5, 6, 5, 6, 3, 4, 6];
const say = (s: RoundState) => ({ head: headline(s, scoreRound(s)), lines: standings(s, scoreRound(s)).map((x) => `${x.name}: ${x.main} (${x.sub})`), notes: cardNotes(s, scoreRound(s)) });
const pair = [player('Ana', 16), player('Ben', 10)];

describe('the scoreboard', () => {
  it('says how a stroke round stands', () => {
    expect(say(played(round({ players: pair }), {}))).toEqual({ head: null, lines: ['Ana: – (no scores yet)', 'Ben: – (no scores yet)'], notes: [] });
    expect(say(played(round({ players: pair }), { Ana: [5, 6], Ben: [4, 4] })).lines).toEqual(['Ana: Net 9 (11 strokes, +3, after 2 holes)', 'Ben: Net 6 (8 strokes, level, after 2 holes)']);
    expect(say(played(round({ players: pair }), { Ana: [5, 6], Ben: [4, 4] })).head).toBe('Ben leads by 3 strokes');
    // Net 72 against 82 less 10.
    const tie = played(round({ players: pair }), { Ana: EIGHTY_EIGHT, Ben: EIGHTY_EIGHT.map((v, i) => (i < 6 ? v - 1 : v)) });
    expect(say(tie)).toEqual({ head: 'Tied between Ana and Ben', lines: ['Ana: Net 72 (88 strokes, +17)', 'Ben: Net 72 (82 strokes, +11)'], notes: [] });
  });
  it('compares nobody who has played different holes, or picked up', () => {
    expect(say(played(round({ players: pair }), { Ana: [5, 6], Ben: [4] })).head).toBeNull();
    const up = say(played(round({ players: pair }), { Ana: ['x', 6], Ben: [4, 4] }));
    expect(up.head).toBeNull();
    expect(up.notes).toEqual(['Ana picked up on hole 1, so there’s no full score.']);
  });
  it('says how a match stands', () => {
    const r = round({ format: 'match', net: false, players: [player('Me', null, { me: true }), player('Ben')] });
    const go = (a: (number | 'x')[], b: (number | 'x')[], done = false) => say(played(r, { Me: a, Ben: b }, done ? [{ kind: 'finish' }] : [])).head;
    const four = (n: number) => Array.from({ length: n }, () => 4);
    expect(go([], [])).toBe('All square with 18 to play');
    expect(go([4, 4], [5, 5])).toBe('You 2 up with 16 to play');
    expect(go(four(17), [...four(16), 5])).toBe('You 1 up with 1 to play, dormie');
    expect(go(four(18), four(18))).toBe('The match is halved');
    expect(go(four(18), [...four(17), 3])).toBe('Ben won 1 up');
    expect(go(four(10), Array.from({ length: 10 }, () => 5))).toBe('You won 10 and 8');
    expect(go([4, 4], [5, 5], true)).toBe('You 2 up when you stopped, 16 to play');
  });
  it('says how skins and Stableford stand', () => {
    const skins = round({ format: 'skins', net: false, players: [player('Ana'), player('Ben')] });
    expect(say(played(skins, { Ana: [4, 4, 4], Ben: [5, 4, 4] }))).toMatchObject({ head: 'The next hole is worth 3 skins', lines: ['Ana: 1 skin (12 strokes, +1, after 3 holes)', 'Ben: 0 skins (13 strokes, +2, after 3 holes)'] });
    expect(say(played(skins, { Ana: [4, 4], Ben: [5, 4] }, [{ kind: 'finish' }])).head).toBe('1 skin not won');
    const points = round({ format: 'stableford', players: [player('Me', 16, { me: true }), player('Ben', 0)] });
    expect(say(played(points, { Me: EIGHTY_EIGHT, Ben: EIGHTY_EIGHT }))).toMatchObject({ head: 'You won by 16 points', lines: ['You: 35 points (88 strokes, +17)', 'Ben: 19 points (88 strokes, +17)'] });
  });
  it('names an Ambrose team and keeps the fraction', () => {
    const r = round({ format: 'ambrose', players: [player('Me', 7.25, { me: true }), player('Ben'), player('Cam')] });
    expect(say(played(r, { Me: EIGHTY_EIGHT.map((v) => v - 1) }))).toEqual({ head: null, lines: ['You, Ben and Cam: Net 62.75 (70 strokes, −1)'], notes: [] });
  });
});

describe('saying what is missing', () => {
  it('names the holes', () => {
    const c = card({ pars: PARS.map((p, i) => (i === 3 ? null : p)), index: INDEX.map((v, i) => (i === 1 || i === 6 ? null : v)) });
    expect(say(played(round({ format: 'stableford', cards: [c], players: [player('Ana', 16)] }), {})).notes).toEqual([
      'Hole 4 has no par, so points can’t be worked out there.',
      'Holes 2 and 7 have no stroke index, so it isn’t known who gets a stroke there.',
    ]);
    // With no strokes to give, the index doesn't matter.
    expect(say(played(round({ net: false, cards: [c], players: [player('Ana', 16)] }), {})).notes).toEqual(['Hole 4 has no par, so scores against par can’t be worked out there.']);
  });
  it('says who has no card or handicap', () => {
    const r = round({ format: 'stableford', players: [player('Me', null, { me: true }), player('Ben', 12, { cardId: null })] });
    expect(say(played(r, {})).notes).toEqual(['There’s no scorecard for Ben, so no par or stroke index, and no points.', 'You have no handicap, so you play without strokes.']);
  });
  it('says when a missing score could change a match', () => {
    const r = round({ format: 'match', net: false, players: [player('Ana'), player('Ben')] });
    expect(say(played(r, { Ana: [4, null, 4], Ben: [4, 4, 4] })).notes).toEqual(['Hole 2 isn’t filled in for everyone, so this can still change.']);
    expect(say(played({ ...r, players: [player('Ana')] }, {})).notes[0]).toContain('between two players');
  });
});

describe('words for a hole', () => {
  it('names a hole, and the second time round it', () => {
    const r = round({ holes: twice(1) });
    expect(holeLabel(r, r.holes[2]!)).toBe('Hole 3');
    expect(holeLabel(r, r.holes[11]!)).toBe('Hole 3, second time');
    expect(holesLabel(r, [r.holes[0]!, r.holes[2]!, r.holes[11]!])).toBe('Holes 1, 3 and 3 (second time)');
    expect(holeLabel(round({ holes: twice(10) }), twice(10)[11]!)).toBe('Hole 12');
  });
  it('says how it went', () => {
    const s = played(round({ format: 'stableford', players: [player('Ana', 20)] }), { Ana: [5, 'x', 1] });
    expect(s.round.holes.slice(0, 4).map((h) => sayResult(s, 'Ana', h))).toEqual(['Par 4, gets 1 · bogey, 2 points', 'Par 4, gets 2 · picked up, 0 points', 'Par 3, gets 1 · hole in one, 5 points', 'Par 5, gets 1']);
    expect([[2, 5], [4, 7], [9, 4], [2, 4], [1, 4], [2, 7]].map(([g, p]) => sayAgainstPar(g!, p!))).toEqual(['albatross', 'albatross', '5 strokes over', 'eagle', 'hole in one', '5 strokes under']);
    expect([null, 16, 1, 0, -2].map(sayStrokes)).toEqual(['no handicap', '16 strokes', '1 stroke', '0 strokes', 'gives 2 back']);
  });
  it('finds the best and worst holes', () => {
    const s = played(round({ players: [player('Ana', 16)] }), { Ana: EIGHTY_EIGHT });
    const p = scoreRound(s).players[0]!;
    const { best, worst } = bestAndWorst(s.round, p);
    expect([best, worst].map((x) => x.map((h) => h.number))).toEqual([[3, 6, 16, 17], [2, 15, 18]]);
    expect(sayTally(p)).toBe('4 pars, 11 bogeys, 3 double bogeys');
    expect(bestAndWorst(s.round, scoreRound(played(round(), { Ana: [4, 4, 3] })).players[0]!)).toEqual({ best: [], worst: [] });
  });
});

describe('a score from the marked shots', () => {
  const from = (add: (d: ReturnType<typeof diary>) => void) => {
    const d = diary();
    add(d);
    return fromMarks(replay(aRound(), d.events), 'h1');
  };
  it('puts in two putts when none were marked, and says so', () => {
    expect(from(() => undefined)).toBeNull();
    const three = from((d) => ['a', 'b', 'c'].forEach((id) => d.add({ kind: 'shot', shot: aShot(id) })));
    expect(three).toEqual({ score: { strokes: 5, putts: 2, penalties: 0, pickedUp: false }, shots: 3, puttsGuessed: true });
  });
  it('counts putts and penalties that were marked', () => {
    const s = from((d) => {
      d.add({ kind: 'shot', shot: aShot('a', 'h1', { lie: 'tee' }) });
      d.add({ kind: 'penalty', hole: 'h1', why: 'water', strokes: 1, at: null });
      d.add({ kind: 'shot', shot: aShot('b') });
      d.add({ kind: 'shot', shot: aShot('c', 'h1', { lie: 'green' }) });
    });
    expect(s).toEqual({ score: { strokes: 4, putts: 1, penalties: 1, pickedUp: false }, shots: 2, puttsGuessed: false });
  });
  it('takes one mark on the edge of the green for a chip, but two marks there for putts', () => {
    const chip = (id: string) => ({ kind: 'shot' as const, shot: aShot(id, 'h1', { lie: 'green', edge: true }) });
    const one = from((d) => (d.add({ kind: 'shot', shot: aShot('a') }), d.add(chip('b'))));
    expect(one).toEqual({ score: { strokes: 4, putts: 2, penalties: 0, pickedUp: false }, shots: 2, puttsGuessed: true });
    const two = from((d) => (d.add({ kind: 'shot', shot: aShot('a') }), d.add(chip('b')), d.add({ kind: 'shot', shot: aShot('c', 'h1', { lie: 'green' }) })));
    expect(two).toEqual({ score: { strokes: 3, putts: 2, penalties: 0, pickedUp: false }, shots: 1, puttsGuessed: false });
    // The player says it really was a putt.
    const putt = from((d) => (d.add({ kind: 'shot', shot: aShot('a') }), d.add(chip('b')), d.add({ kind: 'shotChange', shot: 'b', change: { lie: 'green', edge: false } })));
    expect(putt).toMatchObject({ score: { strokes: 2, putts: 1 }, puttsGuessed: false });
  });
  it('knows the edge of a green from the middle of it', () => {
    const pack = readPack('wanaka-golf-club');
    const course = { id: pack.id, pack, original: pack, teeSpots: {}, cards: [], edits: [], orphans: [] };
    const h = pack.holes[0]!;
    const rh = { key: h.id, holeId: h.id, lap: 1 as const, number: 1 };
    expect(onEdge(course, rh, h.green.centre, 5)).toBe(false);
    expect(onEdge(course, rh, h.green.front!, 5)).toBe(true);
    expect(onEdge(course, rh, h.green.centre, 40)).toBe(true);
  });
});
