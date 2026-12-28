/** Rounds to test with. */
import type { EventBody, Player, Round, RoundEvent, RoundHole, Shot } from '../src/round/types.ts';
import type { LngLat } from '../src/geo/geo.ts';

export const START = 1_800_000_000_000;
export const MINUTE = 60_000;
export const player = (id: string, more: Partial<Player> = {}): Player => ({
  id, name: id, me: id === 'me', gender: 'men', cardId: null, handicapIndex: null, courseHandicap: null, ...more,
});
export const eighteen: RoundHole[] = Array.from({ length: 18 }, (_, i) => ({ key: `h${i + 1}`, holeId: `h${i + 1}`, lap: 1, number: i + 1 }));
export const aRound = (more: Partial<Round> = {}): Round => ({
  id: 'r1', courseId: 'c', courseName: 'Test Links', holes: eighteen, players: [player('me')], cards: [], format: 'stroke', net: false,
  bagId: null, competition: false, practice: false, startedAt: START, finishedAt: null, updatedAt: START, ...more,
});
export const aShot = (id: string, hole = 'h1', more: Partial<Shot> = {}): Shot => ({
  id, hole, from: [169.14, -44.69], accuracyM: 4, lie: 'fairway', clubId: null, clubName: null, size: null, target: null, advised: null,
  wind: null, tempC: null, end: null, provisional: false, dead: false, at: START, ...more,
});
/** `m` metres north of the place shots start from. */
export const north = (m: number): LngLat => [169.14, -44.69 + m / 111_132];
/** Numbers events as they happen, a minute apart. */
export function diary(roundId = 'r1') {
  const events: RoundEvent[] = [];
  const add = (body: EventBody, at = START + (events.length + 1) * MINUTE): string => {
    const n = events.length + 1;
    // As `record` saves it: the event's own time is in `at`.
    events.push({ ...body, ...(body.kind === 'penalty' && { place: body.at }), id: `e${n}`, roundId, n, at } as RoundEvent);
    return `e${n}`;
  };
  return { events, add };
}
/** Repeatable numbers from 0 to 1. */
export function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
