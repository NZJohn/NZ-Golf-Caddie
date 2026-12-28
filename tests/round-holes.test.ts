import { describe, expect, it } from 'vitest';
import type { Course, Scorecard } from '../src/course/mine.ts';
import type { CoursePack } from '../src/course/types.ts';
import { holeSets, holesLeft, isDone, isMapped, keyOf, mapHoleOf, nextHole, previousHole, roundHole, startingAt } from '../src/round/holes.ts';
import { replay } from '../src/round/replay.ts';
import type { RoundHole } from '../src/round/types.ts';
import { packIds, readPack } from './packs.ts';
import { aRound, diary } from './round.ts';

const courseOf = (pack: CoursePack, cards: Scorecard[] = []): Course => ({ id: pack.id, pack, original: pack, teeSpots: {}, cards, edits: [], orphans: [] });
const numbers = (holes: RoundHole[]): number[] => holes.map((h) => h.number);
const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
const card = (lines: number, loopId: string): Scorecard => ({
  id: 'w', courseId: 'c', loopId, tee: 'White', colour: 'white', gender: 'men', rating: null, slope: null, updatedAt: 0,
  holes: upTo(lines).map((number) => ({ number, par: 4, strokeIndex: number, lengthM: 300 })),
});

describe('choosing holes', () => {
  it('offers 18, the front and the back', () => {
    const pack = readPack('wanaka-golf-club');
    const sets = holeSets(courseOf(pack));
    expect(sets.map((s) => [s.name, s.holes.length])).toEqual([['18 holes', 18], ['Front nine', 9], ['Back nine', 9]]);
    expect(numbers(sets[2]!.holes)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    for (const h of sets[0]!.holes) expect(mapHoleOf({ pack }, h)!.number).toBe(h.number);
  });
  it('plays a nine twice, with every key different', () => {
    const pack = readPack('allan-grange-golf-club');
    const [nine, twice] = holeSets(courseOf(pack));
    expect(numbers(nine!.holes)).toEqual(upTo(9));
    expect(numbers(twice!.holes)).toEqual(upTo(18));
    expect(new Set(twice!.holes.map((h) => h.key)).size).toBe(18);
    expect(twice!.holes[9]).toEqual({ key: keyOf(nine!.holes[0]!.holeId, 2), holeId: nine!.holes[0]!.holeId, lap: 2, number: 10 });
    expect(mapHoleOf({ pack }, twice!.holes[12]!)!.number).toBe(4);
  });
  it('numbers the second time round as the card does', () => {
    const pack = readPack('allan-grange-golf-club');
    const loop = pack.loops[0]!.id;
    const second = (cards: Scorecard[]) => holeSets(courseOf(pack, cards))[1]!.holes[9]!.number;
    expect(second([card(9, loop)])).toBe(1);
    expect(second([card(18, loop)])).toBe(10);
    expect(second([card(9, loop), card(18, loop)])).toBe(10);
  });
  it('starts anywhere for a shotgun', () => {
    const [all, , back] = holeSets(courseOf(readPack('wanaka-golf-club')));
    expect(numbers(startingAt(all!.holes, all!.holes[6]!.key))).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 1, 2, 3, 4, 5, 6]);
    expect(numbers(startingAt(back!.holes, back!.holes[8]!.key))).toEqual([18, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect(startingAt(all!.holes, 'no such hole')).toEqual(all!.holes);
  });
  it('keeps holes that are missing from the map, because they are still played', () => {
    const [all, front, back] = holeSets(courseOf(readPack('te-anau-golf-club')));
    expect(numbers(all!.holes)).toEqual(upTo(18));
    expect(all!.unmapped).toEqual([9, 10, 11, 12]);
    expect(front!.unmapped).toEqual([9]);
    expect(back!.unmapped).toEqual([10, 11, 12]);
    expect(all!.holes.filter((h) => !isMapped(h)).map((h) => h.key)).toEqual(['card:9', 'card:10', 'card:11', 'card:12']);
  });
  it('gives every course something to play, with no key used twice', () => {
    for (const id of packIds) {
      const pack = readPack(id);
      const sets = holeSets(courseOf(pack));
      expect(sets.length, id).toBeGreaterThan(0);
      for (const s of sets) {
        expect(new Set(s.holes.map((h) => h.key)).size, `${id} ${s.name}`).toBe(s.holes.length);
        for (const h of s.holes) expect(mapHoleOf({ pack }, h) !== null, `${id} ${h.key}`).toBe(isMapped(h));
      }
      expect(new Set(sets.map((s) => s.id)).size).toBe(sets.length);
    }
  });
});

describe('moving on', () => {
  const done = { strokes: 4, putts: 2, penalties: 0, pickedUp: false };
  it('goes to the next hole that still needs playing', () => {
    const { events, add } = diary();
    const next = () => nextHole(replay(aRound(), events))?.key;
    expect(next()).toBe('h2');
    add({ kind: 'goto', hole: 'h4', why: 'player' });
    add({ kind: 'score', hole: 'h5', player: 'me', score: done });
    expect(next(), 'the 5th is done').toBe('h6');
    add({ kind: 'score', hole: 'h6', player: 'sam', score: done });
    expect(next(), "somebody else's score doesn't finish it").toBe('h6');
    add({ kind: 'goto', hole: 'h18', why: 'player' });
    const s = replay(aRound(), events);
    expect(nextHole(s)).toBeNull();
    expect(previousHole(s)!.key).toBe('h17');
    expect(previousHole(s, 'h1')).toBeNull();
    expect(holesLeft(s)).toHaveLength(17);
    expect(roundHole(s)!.number).toBe(18);
    expect(isDone(s, 'h5')).toBe(true);
  });
  it('follows the playing order in a shotgun start', () => {
    const holes = startingAt(aRound().holes, 'h16');
    const { events, add } = diary();
    add({ kind: 'goto', hole: 'h18', why: 'auto' });
    const s = replay(aRound({ holes }), events);
    expect(nextHole(s)!.key).toBe('h1');
    expect(nextHole(s, 'h15')).toBeNull();
    expect(previousHole(s, 'h1')!.key).toBe('h18');
  });
});
