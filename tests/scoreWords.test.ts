import { describe, expect, it } from 'vitest';
import { bestAndWorst, cardNotes, headline, holeLabel, holesLabel, sayAgainstPar, sayResult, sayStrokes, sayTally, standings } from '../src/round/scoreWords.ts';
import { countWords, fromMarks, movedSince, onEdge, withPutts } from '../src/round/marks.ts';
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
  type Last = { moved?: boolean; wentIn?: boolean };
  const from = (add: (d: ReturnType<typeof diary>) => void, last?: Last) => {
    const d = diary();
    add(d);
    return fromMarks(replay(aRound(), d.events), 'h1', last);
  };
  const putt = (id: string, more = {}) => ({ kind: 'shot' as const, shot: aShot(id, 'h1', { lie: 'green', ...more }) });
  const far = (id: string) => ({ kind: 'shot' as const, shot: aShot(id) });
  /** What the sheet says after "In the hole", with this many putts tapped where it asks. */
  const says = (m: ReturnType<typeof from>, more = 0) => m && countWords(withPutts(m, more));

  it('asks how many putts when none were marked, and guesses nothing', () => {
    expect(from(() => undefined)).toBeNull();
    const three = from((d) => ['a', 'b', 'c'].forEach((id) => d.add(far(id))), { moved: false });
    expect(three).toEqual({ shots: 3, putts: 0, penalties: 0, asks: true });
    expect([0, 1, 2].map((n) => says(three, n))).toEqual(['3 shots and no putts: 3.', '3 shots to the green and 1 putt: 4.', '3 shots to the green and 2 putts: 5.']);
    expect(withPutts(three!, 2)).toEqual({ strokes: 5, putts: 2, penalties: 0, pickedUp: false });
  });
  it('counts the last putt marked as the one that went in, once', () => {
    const all = (d: ReturnType<typeof diary>) => (d.add(far('a')), d.add(putt('b')), d.add(putt('c')));
    expect(from(all, { moved: false })).toEqual({ shots: 1, putts: 2, penalties: 0, asks: false });
    expect(says(from(all, { moved: false }))).toBe('1 shot to the green and 2 putts: 3.');
  });
  it('asks how many more when only the first was marked and the ball has moved since', () => {
    const first = from((d) => (d.add(far('a')), d.add(far('b')), d.add(putt('c'))), { moved: true });
    expect(first).toEqual({ shots: 2, putts: 1, penalties: 0, asks: true });
    expect([0, 1].map((n) => says(first, n))).toEqual(['2 shots to the green and 1 putt: 3.', '2 shots to the green and 2 putts: 4.']);
  });
  it('counts two marks at the same spot as two putts, and an undone one not at all', () => {
    const twice = (d: ReturnType<typeof diary>) => (d.add(far('a')), d.add(putt('b')), d.add(putt('c')));
    expect(from(twice, { moved: false })).toMatchObject({ shots: 1, putts: 2, asks: false });
    const undone = (d: ReturnType<typeof diary>) => (twice(d), d.add({ kind: 'undo', event: 'e3' }));
    expect(from(undone, { moved: false })).toMatchObject({ shots: 1, putts: 1, asks: false });
    // With every putt taken back, the last mark is from off the green again.
    expect(from((d) => (d.add(far('a')), d.add(putt('b')), d.add({ kind: 'undo', event: 'e2' })), { moved: false })).toMatchObject({ shots: 1, putts: 0, asks: true });
  });
  it('takes a long one that went in for the last, wherever they are now', () => {
    const two = from((d) => (d.add(far('a')), d.add(far('b'))), { moved: true, wentIn: true });
    expect(two).toMatchObject({ shots: 2, putts: 0, asks: false });
    expect(says(two)).toBe('2 shots and no putts: 2.');
  });
  it('counts penalties that were marked', () => {
    const s = from((d) => {
      d.add({ kind: 'shot', shot: aShot('a', 'h1', { lie: 'tee' }) });
      d.add({ kind: 'penalty', hole: 'h1', why: 'water', strokes: 1, at: null });
      d.add(far('b'));
      d.add(putt('c'));
    }, { moved: false });
    expect(s).toEqual({ shots: 2, putts: 1, penalties: 1, asks: false });
    expect(says(s)).toBe('2 shots to the green, 1 penalty stroke and 1 putt: 4.');
  });
  it('waits for the word on two balls', () => {
    const two = (d: ReturnType<typeof diary>) => (d.add(far('a')), d.add({ kind: 'shot', shot: aShot('b', 'h1', { provisional: true }) }));
    expect(from(two, { moved: false })).toBeNull();
    expect(from((d) => (two(d), d.add({ kind: 'provisional', hole: 'h1', use: 'keep' })))).toMatchObject({ shots: 2, penalties: 1 });
  });
  it('takes one mark on the edge of the green for a chip, but two marks there for putts', () => {
    const one = from((d) => (d.add(far('a')), d.add(putt('b', { edge: true }))));
    expect(one).toMatchObject({ shots: 2, putts: 0, asks: true });
    const two = from((d) => (d.add(far('a')), d.add(putt('b', { edge: true })), d.add(putt('c'))));
    expect(two).toMatchObject({ shots: 1, putts: 2 });
    // The player says it really was a putt.
    const really = from((d) => (d.add(far('a')), d.add(putt('b', { edge: true })), d.add({ kind: 'shotChange', shot: 'b', change: { lie: 'green', edge: false } })));
    expect(really).toMatchObject({ shots: 1, putts: 1 });
    // Whatever it was, it is one stroke when it went in.
    expect(withPutts(from((d) => (d.add(far('a')), d.add(putt('b', { edge: true }))), { moved: false })!, 0).strokes).toBe(2);
  });
  it('knows whether the ball can have been hit again since the last mark', () => {
    const flag: [number, number] = [169, -45];
    const at = (m: number): [number, number] => [169, -45 + m / 111_200];
    const mark = (m: number, accuracyM: number | null = 4) => ({ from: at(m), accuracyM });
    const now = (m: number, accuracyM: number | null = 4) => ({ at: at(m), accuracyM });
    expect(movedSince(mark(10), flag, null)).toBe(false);
    expect(movedSince(mark(10), flag, now(9))).toBe(false);
    expect(movedSince(mark(10), flag, now(1))).toBe(true);
    // From two metres, going to pick the ball out looks the same as a tap-in.
    expect(movedSince(mark(2), flag, now(0))).toBe(false);
    // A rough GPS can't tell, so the player is asked.
    expect(movedSince(mark(10), flag, now(9, 20))).toBe(true);
    // Put on the map by hand.
    expect(movedSince(mark(2, null), flag, now(1, null))).toBe(true);
    expect(movedSince(mark(2, null), flag, now(2, null))).toBe(false);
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
