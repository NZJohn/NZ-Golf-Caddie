import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOGUE, DEFAULT_SETTINGS, newClub, type Bag } from '../src/bag/model.ts';
import type { EventBody, Round, RoundEvent } from '../src/round/types.ts';
import { BACKUP_APP, BACKUP_VERSION, mergeEvents, parseBackup, type Backup } from '../src/store/backup.ts';
import { db, eventsOf, loadBackup, makeBackup, makeRoundsFile } from '../src/store/db.ts';
import { deleteRound, openRound, record, startRound } from '../src/store/rounds.ts';
import { hit, round, shot, SmallStore } from './phoneRound.ts';

const bag: Bag = { id: 'b', name: 'Mine', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 };
const club = { ...newClub('b', CATALOGUE.find((c) => c.key === '7i')!, 0, 'seven', 1), carry: { metres: 130, estimate: false } };
/** One of everything that can happen. */
const ALL: EventBody[] = [
  { kind: 'shot', shot: shot({ hole: 'h1', wind: { kmh: 14.2, fromDeg: 271.5, source: 'forecast' }, target: [169.1, -44.7] }) },
  { kind: 'shot', shot: shot({ accuracyM: null, lie: null, clubId: null, clubName: null, size: null, advised: null, tempC: null, end: [169.1, -44.71], provisional: true }) },
  { kind: 'shotChange', shot: 's1', change: { lie: 'heavyRough', from: [169.2, -44.7], end: null } },
  { kind: 'shotDelete', shot: 's2' },
  { kind: 'penalty', hole: 'h1', why: 'water', strokes: 1, at: [169.11, -44.71] },
  { kind: 'penalty', hole: 'h1', why: 'other', strokes: 2, at: null },
  { kind: 'provisional', hole: 'h1', use: 'keep' },
  { kind: 'score', hole: 'h1', player: 'me', score: { strokes: 6, putts: 2, penalties: 1, pickedUp: false } },
  { kind: 'score', hole: 'h2', player: 'me', score: { strokes: null, putts: null, penalties: 0, pickedUp: true } },
  { kind: 'score', hole: 'h1', player: 'me', score: null },
  { kind: 'goto', hole: 'h2', why: 'auto' },
  { kind: 'pin', hole: 'h2', pin: { where: 'back' } },
  { kind: 'pin', hole: 'h2', pin: { where: 'placed', at: [169.1, -44.7] } },
  { kind: 'wind', wind: { kmh: 30, fromDeg: 0, source: 'player' } },
  { kind: 'wind', wind: null },
  { kind: 'note', hole: 'h2', text: 'Creek on the left you can’t see.\nAim at the red shed.' },
  { kind: 'note', hole: 'h2', text: '' },
  { kind: 'setup', change: { net: true, format: 'stableford', players: [{ id: 'me', name: 'Me', me: true, gender: 'women', cardId: 'c', handicapIndex: -2.1, courseHandicap: -3 }] } },
  { kind: 'pause' },
  { kind: 'resume' },
  { kind: 'undo', event: 'whatever' },
  { kind: 'finish' },
];
const wipe = () => Promise.all(db.tables.map((t) => t.clear()));
const everything = async () => ({ rounds: await db.rounds.toArray(), events: (await db.roundEvents.toArray()).sort((a, b) => (a.roundId + a.id < b.roundId + b.id ? -1 : 1)) });
const file = async (id?: string) => parseBackup(JSON.stringify(id === undefined ? await makeBackup(new Date()) : await makeRoundsFile(new Date(), id)));

beforeEach(async () => {
  vi.stubGlobal('localStorage', new SmallStore());
  await wipe();
});
afterEach(() => void vi.unstubAllGlobals());

