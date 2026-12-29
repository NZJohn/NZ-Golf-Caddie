import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Course } from '../src/course/mine.ts';
import type { RoundEvent } from '../src/round/types.ts';
import { db, loadBackup, makeBackup } from '../src/store/db.ts';
import { deleteRound, record, startRound, undeleteRound } from '../src/store/rounds.ts';
import { makeFacts, takeStock } from '../src/store/makeFacts.ts';
import { loadFacts } from '../src/store/stats.ts';
import { madeOn, madePlayer, madeRounds, type MadeRound } from './madeRounds.ts';
import { SmallStore } from './phoneRound.ts';

const COURSE = 'wanaka-golf-club';
const made = madeRounds(madePlayer(18), 3, 'store', { holes: [1, 2, 3] });
const { course }: { course: Course } = madeOn(COURSE);

/** The module remembers what it has read and what failed, as the app does until it is closed. Every test has rounds of its own. */
let n = 0;
const own = (r: MadeRound) => {
  const id = `t${n}-${r.round.id}`;
  return { round: { ...r.round, id }, events: r.events.map((e): RoundEvent => ({ ...e, id: `${id}-${e.id}`, roundId: id })) };
};
let rounds: ReturnType<typeof own>[] = [];
const putCourse = async (terrain: Uint8Array = readFileSync(new URL(`../data/courses/${course.pack.terrain!.file}`, import.meta.url))): Promise<void> => {
  await db.packs.put({ id: COURSE, pack: course.original });
  await db.packFiles.put({ id: `${COURSE}/terrain`, courseId: COURSE, bytes: new Uint8Array(terrain) });
  await db.downloads.put({ id: COURSE, version: 'v1', photoVersion: null, bytes: 1, photoBytes: 0, downloadedAt: 1 });
};
const kept = () => db.roundFacts.toArray();

beforeEach(async () => {
  vi.stubGlobal('localStorage', new SmallStore());
  await Promise.all(db.tables.map((t) => t.clear()));
  n++;
  rounds = made.map(own);
  await putCourse();
  for (const r of rounds) {
    await db.rounds.add(r.round);
    await db.roundEvents.bulkAdd(r.events);
  }
});
afterEach(() => void vi.unstubAllGlobals());

