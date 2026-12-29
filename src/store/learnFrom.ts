/** Reads what the rounds came to and learns from it, all of it in the background: hundreds of rounds are too much for the screen's own thread. */
import type { Bag, Club } from '../bag/model.ts';
import type { RangeSession } from '../range/types.ts';
import { learn, type Learned } from '../stats/learn.ts';
import { db, unpack, type KeptFacts } from './db.ts';

/** `ids` are the rounds, latest first. `onlyHere` are facts that the phone had no room to keep. */
export async function learnFrom(bag: Bag, clubs: Club[], ids: string[], onlyHere: KeptFacts[], range: RangeSession[], more: Parameters<typeof learn>[4]): Promise<Learned> {
  const rows = await db.roundFacts.bulkGet(ids);
  const own = new Map(onlyHere.map((r) => [r.id, r]));
  return learn(bag, clubs, ids.flatMap((id, i) => ((row) => (row && unpack(row)) ?? [])(own.get(id) ?? rows[i])), range, more);
}