describe('rounds in a backup', () => {
  it('a lost phone gets every round back exactly', async () => {
    await db.bags.put(bag);
    await db.clubs.put(club);
    await startRound(round());
    for (const e of ALL) await record('r', e);
    await startRound(round('two', { competition: true, startedAt: 9000 }));
    await record('two', hit());
    const before = await everything();
    expect(before.events).toHaveLength(ALL.length + 1);
    const saved = await file();
    await wipe();
    expect(await loadBackup(saved)).toBe(4);
    expect(await everything()).toEqual(before);
    expect(await loadBackup(saved)).toBe(0);
    expect(await everything()).toEqual(before);
  });
  it('keeps the place of a penalty apart from its time', async () => {
    await startRound(round());
    const e = await record('r', ALL[4]!);
    expect(e.at).toBeGreaterThan(1e12);
    expect((await openRound('r'))!.state.penalties).toMatchObject([{ why: 'water', at: [169.11, -44.71] }]);
  });
  it('one round makes a file of its own, which adds to what is on a phone', async () => {
    await startRound(round());
    await record('r', hit());
    await record('r', { kind: 'finish' });
    await startRound(round('other', { startedAt: 9000 }));
    const one = await file('r');
    expect([one.rounds!.length, one.roundEvents!.length, one.clubs.length]).toEqual([1, 2, 0]);
    await wipe();
    await db.bags.put(bag);
    await db.clubs.put(club);
    await loadBackup(one);
    expect([(await openRound('r'))!.state.shots.length, await db.clubs.count(), await db.rounds.count()]).toEqual([1, 1, 1]);
  });
  it('holds what is waiting for room on a full phone', async () => {
    await startRound(round());
    await record('r', hit());
    const no = () => {
      throw Object.assign(new Error(), { name: 'QuotaExceededError' });
    };
    db.roundEvents.hook('creating', no);
    await record('r', hit());
    db.roundEvents.hook('creating').unsubscribe(no);
    expect(await db.roundEvents.count()).toBe(1);
    expect((await file()).roundEvents!.map((e) => e.n)).toEqual([1, 2]);
  });
  it('a backup from the middle of a round changes nothing later on, and a later one brings the rest', async () => {
    await startRound(round());
    for (const e of ALL.slice(0, 8)) await record('r', e);
    const middle = await file();
    for (const e of ALL.slice(10)) await record('r', e);
    const end = await file();
    const before = await everything();
    expect(await loadBackup(middle)).toBe(0);
    expect(await everything()).toEqual(before);
    await wipe();
    await loadBackup(middle);
    expect((await db.rounds.get('r'))!.finishedAt).toBeNull();
    expect(await loadBackup(end)).toBe(1);
    expect(await everything()).toEqual(before);
  });
  it('one round carried on with on two phones ends up the same on both, with nothing lost or doubled', async () => {
    await startRound(round());
    await record('r', hit());
    const start = await file();
    const play = async (what: EventBody[], from: number) => {
      vi.useFakeTimers({ toFake: ['Date'], now: from });
      for (const e of what) {
        await record('r', e);
        vi.setSystemTime(Date.now() + 5000);
      }
      vi.useRealTimers();
      return file();
    };
    const mine = await play([hit(), ALL[7]!, ALL[10]!], 2e12);
    await wipe();
    await loadBackup(start);
    const theirs = await play([hit(), hit()], 2e12 + 2000);
    await loadBackup(mine);
    const here = await everything();
    await wipe();
    await loadBackup(mine);
    await loadBackup(theirs);
    expect(await everything()).toEqual(here);
    expect((await eventsOf('r')).map((e) => [e.n, e.kind])).toEqual([[1, 'shot'], [2, 'shot'], [3, 'shot'], [4, 'score'], [5, 'shot'], [6, 'goto']]);
    expect(await loadBackup(theirs)).toBe(0);
    expect(await loadBackup(mine)).toBe(0);
  });
  it('a round deleted since comes back, as a club does', async () => {
    await startRound(round());
    await record('r', { kind: 'finish' });
    const saved = await file();
    await deleteRound('r');
    expect(await loadBackup(saved)).toBe(1);
    expect([await db.rounds.count(), await db.roundEvents.count(), await db.deleted.count()]).toEqual([1, 1, 0]);
  });
  it('a file can’t take a round out of competition mode, or put advice into one', async () => {
    await startRound(round('r', { competition: true }));
    const saved = await file();
    const e = { ...hit(), id: 'e', roundId: 'r', n: 1, at: 5 } as RoundEvent;
    await loadBackup({ ...saved, rounds: [{ ...saved.rounds![0]!, competition: false, updatedAt: 9e12 }], roundEvents: [e] });
    expect((await db.rounds.get('r'))!.competition).toBe(true);
    expect(JSON.stringify(await eventsOf('r'))).not.toContain('playsLike');
  });
  it('a slope typed wrong makes a silly handicap, and the backup still loads', async () => {
    const at = (courseHandicap: number) => round('r', { players: [{ id: 'me', name: 'Me', me: true, gender: 'men', cardId: null, handicapIndex: 40, courseHandicap }] });
    // 40 off a slope of 713 in place of 113, and a plus 6 off a rating of 20.
    for (const silly of [Math.round((40 * 713) / 113), Math.round(-6 * 1.1 + 2 * (20 - 36))]) {
      await wipe();
      await startRound(at(silly));
      expect((await file()).rounds![0]!.players[0]!.courseHandicap).toBe(silly);
    }
  });
  it('version 2 files still load, whatever they say about rounds', () => {
    const old = { app: BACKUP_APP, version: 2, exportedAt: '', bags: [bag], clubs: [club], settings: DEFAULT_SETTINGS, scorecards: [], courseEdits: [], myCourses: [] };
    expect(parseBackup(JSON.stringify({ ...old, rounds: 'rubbish' }))).toEqual(old);
  });
});

