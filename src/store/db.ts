import Dexie, { type EntityTable } from 'dexie';
import { DEFAULT_SETTINGS, type Bag, type Club, type Settings } from '../bag/model.ts';
import { measuredAir, refreshEstimates } from '../bag/estimate.ts';
import type { CourseEdit, MyCourse, Scorecard } from '../course/mine.ts';
import type { CoursePack } from '../course/types.ts';
import { allowed } from '../round/competition.ts';
import { replay } from '../round/replay.ts';
import type { Round, RoundEvent } from '../round/types.ts';
import type { Weather } from '../round/weather.ts';
import { mergeSession } from '../range/session.ts';
import type { RangeSession } from '../range/types.ts';
import type { RoundFacts, ShotFact } from '../stats/types.ts';
import { BACKUP_APP, BACKUP_VERSION, mergeClub, mergeEvents, mergeMyCourse, newerOnly, type Backup } from './backup.ts';
import { withStuck } from './held.ts';
import { withHeld } from './heldRange.ts';

/** Ids of deleted records. Nothing reads them yet: a future sync would need them. */
interface Deleted {
  id: string;
  table: 'bags' | 'clubs' | 'scorecards' | 'courseEdits' | 'rounds' | 'ranges';
  at: number;
}

/** A course kept on the phone. It can always be fetched again, so it isn't in backups. */
export interface SavedCourse {
  id: string;
  version: string;
  /** Null when the phone has no photo of it. */
  photoVersion: string | null;
  /** Course and heights, then the photo. */
  bytes: number;
  photoBytes: number;
  downloadedAt: number;
}
/** The course itself, apart from the line above so that listing courses doesn't read megabytes. */
export interface SavedPack {
  id: string;
  pack: CoursePack;
}
/** Its terrain and photo, as "course/terrain" and "course/photo". */
interface PackFile {
  id: string;
  courseId: string;
  bytes: Uint8Array;
}

/** What a finished round came to. Made again whenever it is missing or `madeFrom` no longer fits, so it is in no backup. */
export interface KeptFacts {
  /** The round's id. */
  id: string;
  /** See `RoundFacts.madeFrom`. */
  madeFrom: string;
  /** Null when nothing can be made of the round, so that it isn't tried again and again. Its shots are apart, in `shots`: see `unpack`. */
  facts: RoundFacts | null;
  /** The shots of each hole as one piece of text. Reading thousands of small records takes a phone many times longer. */
  shots?: string;
}
/** As it is kept. */
export function pack(id: string, madeFrom: string, facts: RoundFacts | null): KeptFacts {
  if (!facts) return { id, madeFrom, facts };
  return { id, madeFrom, facts: { ...facts, madeFrom, holes: facts.holes.map((h) => ({ ...h, shots: [] })) }, shots: JSON.stringify(facts.holes.map((h) => h.shots)) };
}
/** With its shots back in it. They are only read when somebody asks for one, which most screens never do. */
export function unpack(row: KeptFacts): RoundFacts | null {
  const { facts, shots } = row;
  if (!facts || shots === undefined) return facts;
  let all: ShotFact[][] | null = null;
  const holes = facts.holes.map((h, i) => Object.defineProperty({ ...h }, 'shots', { enumerable: true, get: () => (all ??= JSON.parse(shots) as ShotFact[][])[i]! }));
  return { ...facts, holes };
}

/** Another one after "Start clean" on the crash screen: see `src/rescue.ts`. A worker can't look that up, so whoever starts one names it after the database. */
export const DATABASE: string = (() => {
  if (typeof document === 'undefined') return (globalThis as { name?: string }).name || 'golf-caddie';
  try {
    return localStorage.getItem('golf-caddie-database') || 'golf-caddie';
  } catch {
    return 'golf-caddie';
  }
})();
// 'strict' waits until the phone has really written it down, so a flat battery loses nothing that was shown as saved.
export const db = new Dexie(DATABASE, { chromeTransactionDurability: 'strict' }) as Dexie & {
  bags: EntityTable<Bag, 'id'>;
  clubs: EntityTable<Club, 'id'>;
  settings: EntityTable<Settings, 'id'>;
  deleted: EntityTable<Deleted, 'id'>;
  myCourses: EntityTable<MyCourse, 'id'>;
  scorecards: EntityTable<Scorecard, 'id'>;
  courseEdits: EntityTable<CourseEdit, 'id'>;
  downloads: EntityTable<SavedCourse, 'id'>;
  packs: EntityTable<SavedPack, 'id'>;
  packFiles: EntityTable<PackFile, 'id'>;
  rounds: EntityTable<Round, 'id'>;
  /** Only ever added to. A round's events are read in order of `n`. */
  roundEvents: EntityTable<RoundEvent, 'id'>;
  weather: EntityTable<Weather, 'courseId'>;
  roundFacts: EntityTable<KeptFacts, 'id'>;
  ranges: EntityTable<RangeSession, 'id'>;
};
db.version(1).stores({ bags: 'id', clubs: 'id, bagId', settings: 'id', deleted: 'id' });
db.version(2).stores({ myCourses: 'id', scorecards: 'id, courseId', courseEdits: 'id, courseId', downloads: 'id', packs: 'id', packFiles: 'id, courseId' });

