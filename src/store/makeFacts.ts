/** Works out what finished rounds came to and keeps it. The work is done in a background worker, so nothing here may touch the screen. */
import { buildCourse } from '../course/edits.ts';
import type { Course } from '../course/mine.ts';
import { decodeTerrain, type Terrain } from '../course/terrain.ts';
import { gunzip } from '../course/unzip.ts';
import { replay } from '../round/replay.ts';
import type { Round } from '../round/types.ts';
import { factsOf } from '../stats/facts.ts';
import { FACTS_VERSION, type RoundFacts } from '../stats/types.ts';
import { db, eventsOf, pack, type KeptFacts } from './db.ts';

/** What a round's facts come from. When it isn't what they were made from, they are made again. */
export interface Source {
  id: string;
  courseId: string;
  madeFrom: string;
}
/** Everything but the course and what the player did to it. */
const ofRound = (r: Pick<Round, 'updatedAt'>): string => `${FACTS_VERSION}/${r.updatedAt}/`;
/** Whether these are the facts of the round as it is now. While they are made again, the old ones stay up. */
export const isOf = (facts: RoundFacts, r: Pick<Round, 'updatedAt'>): boolean => facts.madeFrom.startsWith(ofRound(r));
/** Added when the heights are on the phone and couldn't be read, so that they are tried again another day. */
const NO_HEIGHTS = '?';

export interface Stock {
  /** Every finished round that counts, latest first. */
  rounds: Source[];
  /** What the facts that are kept were made from, by round. */
  have: Map<string, string>;
}
/** Reads no facts, so it is quick however many rounds there are. */
export async function takeStock(): Promise<Stock> {
  const [rounds, saved, edits, cards, keys] = await Promise.all([
    // One that isn't over has no place in this index, so a round being played doesn't start all this again at every shot.
    db.rounds.orderBy('finishedAt').toArray(),
    db.downloads.toArray(),
    db.courseEdits.toArray(),
    db.scorecards.toArray(),
    db.roundFacts.orderBy('[id+madeFrom]').keys() as unknown as Promise<[id: string, madeFrom: string][]>,
  ]);
  const have = new Map(keys);
  const newest = (rows: { courseId: string; updatedAt: number }[], id: string): string => {
    const mine = rows.filter((r) => r.courseId === id);
    return `${mine.length}-${Math.max(0, ...mine.map((r) => r.updatedAt))}`;
  };
  const courses = new Map<string, string | null>();
  for (const { courseId: id } of rounds) {
    if (courses.has(id)) continue;
    const version = saved.find((d) => d.id === id)?.version;
    courses.set(id, version === undefined ? null : [version, newest(edits, id), newest(cards, id)].join('/'));
  }
  return {
    rounds: rounds
      .filter((r) => !r.practice)
      .sort((a, b) => b.startedAt - a.startedAt)
      .map((r): Source => {
        const course = courses.get(r.courseId);
        const old = have.get(r.id);
        // With the course gone from the phone, what was worked out while it was here is all there will be.
        const madeFrom = course == null && old?.startsWith(ofRound(r)) ? old : ofRound(r) + (course ?? '');
        return { id: r.id, courseId: r.courseId, madeFrom };
      }),
    have,
  };
}

interface Opened {
  id: string;
  course: Course | null;
  terrain: Terrain | null;
  broken: boolean;
  /** Not on this phone. */
  gone: boolean;
}
async function openCourse(id: string): Promise<Opened> {
  // Read together: an update between the two would put new heights on the old scale.
  const [here, saved, edits, cards, file] = await db.transaction('r', [db.downloads, db.packs, db.courseEdits, db.scorecards, db.packFiles], () =>
    Promise.all([
      db.downloads.get(id),
      db.packs.get(id),
      db.courseEdits.where('courseId').equals(id).toArray(),
      db.scorecards.where('courseId').equals(id).toArray(),
      db.packFiles.get(`${id}/terrain`),
    ]));
  if (!saved) return { id, course: null, terrain: null, broken: false, gone: !here };
  const meta = saved.pack.terrain;
  const terrain = meta && file ? await gunzip(file.bytes).then((b) => decodeTerrain(b, meta)).catch(() => null) : null;
  return { id, course: buildCourse(saved.pack, edits, cards), terrain, broken: !!meta && !terrain, gone: false };
}

/** Written down this many at a time. Every time it is, screens read what is new. */
const AT_ONCE = 12;
/**
 * Works them out, a course at a time because of the heights. `said` hears which are kept, and gets any that the phone had no
 * room for.
 */
export async function makeFacts(list: Source[], said: (kept: string[], noRoom: KeptFacts[]) => void = () => undefined): Promise<void> {
  const ready: KeptFacts[] = [];
  const keep = async (): Promise<void> => {
    const rows = ready.splice(0);
    try {
      await db.transaction('rw', db.rounds, db.roundFacts, async () => {
        const there = await db.rounds.bulkGet(rows.map((r) => r.id)); // it may have been deleted since
        await db.roundFacts.bulkPut(rows.filter((_, i) => there[i]));
      });
      said(rows.map((r) => r.id), []);
    } catch {
      said([], rows);
    }
  };
  let on: Opened | null = null;
  for (const { id, courseId, madeFrom } of [...list].sort((a, b) => (a.courseId < b.courseId ? -1 : a.courseId > b.courseId ? 1 : 0))) {
    const round = await db.rounds.get(id);
    if (!round) continue;
    if (on?.id !== courseId) on = await openCourse(courseId);
    // The course has been taken off since the list was made. Marked as made with it, they would never be made again.
    if (on.gone && madeFrom !== ofRound(round)) continue;
    const from = on.broken ? madeFrom + NO_HEIGHTS : madeFrom;
    const events = await eventsOf(id);
    let facts: RoundFacts | null = null;
    try {
      facts = factsOf(replay(round, events), on.course, on.terrain);
    } catch (why) {
      console.error(why); // one odd round mustn't cost the others
    }
    ready.push(pack(id, from, facts));
    if (ready.length >= AT_ONCE) await keep();
  }
  if (ready.length) await keep();
}
