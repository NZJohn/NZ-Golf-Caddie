/** What the tests of storage need: somewhere to save, and shots with advice on them. */
import type { EventBody, Round, Shot } from '../src/round/types.ts';
import { aRound, aShot, eighteen } from './round.ts';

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
export const round = (id = 'r', more: Partial<Round> = {}): Round => aRound({ id, holes: eighteen.slice(0, 3), startedAt: 1000, updatedAt: 1000, ...more });
let shots = 0;
/** Each from a different place, so none looks like another tapped twice. */
export const shot = (more: Partial<Shot> = {}): Shot =>
  aShot(`s${++shots}`, 'h1', { from: [169.1 + shots * 0.001, -44.7], clubId: 'c', clubName: '7-iron', size: 'full', advised: { clubId: 'c', size: 'full', playsLikeM: 141 }, tempC: 12, ...more });
export const hit = (more?: Partial<Shot>): EventBody => ({ kind: 'shot', shot: shot(more) });