describe('facts kept on the phone', () => {
  it('are the same as made straight from the rounds, latest first', async () => {
    const facts = await loadFacts();
    expect(facts.map((f) => f.id)).toEqual(rounds.map((r) => r.round.id).reverse());
    const straight = made.map((r) => r.facts).reverse();
    facts.forEach((f, i) => expect({ ...f, id: '', madeFrom: '' }).toEqual({ ...straight[i]!, id: '', madeFrom: '' }));
    expect((await kept()).map((k) => k.facts?.madeFrom === k.madeFrom)).toEqual([true, true, true]);
  });
  it('leave out practice, and a round still being played', async () => {
    await db.rounds.update(rounds[0]!.round.id, { practice: true });
    await db.rounds.update(rounds[1]!.round.id, { finishedAt: null });
    expect((await loadFacts()).map((f) => f.id)).toEqual([rounds[2]!.round.id]);
  });
  it('are made again when the round, the map, a change to it or a card changes, and not otherwise', async () => {
    await loadFacts();
    const [id] = [rounds[0]!.round.id];
    /** Spoils what is kept, so that only making it again brings it back. */
    const again = async (change: () => Promise<unknown>): Promise<boolean> => {
      const row = (await db.roundFacts.get(id))!;
      await db.roundFacts.put({ ...row, facts: { ...row.facts!, courseName: 'Old' } });
      await change();
      await loadFacts();
      return (await db.roundFacts.get(id))!.facts!.courseName !== 'Old';
    };
    expect(await again(async () => undefined)).toBe(false);
    expect(await again(() => db.weather.put({ courseId: COURSE, fetchedAt: 1, hours: [] } as never))).toBe(false);
    expect(await again(() => db.rounds.update(id, { updatedAt: 9e12 }))).toBe(true);
    expect(await again(() => db.downloads.update(COURSE, { version: 'v2' }))).toBe(true);
    expect(await again(() => db.courseEdits.put({ id: `${COURSE}|number|x`, courseId: COURSE, field: 'number', target: 'x', value: 4, updatedAt: 5 }))).toBe(true);
    expect(await again(() => db.courseEdits.delete(`${COURSE}|number|x`))).toBe(true);
    expect(await again(() => db.scorecards.put({ ...rounds[0]!.round.cards[0]!, updatedAt: 6 }))).toBe(true);
    expect(await again(() => db.scorecards.put({ ...rounds[0]!.round.cards[0]!, id: 'other', courseId: 'other', updatedAt: 7 }))).toBe(false);
  });
  it('keep their distances when the course is taken off the phone', async () => {
    const before = await loadFacts();
    await Promise.all([db.downloads.delete(COURSE), db.packs.delete(COURSE), db.packFiles.delete(`${COURSE}/terrain`)]);
    expect(await loadFacts()).toEqual(before);
    expect(before[0]!.holes[0]!.shots[0]!.leftM).toBeGreaterThan(100);
    // One played since has none, until the course is back.
    const late = own(made[0]!);
    const id = `${late.round.id}-late`;
    await db.rounds.add({ ...late.round, id });
    await db.roundEvents.bulkAdd(late.events.map((e) => ({ ...e, id: `${e.id}-late`, roundId: id })));
    const find = async () => (await loadFacts()).find((f) => f.id === id)!;
    expect((await find()).holes[0]!.shots[0]!.leftM).toBeNull();
    expect((await find()).missing[0]).toMatch(/isn’t on this phone/);
    await putCourse();
    expect((await find()).holes[0]!.shots[0]!.leftM).toBeGreaterThan(100);
  });
  it('have their distances once the course is back, if it was taken off just as they were being made', async () => {
    const list = (await takeStock()).rounds;
    await Promise.all([db.downloads.delete(COURSE), db.packs.delete(COURSE), db.packFiles.delete(`${COURSE}/terrain`)]);
    await makeFacts(list);
    expect((await loadFacts())[0]!.holes[0]!.shots[0]!.leftM).toBeNull();
    await putCourse();
    expect((await loadFacts())[0]!.holes[0]!.shots[0]!.leftM).toBeGreaterThan(100);
  });
  it('do without heights that can’t be read, and say so', async () => {
    await putCourse(new Uint8Array([1, 2, 3]));
    const [f] = await loadFacts();
    expect(f!.missing[0]).toBe('The heights of this course couldn’t be read, so climbs are missing.');
    expect(f!.holes[0]!.shots[0]!.leftM).toBeGreaterThan(100);
    // Not marked as right, so that it is tried again when the app is next opened.
    expect((await kept())[0]!.madeFrom).toMatch(/\?$/);
  });
  it('go with their round, and come back with it', async () => {
    await loadFacts();
    const { id } = rounds[1]!.round;
    const gone = (await deleteRound(id))!;
    expect((await kept()).map((k) => k.id)).not.toContain(id);
    expect((await loadFacts()).map((f) => f.id)).not.toContain(id);
    await undeleteRound(gone);
    expect((await loadFacts()).map((f) => f.id)).toContain(id);
  });
  it('are in no backup, and are made from one', async () => {
    const before = await loadFacts();
    const file = await makeBackup(new Date());
    expect(JSON.stringify(file)).not.toContain('roundFacts');
    await Promise.all([db.rounds.clear(), db.roundEvents.clear(), db.roundFacts.clear()]);
    expect(await loadFacts()).toEqual([]);
    await loadBackup(file);
    expect(await loadFacts()).toEqual(before);
  });
  it('are made again when a backup brings a round more of what happened, even with the same time on it', async () => {
    const { round, events } = rounds[0]!;
    const short = events.filter((e) => e.kind !== 'score');
    await db.roundEvents.bulkDelete(events.map((e) => e.id));
    await db.roundEvents.bulkAdd(short.map((e, i) => ({ ...e, n: i + 1 })));
    const strokes = async () => (await loadFacts()).find((f) => f.id === round.id)!.strokes;
    expect(await strokes()).toBeNull();
    await loadBackup({ ...(await makeBackup(new Date())), rounds: [round], roundEvents: events });
    expect(await strokes()).toBe(made[0]!.facts.strokes);
  });
  it('are right even if the backup comes in while they are being made', async () => {
    const { round, events } = rounds[0]!;
    const short = events.filter((e) => e.kind !== 'score');
    await db.roundEvents.bulkDelete(events.map((e) => e.id));
    await db.roundEvents.bulkAdd(short.map((e, i) => ({ ...e, n: i + 1 })));
    const file = { ...(await makeBackup(new Date())), rounds: [round], roundEvents: events };
    // As far as the last round in the pile, with none of them written down yet.
    const get = db.rounds.get.bind(db.rounds);
    let loaded = false;
    const spy = vi.spyOn(db.rounds, 'get').mockImplementation((async (id: string) => {
      if (id === rounds[2]!.round.id && !loaded) {
        loaded = true;
        await loadBackup(file);
      }
      return get(id);
    }) as never);
    await makeFacts((await takeStock()).rounds.reverse());
    spy.mockRestore();
    expect(loaded).toBe(true);
    expect((await loadFacts()).find((f) => f.id === round.id)!.strokes).toBe(made[0]!.facts.strokes);
  });
  it('one round that can’t be worked out costs none of the others', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await db.rounds.update(rounds[1]!.round.id, { players: null as never });
    expect(await loadFacts()).toHaveLength(2);
    expect(quiet).toHaveBeenCalledTimes(1);
    await loadFacts();
    expect(quiet, 'and it isn’t tried again and again').toHaveBeenCalledTimes(1);
    quiet.mockRestore();
  });
  it('are shown even if the phone has no room to keep them', async () => {
    const full = () => {
      throw Object.assign(new Error('No room'), { name: 'QuotaExceededError' });
    };
    db.roundFacts.hook('creating', full);
    try {
      expect(await loadFacts()).toHaveLength(3);
      expect(await kept()).toEqual([]);
    } finally {
      db.roundFacts.hook('creating').unsubscribe(full);
    }
  });
  it('are the new ones when a round changes and there is no room to put them in place of the old', async () => {
    const { id } = rounds[0]!.round;
    const strokes = async () => (await loadFacts()).find((f) => f.id === id)!.strokes!;
    const before = await strokes();
    const full = () => {
      throw Object.assign(new Error('No room'), { name: 'QuotaExceededError' });
    };
    db.roundFacts.hook('updating', full);
    try {
      const me = rounds[0]!.round.players[0]!.id;
      await record(id, { kind: 'score', hole: rounds[0]!.round.holes[0]!.key, player: me, score: { strokes: 11, putts: 2, penalties: 0, pickedUp: false } });
      expect(await strokes()).toBe(before - made[0]!.facts.holes[0]!.strokes! + 11);
    } finally {
      db.roundFacts.hook('updating').unsubscribe(full);
    }
  });
  it('are left alone at an undo in the middle of a round, and made when it ends', async () => {
    let workers = 0;
    vi.stubGlobal('Worker', class {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      constructor() {
        workers++;
      }
      postMessage() {
        this.onmessage?.({ data: { done: false } });
      }
      terminate() {}
    });
    const soon = () => new Promise((ok) => setTimeout(ok, 1700));
    const id = `t${n}-now`;
    await startRound({ ...rounds[0]!.round, id, finishedAt: null, startedAt: 9e12, updatedAt: 9e12 });
    const e = await record(id, { kind: 'pause' });
    await record(id, { kind: 'undo', event: e.id });
    await soon();
    expect(workers).toBe(0);
    await record(id, { kind: 'finish' });
    await soon();
    expect(workers).toBeGreaterThan(0);
  });
  it('are neither made nor given while a competition is being played, and it counts once it is over', async () => {
    const id = `t${n}-comp`;
    await startRound({ ...rounds[0]!.round, id, competition: true, finishedAt: null, startedAt: 9e12, updatedAt: 9e12 });
    expect(await loadFacts()).toEqual([]);
    expect(await kept()).toEqual([]);
    await record(id, { kind: 'finish' });
    expect((await loadFacts()).map((f) => [f.id, f.competition])[0]).toEqual([id, true]);
    expect(await kept()).toHaveLength(4);
  });
});
