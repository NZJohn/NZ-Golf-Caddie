import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { buildCourse } from '../src/course/edits.ts';
import type { Course, Scorecard } from '../src/course/mine.ts';
import { makeRound } from '../src/round/setup.ts';
import type { Format, Round } from '../src/round/types.ts';
import { changeTo, draftOf, newerCards } from '../src/ui/play/change.ts';
import { freshDraft, settle, toPlayer, type DraftPlayer } from '../src/ui/play/draft.ts';
import { readPack } from './packs.ts';

const load = (cards: Scorecard[] = []): Course => buildCourse(readPack('wanaka-golf-club'), [], cards);
const loopId = load().pack.loops[0]!.id;
const card = (change: Partial<Scorecard> = {}): Scorecard => ({
  id: 'c1', courseId: 'wanaka-golf-club', loopId, tee: 'White', colour: 'white', gender: 'men', rating: 70.4, slope: 124, updatedAt: 1,
  holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1, lengthM: 300 })), ...change,
});
/** Started the way the app starts one. */
const begin = (course: Course, players: Partial<DraftPlayer>[], format: Format = 'stroke', part = 0): Round => {
  const base = freshDraft(course, [], null);
  const d = { ...base, format, net: true, players: players.map((p, i) => ({ ...base.players[0]!, id: `p${i}`, me: !i, name: `P${i}`, ...p })) };
  const s = settle(course, { ...d, run: settle(course, d, []).list[part]!.id }, []);
  return makeRound({ course, run: s.run, start: s.start, format, net: true, players: s.seats.map(toPlayer), bagId: null, competition: false, practice: false }, 'r', 1);
};

describe('changing a round under way', () => {
  const course = load([card()]);
  it('is no change at all until something is changed', () => {
    for (const part of [0, 1, 2]) {
      for (const format of ['stroke', 'ambrose'] as const) {
        const r = begin(course, [{ index: 18.4, strokes: format === 'ambrose' ? 7.25 : null }, { index: null, strokes: 11 }, { index: -1.2 }, { index: 9, strokes: 14, tee: 'none' }], format, part);
        expect(changeTo(course, r, draftOf(course, r), []), `${format} ${part}`).toBeNull();
      }
    }
    // Off the map's tees, with no card typed in.
    const bare = begin(load(), [{ index: 18.4 }]);
    expect(changeTo(load(), bare, draftOf(load(), bare), [])).toBeNull();
  });
  it('changes one player and leaves the rest', () => {
    const r = begin(course, [{ index: 18.4 }, { strokes: 11 }]);
    const d = draftOf(course, r);
    const next = changeTo(course, r, { ...d, players: d.players.map((p) => (p.id === 'p1' ? { ...p, name: ' Ben ', strokes: 21 } : p)) }, [])!;
    expect(next.players).toEqual([r.players[0], { ...r.players[1], name: 'Ben', courseHandicap: 21 }]);
    expect(next).toMatchObject({ cards: r.cards, format: 'stroke', net: true });
  });
  it('offers the card again once it has been put right, and works the strokes out from it', () => {
    const gap = card({ slope: null, holes: card().holes.map((h) => (h.number === 4 ? { ...h, par: null } : h)) });
    const before = load([gap]);
    const r = begin(before, [{ index: 18.4 }, { index: 18.4, strokes: 30 }]);
    expect(r.players.map((p) => p.courseHandicap)).toEqual([18, 30]); // the index as it is, with no slope to go by
    expect(newerCards(before, r)).toBeNull();
    expect(newerCards(load([{ ...gap, updatedAt: 9 }]), r)).toBeNull();
    // 18.4 x 124 / 113 + 70.4 - 72 = 18.59
    expect(newerCards(load([card({ updatedAt: 9 })]), r)).toMatchObject({ cards: [{ slope: 124 }], players: [{ courseHandicap: 19 }, { courseHandicap: 30 }] });
  });
  it('takes a typed card for tees that were read off the map', () => {
    const r = begin(load(), [{ index: null }]);
    expect(r.cards[0]!.id).toMatch(/^map:men:White$/i);
    expect(newerCards(course, r)).toMatchObject({ cards: [{ id: 'c1' }], players: [{ cardId: 'c1' }] });
  });
  it('keeps a card that has been deleted since', () => {
    const r = begin(course, [{ index: 18.4 }]);
    expect(newerCards(load(), r)).toBeNull();
    const d = draftOf(load(), r);
    expect(changeTo(load(), r, { ...d, format: 'stableford' }, [])).toMatchObject({ cards: [{ id: 'c1' }], players: [{ cardId: 'c1' }], format: 'stableford' });
  });
});
