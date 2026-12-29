/** Whole seasons of finished rounds on the phone, for "Your game" and what goes with it. */
import type { Page } from '@playwright/test';
import type { Round, RoundEvent } from '../src/round/types.ts';
import type { RoundFacts } from '../src/stats/types.ts';
import { madePlayer, madeRounds, type MadeOptions, type MadePlayer } from '../tests/madeRounds.ts';
import { courseBag } from './bag.ts';
import { putCourse } from './on-course.ts';

const DAY = 86_400_000;
export interface Season {
  courses: string[];
  rounds: Round[];
  events: RoundEvent[];
  /** What the app should make of them, oldest first. */
  facts: RoundFacts[];
}
/** Rounds a week apart, the last of them yesterday, with every shot marked. */
export function season(count: number, seed: string, { player = madePlayer(18), ...o }: MadeOptions & { player?: MadePlayer } = {}): Season {
  const courses = o.courses ?? ['wanaka-golf-club'];
  const made = madeRounds(player, count, seed, { ...o, courses });
  const by = Date.now() - DAY - (made.at(-1)?.round.startedAt ?? 0);
  const events = made.flatMap((m) => m.events.map((e): RoundEvent => ({ ...e, at: e.at + by, ...(e.kind === 'shot' && { shot: { ...e.shot, at: e.shot.at + by } }) }) as RoundEvent));
  const rounds = made.map(({ round: r }) => ({ ...r, bagId: 'bag', startedAt: r.startedAt + by, finishedAt: r.finishedAt! + by, updatedAt: r.updatedAt + by }));
  return { courses, rounds, events, facts: made.map((m) => ({ ...m.facts, startedAt: m.facts.startedAt + by })) };
}
/** Rounds with nothing but scores, for a phone with hundreds of them. `like` gives the course and the card. */
export function scoresOnly(count: number, like: Round): Pick<Season, 'rounds' | 'events'> {
  const rounds = Array.from({ length: count }, (_, i): Round => {
    const at = Date.now() - (count - i) * 3 * DAY;
    return { ...like, id: `s${i}`, startedAt: at, finishedAt: at + DAY / 6, updatedAt: at + DAY / 6 };
  });
  const events = rounds.flatMap((r, i): RoundEvent[] => [
    ...r.holes.map((h, n): RoundEvent => ({
      kind: 'score', id: `${r.id}-${n}`, roundId: r.id, n: n + 1, at: r.startedAt + n * 600_000, hole: h.key, player: 'me',
      score: { strokes: 4 + ((i * 7 + n * 5) % 4), putts: 1 + ((i + n) % 3), penalties: (i + n) % 17 === 0 ? 1 : 0, pickedUp: false },
    })),
    { kind: 'finish', id: `${r.id}-f`, roundId: r.id, n: r.holes.length + 1, at: r.finishedAt! },
  ]);
  return { rounds, events };
}

export async function putSeason(page: Page, s: Pick<Season, 'rounds' | 'events'> & { courses?: string[] }, settings: object = {}, records: Record<string, object[]> = {}): Promise<void> {
  const [first = 'wanaka-golf-club', ...others] = s.courses ?? [];
  await putCourse(page, first, { records: { clubs: courseBag(), settings: [{ id: 'app', activeBagId: 'bag', ...settings }], rounds: s.rounds, roundEvents: s.events, ...records } });
  for (const id of others) await putCourse(page, id);
}
/** Opens an address afresh, so the app reads the phone again. */
export async function openAt(page: Page, address: string): Promise<void> {
  await page.goto(`./#${address}`);
  await page.reload();
}