// The pair of round and number can be used once only, so two taps at the same moment can't both be event 7.
db.version(3).stores({ rounds: 'id, startedAt, finishedAt', roundEvents: 'id, &[roundId+n]', weather: 'courseId' });
// The pair lets a screen see which facts are here, and whether they are still right, without reading them all.
db.version(4).stores({ roundFacts: 'id, [id+madeFrom]', ranges: 'id, startedAt' });

export const newId = (): string => crypto.randomUUID();

export const getSettings = async (): Promise<Settings> => ({ ...DEFAULT_SETTINGS, ...(await db.settings.get('app')) });
/*
 * Everything that saves is an async function, even where it only passes on the database's own promise. Those say
 * nothing when they fail and nobody is waiting for them, so a full phone would lose a change without a word. See main.tsx.
 */
export const saveSettings = async (change: Partial<Settings>): Promise<void> => {
  await db.transaction('rw', db.settings, async () => {
    await db.settings.put({ ...(await getSettings()), ...change });
  });
};

export const bagClubs = async (bagId: string): Promise<Club[]> =>
  (await db.clubs.where('bagId').equals(bagId).toArray()).sort((a, b) => a.order - b.order);

export const newBag = (name: string): Bag => ({
  id: newId(),
  name,
  handicap: null,
  measuredTempC: 15,
  measuredAltitudeM: 0,
  updatedAt: Date.now(),
});

/**
 * Bring every remaining estimate in a bag up to date. These keep their old time stamp: a new guess
 * is not a change the player made, so it must not look newer than one they did when backups merge.
 */
async function refresh(bagId: string): Promise<void> {
  const bag = await db.bags.get(bagId);
  const before = await bagClubs(bagId);
  const after = refreshEstimates(before, bag && measuredAir(bag));
  await db.clubs.bulkPut(after.filter((c, i) => c !== before[i]));
}

const SWINGS = [['full', 'carry'], ['threeQuarter', 'threeQuarter'], ['half', 'half']] as const;
/** Notes when a distance was put in or confirmed. An undo brings its own times back with it, and those stay. */
function withSetAt(c: Club, was: Club | undefined, now: number): Club {
  const speed = c.monitor?.ballSpeedMph;
  const isNew = (k: 'carry' | 'threeQuarter' | 'half') => (k === 'carry' && speed ? speed !== was?.monitor?.ballSpeedMph : !!c[k] && !c[k].estimate && (was?.[k]?.estimate !== false || c[k].metres !== was[k].metres));
  const said = SWINGS.filter(([size, k]) => was && isNew(k) && c.setAt?.[size] === was.setAt?.[size]);
  return said.length ? { ...c, setAt: { ...c.setAt, ...Object.fromEntries(said.map(([size]) => [size, now])) } } : c;
}

export const saveClubs = async (bagId: string, changed: Club[]): Promise<void> => {
  await db.transaction('rw', db.bags, db.clubs, async () => {
    if (!(await db.bags.get(bagId))) return; // the bag was deleted while a message still offered to save this
    const now = Date.now();
    const here = new Map((await bagClubs(bagId)).map((c) => [c.id, c]));
    changed = changed.map(({ scatter: _, ...c }) => c); // it belongs to the shots
    // Shuffling the list moves every club along. That alone mustn't make them all look newer than a backup.
    const onlyMoved = (c: Club) => JSON.stringify({ ...here.get(c.id), order: 0 }) === JSON.stringify({ ...c, order: 0 });
    await db.clubs.bulkPut(changed.map((c) => (onlyMoved(c) ? c : { ...withSetAt(c, here.get(c.id), now), updatedAt: now })));
    await refresh(bagId);
  });
};

