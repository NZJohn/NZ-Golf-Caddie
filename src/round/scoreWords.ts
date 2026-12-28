/** The sentences about scores. Pure. */
import { sayHandicap, span } from './handicap.ts';
import { cardOf, extraFor, join, scoreHole, sideName, type HoleResult, type PlayerScore, type RoundScore } from './scoring.ts';
import type { Format, Round, RoundHole, RoundState } from './types.ts';

const repeats = (round: Round, hole: RoundHole): boolean => hole.lap === 2 && round.holes.some((h) => h.key !== hole.key && h.number === hole.number);
/** "Hole 7", or "Hole 7, second time" when the card has the same numbers both times round. */
export const holeLabel = (round: Round, hole: RoundHole): string => `Hole ${hole.number}${repeats(round, hole) ? ', second time' : ''}`;
/** "Holes 3, 7 and 12" */
export function holesLabel(round: Round, holes: RoundHole[]): string {
  if (holes.length === 1) return holeLabel(round, holes[0]!);
  return `Holes ${join(holes.map((h) => `${h.number}${repeats(round, h) ? ' (second time)' : ''}`))}`;
}

export const plural = (n: number, word: string): string => `${number(n)} ${word}${n === 1 ? '' : 's'}`;
/** Ambrose handicaps have fractions. */
const number = (n: number): string => String(Math.round(n * 100) / 100).replace('-', '−');
/** "+3", "level" or "−2" */
export const sayToPar = (n: number): string => (n === 0 ? 'level' : n > 0 ? `+${number(n)}` : number(n));
const NAMES: Record<number, string> = { [-3]: 'albatross', [-2]: 'eagle', [-1]: 'birdie', 0: 'par', 1: 'bogey', 2: 'double bogey', 3: 'triple bogey' };
export const sayAgainstPar = (gross: number, par: number): string => (gross === 1 ? 'hole in one' : (NAMES[gross - par] ?? `${plural(Math.abs(gross - par), 'stroke')} ${gross > par ? 'over' : 'under'}`));

/** What a hole is for someone, and how it went: "Par 4, gets 1 · bogey, 2 points". */
export function sayResult(state: RoundState, playerId: string, hole: RoundHole): string {
  const r = scoreHole(state, playerId, hole);
  const gets = r.strokes === null ? 'strokes not known' : r.strokes > 0 ? `gets ${r.strokes}` : r.strokes < 0 ? `gives ${-r.strokes}` : '';
  return [[r.par === null ? 'No par' : `Par ${r.par}`, gets].filter(Boolean).join(', '), sayHow(state.round.format, r)].filter(Boolean).join(' · ');
}
/** "bogey, 2 points", or nothing when there is no score. */
export function sayHow(format: Format, r: HoleResult): string {
  if (!r.score) return '';
  const how = r.pickedUp ? 'picked up' : r.par === null ? '' : sayAgainstPar(r.gross!, r.par);
  return [how, format === 'stableford' && r.points !== null ? plural(r.points, 'point') : ''].filter(Boolean).join(', ');
}

/** "16 strokes", "gives 2 back" or "no handicap". For the whole of this round. */
export const sayStrokes = (h: number | null): string => (h === null ? 'no handicap' : h < 0 ? `gives ${sayHandicap(-h)} back` : `${sayHandicap(h)} ${h === 1 ? 'stroke' : 'strokes'}`);

