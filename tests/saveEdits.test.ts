import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { isCourseEdit } from '../src/course/check.ts';
import type { Change } from '../src/course/mine.ts';
import { dropEdits, getCourse, saveEdits } from '../src/store/courses.ts';
import { db } from '../src/store/db.ts';
import { readPack } from './packs.ts';

it('saves with each change what the map showed at the time', async () => {
  const pack = readPack('te-anau-golf-club');
  const h = pack.holes[4]!;
  await db.packs.put({ id: pack.id, pack } as never);
  const change: Change = { field: 'number', target: h.id, value: 9 };
  expect((await getCourse(pack.id))!.pack).toEqual(pack);
  await saveEdits(pack.id, [change]);
  const c = (await getCourse(pack.id))!;
  expect(c.edits[0]).toMatchObject({ was: { map: pack.osmTimestamp, hole: h.number, at: h.line[0], to: h.green.centre, size: h.lineLengthM } });
  expect(c.edits.every(isCourseEdit)).toBe(true);
  // Inside someone else's transaction too, which can't read the pack.
  await db.transaction('rw', db.courseEdits, db.deleted, () => saveEdits(pack.id, [{ ...change, value: 8 }]));
  expect((await getCourse(pack.id))!.edits[0]).toMatchObject({ value: 8, was: { hole: h.number } });
  await dropEdits(c.edits.map((e) => e.id));
  expect((await getCourse(pack.id))!.edits).toEqual([]);
});
