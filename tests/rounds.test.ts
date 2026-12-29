import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { completeness } from '../src/course/completeness.ts';
import type { Course } from '../src/course/mine.ts';
import { allowed, HIDDEN, stamp, withoutHeights } from '../src/round/competition.ts';
import { replay } from '../src/round/replay.ts';
import type { EventBody, Shot } from '../src/round/types.ts';
import { competitionUnderWay } from '../src/store/competition.ts';
import { db } from '../src/store/db.ts';
import { held, stuckChanges } from '../src/store/held.ts';
import { currentRound, deleteRound, openRound, record, saveHeld, startRound, undeleteRound } from '../src/store/rounds.ts';
import { hit, round, shot, SmallStore } from './phoneRound.ts';
import { readPack } from './packs.ts';

let small: SmallStore;

const kept = async (id = 'r') => (await db.roundEvents.where('roundId').equals(id).toArray().catch(() => db.roundEvents.filter((e) => e.roundId === id).toArray())).sort((a, b) => a.n - b.n);

/** Makes the database turn away every new event with this error, until told to stop. */
function refuse(error: () => Error): () => void {
  const no = () => {
    throw error();
  };
  db.roundEvents.hook('creating', no);
  return () => db.roundEvents.hook('creating').unsubscribe(no);
}
const noRoom = () => Object.assign(new Error('No room'), { name: 'QuotaExceededError' });

beforeEach(async () => {
  small = new SmallStore();
  vi.stubGlobal('localStorage', small);
  await Promise.all(db.tables.map((t) => t.clear()));
});
afterEach(() => void vi.unstubAllGlobals());