export interface Standing {
  id: string;
  name: string;
  /** The number that decides it. */
  main: string;
  sub: string;
}
/** One line for each player, in the order they were put in. */
export function standings(state: RoundState, score: RoundScore): Standing[] {
  return score.players.map((p) => {
    const t = p.total;
    const gross = t.gross === null ? '' : number(t.gross);
    const against = t.toPar === null ? '' : sayToPar(t.toPar);
    const far = t.played === 0 ? 'no scores yet' : t.played === t.holes ? t.pickedUp > 0 && `picked up on ${t.pickedUp}` : `after ${plural(t.played, 'hole')}`;
    const line = (...words: (string | false)[]) => words.filter(Boolean).join(', ');
    const own = { id: p.player.id, name: p.name };
    if (score.format === 'stableford') return { ...own, main: t.points === null ? '–' : plural(t.points, 'point'), sub: line(gross && `${gross} strokes`, against, far) };
    if (score.skins) return { ...own, main: plural(score.skins.won[p.player.id] ?? 0, 'skin'), sub: line(gross && `${gross} strokes`, against, far) };
    if (score.match) return { ...own, main: gross || '–', sub: line(against, far, state.round.net && p.handicap ? `gets ${plural(p.handicap, 'stroke')}` : '') };
    if (t.net !== null) return { ...own, main: `Net ${number(t.net)}`, sub: line(`${gross} strokes`, against, far) };
    return { ...own, main: gross || '–', sub: line(against, far) };
  });
}

/** You and more than one person take the other form of a verb: "you lead", "Ana leads". */
const verb = (names: string[], one: string, many: string): string => (names.length > 1 || names[0] === 'You' ? many : one);

const over = (state: RoundState, score: RoundScore): boolean => state.finished || !score.left.length;

/** Who is ahead, in a sentence. Null when there is nobody to compare, or they haven't played the same holes. */
export function headline(state: RoundState, score: RoundScore): string | null {
  const { match, skins, players, format } = score;
  if (match) {
    const who = match.leader ? sideName(state.round, match.leader) : '';
    if (match.won) return match.won.left ? `${who} won ${match.won.by} and ${match.won.left}` : `${who} won ${match.won.by} up`;
    if (!match.left) return 'The match is halved';
    const stands = who ? `${who} ${match.up} up` : 'All square';
    return state.finished ? `${stands} when you stopped, ${match.left} to play` : `${stands} with ${match.left} to play${match.dormie ? ', dormie' : ''}`;
  }
  if (skins) {
    if (!skins.carried) return null;
    return over(state, score) ? `${plural(skins.carried, 'skin')} not won` : `The next hole is worth ${skins.carried + 1} skins`;
  }
  if (players.length < 2) return null;
  const done = (p: PlayerScore) => state.round.holes.filter((h) => p.holes[h.key]!.score).map((h) => h.key).join();
  if (!players[0]!.total.played || players.some((p) => done(p) !== done(players[0]!) || (format !== 'stableford' && p.total.pickedUp > 0))) return null;
  const values = players.map((p) => (format === 'stableford' ? p.total.points && -p.total.points : state.round.net ? p.total.net : p.total.gross));
  if (values.some((v) => v === null)) return null;
  const best = Math.min(...(values as number[]));
  const top = players.filter((_, i) => values[i] === best);
  if (top.length > 1) return over(state, score) ? `Tied between ${join(top.map((p) => p.name))}` : `${join(top.map((p) => p.name))} are level`;
  const gap = Math.min(...(values as number[]).filter((v) => v !== best)) - best;
  return `${top[0]!.name} ${over(state, score) ? 'won' : verb([top[0]!.name], 'leads', 'lead')} by ${plural(gap, format === 'stableford' ? 'point' : 'stroke')}`;
}

export const UNOFFICIAL = 'Handicaps, net scores and points here are unofficial.';

