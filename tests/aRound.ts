/** Rounds to test with. */
import type { EventBody, Round, Shot } from '../src/round/types.ts';

/** The browser's small store, which Node doesn't have. */
export class SmallStore {
  kept = new Map<string, string>();
  full = false;
  get length() {
    return this.kept.size;
  }
  key = (i: number) => [...this.kept.keys()][i] ?? null;
  getItem = (k: string) => this.kept.get(k) ?? null;
  setItem = (k: string, v: string) => {
    if (this.full) throw new DOMException('No room', 'QuotaExceededError');
    this.kept.set(k, v);
  };
  removeItem = (k: string) => void this.kept.delete(k);
}
export const round = (id = 'r', extra: Partial<Round> = {}): Round => ({
  id, courseId: 'wanaka-golf-club', courseName: 'Wanaka Golf Club',
  holes: [1, 2, 3].map((number) => ({ key: `h${number}`, holeId: `h${number}`, lap: 1 as const, number })),
  players: [{ id: 'me', name: 'Me', me: true, gender: 'men', cardId: null, handicapIndex: null, courseHandicap: null }],
  cards: [], format: 'stroke', net: false, bagId: null, competition: false, practice: false, startedAt: 1000, finishedAt: null, updatedAt: 1000, ...extra,
});
let shots = 0;
export const shot = (extra: Partial<Shot> = {}): Shot => ({
  id: `s${++shots}`, hole: 'h1', from: [169.1 + shots * 0.001, -44.7], accuracyM: 4, lie: 'fairway', clubId: 'c', clubName: '7-iron', size: 'full', target: null,
  advised: { clubId: 'c', size: 'full', playsLikeM: 141 }, wind: null, tempC: 12, end: null, provisional: false, dead: false, at: 5, ...extra,
});
export const hit = (extra?: Partial<Shot>): EventBody => ({ kind: 'shot', shot: shot(extra) });
