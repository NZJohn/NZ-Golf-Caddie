/** Small made-up rounds for tests of scoring. */
import type { Scorecard } from '../src/course/mine.ts';
import { replay } from '../src/round/replay.ts';
import type { EventBody, HoleScore, Player, Round, RoundEvent, RoundHole, RoundState } from '../src/round/types.ts';

/** Par 71, with every stroke index from 1 to 18. */
export const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 4];
export const INDEX = [7, 1, 15, 11, 5, 3, 17, 9, 13, 8, 16, 2, 12, 6, 4, 18, 10, 14];

export const card = (over: Partial<Scorecard> & { pars?: (number | null)[]; index?: (number | null)[]; first?: number } = {}): Scorecard => {
  const { pars = PARS, index = INDEX, first = 1, ...rest } = over;
  return {
    id: 'white', courseId: 'c', loopId: 'all', tee: 'White', colour: 'white', gender: 'men', rating: 70.4, slope: 125, updatedAt: 0,
    holes: pars.map((par, i) => ({ number: i + first, par, strokeIndex: index[i] ?? null, lengthM: 300 + i })),
    ...rest,
  };
};
export const player = (id: string, courseHandicap: number | null = null, over: Partial<Player> = {}): Player => ({
  id, name: id, me: id === 'Ana', gender: 'men', cardId: 'white', handicapIndex: null, courseHandicap, ...over,
});
export const holes = (n = 18, first = 1): RoundHole[] => Array.from({ length: n }, (_, i) => ({ key: `h${i + first}`, holeId: `h${i + first}`, lap: 1, number: i + first }));
/** A nine played twice. `again` is what the second lap's first hole is called. */
export const twice = (again: 1 | 10): RoundHole[] => [
  ...holes(9),
  ...holes(9).map((h): RoundHole => ({ ...h, key: `${h.key}@2`, lap: 2, number: h.number + again - 1 })),
];
export const round = (over: Partial<Round> = {}): Round => ({
  id: 'r', courseId: 'c', courseName: 'Tarn Links', holes: holes(), players: [player('Ana')], cards: [card()], format: 'stroke', net: true,
  bagId: null, competition: false, practice: false, startedAt: 0, finishedAt: null, updatedAt: 0, ...over,
});
/** A number is a score, "x" is picked up, and null is nothing yet. */
type Entry = number | 'x' | null;
export const score = (v: Exclude<Entry, null>, more: Partial<HoleScore> = {}): HoleScore => ({ strokes: v === 'x' ? null : v, putts: null, penalties: 0, pickedUp: v === 'x', ...more });
/** Scores in the order the holes are played. */
export function played(r: Round, scores: Record<string, Entry[]>, more: EventBody[] = []): RoundState {
  const bodies: EventBody[] = Object.entries(scores).flatMap(([who, list]) =>
    list.flatMap((v, i): EventBody[] => (v === null ? [] : [{ kind: 'score', hole: r.holes[i]!.key, player: who, score: score(v) }])));
  return replay(r, [...bodies, ...more].map((b, i) => ({ ...b, id: `e${i}`, roundId: r.id, n: i + 1, at: i }) as RoundEvent));
}