describe('a damaged file', () => {
  const r = round();
  const e = { ...hit(), id: 'e1', roundId: 'r', n: 1, at: 5 } as RoundEvent & { kind: 'shot' };
  const good: Backup = { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: '', bags: [], clubs: [], settings: DEFAULT_SETTINGS, scorecards: [], courseEdits: [], myCourses: [], rounds: [r], roundEvents: [e], ranges: [] };
  const read = (b: unknown) => parseBackup(JSON.stringify(b));
  const ev = (x: object) => ({ roundEvents: [e, { id: 'e2', roundId: 'r', n: 2, at: 6, ...x }] });
  it('a good one loads', () => expect(read(good)).toEqual(good));
  it.each<[string, object]>([
    ['no rounds at all', { rounds: undefined }],
    ['no events at all', { roundEvents: undefined }],
    ['a round with no holes', { rounds: [{ ...r, holes: [] }] }],
    ['a hole in a round twice', { rounds: [{ ...r, holes: [r.holes[0], r.holes[0]] }] }],
    ['a round with nobody in it', { rounds: [{ ...r, players: [] }] }],
    ['a round with a format nobody has heard of', { rounds: [{ ...r, format: 'polo' }] }],
    ['a round that is maybe a competition', { rounds: [{ ...r, competition: 'yes' }] }],
    ['the same round twice', { rounds: [r, r] }],
    ['an event from another round', ev({ kind: 'pause', roundId: 'x' })],
    ['two events with one number', ev({ kind: 'pause', n: 1 })],
    ['two events with one name', ev({ kind: 'pause', id: 'e1' })],
    ['an event with no time', ev({ kind: 'pause', at: null })],
    ['an event nobody has heard of', ev({ kind: 'dance' })],
    ['an event that is a trick', ev({ kind: 'constructor' })],
    ['a shot from off the planet', ev({ kind: 'shot', shot: { ...e.shot, from: [-44.7, 169.1] } })],
    ['a shot from a lie nobody has heard of', ev({ kind: 'shot', shot: { ...e.shot, lie: 'car park' } })],
    ['a shot that is maybe provisional', ev({ kind: 'shot', shot: { ...e.shot, provisional: null } })],
    ['a change to a shot’s name', ev({ kind: 'shotChange', shot: 's', change: { id: 'x' } })],
    ['a score of minus one', ev({ kind: 'score', hole: 'h1', player: 'me', score: { strokes: -1, putts: 0, penalties: 0, pickedUp: false } })],
    ['a score of four and a half', ev({ kind: 'score', hole: 'h1', player: 'me', score: { strokes: 4.5, putts: 0, penalties: 0, pickedUp: false } })],
    ['a change of setup that turns competition mode off', ev({ kind: 'setup', change: { competition: false } })],
    ['a pin nowhere', ev({ kind: 'pin', hole: 'h1', pin: { where: 'placed' } })],
    ['wind in words', ev({ kind: 'wind', wind: { kmh: 'strong', fromDeg: 0, source: 'player' } })],
  ])('refuses %s', (_, damage) => expect(() => read({ ...good, ...damage })).toThrow('That backup is damaged, so nothing was imported.'));
});

it('merging any two copies gives the same answer both ways, keeps everything once, and settles', () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  const ev = (id: string, n: number, at: number) => ({ kind: 'pause', id, roundId: 'r', n, at }) as RoundEvent;
  for (let run = 0; run < 400; run++) {
    let at = 0;
    const next = () => (at += rnd(5) - 1); // the clock can go back
    const same = Array.from({ length: rnd(6) }, (_, i) => ev(`s${i}`, i + 1, next()));
    const tail = (who: string) => Array.from({ length: rnd(6) }, (_, i) => ev(`${who}${i}`, same.length + i + 1, next()));
    const [a, b] = [[...same, ...tail('a')], [...same, ...tail('b')]];
    const ab = mergeEvents(a, b);
    expect(mergeEvents(b, a)).toEqual(ab);
    expect(ab.map((e) => e.n)).toEqual(ab.map((_, i) => i + 1));
    expect(new Set(ab.map((e) => e.id))).toEqual(new Set([...a, ...b].map((e) => e.id)));
    for (const x of [a, b]) {
      expect(mergeEvents(ab, x)).toBe(ab);
      expect(mergeEvents(x, ab)).toEqual(ab);
      // Each phone's own taps stay in the order they were made.
      expect(ab.filter((e) => x.some((y) => y.id === e.id)).map((e) => e.id)).toEqual(x.map((e) => e.id));
    }
  }
});
