import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Learned } from '../src/stats/learn.ts';
import { swingKey } from '../src/stats/learn.ts';
import { bagClubs, db, getSettings, loadBackup, makeBackup, saveClubs, saveSettings } from '../src/store/db.ts';
import { parseBackup } from '../src/store/backup.ts';
import { madePlayer, madeRounds } from './madeRounds.ts';
import { SmallStore } from './phoneRound.ts';

/** The driver is right, and the 7-iron is a long way out. */
const me = madePlayer(18, { really: { '3w': { carryM: 150 } } });
const made = madeRounds(me, 16, 'learned', { courses: ['chisholm-park-golf'], calm: true, holes: [1, 2, 3, 4, 5, 6] });
let store: SmallStore;
type Learning = typeof import('../src/store/learned.ts');
/** As when the app is opened. */
async function open(): Promise<Learning> {
  vi.resetModules();
  return import('../src/store/learned.ts');
}
const kept = (): { key: string; learned: Learned } | null => JSON.parse(store.getItem('learned') ?? 'null');

beforeEach(async () => {
  vi.stubGlobal('localStorage', (store = new SmallStore()));
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.bags.put(me.bag);
  await db.clubs.bulkPut(me.clubs);
  await saveSettings({ activeBagId: 'b' });
});
afterEach(() => void vi.unstubAllGlobals());

/** Facts are given as if already made, because the course isn't on this phone. */
async function play(count = made.length): Promise<void> {
  for (const r of made.slice(0, count)) {
    await db.rounds.put(r.round);
    await db.roundEvents.bulkPut(r.events);
  }
  const { takeStock } = await import('../src/store/makeFacts.ts');
  const { rounds } = await takeStock();
  await db.roundFacts.bulkPut(rounds.map((s) => ({ id: s.id, madeFrom: s.madeFrom, facts: { ...made.find((r) => r.round.id === s.id)!.facts, madeFrom: s.madeFrom } })));
}

describe('what has been learned, kept on the phone', () => {
  it('is worked out once, and again only when a round, the bag or a range session changes', async () => {
    await play(4);
    const { learnAgain } = await open();
    await learnAgain('b');
    const first = kept()!;
    expect(first.learned.records.length).toBeGreaterThan(3);
    await learnAgain('b');
    expect(kept()).toEqual(first);
    await play(6);
    await learnAgain('b');
    const second = kept()!;
    expect(second.key).not.toBe(first.key);
    const list = await bagClubs('b');
    await saveClubs('b', list.map((c, i) => ({ ...c, order: list.length - i })));
    await learnAgain('b');
    expect(kept()!.key).toBe(second.key);
    await saveClubs('b', [{ ...list[0]!, carry: { metres: 190, estimate: false } }]);
    await learnAgain('b');
    expect(kept()!.key).not.toBe(second.key);
  });
  it('is left alone during a competition', async () => {
    await play(4);
    await db.rounds.put({ ...made[0]!.round, id: 'now', competition: true, finishedAt: null });
    const { learnAgain } = await open();
    await learnAgain('b');
    expect(kept()).toBeNull();
  });
  it('something odd in its place is thrown out', async () => {
    store.setItem('learned', '{"key":"x","learned":7}');
    const { learnAgain } = await open();
    await play(1);
    await learnAgain('b');
    expect(kept()!.learned).toMatchObject({ bagId: 'b', suggestions: [] });
  });
  it('with no shots to go by there is none, and none stays behind', async () => {
    const { learnAgain } = await open();
    await learnAgain('b');
    expect(kept()).toBeNull();
    await play(4);
    await learnAgain('b');
    expect(kept()).not.toBeNull();
    await db.rounds.clear();
    await learnAgain('b');
    expect(kept()).toBeNull();
  });
});

describe('when the phone gets in the way', () => {
  it('shots that are gone are forgotten, even if there was no room to keep what they said', async () => {
    await play(4);
    store.full = true;
    const { learnAgain, showing } = await open();
    await learnAgain('b');
    expect(showing()).not.toBeNull();
    await db.rounds.clear();
    await learnAgain('b');
    expect(showing()).toBeNull();
  });
  it('rounds it couldn’t work out are counted once it can', async () => {
    await play(6);
    const all = await db.roundFacts.toArray();
    await db.roundFacts.bulkDelete(all.slice(0, 4).map((f) => f.id));
    // The phone shuts down whatever makes them, time and again.
    vi.stubGlobal('Worker', class {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      onerror: ((e: { message: string }) => void) | null = null;
      constructor(readonly url: URL) {}
      postMessage(ask: never) {
        if (/stats/.test(this.url.href)) setTimeout(() => this.onerror?.({ message: 'gone' }));
        else void import('../src/store/learnFrom.ts').then((m) => m.learnFrom(...(ask as Parameters<typeof m.learnFrom>))).then((data) => this.onmessage?.({ data }));
      }
      terminate() {}
    });
    const first = await open();
    await first.learnAgain('b');
    const few = kept()!;
    expect(few.learned.records.length).toBeGreaterThan(0);
    // Later on they are made after all.
    await db.roundFacts.bulkPut(all);
    const later = await open();
    await later.learnAgain('b');
    const shots = (l: Learned) => l.records.reduce((n, r) => n + r.shots, 0);
    expect(shots(kept()!.learned)).toBeGreaterThan(shots(few.learned));
  });
  it('the worker gets no shots sent to it, because taking hundreds of rounds apart would hold up the screen', async () => {
    await play(4);
    let sent = '';
    vi.stubGlobal('Worker', class {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      postMessage(ask: never) {
        sent = JSON.stringify(ask);
        void import('../src/store/learnFrom.ts').then((m) => m.learnFrom(...(ask as Parameters<typeof m.learnFrom>))).then((data) => this.onmessage?.({ data }));
      }
      terminate() {}
    });
    const { learnAgain } = await open();
    await learnAgain('b');
    expect(kept()!.learned.records.length).toBeGreaterThan(3);
    expect(sent).toContain(made[0]!.round.id);
    expect(sent).not.toContain('lengthM');
  });
});

