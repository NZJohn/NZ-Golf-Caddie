/** Changing who is playing, off which card and for what, once a round has begun. */
import type { Course } from '../../course/mine.ts';
import { courseHandicap, roundHandicap } from '../../round/handicap.ts';
import { cardOf } from '../../round/scoring.ts';
import { dealt, NO_CARD, runs, type Known } from '../../round/setup.ts';
import type { Player, Round, RoundEvent } from '../../round/types.ts';
import { settle, toPlayer, type Draft } from './draft.ts';

/** The card a round is played off may have gone from the phone since. It is still in the round. */
const withOld = (course: Course, { cards }: Round): Course => ({ ...course, cards: [...course.cards, ...cards.filter((c) => !c.id.startsWith('map:') && !course.cards.some((x) => x.id === c.id))] });
/** The choices a round under way was made from, to change some of them. */
export function draftOf(course: Course, round: Round): Draft {
  const run = runs(course).find((r) => r.holes.length === round.holes.length && round.holes.every((h) => r.holes.some((x) => x.key === h.key)));
  return {
    run: run?.id ?? null,
    start: null,
    format: round.format,
    net: round.net,
    competition: round.competition,
    players: round.players.map((p) => {
      const exact = courseHandicap(p.handicapIndex, cardOf(round, p.id)).eighteen;
      const worked = exact === null ? p.handicapIndex : exact;
      const typed = round.format === 'ambrose' || worked === null || roundHandicap(worked) !== p.courseHandicap;
      return { id: p.id, name: p.name, me: p.me, tee: p.cardId ?? NO_CARD, index: p.handicapIndex, strokes: typed ? p.courseHandicap : null };
    }),
  };
}
export const settleRound = (course: Course, round: Round, d: Draft, people: Known[]) => settle(withOld(course, round), d, people);

/** What is on a card, with or without what it is called. */
const holesOf = (cards: Round['cards'], id: string | null, named: boolean) => {
  const c = cards.find((x) => x.id === id);
  return c && [c.holes, c.rating, c.slope, ...(named ? [c.id, c.tee, c.gender] : [])];
};
export type Change = Pick<Round, 'players' | 'cards' | 'format' | 'net'>;
/** Everyone who has been in the round, from how it was started and each change since. */
export const everyone = (started: Round, events: RoundEvent[]): Player[] => [...started.players, ...events.flatMap((e) => (e.kind === 'setup' && e.change.players) || [])];

/** Scores go by a player's id, so someone taken out and put back in by name has to be who they were, or theirs would be gone from the card. */
function asBefore(players: Player[], before: Player[]): Player[] {
  const taken = new Set(players.map((p) => p.id));
  return players.map((p) => {
    if (before.some((x) => x.id === p.id)) return p;
    const was = before.findLast((x) => x.name.trim().toLowerCase() === p.name.toLowerCase() && !taken.has(x.id));
    if (!was) return p;
    taken.add(was.id);
    return { ...p, id: was.id };
  });
}

/** What saving these choices would change about the round. Null when that is nothing. */
export function changeTo(course: Course, round: Round, d: Draft, people: Known[], before: Player[] = round.players): Change | null {
  const s = settleRound(course, round, d, people);
  const { players, cards } = dealt(s.tees, s.seats.map(toPlayer));
  const next: Change = { players: asBefore(players, before), cards, format: d.format, net: d.net };
  // A round can hold a card that nobody plays from any more, and in any order.
  const plain = ({ players, cards, format, net }: Change) => JSON.stringify([players, players.map((p) => holesOf(cards, p.cardId, true)), format, net]);
  return plain(next) === plain(round) ? null : next;
}
/** A card that has been filled in or put right since the round began. Null when they are all the same. */
export const newerCards = (course: Course, round: Round): Change | null => {
  const next = changeTo(course, round, draftOf(course, round), []);
  // Only for the cards themselves: anything else that comes out differently wasn't asked for.
  const text = (r: Pick<Round, 'players' | 'cards'>) => JSON.stringify(r.players.map((p) => holesOf(r.cards, p.cardId, false)));
  return next && text(next) !== text(round) ? next : null;
};