describe('saving what happens in a round', () => {
  it('numbers events 1, 2, 3 even when fifty are tapped at once', async () => {
    await startRound(round());
    const tapped = Array.from({ length: 50 }, () => hit());
    await Promise.all(tapped.map((e) => record('r', e)));
    const events = await kept();
    expect(events.map((e) => e.n)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    expect(events.map((e) => e.kind === 'shot' && e.shot.id)).toEqual(tapped.map((e) => e.kind === 'shot' && e.shot.id));
    expect(small.length).toBe(0);
  });
  it('takes a tap that bounced as one: the same shot, penalty or undo', async () => {
    await startRound(round());
    const from: Shot['from'] = [169.1, -44.7];
    const [a, b] = await Promise.all([record('r', hit({ from })), record('r', hit({ from }))]);
    expect(b).toEqual(a);
    await Promise.all([1, 2].map(() => record('r', { kind: 'penalty', hole: 'h1', why: 'water', strokes: 1, at: null })));
    await Promise.all([1, 2].map(() => record('r', { kind: 'undo', event: a!.id })));
    expect((await kept()).map((e) => e.kind)).toEqual(['shot', 'penalty', 'undo']);
  });
  it('and still as one with the battery’s level saved in between', async () => {
    await startRound(round());
    const from: Shot['from'] = [169.1, -44.7];
    await Promise.all([record('r', hit({ from })), record('r', { kind: 'battery', percent: 80, by: 'phone', charging: false }), record('r', hit({ from }))]);
    expect((await kept()).map((e) => e.kind)).toEqual(['shot', 'battery']);
  });
  it('but a second penalty, or a shot from the same place a moment later, counts', async () => {
    await startRound(round());
    const from: Shot['from'] = [169.1, -44.7];
    vi.useFakeTimers({ toFake: ['Date'], now: 10_000 });
    await record('r', hit({ from }));
    await record('r', hit({ from, provisional: true })); // straight after, in case the first is lost
    vi.setSystemTime(13_000);
    await record('r', hit({ from }));
    await record('r', { kind: 'penalty', hole: 'h1', why: 'water', strokes: 1, at: null });
    await record('r', { kind: 'penalty', hole: 'h1', why: 'lost', strokes: 1, at: null });
    vi.useRealTimers();
    expect(await kept()).toHaveLength(5);
  });
  it('in practice a ball that went nowhere can be hit again at once', async () => {
    await startRound(round('r', { practice: true }));
    vi.useFakeTimers({ toFake: ['Date'], now: 10_000 });
    await record('r', hit({ from: [169.1, -44.7] }));
    vi.setSystemTime(10_450);
    await record('r', hit({ from: [169.10001, -44.7] })); // thin, into the grass
    await record('r', hit({ from: [169.10001, -44.7] })); // the same tap, bouncing
    vi.useRealTimers();
    expect(await kept()).toHaveLength(2);
  });
  it('keeps going after the database stumbles', async () => {
    await startRound(round());
    const stop = refuse(() => new Error('Connection to Indexed Database server lost'));
    setTimeout(stop, 150);
    expect((await record('r', hit())).n).toBe(1);
    expect(await kept()).toHaveLength(1);
    expect(small.length).toBe(0);
  });
  it('opens the database again if the phone has shut it', async () => {
    await startRound(round());
    db.close();
    expect((await record('r', hit())).n).toBe(1);
    expect(small.length).toBe(0);
  });
  it('with a full phone, keeps taps to one side, shows them, and puts them away in order once there is room', async () => {
    await startRound(round());
    await record('r', hit());
    const stop = refuse(noRoom);
    const two = await record('r', hit());
    await record('r', { kind: 'score', hole: 'h1', player: 'me', score: { strokes: 4, putts: 2, penalties: 0, pickedUp: false } });
    expect(two.n).toBe(2);
    expect(await kept()).toHaveLength(1);
    const before = (await openRound('r'))!;
    expect(before.events.map((e) => [e.n, e.kind])).toEqual([[1, 'shot'], [2, 'shot'], [3, 'score']]);
    expect(before.state.scores.me!.h1!.strokes).toBe(4);
    stop();
    await record('r', { kind: 'goto', hole: 'h2', why: 'player' });
    expect((await kept()).map((e) => [e.n, e.kind])).toEqual([[1, 'shot'], [2, 'shot'], [3, 'score'], [4, 'goto']]);
    expect((await openRound('r'))!.events.slice(0, 3)).toEqual(before.events);
    expect(small.length).toBe(0);
    // Two were waiting. With one still counted, the app would go on saying that the phone is full.
    expect(stuckChanges.count()).toBe(0);
  });
  it('stops saying the phone is full once another tab has put the taps away', async () => {
    await startRound(round());
    const stop = refuse(noRoom);
    await record('r', hit());
    await record('r', hit());
    stop();
    vi.resetModules();
    const other = await import('../src/store/rounds.ts');
    await other.saveHeld();
    expect(await kept()).toHaveLength(2);
    expect(stuckChanges.count()).toBe(2);
    await saveHeld(); // as the app does every 15 seconds while any are waiting
    expect(stuckChanges.count()).toBe(0);
  });
  it('a tap that bounced on a full phone counts once from the start, so taking it off takes it off for good', async () => {
    await startRound(round());
    const stop = refuse(noRoom);
    const water: EventBody = { kind: 'penalty', hole: 'h1', why: 'water', strokes: 1, at: null };
    await Promise.all([record('r', water), record('r', water)]);
    const { penalties } = (await openRound('r'))!.state;
    expect(penalties).toHaveLength(1);
    await record('r', { kind: 'undo', event: penalties[0]!.event });
    expect((await openRound('r'))!.state.penalties).toHaveLength(0);
    stop();
    await saveHeld();
    expect((await openRound('r'))!.state.penalties).toHaveLength(0);
  });
  it('a tap made as the app was killed is there when it opens again, once only', async () => {
    await startRound(round());
    const real = small.removeItem;
    small.removeItem = () => {}; // killed after the database had it, before the tidying up
    await record('r', hit());
    small.removeItem = real;
    expect(held()).toHaveLength(1);
    // And one killed before the database had it.
    small.setItem('golf-caddie-tap-x', JSON.stringify({ id: 'x', roundId: 'r', at: Date.now() + 2000, seq: 0, body: hit() }));
    small.setItem('golf-caddie-tap-y', '{"id":"y","roundI'); // cut short
    await saveHeld();
    await saveHeld();
    expect((await kept()).map((e) => [e.n, e.kind])).toEqual([[1, 'shot'], [2, 'shot']]);
    expect(held()).toHaveLength(0);
  });
  it('a tap that bounced stays gone, even if the app was killed before it was tidied up and something else came after it', async () => {
    await startRound(round());
    const water: EventBody = { kind: 'penalty', hole: 'h1', why: 'water', strokes: 1, at: null };
    const real = small.removeItem;
    small.removeItem = () => {}; // phones write this store down a few seconds late
    vi.useFakeTimers({ toFake: ['Date'], now: 50_000 });
    await record('r', water);
    vi.setSystemTime(50_200);
    await record('r', water);
    vi.setSystemTime(53_000);
    await record('r', hit());
    vi.useRealTimers();
    small.removeItem = real;
    await saveHeld();
    expect((await kept()).map((e) => e.kind)).toEqual(['penalty', 'shot']);
    expect(held()).toHaveLength(0);
  });
  it('two tabs tapped at one moment make one shot, whichever is saved first', async () => {
    await startRound(round());
    vi.useFakeTimers({ toFake: ['Date'], now: 50_000 });
    await record('r', hit());
    const from: Shot['from'] = [169.1, -44.7];
    vi.setSystemTime(60_001);
    await record('r', hit({ from }));
    vi.setSystemTime(60_000);
    await record('r', hit({ from }));
    vi.useRealTimers();
    expect(await kept()).toHaveLength(2);
  });
  it('says so when there is no room anywhere', async () => {
    await startRound(round());
    const stop = refuse(noRoom);
    small.full = true;
    await expect(record('r', hit())).rejects.toMatchObject({ name: 'QuotaExceededError' });
    stop();
  });
  it('works where the browser blocks the small store', async () => {
    vi.stubGlobal('localStorage', undefined);
    await startRound(round());
    expect((await record('r', hit())).n).toBe(1);
  });
  it('a tap for a round deleted in another tab goes nowhere and doesn’t come back', async () => {
    await expect(record('gone', hit())).rejects.toThrow('deleted');
    expect(small.length).toBe(0);
    await saveHeld();
    expect(await db.roundEvents.count()).toBe(0);
  });
});

describe('the round under way', () => {
  it('Start tapped twice starts one', async () => {
    const ids = await Promise.all([startRound(round('a')), startRound(round('b', { startedAt: 1300 }))]);
    expect(ids).toEqual(['a', 'a']);
    expect(await db.rounds.count()).toBe(1);
  });
  it('is over at finish, and on again when that is undone or carried on with', async () => {
    await startRound(round());
    const end = await record('r', { kind: 'finish' });
    expect(await currentRound()).toBeNull();
    expect((await db.rounds.get('r'))!.finishedAt).toBe(end.at);
    const undo = await record('r', { kind: 'undo', event: end.id });
    expect((await currentRound())?.id).toBe('r');
    await record('r', { kind: 'undo', event: undo.id });
    expect((await db.rounds.get('r'))!.finishedAt).toBe(end.at);
    await record('r', { kind: 'resume' });
    expect((await currentRound())?.id).toBe('r');
    // Changing a score later doesn't start it again, and doesn't move the time it ended.
    const again = await record('r', { kind: 'finish' });
    await record('r', { kind: 'score', hole: 'h1', player: 'me', score: null });
    expect((await db.rounds.get('r'))!.finishedAt).toBe(again.at);
  });
  it('comes back whole when a delete is undone', async () => {
    await startRound(round());
    await Promise.all([1, 2, 3].map(() => record('r', hit())));
    const before = await openRound('r');
    const gone = (await deleteRound('r'))!;
    expect([await db.rounds.count(), await db.roundEvents.count(), (await db.deleted.get('r'))?.table]).toEqual([0, 0, 'rounds']);
    await undeleteRound(gone);
    expect(await openRound('r')).toEqual(before);
    expect(await db.deleted.count()).toBe(0);
    expect(await deleteRound('nothing')).toBeNull();
  });
  it('and so do the taps that were waiting for room', async () => {
    await startRound(round());
    await record('r', hit());
    const stop = refuse(noRoom);
    await record('r', hit());
    await record('r', hit());
    stop();
    const { events } = (await openRound('r'))!;
    expect(events).toHaveLength(3);
    const gone = (await deleteRound('r'))!;
    expect(stuckChanges.count()).toBe(0);
    await saveHeld(); // the app looks for room again before Undo is tapped
    await undeleteRound(gone);
    expect(await kept()).toEqual(events);
    expect(held()).toHaveLength(0);
  });
});

describe('competition mode', () => {
  it('writes down what was hidden, and never what was suggested', async () => {
    await startRound(round('r', { competition: true }));
    expect((await db.rounds.get('r'))!.hidden).toEqual([...HIDDEN]);
    const s = await record('r', hit());
    await record('r', { kind: 'shotChange', shot: 's', change: { lie: 'bare', advised: { clubId: 'x', size: 'half', playsLikeM: 99 } } });
    expect(s.kind === 'shot' && s.shot.advised).toBeNull();
    expect(JSON.stringify(await kept())).not.toMatch(/playsLike/);
    expect((await kept())[1]).toMatchObject({ change: { lie: 'bare' } });
  });
  it('locks from start to finish, whatever else is started', async () => {
    await startRound(round('old', { startedAt: 1 }));
    await record('old', hit());
    await record('old', { kind: 'finish' });
    expect(JSON.stringify(await openRound('old'))).toContain('"playsLikeM":141');
    await startRound(round('r', { competition: true, startedAt: 5000 }));
    expect(await competitionUnderWay()).toBe(true);
    await expect(startRound(round('practice', { practice: true, startedAt: 90_000 }))).rejects.toThrow('Finish your competition round first.');
    await expect(deleteRound('r')).rejects.toThrow('Finish the competition round first');
    // Advice from an earlier round is out of bounds as well, but not gone.
    expect(JSON.stringify(await openRound('old'))).not.toContain('playsLike');
    await record('r', { kind: 'finish' });
    expect(await competitionUnderWay()).toBe(false);
    expect(JSON.stringify(await openRound('old'))).toContain('"playsLikeM":141');
  });
  it('can’t be switched off by a change to the setup', async () => {
    const r = round('r', { competition: true });
    const e = { id: 'e', roundId: 'r', n: 1, at: 1, kind: 'setup', change: { net: true, competition: false } } as never;
    expect(replay(r, [e]).round).toMatchObject({ net: true, competition: true });
  });
  it('is stamped with the times the caddie was back on in the middle', async () => {
    await startRound(round('r', { competition: true }));
    vi.useFakeTimers({ toFake: ['Date'], now: 10_000 });
    const end = await record('r', { kind: 'finish' });
    vi.setSystemTime(70_000);
    await record('r', { kind: 'undo', event: end.id });
    vi.setSystemTime(100_000);
    await record('r', { kind: 'finish' });
    vi.setSystemTime(200_000);
    await record('r', { kind: 'resume' });
    vi.setSystemTime(300_000);
    await record('r', { kind: 'finish' });
    vi.useRealTimers();
    const { events, state } = (await openRound('r'))!;
    expect(stamp(state.round, events)).toEqual({ hidden: [...HIDDEN], open: [{ from: 10_000, to: 70_000 }, { from: 100_000, to: 200_000 }] });
    expect(stamp(round(), events)).toBeNull();
  });
  it('leaves other events alone', () => {
    const e: EventBody = { kind: 'goto', hole: 'h2', why: 'auto' };
    expect(allowed(e)).toBe(e);
  });
  it('a course without its heights has nothing left about them', () => {
    const p = readPack('wanaka-golf-club');
    const c: Course = { id: p.id, pack: p, original: p, teeSpots: {}, cards: [], edits: [], orphans: [] };
    const heights = (x: Course) => JSON.stringify(x).match(/ElevationM":\d|baseM/g)?.length ?? 0;
    expect(heights(c)).toBeGreaterThan(70);
    expect(heights(withoutHeights(c))).toBe(0);
    // It still says what is known about the course, and never that it has no heights.
    expect(completeness(withoutHeights(c))).toEqual(completeness(c));
  });
});
