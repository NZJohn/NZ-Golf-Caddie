import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { Bag } from '../src/bag/model.ts';
import { buildCourse } from '../src/course/edits.ts';
import type { Course, Scorecard } from '../src/course/mine.ts';
import { known, makeRound, runs } from '../src/round/setup.ts';
import type { Player, Round } from '../src/round/types.ts';
import { freshDraft, settle, toPlayer, type Draft } from '../src/ui/play/draft.ts';
import { readPack } from './packs.ts';

const load = (cards: Scorecard[] = []): Course => buildCourse(readPack('wanaka-golf-club'), [], cards);
const wanaka = load();
const bag = (handicap: number | null): Bag => ({ id: 'b', name: 'My bag', handicap, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 });
const loopId = wanaka.pack.loops[0]!.id;
const card = (change: Partial<Scorecard> = {}): Scorecard => ({
  id: 'c1', courseId: wanaka.id, loopId, tee: 'White', colour: 'white', gender: 'men', rating: 70.4, slope: 124, updatedAt: 1,
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1, lengthM: 300 })), ...change,
});
const seat = (course: Course, change: Partial<Draft['players'][number]>) => {
  const d = freshDraft(course, [], null);
  return settle(course, { ...d, players: [{ ...d.players[0]!, ...change }] }, []).seats[0]!;
};
const past = (at: number, change: Partial<Round>, players: Partial<Player>[] = [{}]): Round => {
  const d = freshDraft(wanaka, [], null);
  const s = settle(wanaka, d, []);
  const base = toPlayer(s.seats[0]!);
  const plan = { course: wanaka, run: s.run, start: s.start, format: d.format, net: d.net, players: players.map((p) => ({ ...base, ...p })), bagId: null, competition: false, practice: false };
  return { ...makeRound(plan, `r${at}`, at), ...change };
};

describe('what a new round starts as', () => {
  it('needs nothing chosen the first time', () => {
    const d = freshDraft(wanaka, [], bag(null));
    expect(d).toMatchObject({ format: 'stroke', net: false, competition: false, players: [{ name: 'Me', me: true, index: null }] });
    expect(settle(wanaka, d, []).seats[0]!.tee.label).toBe('White, men');
  });
  it('takes the handicap from the bag until a round has one', () => {
    expect(freshDraft(wanaka, [], bag(21))).toMatchObject({ net: true, players: [{ index: 21 }] });
    expect(freshDraft(wanaka, [past(1, {}, [{ handicapIndex: 17 }])], bag(21)).players[0]!.index).toBe(17);
  });
  it('is like the last round, but on its own, and never a competition by itself', () => {
    const last = past(2, { format: 'match', net: true, competition: true }, [{ handicapIndex: 17 }, { id: 'x', me: false, name: 'Ana' }]);
    expect(freshDraft(wanaka, [last], null)).toMatchObject({ format: 'stroke', net: true, competition: false, players: [{ me: true }] });
    expect(freshDraft(wanaka, [past(2, { format: 'stableford' })], null).format).toBe('stableford');
  });
  it('plays the same holes as last time here, wherever that round began', () => {
    const back = runs(wanaka)[2]!;
    const last = past(1, { holes: [...back.holes.slice(4), ...back.holes.slice(0, 4)] });
    const s = settle(wanaka, freshDraft(wanaka, [last], null), []);
    expect([s.run.name, s.start]).toEqual(['Back nine', back.holes[0]!.key]);
  });
  it('doesn’t learn from practice', () => {
    expect(freshDraft(wanaka, [past(3, { practice: true, format: 'stableford' })], null).format).toBe('stroke');
  });
});

describe('strokes', () => {
  const course = load([card()]);
  it('are worked out from the card', () => {
    // 18.4 x 124 / 113 + 70.4 - 72 = 18.59
    expect(seat(course, { index: 18.4 })).toMatchObject({ strokes: 19, worked: 19, rough: false });
    // Plus 2: -2 x 124 / 113 - 1.6 = -3.79
    expect(seat(course, { index: -2 })).toMatchObject({ strokes: -4, worked: -4 });
  });
  it('are the index itself, marked as rough, when the card has no slope and rating', () => {
    expect(seat(wanaka, { index: 18.4 })).toMatchObject({ strokes: 18, worked: null, rough: true });
  });
  it('are what the player typed, if they typed any', () => {
    expect(seat(course, { index: 18.4, strokes: 12 })).toMatchObject({ strokes: 12, worked: 19, rough: false });
    expect(seat(course, { index: null, strokes: 5 })).toMatchObject({ strokes: 5, worked: null, rough: false });
  });
  it('are missing, not nought, with no handicap', () => {
    expect(seat(course, {}).strokes).toBeNull();
    expect(toPlayer(seat(course, {}))).toMatchObject({ handicapIndex: null, courseHandicap: null });
  });
});

describe('tees', () => {
  it('stay the same tees when their card is typed in the meantime', () => {
    const d = freshDraft(wanaka, [], null);
    const list = settle(wanaka, d, []).tees;
    const yellow = list.find((t) => t.label === 'Yellow, women')!;
    const picked = { ...d, players: [{ ...d.players[0]!, tee: yellow.id }] };
    const after = settle(load([card(), card({ id: 'c2', tee: 'yellow', gender: 'women' })]), picked, []);
    expect(after.seats[0]!.tee.id).toBe('c2');
  });
  it('start partners on their own tees if they have played, and otherwise on the player’s', () => {
    const rounds = [past(1, {}, [{ cardId: 'map:men:Yellow' }, { id: 'a', me: false, name: 'Ana', cardId: 'map:women:Yellow' }])];
    const d = freshDraft(wanaka, rounds, null);
    const people = known(rounds, wanaka.id);
    const seats = settle(wanaka, { ...d, players: [...d.players, { id: 'x', name: 'ana', me: false, tee: null, index: null, strokes: null }, { id: 'y', name: 'New', me: false, tee: null, index: null, strokes: null }] }, people).seats;
    expect(seats.map((s) => s.tee.label)).toEqual(['Yellow, men', 'Yellow, women', 'Yellow, men']);
    // And they go along when the player picks other tees.
    const blue = settle(wanaka, d, people).tees.find((t) => t.label === 'Blue, men')!.id;
    const both = settle(wanaka, { ...d, players: [{ ...d.players[0]!, tee: blue }, { id: 'y', name: 'New', me: false, tee: null, index: null, strokes: null }] }, people).seats;
    expect(both.map((s) => s.tee.label)).toEqual(['Blue, men', 'Blue, men']);
  });
});
