/** What goes on the picture of a scorecard, in words and numbers. Pure. `layout.ts` says where, `paint.ts` draws it. */
import type { Stamp } from '../../round/competition.ts';
import { sayHandicap } from '../../round/handicap.ts';
import { markOf, shared, worth, type Mark } from '../../round/onCard.ts';
import { headline, plural, standings, UNOFFICIAL } from '../../round/scoreWords.ts';
import { cardOf, halves, scoreRound, type PlayerScore, type Sum } from '../../round/scoring.ts';
import { FORMAT_NAMES } from '../../round/setup.ts';
import type { RoundHole, RoundState } from '../../round/types.ts';

/** Who the picture names. */
export interface Names {
  /** What the player calls themselves. Empty is "Me": on the phone they are "You", which means someone else to whoever gets the picture. */
  me: string;
  /** False leaves everyone else's name off. */
  others: boolean;
}

export interface Cell {
  main: string;
  mark: Mark;
  /** Strokes received here. Under 0 for a plus handicap. */
  gets: number;
  /** Net score or points, or "won". */
  under: string;
  won: boolean;
}
export interface Line {
  name: string;
  /** "(16)", when handicaps count and they have one. */
  handicap: string;
  /** What the small numbers under the scores are: "net" or "points". */
  small: string;
  cells: Cell[];
  sum: { main: string; under: string; whole: boolean };
}
export interface Block {
  /** "Out", "In" or "Total". */
  sum: string;
  holes: number[];
  /** Null when no card says. */
  par: { each: string[]; sum: string } | null;
  index: string[] | null;
  lines: Line[];
}
export interface Picture {
  course: string;
  /** "Mon, 28 Dec 2026" */
  when: string;
  /** "18 holes, Stableford, White tees" */
  about: string;
  stamp: string | null;
  head: string | null;
  board: { name: string; main: string; sub: string }[];
  blocks: Block[];
  foot: string[];
}

const NOBODY = /^(me|you)?$/i;
/** The name to start with: the one they gave themselves in the round, if it says who they are. */
export const ownName = (state: RoundState): string => {
  const name = state.round.players.find((p) => p.me)?.name.trim() ?? '';
  return NOBODY.test(name) ? '' : name;
};
/** The same round with the names the picture should have. Nobody is "me" in it, or they would be called "You". */
function named(state: RoundState, names: Names): RoundState {
  const players = state.round.players.map((p, i) => ({ ...p, me: false, name: p.me ? names.me.trim() || 'Me' : names.others ? p.name : `Player ${i + 1}` }));
  return { ...state, round: { ...state.round, players } };
}
/** Someone else reads this, after the round. */
const forOthers = (head: string): string =>
  head
    .replace(/^Me (?=\d+ up)/, 'I was ')
    .replace(/^Me /, 'I ')
    .replace('when you stopped', 'when play stopped');

