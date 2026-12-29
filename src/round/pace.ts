/** How long the round is taking, against how long it usually takes. Pure. */
import { holesLeft, isDone, myId, roundHole } from './holes.ts';
import { playerHole } from './scoring.ts';
import type { RoundHole, RoundState } from './types.ts';

const MINUTE = 60_000;
/** Minutes for 18 holes, by how many are playing. An estimate, and shown as one: clubs set their own. */
const USUAL = [165, 180, 210, 240] as const;
/** A par 3 takes less of that than a par 5. */
const SHARE: Record<number, number> = { 3: 0.8, 4: 1, 5: 1.2, 6: 1.4 };
/** How much of the usual pace to go on believing in, before this round's own pace takes over. */
const PRIOR_MIN = 30;

/** Minutes a hole usually takes this group. An estimate. */
export function usualMinutes(s: RoundState, h: RoundHole): number {
  const all = USUAL[Math.min(4, Math.max(1, s.round.players.length)) - 1]! / 18;
  const par = playerHole(s, myId(s) ?? '', h).par;
  return all * (SHARE[par ?? 4] ?? 1);
}

export interface Pace {
  /** First shot, or the start of the round if none was marked on the first hole. */
  startedAt: number;
  /** All in minutes, with breaks left out. */
  round: number;
  hole: number;
  usualHole: number;
  /** For the holes finished so far. */
  usualSoFar: number;
  usualRound: number;
  /** Less than nothing when ahead. A slow hole counts as soon as it goes over its time. */
  behind: number;
  /** When the last hole should be done, at the pace of this round so far. Null when there is nothing left to play. */
  finish: number | null;
}

export function pace(s: RoundState, now: number): Pace {
  const { round } = s;
  const end = round.finishedAt ?? Math.max(now, round.startedAt);
  const moves = s.moves ?? [{ hole: round.holes[0]?.key ?? '', at: round.startedAt }];
  const minutes = (h: RoundHole | null): number => (h ? usualMinutes(s, h) : 0);
  const add = (holes: RoundHole[]): number => holes.reduce((sum, h) => sum + minutes(h), 0);
  const between = (from: number, to: number): number => {
    const off = (s.pauses ?? []).reduce((sum, p) => sum + Math.max(0, Math.min(p.to ?? end, to) - Math.max(p.from, from)), 0);
    return Math.max(0, to - from - off) / MINUTE;
  };

  // Rounds get set up in the car park, or at home. With no shot to go by, the first hole can't have taken all morning.
  const left1st = moves[1]?.at ?? end;
  const shot = s.shots.filter((x) => x.hole === moves[0]!.hole && x.at >= round.startedAt && x.at <= left1st).reduce((t, x) => Math.min(t, x.at), Infinity);
  const startedAt = Number.isFinite(shot) ? shot : Math.max(round.startedAt, left1st - 2 * MINUTE * minutes(roundHole(s, moves[0]!.hole)));

  const here = moves.reduce((sum, m, i) => (m.hole === s.hole ? sum + between(Math.max(startedAt, m.at), Math.max(startedAt, moves[i + 1]?.at ?? end)) : sum), 0);
  const whole = between(startedAt, end);
  const usualHole = minutes(roundHole(s));
  const usualSoFar = add(round.holes.filter((h) => isDone(s, h.key) && !s.skipped.includes(h.key)));
  const playing = !isDone(s, s.hole);

  const left = holesLeft(s);
  const taken = whole - (playing ? here : 0);
  const rate = Math.min(2, Math.max(0.6, (taken + PRIOR_MIN) / (usualSoFar + PRIOR_MIN)));
  const toGo = add(left.filter((h) => h.key !== s.hole)) * rate + (playing ? Math.max(0, usualHole * rate - here) : 0);
  return {
    startedAt,
    round: whole,
    hole: here,
    usualHole,
    usualSoFar,
    usualRound: add(round.holes),
    behind: whole - usualSoFar - (playing ? Math.min(here, usualHole) : 0),
    finish: left.length && !s.finished ? end + toGo * MINUTE : null,
  };
}

/** "2 h 5 min", "45 min" */
export function sayMinutes(m: number): string {
  const n = Math.max(0, Math.round(m));
  return n < 60 ? `${n}\u00a0min` : n % 60 ? `${Math.floor(n / 60)}\u00a0h ${n % 60}\u00a0min` : `${n / 60}\u00a0h`;
}
/** "About on pace", "12 min behind" or "8 min ahead". The usual pace is an estimate, so a few minutes mean nothing. */
export const sayPace = (p: Pick<Pace, 'behind'>): string =>
  Math.abs(p.behind) < 5 ? 'About on pace' : `${sayMinutes(Math.abs(p.behind))} ${p.behind > 0 ? 'behind' : 'ahead'}`;
