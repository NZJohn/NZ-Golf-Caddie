/**
 * Competition mode, from Rule 4.3a on the R&A's own page (28 December 2026): distance and direction are allowed. Height
 * changes, a suggested club or line, and working things out from this round's own shots are not. Pure, so that what isn't
 * allowed is never made, rather than made and hidden.
 */
import type { Course } from '../course/mine.ts';
import { replay } from './replay.ts';
import type { EventBody, Round, RoundEvent, Shot } from './types.ts';

/** What is taken away, as the round is stamped with it and as screens say it. */
export const HIDDEN = [
  'Plays-like distances',
  'Heights, climbs and slopes',
  'Which club to hit and where to aim',
  'Plans for a hole, and where shots are likely to finish',
  'The shot calculator',
  'What was suggested in earlier rounds',
  'How far this round’s shots went',
  'Practice rounds',
] as const;

/** A course with nothing in it about heights. */
export const withoutHeights = (c: Course): Course => {
  const flat = (p: Course['pack']): Course['pack'] => ({
    ...p,
    terrain: null,
    holes: p.holes.map((h) => ({ ...h, teeElevationM: null, greenElevationM: null })),
  });
  const { terrain } = c.pack;
  return { ...c, pack: flat(c.pack), original: flat(c.original), heightsHidden: { ground: terrain?.ground.source ?? null, canopy: !!terrain?.canopy } };
};

/** A shot with nothing on it but what the player did. */
export const withoutAdvice = (s: Shot): Shot => (s.advised === null ? s : { ...s, advised: null });

/** The same for something about to be saved, or read back. */
export function allowed<T extends EventBody>(body: T): T {
  if (body.kind === 'shot') return body.shot.advised ? { ...body, shot: withoutAdvice(body.shot) } : body;
  if (body.kind !== 'shotChange' || !('advised' in body.change)) return body;
  const { advised: _, ...change } = body.change;
  return { ...body, change };
}

export interface Stamp {
  hidden: readonly string[];
  /** Times the caddie was back on in the middle of the round, because it was finished and then carried on with. */
  open: { from: number; to: number }[];
}
/** What to print on a competition round. Null for any other. */
export function stamp(round: Round, events: RoundEvent[]): Stamp | null {
  if (!round.competition) return null;
  const open: Stamp['open'] = [];
  let since: number | null = null;
  events.forEach((e, i) => {
    if (e.kind !== 'finish' && e.kind !== 'resume' && e.kind !== 'undo') return;
    const { finished } = replay(round, events.slice(0, i + 1));
    if (finished) since ??= e.at;
    else if (since !== null) {
      open.push({ from: since, to: e.at });
      since = null;
    }
  });
  return { hidden: round.hidden ?? HIDDEN, open };
}