/** Takes only what changed, so two quick edits can't undo each other. */
export const saveBag = async (id: string, change: Partial<Omit<Bag, 'id'>>): Promise<void> => {
  await db.transaction('rw', db.bags, db.clubs, async () => {
    await db.bags.update(id, { ...change, updatedAt: Date.now() });
    await refresh(id);
  });
};

export const deleteClub = async (club: Club): Promise<void> => {
  await db.transaction('rw', db.bags, db.clubs, db.deleted, async () => {
    await db.clubs.delete(club.id);
    await db.deleted.put({ id: club.id, table: 'clubs', at: Date.now() });
    await refresh(club.bagId);
  });
};
export const undeleteClub = async (club: Club): Promise<void> => {
  await db.transaction('rw', db.bags, db.clubs, db.deleted, async () => {
    if (!(await db.bags.get(club.bagId))) return; // its bag has gone too
    await db.clubs.put(club);
    await db.deleted.delete(club.id);
    await refresh(club.bagId);
  });
};

/** Everything the player has put in. Not the downloaded courses, and never the LINZ key. */
export const makeBackup = (now: Date): Promise<Backup> =>
  db.transaction('r', [db.bags, db.clubs, db.settings, db.scorecards, db.courseEdits, db.myCourses, db.rounds, db.roundEvents, db.ranges], async () => ({
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    bags: await db.bags.toArray(),
    clubs: await db.clubs.toArray(),
    settings: { ...(await getSettings()), linzKey: null, linzKeyAt: null, linzKeyState: null },
    scorecards: await db.scorecards.toArray(),
    courseEdits: await db.courseEdits.toArray(),
    myCourses: await db.myCourses.toArray(),
    ...(await savedRounds()),
    ranges: (await db.ranges.toArray()).map(withHeld),
  }));
/** One round, or all of them, in a file that loads like any other backup. */
export const makeRoundsFile = async (now: Date, id?: string): Promise<Backup> => ({
  app: BACKUP_APP,
  version: BACKUP_VERSION,
  exportedAt: now.toISOString(),
  bags: [],
  clubs: [],
  settings: DEFAULT_SETTINGS,
  scorecards: [],
  courseEdits: [],
  myCourses: [],
  ...(await db.transaction('r', db.rounds, db.roundEvents, () => savedRounds(id))),
  ranges: [],
});
async function savedRounds(id?: string): Promise<Pick<Required<Backup>, 'rounds' | 'roundEvents'>> {
  const rounds = await (id === undefined ? db.rounds : db.rounds.where('id').equals(id)).toArray();
  const roundEvents: RoundEvent[] = [];
  for (const r of rounds) roundEvents.push(...withStuck(r, await eventsOf(r.id)));
  return { rounds, roundEvents };
}
/** Rounds still being played. One that isn't over has no place in the index of when they finished, so past rounds needn't be read. */
export async function unfinished(): Promise<Round[]> {
  const over = new Set(await db.rounds.orderBy('finishedAt').primaryKeys());
  const going = (await db.rounds.toCollection().primaryKeys()).filter((id) => !over.has(id));
  return (await db.rounds.bulkGet(going)).filter((r) => r !== undefined);
}
/** In the order they happened. */
export const eventsOf = (roundId: string): Promise<RoundEvent[]> => db.roundEvents.where('[roundId+n]').between([roundId, 0], [roundId, Infinity]).sortBy('n');

/** Adds a backup to what is here and says how many records changed. On an empty phone it becomes everything. */
export const loadBackup = (b: Backup): Promise<number> =>
  db.transaction('rw', [db.bags, db.clubs, db.settings, db.deleted, db.scorecards, db.courseEdits, db.myCourses, db.rounds, db.roundEvents, db.roundFacts, db.ranges], async () => (await loadClubs(b)) + (await loadCourseWork(b)) + (await loadRounds(b)) + (await loadRanges(b)));

/** Records to write after merging each with the one already here. */
function changed<T extends { id: string }>(here: T[], incoming: T[], merge: (mine: T, theirs: T) => T): T[] {
  const have = new Map(here.map((r) => [r.id, r]));
  return incoming.flatMap((r) => {
    const mine = have.get(r.id);
    const merged = mine ? merge(mine, r) : r;
    return JSON.stringify(merged) === JSON.stringify(mine) ? [] : [merged];
  });
}

