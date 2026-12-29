import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE, DEFAULT_SETTINGS, newClub, type Bag } from '../src/bag/model.ts';
import type { RangeTap } from '../src/range/session.ts';
import type { RangeSession, RangeShot } from '../src/range/types.ts';
import { BACKUP_APP, BACKUP_VERSION, parseBackup, type Backup } from '../src/store/backup.ts';
import { db, loadBackup, makeBackup, makeRoundsFile } from '../src/store/db.ts';
import { heldRange, withHeld } from '../src/store/heldRange.ts';
import { addBall, changeRange, deleteSession, saveHeldRange, startSession, undeleteSession } from '../src/store/ranges.ts';
import { record, startRound } from '../src/store/rounds.ts';
import { hit, round, SmallStore } from './phoneRound.ts';

const bag: Bag = { id: 'b', name: 'Mine', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 };
const club = { ...newClub('b', CATALOGUE.find((c) => c.key === '7i')!, 0, 'seven', 1), carry: { metres: 130, estimate: false } };
const ball = (carryM: number, more: Partial<RangeShot> = {}) => ({ clubId: 'seven', clubName: '7-iron', size: 'full' as const, carryM, rightM: null, mishit: false, ...more });
const the = async (id: string): Promise<RangeSession> => withHeld((await db.ranges.get(id))!);
const far = async (id: string) => (await the(id)).shots.map((s) => s.carryM);
const file = async () => parseBackup(JSON.stringify(await makeBackup(new Date())));
const wipe = () => Promise.all(db.tables.map((t) => t.clear()));
const full = () => {
  throw Object.assign(new Error(), { name: 'QuotaExceededError' });
};
let store: SmallStore;

beforeEach(async () => {
  vi.stubGlobal('localStorage', (store = new SmallStore()));
  await wipe();
});
afterEach(() => void vi.unstubAllGlobals());

describe('a session on the phone', () => {
  it('has every ball the moment it is tapped, in order, and nothing left waiting', async () => {
    const id = await startSession('b');
    await Promise.all([120, 125, 130].map((m) => addBall(id, ball(m))));
    expect((await db.ranges.get(id))!.shots.map((s) => s.carryM).sort()).toEqual([120, 125, 130]);
    expect(store.length).toBe(0);
  });
  it('Start tapped twice makes one, and a new one finishes the last', async () => {
    const [a, b] = await Promise.all([startSession('b'), startSession('b')]);
    expect(a).toBe(b);
    await addBall(a, ball(120));
    await changeRange(a, { set: { ballShare: 0.1 } });
    const next = await startSession('b');
    const old = await the(a);
    expect(old.finishedAt).toBe(old.shots[0]!.at);
    expect(await the(next)).toMatchObject({ finishedAt: null, ballShare: 0.1, shots: [] });
    // One with nothing in it leaves nothing behind.
    await startSession('other');
    expect((await db.ranges.toArray()).map((s) => s.bagId).sort()).toEqual(['b', 'other']);
  });
  it('a tap survives the app dying before the database had it, or just after', async () => {
    const id = await startSession('b');
    await addBall(id, ball(120));
    const [saved] = (await the(id)).shots;
    const put = (tap: RangeTap) => store.setItem(`golf-caddie-range-tap-${tap.id}`, JSON.stringify(tap));
    put({ id: 'one', sessionId: id, at: saved!.at, seq: 1, change: { add: saved! } });
    put({ id: 'three', sessionId: id, at: saved!.at + 9000, seq: 2, change: { add: { ...ball(133), id: 'new', at: saved!.at + 9000 } } });
    store.setItem('golf-caddie-range-tap-cut', '{"id":"cut","sess');
    expect(await far(id), 'on the screen before it is put away').toEqual([120, 133]);
    await saveHeldRange();
    expect((await db.ranges.get(id))!.shots.map((s) => s.carryM)).toEqual([120, 133]);
    expect(heldRange()).toEqual([]);
  });
  it('a full phone still takes every tap, shows it, backs it up, and puts it away once there is room', async () => {
    const id = await startSession('b');
    await addBall(id, ball(120));
    db.ranges.hook('updating', full);
    await addBall(id, ball(131));
    await changeRange(id, { set: { note: 'Off the mat' } });
    expect((await db.ranges.get(id))!.shots).toHaveLength(1);
    expect(await the(id)).toMatchObject({ note: 'Off the mat', shots: [{ carryM: 120 }, { carryM: 131 }] });
    expect((await file()).ranges![0]!.shots).toHaveLength(2);
    db.ranges.hook('updating').unsubscribe(full);
    await saveHeldRange();
    expect(await db.ranges.get(id)).toMatchObject({ note: 'Off the mat', shots: [{ carryM: 120 }, { carryM: 131 }] });
    expect(store.length).toBe(0);
  });
  it('Finish still finishes after the phone’s clock is put back', async () => {
    const id = await startSession('b');
    await addBall(id, ball(120));
    await db.ranges.update(id, { detailsAt: Date.now() + 3_600_000 });
    await changeRange(id, { set: { finishedAt: 7 } });
    expect(await the(id)).toMatchObject({ finishedAt: 7 });
  });
  it('says so when there is no room anywhere', async () => {
    const id = await startSession('b');
    store.full = true;
    db.ranges.hook('updating', full);
    await expect(addBall(id, ball(131))).rejects.toMatchObject({ name: 'QuotaExceededError' });
    db.ranges.hook('updating').unsubscribe(full);
  });
  it('deleted and put back, it is as it was, and a tap for one that has gone is let go', async () => {
    const id = await startSession('b');
    await addBall(id, ball(120));
    const before = await the(id);
    const gone = await deleteSession(id);
    expect([await db.ranges.count(), await db.deleted.count()]).toEqual([0, 1]);
    await expect(addBall(id, ball(125))).rejects.toThrow('deleted');
    expect(store.length).toBe(0);
    await undeleteSession(gone!);
    expect(await the(id)).toEqual(before);
    expect(await db.deleted.count()).toBe(0);
  });
});