export function pictureOf(state0: RoundState, stamp: Stamp | null, names: Names): Picture {
  const state = named(state0, names);
  const { round } = state;
  const score = scoreRound(state);
  const team = round.format === 'ambrose' && round.players.length > 1;
  const nameOf = (p: PlayerScore): string => (team && !names.others ? `${round.players[0]!.name} and ${plural(round.players.length - 1, 'other')}` : p.name);
  const tees = [...new Set(score.players.map((p) => cardOf(round, p.player.id)?.tee ?? null))];
  const part = score.players.some((p) => !p.total.whole);

  // Nine to a row, whatever the course: a card with more would be too small to read.
  const parts = halves(round.holes).flatMap((holes) => Array.from({ length: Math.ceil(holes.length / 9) }, (_, i) => holes.slice(i * 9, i * 9 + 9)));
  const two = halves(round.holes).length === 2 && parts.length === 2;
  const blocks = parts.map((holes, i): Block => {
    const sumOf = (p: PlayerScore): Sum | null => (two ? (i ? p.in : p.out) : i === parts.length - 1 ? p.total : null);
    const row = (field: 'par' | 'strokeIndex') => {
      const each = holes.map((h) => shared(score, h, field));
      return each.every((v) => v === '–') ? null : each;
    };
    const par = row('par');
    return {
      sum: sumOf(score.players[0]!) ? (two ? (i ? 'In' : 'Out') : 'Total') : '',
      holes: holes.map((h) => h.number),
      par: par && { each: par, sum: [...new Set(score.players.map((p) => sumOf(p)?.par ?? null))].map((v) => v ?? '–').join('/') },
      index: row('strokeIndex'),
      lines: score.players.map((p): Line => ({
        name: team ? 'Team' : nameOf(p),
        handicap: round.net && p.handicap !== null ? `(${sayHandicap(p.handicap)})` : '',
        small: smallFor(p),
        cells: holes.map((h) => cellOf(p, h)),
        sum: total(sumOf(p), p),
      })),
    };
  });
  // Said once beside the name, or the same word would be there nine times over.
  function smallFor(p: PlayerScore): Line['small'] {
    return score.match || score.skins ? '' : round.format === 'stableford' ? 'points' : p.handicap && round.net && !team ? 'net' : '';
  }
  function cellOf(p: PlayerScore, h: RoundHole): Cell {
    const r = p.holes[h.key]!;
    const won = (score.match || score.skins) && worth(score, p, h) !== '';
    const skins = score.skins?.holes[h.key]?.worth ?? 1;
    return {
      main: r.gross !== null ? String(r.gross) : r.pickedUp ? 'Up' : '–',
      mark: markOf(r),
      gets: r.strokes ?? 0,
      under: won ? `won${skins > 1 ? ` ${skins}` : ''}` : smallFor(p) === 'points' ? String(r.points ?? '') : smallFor(p) === 'net' ? String(r.net ?? '') : '',
      won: !!won,
    };
  }
  function total(s: Sum | null, p: PlayerScore): Line['sum'] {
    if (!s) return { main: '', under: '', whole: true };
    const net = s.net !== null && p.handicap ? String(Math.round(s.net * 100) / 100) : '';
    return {
      main: s.gross === null ? '–' : String(s.gross),
      under: smallFor(p) === 'points' ? String(s.points ?? '') : smallFor(p) || !net ? net : `net ${net}`,
      whole: s.whole,
    };
  }

  const cells = blocks.flatMap((b) => b.lines.flatMap((l) => l.cells));
  const key = [
    cells.some((c) => c.mark) && 'A ring is under par and a square is over.',
    cells.some((c) => c.gets > 0) && 'A dot is a stroke received.',
    cells.some((c) => c.main === 'Up') && '“Up” is a hole picked up.',
    part && cells.some((c) => /\d/.test(c.main)) && 'A total in thin numbers leaves out holes with no score.',
  ].filter(Boolean).join(' ');
  return {
    course: round.courseName,
    when: new Date(round.startedAt).toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
    about: [plural(round.holes.length, 'hole'), FORMAT_NAMES[round.format], tees.length === 1 && tees[0] && `${tees[0]} tees`].filter(Boolean).join(', '),
    stamp: round.practice ? 'Practice round, not played on the course' : round.competition ? 'Played in competition mode' : null,
    head: ((h) => h && forOthers(h))(headline(state, score)),
    board: standings(state, score).map((s, i) => ({ name: nameOf(score.players[i]!), main: s.main, sub: s.sub })),
    blocks,
    foot: [
      key,
      blocks.every((b) => !b.par) && 'There was no scorecard, so par isn’t shown.',
      (round.net || round.format === 'stableford') && UNOFFICIAL,
      ...(stamp?.open ?? []).map((o) => `The round was finished at ${time(o.from)} and carried on with at ${time(o.to)}. In between, the app’s advice was on.`),
    ].filter((x) => typeof x === 'string' && x !== '') as string[],
  };
}
const time = (t: number): string => new Date(t).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' });

/** The picture in words, for someone who can't see it. */
export const inWords = (p: Picture): string =>
  [`Scorecard, ${p.course}, ${p.when}`, p.stamp, p.head, ...p.board.map((b) => `${b.name}: ${[b.main, b.sub].filter((x) => x && x !== '–').join(', ')}`)].filter(Boolean).join('. ');
