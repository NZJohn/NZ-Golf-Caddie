/** What just happened in a round, in words. */
import { LIE_NAMES } from '../../caddie/lies.ts';
import { SWING_WORDS } from '../../caddie/words.ts';
import { sideName } from '../../round/scoring.ts';
import type { PenaltyKind, Player, Round, RoundEvent, RoundState, Shot } from '../../round/types.ts';
import type { Units } from '../units.ts';

export const PENALTIES: Record<PenaltyKind, string> = { lost: 'Lost ball', outOfBounds: 'Out of bounds', water: 'In the water', unplayable: 'Unplayable', other: 'Penalty' };

/** "7-iron, ¾ swing, from the fairway" */
export function sayShot(s: Shot): string {
  const club = s.clubName ?? 'No club noted';
  const size = s.size && s.size !== 'full' ? `, ${SWING_WORDS[s.size].toLowerCase()}` : '';
  return `${club}${size}${s.lie ? `, ${LIE_NAMES[s.lie].toLowerCase()}` : ''}`;
}

/** "No score for you", and for anyone else their name. */
export const whose = (round: Round, p: Player): string => sideName(round, p).replace(/^You\b/, 'you');

/** What Undo takes back. */
export function sayEvent(e: RoundEvent, s: RoundState): string {
  const number = (key: string) => s.round.holes.find((h) => h.key === key)?.number ?? '';
  switch (e.kind) {
    case 'shot': {
      const on = s.shots.filter((x) => x.hole === e.shot.hole);
      const i = on.findIndex((x) => x.id === e.shot.id);
      return i < 0 ? 'the last shot' : `shot ${i + 1} on hole ${number(e.shot.hole)}`;
    }
    case 'shotChange': {
      const x = s.shots.find((y) => y.id === e.shot);
      return x ? `the change to a shot on hole ${number(x.hole)}` : 'the change to a shot';
    }
    case 'shotDelete':
      return 'deleting a shot';
    case 'penalty':
      return `the penalty on hole ${number(e.hole)}`;
    case 'provisional':
      return e.use === 'keep' ? 'playing the provisional ball' : 'finding the first ball';
    case 'score': {
      const p = s.round.players.find((x) => x.id === e.player);
      const who = p ? whose(s.round, p) : null;
      return `${who === null ? 'the' : who === 'you' ? 'your' : `${who}’s`} score on hole ${number(e.hole)}`;
    }
    case 'goto':
      return e.why === 'skip' ? 'skipping a hole' : `going to hole ${number(e.hole)}`;
    case 'pin':
      return `the flag on hole ${number(e.hole)}`;
    case 'wind':
      return 'the wind you set';
    case 'note':
      return `the note on hole ${number(e.hole)}`;
    default:
      return 'the last thing you did';
  }
}

/** "3 min 05" */
export const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
export const sayStrokes = (n: number): string => (n === 1 ? '1 stroke' : `${n} strokes`);
export const sayLength = (m: number | null, u: Units): string => (m === null ? '' : u.say(m));