describe('sessions in a backup', () => {
  const played = async () => {
    await db.bags.put(bag);
    await db.clubs.put(club);
    const id = await startSession('b');
    await addBall(id, ball(120, { side: 'right' }));
    await addBall(id, ball(0, { mishit: true }));
    await addBall(id, ball(126, { rightM: -4 }));
    await changeRange(id, { remove: (await the(id)).shots.find((s) => s.carryM === 120)!.id });
    await changeRange(id, { set: { note: 'Windy', wind: { helpKmh: -10, acrossKmh: 3 }, finishedAt: 7 } });
    return id;
  };
  it('a lost phone gets them back exactly, and loading it again changes nothing', async () => {
    await played();
    const before = await db.ranges.toArray();
    const saved = await file();
    expect(saved.version).toBe(BACKUP_VERSION);
    await wipe();
    expect(await loadBackup(saved)).toBe(3);
    expect(await db.ranges.toArray()).toEqual(before);
    expect(await loadBackup(saved)).toBe(0);
  });
  it('one carried on with on two phones ends up the same on both, and an old copy brings nothing back', async () => {
    const id = await played();
    const start = await file();
    const go = async (m: number, note: string) => {
      await addBall(id, ball(m));
      await changeRange(id, { set: { note } });
      return file();
    };
    const mine = await go(130, 'mine');
    await wipe();
    await loadBackup(start);
    const theirs = await go(140, 'theirs');
    await loadBackup(mine);
    const here = await the(id);
    await wipe();
    await loadBackup(mine);
    await loadBackup(theirs);
    expect(await the(id)).toEqual(here);
    expect(here.shots.map((s) => s.carryM).sort((x, y) => x - y)).toEqual([0, 126, 130, 140]);
    expect(here.note).toBe('theirs');
    expect(await loadBackup(start)).toBe(0);
  });
  it('a file of rounds has none, and loads', async () => {
    await played();
    await startRound(round());
    await record('r', hit());
    const one = parseBackup(JSON.stringify(await makeRoundsFile(new Date(), 'r')));
    expect(one.ranges).toEqual([]);
    const before = await db.ranges.toArray();
    await loadBackup(one);
    expect(await db.ranges.toArray()).toEqual(before);
  });
  it('files from every older version still load, and leave the sessions here alone', async () => {
    await played();
    const before = await db.ranges.toArray();
    const v1 = { app: BACKUP_APP, version: 1, exportedAt: '', bags: [{ ...bag, id: 'x' }], clubs: [{ ...club, id: 'y', bagId: 'x' }], settings: DEFAULT_SETTINGS };
    const v2 = { ...v1, version: 2, scorecards: [], courseEdits: [], myCourses: [{ id: 'wanaka', favourite: true, openedAt: null, updatedAt: 1 }] };
    const v3 = { ...v2, version: 3, rounds: [round('old')], roundEvents: [{ ...hit(), id: 'e', roundId: 'old', n: 1, at: 5 }] };
    for (const old of [v1, v2, v3]) {
      const b = parseBackup(JSON.stringify(old));
      expect(b.ranges).toBeUndefined();
      expect(await loadBackup(b), `version ${old.version}`).toBeGreaterThan(0);
    }
    expect(await loadBackup(parseBackup(JSON.stringify({ ...v3, version: 4, ranges: [] })))).toBe(0); // the same things, and no session
    expect(await db.ranges.toArray()).toEqual(before);
    expect([await db.bags.count(), await db.myCourses.count(), await db.rounds.count(), await db.roundEvents.count()]).toEqual([2, 1, 1, 1]);
  });
  it('a damaged one is turned away whole', async () => {
    await played();
    const good = JSON.parse(JSON.stringify(await makeBackup(new Date()))) as Backup;
    const [s] = good.ranges!;
    for (const ranges of [undefined, 'none', [{ ...s, shots: null }], [s, s], [{ ...s, ballShare: 2 }]]) {
      expect(() => parseBackup(JSON.stringify({ ...good, ranges }))).toThrow('damaged');
    }
    expect(() => parseBackup(JSON.stringify({ ...good, version: BACKUP_VERSION + 1 }))).toThrow('Update the app');
  });
});
