/** Who has what so far, for every way of scoring. Pure. What can't be worked out is null, and `cardNotes` says why. */
import type { Scorecard } from '../course/mine.ts';
import { courseHandicap, halfIndex, roundHandicap, shareOut, span } from './handicap.ts';
import type { Format, HoleScore, Player, Round, RoundHole, RoundState } from './types.ts';

/** What the card says about a hole for one player: men and women can have different pars. */
export interface PlayerHole {
  par: number | null;
  strokeIndex: number | null;
  lengthM: number | null;
}
const NOTHING: PlayerHole = { par: null, strokeIndex: null, lengthM: null };

const add = (values: (number | null)[]): number | null => (values.length && values.every((v) => v !== null) ? values.reduce<number>((a, v) => a + v!, 0) : null);
const playerOf = (round: Round, id: string): Player | undefined => round.players.find((p) => p.id === id);
export const cardOf = (round: Round, playerId: string): Scorecard | null => {
  const id = playerOf(round, playerId)?.cardId;
  return (id && round.cards.find((c) => c.id === id)) || null;
};

function lineOf(card: Scorecard | null, hole: RoundHole): PlayerHole {
  const find = (n: number) => card?.holes.find((h) => h.number === n);
  // A card of nine goes round twice for someone whose partner's card has all 18.
  const line = find(hole.number) ?? (hole.lap === 2 && card?.holes.length === 9 ? find(hole.number - 9) : undefined);
  return line ? { par: line.par, strokeIndex: line.strokeIndex, lengthM: line.lengthM } : NOTHING;
}
export const playerHole = (state: RoundState, playerId: string, hole: RoundHole): PlayerHole => lineOf(cardOf(state.round, playerId), hole);

/** The players who have a score each. In Ambrose the team has one between them, kept under the first player. */
export const scorers = (round: Round): Player[] => (round.format === 'ambrose' ? round.players.slice(0, 1) : round.players);

