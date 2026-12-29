/** What stands in one square of a card, on the screen and in the picture of it. Pure. */
import { plural } from './scoreWords.ts';
import type { HoleResult, PlayerScore, RoundScore } from './scoring.ts';
import type { RoundHole } from './types.ts';

export type Mark = '' | 'under two' | 'under' | 'over' | 'over two';
const MARKS: Record<string, Mark> = { [-2]: 'under two', [-1]: 'under', 1: 'over', 2: 'over two' };
/** As on a printed card: a ring for a birdie, a square for a bogey, and two of them for more. */
export const markOf = (r: HoleResult): Mark => (r.toPar === null ? '' : (MARKS[Math.max(-2, Math.min(2, r.toPar))] ?? ''));

/** Par or stroke index as everyone's cards have it: "4", "4/5" or "–". */
export function shared(score: RoundScore, hole: RoundHole, field: 'par' | 'strokeIndex'): string {
  const values = [...new Set(score.players.map((p) => p.holes[hole.key]![field]))];
  return values.map((v) => v ?? '–').join('/');
}

/** Under the number: what it was worth. */
export function worth(score: RoundScore, p: PlayerScore, hole: RoundHole): string {
  const r = p.holes[hole.key]!;
  const { skins, match } = score;
  if (match) return match.holes[hole.key] === p.player.id ? 'won' : '';
  if (skins) return skins.holes[hole.key]?.winner === p.player.id ? plural(skins.holes[hole.key]!.worth, 'skin') : '';
  if (score.format === 'stableford') return r.points === null ? '' : `${r.points} pt`;
  return r.net === null || !p.handicap ? '' : `net ${r.net}`;
}
