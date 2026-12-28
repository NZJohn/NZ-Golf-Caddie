/** Changing who is playing, off which card and for what, once a round has begun. */
import type { Course } from '../../course/mine.ts';
import { courseHandicap, roundHandicap } from '../../round/handicap.ts';
import { cardOf } from '../../round/scoring.ts';
import { dealt, NO_CARD, runs, type Known } from '../../round/setup.ts';
import type { Round } from '../../round/types.ts';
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

export type Change = Pick<Round, 'players' | 'cards' | 'format' | 'net'>;
/** What saving these choices would change about the round. Null when that is nothing. */
export function changeTo(course: Course, round: Round, d: Draft, people: Known[]): Change | null {
  const s = settleRound(course, round, d, people);
  const next: Change = { ...dealt(s.tees, s.seats.map(toPlayer)), format: d.format, net: d.net };
  const plain = ({ players, cards, format, net }: Change) => JSON.stringify([players, cards.map(({ updatedAt: _, ...c }) => c), format, net]);
  return plain(next) === plain(round) ? null : next;
}
/** A card that has been filled in or put right since the round began. Null when they are all the same. */
export const newerCards = (course: Course, round: Round): Change | null => {
  const next = changeTo(course, round, draftOf(course, round), []);
  // Only for the cards themselves: anything else that comes out differently wasn't asked for.
  const text = (cards: Round['cards']) => JSON.stringify(cards.map(({ holes, rating, slope }) => [holes, rating, slope]));
  return next && text(next.cards) !== text(round.cards) ? next : null;
};
