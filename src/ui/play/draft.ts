/** The choices for a new round, kept while the player goes off to type a scorecard or the phone reloads. */
import type { Bag } from '../../bag/model.ts';
import type { Course } from '../../course/mine.ts';
import { courseHandicap, roundHandicap } from '../../round/handicap.ts';
import { known, runs, tees, usualTee, type Known, type Run, type Tee } from '../../round/setup.ts';
import type { Format, Player, Round } from '../../round/types.ts';
import { newId } from '../../store/db.ts';

export interface DraftPlayer {
  id: string;
  name: string;
  me: boolean;
  /** Null until they pick, and then the usual ones are used. */
  tee: string | null;
  index: number | null;
  /** Typed instead of worked out. */
  strokes: number | null;
}
export interface Draft {
  run: string | null;
  start: string | null;
  format: Format;
  net: boolean;
  competition: boolean;
  players: DraftPlayer[];
}

const KEY = 'new-round/';
/** `place` is the address of the setup screen, so practice and real rounds keep theirs apart. */
export function recall(place: string): Draft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY + place) ?? 'null') as Draft | null;
    return Array.isArray(d?.players) && d.players.length ? d : null;
  } catch {
    return null;
  }
}
export function remember(place: string, d: Draft | null): void {
  try {
    if (d) sessionStorage.setItem(KEY + place, JSON.stringify(d));
    else sessionStorage.removeItem(KEY + place);
  } catch {
    // Private browsing can refuse. The choices then last only as long as the screen.
  }
}

/** As the last round was set up, so that a usual round needs no choices. Partners and competition start afresh. */
export function freshDraft(course: Course, rounds: Round[], bag: Bag | null): Draft {
  const real = rounds.filter((r) => !r.practice);
  const last = real[0];
  const here = real.find((r) => r.courseId === course.id);
  const me = known(real, course.id).find((k) => k.me);
  const index = me ? me.handicapIndex : (bag?.handicap ?? null);
  const list = runs(course);
  const same = here && list.find((r) => r.holes.length === here.holes.length && r.holes.every((h) => here.holes.some((x) => x.key === h.key)));
  // Match play and skins need the others, and they aren't here yet.
  const alone = last && (last.format === 'stroke' || last.format === 'stableford') ? last.format : 'stroke';
  return {
    run: same?.id ?? null,
    start: null,
    format: alone,
    net: last ? last.net : index !== null,
    competition: false,
    players: [{ id: newId(), name: me?.name ?? 'Me', me: true, tee: null, index, strokes: me && me.handicapIndex === null ? me.courseHandicap : null }],
  };
}

export interface Seat {
  player: DraftPlayer;
  tee: Tee;
  /** Strokes over 18 holes. Null when they have no handicap. */
  strokes: number | null;
  /** From the index, slope and rating. */
  worked: number | null;
  /** The card has no slope, rating or par, so the index stands in for it. */
  rough: boolean;
}
/** Everything the choices come to on this course. */
export function settle(course: Course, d: Draft, people: Known[]): { list: Run[]; run: Run; start: string; tees: Tee[]; seats: Seat[] } {
  const list = runs(course);
  const run = list.find((r) => r.id === d.run) ?? list[0]!;
  const all = tees(course, run);
  let mine: Tee | undefined;
  const seats = d.players.map((player): Seat => {
    const who = people.find((k) => (player.me ? k.me : !k.me && k.name.trim().toLowerCase() === player.name.trim().toLowerCase()));
    // Someone new starts on the same tees as the person holding the phone, who comes first.
    const tee = all.find((t) => t.id === player.tee) ?? (player.tee || who || !mine ? usualTee(all, player.tee ? parse(player.tee) : who) : mine);
    mine ??= tee;
    const exact = courseHandicap(player.index, tee.card).eighteen;
    const worked = exact === null ? null : roundHandicap(exact);
    // In Ambrose it is the team's handicap, as they typed it. Nobody's own counts.
    const strokes = d.format === 'ambrose' ? player.strokes : (player.strokes ?? worked ?? (player.index === null ? null : roundHandicap(player.index)));
    return { player, tee, worked, rough: worked === null && player.strokes === null && player.index !== null, strokes };
  });
  return { list, run, start: (run.holes.find((h) => h.key === d.start) ?? run.holes[0]!).key, tees: all, seats };
}
/** Tees picked off the map, whose card has been typed since. */
const parse = (id: string) => {
  const [, gender, tee] = /^map:(men|women):(.*)$/.exec(id) ?? [];
  return gender ? { cardId: null, tee: tee!, gender: gender as 'men' | 'women' } : null;
};

export const toPlayer = ({ player, tee, strokes }: Seat): Player => ({
  id: player.id,
  name: player.name.trim() || (player.me ? 'Me' : 'Player'),
  me: player.me,
  gender: tee.gender ?? 'men',
  cardId: tee.id,
  handicapIndex: player.index,
  courseHandicap: strokes,
});
