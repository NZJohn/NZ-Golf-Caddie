import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { expect, it } from 'vitest';
import { CATALOGUE, newClub } from '../src/bag/model.ts';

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