describe('their answer', () => {
  const s = { clubId: '3w', size: 'full' as const, fromM: 180, toM: 150.4, shots: 30, unsureM: 2 };
  const wood = async () => (await db.clubs.get('3w'))!;
  it('yes puts the number in the bag as their own, with its roll, and it can be undone', async () => {
    const { putBack, takeSuggestions } = await open();
    await saveClubs('b', [{ ...(await wood()), total: 192 }]);
    const before = await wood();
    await takeSuggestions('b', [s, { ...s, clubId: 'pw', size: 'half', fromM: 67, toM: 61 }]);
    expect(await wood()).toMatchObject({ carry: { metres: 150, estimate: false }, total: 162 });
    expect((await db.clubs.get('pw'))!.half).toEqual({ metres: 61, estimate: false });
    await saveClubs('b', [{ ...(await wood()), shape: 'fade' }]);
    await putBack(before, 'full');
    expect(await wood()).toMatchObject({ carry: before.carry, total: 192, shape: 'fade' });
    expect((await db.clubs.get('pw'))!.half!.metres).toBe(61);
  });
  it('the shots really do say so, and once taken there is nothing more to say', async () => {
    await play();
    const { learnAgain, takeSuggestions } = await open();
    await learnAgain('b');
    const found = kept()!.learned.suggestions;
    expect(found.map((x) => x.clubId)).toEqual(['3w']);
    expect(Math.abs(found[0]!.toM - 150)).toBeLessThan(5);
    await takeSuggestions('b', found);
    await learnAgain('b');
    expect(kept()!.learned.suggestions).toEqual([]);
  }, 30_000);
  it('no keeps it quiet, goes into backups, and can be taken back', async () => {
    await play();
    const { learnAgain, sayNo } = await open();
    await learnAgain('b');
    await sayNo('3w', 'full', Date.UTC(2030, 0, 1));
    await learnAgain('b');
    expect(kept()!.learned.suggestions).toEqual([]);
    const file = parseBackup(JSON.stringify(await makeBackup(new Date())));
    expect(file.settings.noChange).toEqual({ [swingKey('3w', 'full')]: Date.UTC(2030, 0, 1) });
    await Promise.all(db.tables.map((t) => t.clear()));
    await loadBackup(file);
    expect((await getSettings()).noChange).toEqual(file.settings.noChange);
    await sayNo('3w', 'full', null);
    expect((await getSettings()).noChange).toEqual({});
  }, 30_000);
  it('a distance they put in themselves isn’t argued with by shots from before it, as with a new club', async () => {
    await play();
    const { learnAgain, putBack } = await open();
    const suggested = async () => (await learnAgain('b'), kept()!.learned.suggestions.map((x) => x.clubId));
    expect(await suggested()).toEqual(['3w']);
    const before = await wood();
    await saveClubs('b', [{ ...before, carry: { metres: 168, estimate: false } }]);
    expect((await wood()).setAt!.full).toBeGreaterThan(made.at(-1)!.round.finishedAt!);
    expect(await suggested()).toEqual([]);
    const again = parseBackup(JSON.stringify(await makeBackup(new Date()))).clubs.find((c) => c.id === '3w');
    expect(again!.setAt).toEqual((await wood()).setAt);
    // Undone, it is as it was. A new shape or name says nothing about how far it goes.
    await putBack(before, 'full');
    await saveClubs('b', [{ ...(await wood()), shape: 'fade' }]);
    expect(await suggested()).toEqual(['3w']);
  }, 30_000);
  it('the scatter lent to the caddie is never saved with a club', async () => {
    await saveClubs('b', [{ ...(await wood()), scatter: { clubId: '3w', depth: 0.1, side: 0.1, right: 0, bad: 0.1, shots: 20 } }]);
    expect(await wood()).not.toHaveProperty('scatter');
  });
});
