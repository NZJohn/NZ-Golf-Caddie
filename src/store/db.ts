import Dexie, { type EntityTable } from 'dexie';
import { DEFAULT_SETTINGS, type Bag, type Club, type Settings } from '../bag/model.ts';
import { measuredAir, refreshEstimates } from '../bag/estimate.ts';
import type { CourseEdit, MyCourse, Scorecard } from '../course/mine.ts';
import type { CoursePack } from '../course/types.ts';
import type { Round, RoundEvent } from '../round/types.ts';
import type { Weather } from '../round/weather.ts';
import { BACKUP_APP, BACKUP_VERSION, mergeClub, mergeMyCourse, newerOnly, type Backup } from './backup.ts';

/** Ids of deleted records. Nothing reads them yet: a future sync would need them. */
interface Deleted {
  id: string;
  table: 'bags' | 'clubs' | 'scorecards' | 'courseEdits' | 'rounds';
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

// 'strict' waits until the phone has really written it down, so a flat battery loses nothing that was shown as saved.
export const db = new Dexie('golf-caddie', { chromeTransactionDurability: 'strict' }) as Dexie & {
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
};
db.version(1).stores({ bags: 'id', clubs: 'id, bagId', settings: 'id', deleted: 'id' });
db.version(2).stores({ myCourses: 'id', scorecards: 'id, courseId', courseEdits: 'id, courseId', downloads: 'id', packs: 'id', packFiles: 'id, courseId' });

// The pair of round and number can be used once only, so two taps at the same moment can't both be event 7.
db.version(3).stores({ rounds: 'id, startedAt', roundEvents: 'id, &[roundId+n]', weather: 'courseId' });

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

export const saveClubs = async (bagId: string, changed: Club[]): Promise<void> => {
  await db.transaction('rw', db.bags, db.clubs, async () => {
    if (!(await db.bags.get(bagId))) return; // the bag was deleted while a message still offered to save this
    const now = Date.now();
    const here = new Map((await bagClubs(bagId)).map((c) => [c.id, c]));
    // Shuffling the list moves every club along. That alone mustn't make them all look newer than a backup.
    const onlyMoved = (c: Club) => JSON.stringify({ ...here.get(c.id), order: 0 }) === JSON.stringify({ ...c, order: 0 });
    await db.clubs.bulkPut(changed.map((c) => (onlyMoved(c) ? c : { ...c, updatedAt: now })));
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
  db.transaction('r', [db.bags, db.clubs, db.settings, db.scorecards, db.courseEdits, db.myCourses], async () => ({
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    bags: await db.bags.toArray(),
    clubs: await db.clubs.toArray(),
    settings: { ...(await getSettings()), linzKey: null, linzKeyAt: null, linzKeyState: null },
    scorecards: await db.scorecards.toArray(),
    courseEdits: await db.courseEdits.toArray(),
    myCourses: await db.myCourses.toArray(),
  }));

/** Adds a backup to what is here and says how many records changed. On an empty phone it becomes everything. */
export const loadBackup = (b: Backup): Promise<number> =>
  db.transaction('rw', [db.bags, db.clubs, db.settings, db.deleted, db.scorecards, db.courseEdits, db.myCourses], async () => (await loadClubs(b)) + (await loadCourseWork(b)));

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
