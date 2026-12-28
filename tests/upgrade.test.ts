import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, expect, it, vi } from 'vitest';
import { CATALOGUE, newClub } from '../src/bag/model.ts';

afterEach(async () => {
  (await import('../src/store/db.ts')).db.close();
  await Dexie.delete('golf-caddie');
  vi.resetModules(); // so that the next one opens it afresh
});

it('a phone with the first version keeps its clubs and settings when the new one opens', async () => {
  const bag = { id: 'b', name: 'Mine', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 };
  const club = { ...newClub('b', CATALOGUE.find((c) => c.key === '7i')!, 0, 'seven', 1), carry: { metres: 131, estimate: false } };
  const old = new Dexie('golf-caddie');
  old.version(1).stores({ bags: 'id', clubs: 'id, bagId', settings: 'id', deleted: 'id' });
  await old.table('bags').put(bag);
  await old.table('clubs').put(club);
  await old.table('settings').put({ id: 'app', activeBagId: 'b', units: 'yards', theme: 'dark', windGrowsWithHeight: true, lastBackupAt: 5 });
  await old.table('deleted').put({ id: 'gone', table: 'clubs', at: 2 });
  old.close();

  const { bagClubs, db, getSettings, saveSettings } = await import('../src/store/db.ts');
  expect(await db.bags.toArray()).toEqual([bag]);
  expect(await bagClubs('b')).toEqual([club]);
  expect(await db.deleted.count()).toBe(1);
  // What the old version didn't know about gets the usual value.
  expect(await getSettings()).toMatchObject({ units: 'yards', theme: 'dark', activeBagId: 'b', lastBackupAt: 5, courseLook: 'photo', linzKey: null, linzKeyAt: null });
  await saveSettings({ linzKey: 'c01', linzKeyAt: 9 });
  expect(await getSettings()).toMatchObject({ units: 'yards', linzKey: 'c01', linzKeyAt: 9 });
  for (const t of [db.myCourses, db.scorecards, db.courseEdits, db.downloads, db.packs, db.packFiles]) expect(await t.count()).toBe(0);
});

it('a phone with courses, scorecards and changes on it gains rounds and keeps the lot', async () => {
  const kept = {
    bags: [{ id: 'b', name: 'Mine', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 }],
    clubs: [newClub('b', CATALOGUE[0]!, 0, 'one', 1)],
    myCourses: [{ id: 'wanaka-golf-club', favourite: true, openedAt: 5, updatedAt: 1 }],
    scorecards: [{ id: 'white', courseId: 'wanaka-golf-club', loopId: 'all', tee: 'White', colour: null, gender: 'men', holes: [], rating: null, slope: 121, updatedAt: 1 }],
    courseEdits: [{ id: 'wanaka-golf-club|number|x', courseId: 'wanaka-golf-club', field: 'number', target: 'x', value: 4, updatedAt: 1 }],
    downloads: [{ id: 'wanaka-golf-club', version: 'v', photoVersion: null, bytes: 1, photoBytes: 0, downloadedAt: 1 }],
    packFiles: [{ id: 'wanaka-golf-club/terrain', courseId: 'wanaka-golf-club', bytes: new Uint8Array([1, 2, 3]) }],
  };
  const old = new Dexie('golf-caddie');
  old.version(1).stores({ bags: 'id', clubs: 'id, bagId', settings: 'id', deleted: 'id' });
  old.version(2).stores({ myCourses: 'id', scorecards: 'id, courseId', courseEdits: 'id, courseId', downloads: 'id', packs: 'id', packFiles: 'id, courseId' });
  for (const [table, rows] of Object.entries(kept)) await old.table(table).bulkPut(rows as object[]);
  old.close();

  const { db } = await import('../src/store/db.ts');
  for (const [table, rows] of Object.entries(kept)) expect(await db.table(table).toArray(), table).toEqual(rows);
  expect([await db.rounds.count(), await db.roundEvents.count(), await db.weather.count()]).toEqual([0, 0, 0]);
  // Two events can't have one number, whatever else goes wrong.
  const e = { id: 'a', roundId: 'r', n: 1, at: 1, kind: 'pause' } as const;
  await db.roundEvents.add(e);
  await expect(db.roundEvents.add({ ...e, id: 'b' })).rejects.toMatchObject({ name: 'ConstraintError' });
});
