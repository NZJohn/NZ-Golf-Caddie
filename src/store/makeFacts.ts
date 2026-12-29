/** Works out what finished rounds came to and keeps it. Run in a background worker, so nothing here may touch the screen. */
import { buildCourse } from '../course/edits.ts';
import type { Course } from '../course/mine.ts';
import { decodeTerrain, type Terrain } from '../course/terrain.ts';
import { gunzip } from '../course/unzip.ts';
import { replay } from '../round/replay.ts';
import { factsOf } from '../stats/facts.ts';
import { FACTS_VERSION } from '../stats/types.ts';
import { db, eventsOf, type KeptFacts } from './db.ts';

/** A round whose facts are missing or out of date, and what they will be made from. */
export interface ToMake {
  id: string;
  courseId: string;
  madeFrom: string;
}
export interface Stock {
  /** Every finished round that counts, latest first, with what its facts should be made from. */
  rounds: ToMake[];
  /** What the facts that are here were made from. */
  have: Map<string, string>;
}

/** Takes no facts out of the database, so it is quick however many rounds there are. */
export async function takeStock(): Promise<Stock> {
  const [rounds, saved, edits, cards, keys] = await Promise.all([
    // A round that isn't over has no place in this index.
    db.rounds.orderBy('finishedAt').toArray(),
    db.downloads.toArray(),
    db.courseEdits.toArray(),
    db.scorecards.toArray(),
    db.roundFacts.orderBy('[id+madeFrom]').keys() as unknown as Promise<[string, string][]>,
  ]);
  const newest = new Map<string, string>();
  const stamp = (courseId: string): string => {
    let s = newest.get(courseId);
    if (s === undefined) {
      const mine = [edits, cards].map((rows) => rows.filter((r) => r.courseId === courseId));
      s = [saved.find((d) => d.id === courseId)?.version ?? '', ...mine.map((rows) => `${rows.length}-${Math.max(0, ...rows.map((r) => r.updatedAt))}`)].join('/');
      newest.set(courseId, s);
    }
    return s;
  };
  return {
    rounds: rounds
      .filter((r) => !r.practice)
      .sort((a, b) => b.startedAt - a.startedAt)
      .map((r) => ({ id: r.id, courseId: r.courseId, madeFrom: `${FACTS_VERSION}/${r.updatedAt}/${stamp(r.courseId)}` })),
    have: new Map(keys),
  };
}

let open: { id: string; course: Course | null; terrain: Terrain | null } | null = null;
async function courseFor(id: string): Promise<NonNullable<typeof open>> {
  // Read together: an update between the two would put new heights on the old scale.
  const [saved, edits, cards, file] = await db.transaction('r', db.packs, db.courseEdits, db.scorecards, db.packFiles, () =>
    Promise.all([
      db.packs.get(id),
      db.courseEdits.where('courseId').equals(id).toArray(),
      db.scorecards.where('courseId').equals(id).toArray(),
      db.packFiles.get(`${id}/terrain`),
    ]));
  if (!saved) return { id, course: null, terrain: null };
  const meta = saved.pack.terrain;
  const terrain = meta && file ? await gunzip(file.bytes).then((b) => decodeTerrain(b, meta)).catch(() => null) : null;
  return { id, course: buildCourse(saved.pack, edits, cards), terrain };
}

/** `list` in order of course, or each one's heights are unpacked again and again. */
export async function makeFacts(list: ToMake[], said: (id: string) => void): Promise<void> {
  for (const { id, courseId, madeFrom } of list) {
    const round = await db.rounds.get(id);
    if (!round) continue;
    if (open?.id !== courseId) open = await courseFor(courseId);
    let facts: KeptFacts['facts'] = null;
    try {
      facts = factsOf(replay(round, await eventsOf(id)), open.course, open.terrain);
    } catch (why) {
      console.error(why); // one odd round mustn't cost the others
    }
    await db.transaction('rw', db.rounds, db.roundFacts, async () => {
      if (await db.rounds.get(id)) await db.roundFacts.put({ id, madeFrom, facts: facts && { ...facts, madeFrom } });
    });
    said(id);
  }
  open = null;
}