export const join = (words: (string | number)[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const nameOf = (round: Round, p: Player): string => {
  const name = p.name.trim();
  if (p.me && (!name || /^(me|you)$/i.test(name))) return 'You';
  return name || `Player ${round.players.indexOf(p) + 1}`;
};
/** The player, or the whole team in Ambrose. */
export const sideName = (round: Round, player: Player): string => (round.format === 'ambrose' ? join(round.players.map((p) => nameOf(round, p))) : nameOf(round, player));

/** Par over 18 holes from someone's tees. Null when their card has none, or not all of it. */
function parOver18(round: Round, playerId: string): number | null {
  const card = cardOf(round, playerId);
  const par = card && add(card.holes.map((h) => h.par));
  return par === null || !card || (card.holes.length !== 9 && card.holes.length !== 18) ? null : par * (18 / card.holes.length);
}
/**
 * Extra strokes over 18 holes for tees with a higher par than the others', when gross scores less handicaps are compared.
 * A course handicap is counted from par, so without them someone who plays to theirs off a par of 72 loses by two to someone
 * who does the same off a par of 70. Rules of Handicapping, 6.2b. Points are counted from par already, so Stableford needs none.
 */
export function extraFor(round: Round, playerId: string): number {
  if (!round.net || round.format === 'stableford' || round.format === 'ambrose' || (playerOf(round, playerId)?.courseHandicap ?? null) === null) return 0;
  const mine = parOver18(round, playerId);
  return mine === null ? 0 : mine - Math.min(...round.players.map((p) => parOver18(round, p.id) ?? mine));
}

/** Strokes over this round before anyone else's are looked at. Half the index counts over nine holes. */
function ownHandicap(round: Round, player: Player | undefined): number | null {
  if (!round.net || !player || player.courseHandicap === null) return null;
  if (round.format === 'ambrose') return player.courseHandicap;
  const extra = extraFor(round, player.id);
  if (span(round.holes.length) === 18) return roundHandicap(player.courseHandicap) + extra;
  // Halving a figure that is already rounded can be a stroke out, so go back to the index unless they typed their own figure.
  const index = player.handicapIndex;
  const exact = courseHandicap(index, cardOf(round, player.id));
  // With no slope and rating the index stands in for it, as it did when the round was set up.
  const eighteen = exact.eighteen ?? index;
  const typed = eighteen === null || roundHandicap(eighteen) !== roundHandicap(player.courseHandicap);
  return roundHandicap((typed ? player.courseHandicap / 2 : (exact.nine ?? halfIndex(index!))) + extra / 2);
}
const isMatch = (round: Round): boolean => round.format === 'match' && round.players.length === 2;

/**
 * Strokes a player gets over the holes of this round. In a match the lower one gets none and the other the difference.
 * An Ambrose team's is taken as typed, for the round being played. Null when handicaps don't count or they have none.
 */
export function handicapHere(round: Round, playerId: string): number | null {
  const own = ownHandicap(round, playerOf(round, playerId));
  if (own === null || !isMatch(round)) return own;
  return own - Math.min(...round.players.map((p) => ownHandicap(round, p) ?? 0));
}

const shared = new WeakMap<Round, Map<string, Map<string, number | null>>>();
/** Null for a hole where a missing stroke index leaves it open. */
function strokesOrNull(round: Round, playerId: string, hole: RoundHole): number | null {
  let all = shared.get(round);
  if (!all) shared.set(round, (all = new Map()));
  let mine = all.get(playerId);
  if (!mine) {
    const card = cardOf(round, playerId);
    // An Ambrose handicap often has a fraction, so it comes off the total and not off a hole.
    const h = round.format === 'ambrose' ? 0 : handicapHere(round, playerId);
    mine = shareOut(h ?? 0, round.holes.map((x) => ({ ...x, strokeIndex: lineOf(card, x).strokeIndex })));
    all.set(playerId, mine);
  }
  return mine.get(hole.key) ?? null;
}
/** Strokes a player gets on a hole. 0 when handicaps don't count or something needed isn't known. */
export const strokesOn = (state: RoundState, playerId: string, hole: RoundHole): number => strokesOrNull(state.round, playerId, hole) ?? 0;

export interface HoleResult extends PlayerHole {
  /** What was entered. Null when nothing has been. */
  score: HoleScore | null;
  /** Null when a stroke index is missing and it matters. Under 0 for a plus handicap. */
  strokes: number | null;
  gross: number | null;
  /** Null when handicaps don't count. */
  net: number | null;
  /** Stableford, from the net score if handicaps count. */
  points: number | null;
  pickedUp: boolean;
  /** Gross, against par. */
  toPar: number | null;
}
/** Everything about one hole for one player. */
export function scoreHole(state: RoundState, playerId: string, hole: RoundHole): HoleResult {
  const { round } = state;
  const card = playerHole(state, playerId, hole);
  const score = state.scores[playerId]?.[hole.key] ?? null;
  const strokes = strokesOrNull(round, playerId, hole);
  const pickedUp = score?.pickedUp ?? false;
  const gross = pickedUp ? null : (score?.strokes ?? null);
  const toPar = gross === null || card.par === null ? null : gross - card.par;
  return {
    ...card,
    score: pickedUp || gross !== null ? score : null,
    strokes,
    gross,
    net: gross === null || strokes === null || !round.net || round.format === 'ambrose' ? null : gross - strokes,
    points: pickedUp ? 0 : toPar === null || strokes === null ? null : Math.max(0, 2 - toPar + strokes),
    pickedUp,
    toPar,
  };
}

export interface Sum {
  holes: number;
  /** Holes with a score or picked up. */
  played: number;
  pickedUp: number;
  /** Every hole has a number, so these are totals and not "so far". */
  whole: boolean;
  /** Of all the holes, played or not. */
  par: number | null;
  /** These add up the holes with a score, and are null when there are none, or when one of them can't be worked out. */
  gross: number | null;
  net: number | null;
  points: number | null;
  toPar: number | null;
  netToPar: number | null;
  penalties: number;
  putts: number | null;
  /** Holes the putts were noted on. */
  puttsOn: number;
}

function sumUp(results: HoleResult[]): Sum {
  const done = results.filter((r) => r.score);
  const numbers = done.filter((r) => !r.pickedUp);
  const putts = done.flatMap((r) => r.score!.putts ?? []);
  const gross = add(numbers.map((r) => r.gross));
  const net = add(numbers.map((r) => r.net));
  const par = add(numbers.map((r) => r.par));
  return {
    holes: results.length,
    played: done.length,
    pickedUp: done.length - numbers.length,
    whole: numbers.length === results.length,
    par: add(results.map((r) => r.par)),
    gross,
    net,
    points: add(done.map((r) => r.points)),
    toPar: gross === null || par === null ? null : gross - par,
    netToPar: net === null || par === null ? null : net - par,
    penalties: done.reduce((a, r) => a + r.score!.penalties, 0),
    putts: putts.length ? add(putts) : null,
    puttsOn: putts.length,
  };
}

/** As printed on a card, whichever hole they started from. */
export const cardOrder = (holes: RoundHole[]): RoundHole[] => [...holes].sort((a, b) => a.lap - b.lap || a.number - b.number);
/** Out and in, in a round of 18, even with a hole or two missing. */
export function halves(holes: RoundHole[]): RoundHole[][] {
  const all = cardOrder(holes);
  if (all.length <= 9) return [all];
  if (all.length === 18) return [all.slice(0, 9), all.slice(9)];
  const first = all.filter((h) => h.lap === 1 && h.number <= 9);
  return first.length && first.length <= 9 && all.length - first.length <= 9 ? [first, all.slice(first.length)] : [all];
}

export interface PlayerScore {
  player: Player;
  name: string;
  handicap: number | null;
  /** By the hole's key. */
  holes: Record<string, HoleResult>;
  /** Null in a round of nine. */
  out: Sum | null;
  in: Sum | null;
  total: Sum;
}
export function scorePlayer(state: RoundState, player: Player): PlayerScore {
  const { round } = state;
  const holes = Object.fromEntries(round.holes.map((h) => [h.key, scoreHole(state, player.id, h)]));
  const sums = halves(round.holes).map((part) => sumUp(part.map((h) => holes[h.key]!)));
  const total = sumUp(round.holes.map((h) => holes[h.key]!));
  const handicap = handicapHere(round, player.id);
  // Over a whole round it doesn't matter which holes the strokes fall on.
  if (round.net && total.whole && total.net === null && round.holes.length === span(round.holes.length)) {
    total.net = total.gross! - (handicap ?? 0);
    total.netToPar = total.par === null ? null : total.net - total.par;
  }
  const two = sums.length === 2;
  return { player, name: sideName(round, player), handicap, holes, out: two ? sums[0]! : null, in: two ? sums[1]! : null, total };
}

export interface Match {
  /** Holes ahead. 0 is all square. */
  up: number;
  leader: Player | null;
  /** Holes still to be decided. */
  left: number;
  /** Set once nobody can catch up, as it stood then: 3 and 2, or 1 and 0 for one up on the last. */
  won: { by: number; left: number } | null;
  dormie: boolean;
  /** Who won each hole that has been decided, null for a half. Holes after the match was won aren't here. */
  holes: Record<string, string | null>;
}
/** A hole two players have both scored: picking up gives it away. Undefined when it can't be decided yet. */
function holeWinner(a: HoleResult, b: HoleResult, net: boolean): 0 | 1 | null | undefined {
  if (a.pickedUp || b.pickedUp) return a.pickedUp && b.pickedUp ? null : a.pickedUp ? 1 : 0;
  const [x, y] = net ? [a.net, b.net] : [a.gross, b.gross];
  return x === null || y === null ? undefined : x === y ? null : x < y ? 0 : 1;
}
/** Null unless two people are playing a match. */
export function matchOf(state: RoundState): Match | null {
  const { round } = state;
  if (!isMatch(round)) return null;
  const [a, b] = round.players as [Player, Player];
  let up = 0;
  let left = round.holes.filter((h) => !state.skipped.includes(h.key)).length;
  let won: Match['won'] = null;
  const holes: Match['holes'] = {};
  for (const h of round.holes) {
    if (won || state.skipped.includes(h.key)) continue;
    const w = holeWinner(scoreHole(state, a.id, h), scoreHole(state, b.id, h), round.net);
    if (w === undefined) continue;
    holes[h.key] = w === null ? null : w ? b.id : a.id;
    up += w === null ? 0 : w ? -1 : 1;
    left--;
    if (Math.abs(up) > left) won = { by: Math.abs(up), left };
  }
  return { up: Math.abs(up), leader: up > 0 ? a : up < 0 ? b : null, left, won, dormie: !won && left > 0 && Math.abs(up) === left, holes };
}

export interface Skins {
  won: Record<string, number>;
  /** Skins the next hole carries on top of its own, or the ones nobody won if there are no more. */
  carried: number;
  /** Who took each hole that everyone has a score for, null when it carried over, and how many skins it was worth. */
  holes: Record<string, { winner: string | null; worth: number }>;
}
/** Lowest score on a hole takes it. A tie carries it over to the next. Null unless skins are being played. */
export function skinsOf(state: RoundState): Skins | null {
  const { round } = state;
  if (round.format !== 'skins') return null;
  const won: Record<string, number> = Object.fromEntries(round.players.map((p) => [p.id, 0]));
  const holes: Skins['holes'] = {};
  let carried = 0;
  for (const h of round.holes) {
    if (state.skipped.includes(h.key)) continue;
    const all = round.players.map((p) => ({ id: p.id, r: scoreHole(state, p.id, h) }));
    const score = (r: HoleResult): number | null => (r.pickedUp ? Infinity : round.net ? r.net : r.gross);
    if (all.some(({ r }) => score(r) === null)) continue;
    const best = Math.min(...all.map(({ r }) => score(r)!));
    const low = all.filter(({ r }) => score(r) === best);
    const winner = best < Infinity && low.length === 1 ? low[0]!.id : null;
    const worth = carried + 1;
    holes[h.key] = { winner, worth };
    if (winner) won[winner]! += worth;
    carried = winner ? 0 : worth;
  }
  return { won, carried, holes };
}

export interface RoundScore {
  format: Format;
  players: PlayerScore[];
  match: Match | null;
  skins: Skins | null;
  /** Holes nobody has a score for and nobody skipped. */
  left: RoundHole[];
}
export function scoreRound(state: RoundState): RoundScore {
  const { round } = state;
  const players = scorers(round).map((p) => scorePlayer(state, p));
  const left = round.holes.filter((h) => !state.skipped.includes(h.key) && players.every((p) => !p.holes[h.key]!.score));
  return { format: round.format, players, match: matchOf(state), skins: skinsOf(state), left };
}