/** What can't be worked out, and why. */
export function cardNotes(state: RoundState, score: RoundScore): string[] {
  const { round } = state;
  const out: string[] = [];
  const points = score.format === 'stableford';
  if (score.format === 'match' && !score.match) out.push('Match play is between two players, so this only adds up the scores.');

  const groups = new Map<string | null, PlayerScore[]>();
  for (const p of score.players) {
    const id = cardOf(round, p.player.id)?.id ?? null;
    groups.set(id, [...(groups.get(id) ?? []), p]);
  }
  for (const [id, people] of groups) {
    const who = groups.size > 1 ? ` for ${join(people.map((p) => p.name))}` : '';
    const gone = (test: (p: PlayerScore, key: string) => boolean) => round.holes.filter((h) => people.some((p) => test(p, h.key)));
    if (id === null) {
      out.push(`There’s no scorecard${who}, so no par or stroke index${points ? ', and no points' : ''}.`);
      continue;
    }
    const par = gone((p, k) => p.holes[k]!.par === null);
    if (par.length) out.push(`${holesLabel(round, par)} ${par.length > 1 ? 'have' : 'has'} no par${who}, so ${points ? 'points' : 'scores against par'} can’t be worked out there.`);
    const index = gone((p, k) => p.holes[k]!.strokes === null && p.holes[k]!.strokeIndex === null);
    if (index.length) out.push(`${holesLabel(round, index)} ${index.length > 1 ? 'have' : 'has'} no stroke index${who}, so it isn’t known who gets a stroke there.`);
  }
  if (round.net) {
    const none = score.players.filter((p) => p.handicap === null).map((p) => p.name);
    if (none.length && score.format !== 'ambrose') out.push(`${join(none)} ${verb(none, 'has', 'have')} no handicap, so ${none.length > 1 ? 'they play' : none[0] === 'You' ? 'you play' : `${none[0]} plays`} without strokes.`);
    for (const p of score.players) {
      const extra = extraFor(round, p.player.id);
      const you = p.name === 'You';
      const more = span(round.holes.length) === 18 ? `, so ${you ? 'you get' : `${p.name} gets`} ${plural(extra, 'extra stroke')}` : ` over 18 holes, so ${you ? 'you get' : `${p.name} gets`} half of that in extra strokes`;
      if (extra) out.push(`Par is ${extra} higher from ${you ? 'your' : `${p.name}’s`} tees${more}.`);
    }
    if (none.length && score.format === 'ambrose') out.push('The team has no handicap, so there’s no net score.');
  }
  if (score.format === 'stroke' || score.format === 'ambrose') {
    for (const p of score.players) {
      const up = round.holes.filter((h) => p.holes[h.key]!.pickedUp);
      if (up.length) out.push(`${p.name} picked up on ${holesLabel(round, up).toLowerCase()}, so there’s no full score.`);
    }
  }
  if (score.skins || score.match) {
    const last = round.holes.findLastIndex((h) => score.players.every((p) => p.holes[h.key]!.score));
    const waiting = round.holes.filter((h, i) => i < last && !state.skipped.includes(h.key) && score.players.some((p) => !p.holes[h.key]!.score) && !(score.match && h.key in score.match.holes));
    if (waiting.length) out.push(`${holesLabel(round, waiting)} ${waiting.length > 1 ? 'aren’t' : 'isn’t'} filled in for everyone, so this can still change.`);
  }
  if (round.holes.length !== span(round.holes.length)) out.push(`This round has ${round.holes.length} holes, because the map is missing some.`);
  return out;
}

/** The holes that went best and worst against par. None when they were all the same, or no par is known. */
export function bestAndWorst(round: Round, p: PlayerScore): { best: RoundHole[]; worst: RoundHole[] } {
  const known = round.holes.filter((h) => p.holes[h.key]!.toPar !== null);
  const to = (h: RoundHole) => p.holes[h.key]!.toPar!;
  const low = Math.min(...known.map(to));
  const high = Math.max(...known.map(to));
  return low < high ? { best: known.filter((h) => to(h) === low), worst: known.filter((h) => to(h) === high) } : { best: [], worst: [] };
}
/** How many of each: "2 birdies, 8 pars, 5 bogeys, 3 worse". */
export function sayTally(p: PlayerScore): string {
  const all = Object.values(p.holes).flatMap((r) => (r.toPar === null ? [] : r.toPar));
  const count = (test: (n: number) => boolean) => all.filter(test).length;
  const parts: [number, string, string][] = [
    [count((n) => n <= -2), 'eagle or better', 'eagles or better'],
    [count((n) => n === -1), 'birdie', 'birdies'],
    [count((n) => n === 0), 'par', 'pars'],
    [count((n) => n === 1), 'bogey', 'bogeys'],
    [count((n) => n === 2), 'double bogey', 'double bogeys'],
    [count((n) => n > 2), 'worse', 'worse'],
  ];
  return parts.flatMap(([n, one, many]) => (n ? `${n} ${n === 1 ? one : many}` : [])).join(', ');
}