async function loadCourseWork({ scorecards = [], courseEdits = [], myCourses = [] }: Backup): Promise<number> {
  await db.deleted.bulkDelete([...scorecards, ...courseEdits].map((x) => x.id));
  const cards = newerOnly(await db.scorecards.toArray(), scorecards);
  const edits = newerOnly(await db.courseEdits.toArray(), courseEdits);
  const stars = changed(await db.myCourses.toArray(), myCourses, mergeMyCourse);
  await db.scorecards.bulkPut(cards);
  await db.courseEdits.bulkPut(edits);
  await db.myCourses.bulkPut(stars);
  return cards.length + edits.length + stars.length;
}

async function loadRounds({ rounds = [], roundEvents = [] }: Backup): Promise<number> {
  await db.deleted.bulkDelete(rounds.map((r) => r.id));
  const theirs = new Map<string, RoundEvent[]>(rounds.map((r) => [r.id, []]));
  for (const e of roundEvents) theirs.get(e.roundId)?.push(e);
  let count = 0;
  for (const r of rounds) {
    const mine = await db.rounds.get(r.id);
    const before = mine ? await eventsOf(r.id) : [];
    const competition = r.competition || !!mine?.competition;
    const more = theirs.get(r.id)!.sort((a, b) => a.n - b.n).map((e) => (competition ? allowed(e) : e));
    const events = mergeEvents(before, more);
    if (mine && events === before && mine.competition === competition) continue;
    const old = new Map(before.map((e) => [e.id, e]));
    const changed = events.filter((e) => old.get(e.id) !== e);
    // Taken out first: two events can't have one number, even for a moment.
    await db.roundEvents.bulkDelete(changed.map((e) => e.id));
    await db.roundEvents.bulkAdd(changed);
    const newer = mine && mine.updatedAt >= r.updatedAt ? mine : r;
    // Whatever was worked out from it goes by its time, so that has to change. Two that both went on come to the same time on both phones.
    const updatedAt = mine && (events.length > more.length || mine.updatedAt >= r.updatedAt) ? Math.max(mine.updatedAt, r.updatedAt) + 1 : r.updatedAt;
    await db.rounds.put({ ...newer, competition, finishedAt: replay(newer, events).round.finishedAt, updatedAt });
    await db.roundFacts.delete(r.id);
    count++;
  }
  return count;
}

async function loadRanges({ ranges = [] }: Backup): Promise<number> {
  await db.deleted.bulkDelete(ranges.map((r) => r.id));
  const sessions = changed(await db.ranges.toArray(), ranges, mergeSession);
  await db.ranges.bulkPut(sessions);
  return sessions.length;
}

async function loadClubs(b: Backup): Promise<number> {
  await db.deleted.bulkDelete([...b.bags, ...b.clubs].map((x) => x.id));
  if ((await db.clubs.count()) === 0 && b.clubs.length) {
    await db.bags.clear(); // only bags with no clubs in them
    await db.bags.bulkPut(b.bags);
    await db.clubs.bulkPut(b.clubs);
    const active = b.bags.find((x) => x.id === b.settings.activeBagId) ?? b.bags[0]!;
    const { linzKey, linzKeyAt, linzKeyState } = await getSettings(); // a key already on this phone stays
    await saveSettings({ ...b.settings, linzKey, linzKeyAt, linzKeyState, activeBagId: active.id, lastBackupAt: null });
    return b.bags.length + b.clubs.length;
  }
  const bags = newerOnly(await db.bags.toArray(), b.bags);
  const clubs = changed(await db.clubs.toArray(), b.clubs, mergeClub);
  await db.bags.bulkPut(bags);
  await db.clubs.bulkPut(clubs);
  for (const id of new Set([...bags.map((x) => x.id), ...clubs.map((c) => c.bagId)])) await refresh(id);
  if (!(await getSettings()).activeBagId) await saveSettings({ activeBagId: b.bags[0]?.id ?? null });
  return bags.length + clubs.length;
}

export const deleteBag = async (bag: Bag): Promise<void> => {
  await db.transaction('rw', db.bags, db.clubs, db.settings, db.deleted, async () => {
    const at = Date.now();
    const clubs = await bagClubs(bag.id);
    await db.clubs.bulkDelete(clubs.map((c) => c.id));
    await db.bags.delete(bag.id);
    await db.deleted.bulkPut([{ id: bag.id, table: 'bags', at }, ...clubs.map((c): Deleted => ({ id: c.id, table: 'clubs', at }))]);
    const next = await db.bags.toCollection().first();
    await saveSettings({ activeBagId: next?.id ?? null });
  });
};
