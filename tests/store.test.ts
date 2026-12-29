import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { refreshEstimates, startingPartSwings } from '../src/bag/estimate.ts';
import { CATALOGUE, DEFAULT_SETTINGS, newClub, shortName, type Bag, type Club } from '../src/bag/model.ts';
import type { Answer, Conditions } from '../src/caddie/calculator.ts';
import { aimWords, finishWords, reasonWords } from '../src/caddie/words.ts';
import { BACKUP_APP, mergeClub, newerOnly, parseBackup, type Backup } from '../src/store/backup.ts';
import { bagClubs, db, deleteClub, getSettings, loadBackup, saveBag, saveClubs, saveSettings, undeleteClub } from '../src/store/db.ts';
import { UNITS } from '../src/ui/units.ts';

const make = (key: string, carry: Club['carry'] = null): Club => ({
  ...newClub('b', CATALOGUE.find((c) => c.key === key)!, 0, key, 1),
  carry,
});
const sure = (metres: number) => ({ metres, estimate: false });
const bag: Bag = { id: 'b', name: 'Mine', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 };

describe('estimates in the bag', () => {
  it('fills the gaps, marks them, and leaves confirmed numbers alone', () => {
    const out = refreshEstimates([make('driver', sure(200)), make('6i'), make('7i', sure(130)), startingPartSwings(make('pw')), make('putter')]);
    expect(out[0]!.carry).toEqual(sure(200));
    expect(out[2]!.carry).toEqual(sure(130));
    expect(out[1]!.carry!.estimate).toBe(true);
    expect(out[1]!.carry!.metres).toBeGreaterThan(130);
    expect(out[3]!.threeQuarter!.metres).toBeLessThan(out[3]!.carry!.metres);
    expect(out[3]!.half!.metres).toBeLessThan(out[3]!.threeQuarter!.metres);
    expect(out[4]!.carry).toBeNull();
  });
  it('follows when a confirmed number changes, and settles', () => {
    const first = refreshEstimates([make('7i', sure(130)), make('8i')]);
    const second = refreshEstimates([{ ...first[0]!, carry: sure(150) }, first[1]!]);
    expect(second[1]!.carry!.metres).toBeGreaterThan(first[1]!.carry!.metres);
    expect(refreshEstimates(second)[1]).toBe(second[1]);
  });
  it('changes nothing when nothing is confirmed', () => {
    const clubs = [make('7i', { metres: 125, estimate: true }), make('8i')];
    expect(refreshEstimates(clubs)).toEqual(clubs);
  });
  it('shortens names for charts', () => {
    expect(shortName({ name: '7-iron' })).toBe('7i');
    expect(shortName({ name: 'Old Faithful' })).toBe('Old');
  });
});

describe('words', () => {
  const m = UNITS.metres;
  const c = { distance: 128, height: 6, windKmh: 15, windFromDeg: 0 } as Conditions;
  const a = { playsLike: { total: 141, elevation: 6, wind: 7, air: 0 } } as Answer;
  it('explains the number', () => {
    expect(reasonWords(a, c, m)).toBe('Uphill 6\u00a0m and into the wind.');
    expect(reasonWords(a, { ...c, height: 0, windKmh: 0 }, m)).toBe('Level, with no wind.');
    expect(reasonWords(a, { ...c, height: -4, windKmh: 0 }, m)).toBe('Downhill 4\u00a0m.');
  });
  it('aims against the drift', () => {
    expect(aimWords(4.2, m)).toBe('Aim 4\u00a0m left');
    expect(aimWords(-4.2, m)).toBe('Aim 4\u00a0m right');
    expect(aimWords(0.3, m)).toBe('Aim straight at it');
  });
  it('says where it finishes', () => {
    expect(finishWords(-9, m)).toBe('9\u00a0m short');
    expect(finishWords(100, UNITS.yards)).toBe('109\u00a0yd past');
    expect(finishWords(0.2, m)).toBe('right on it');
  });
});

describe('backup', () => {
  const good = { app: BACKUP_APP, version: 1, exportedAt: '2026-01-01', bags: [bag], clubs: [make('7i', sure(130))], settings: DEFAULT_SETTINGS };
  it('reads back what it wrote', () => expect(parseBackup(JSON.stringify(good))).toEqual(good));
  it.each([
    ['not JSON', 'hello', /isn’t a backup/],
    ['another app', JSON.stringify({ app: 'other' }), /isn’t a backup/],
    ['a newer version', JSON.stringify({ ...good, version: 99 }), /newer version/],
    ['a broken club', JSON.stringify({ ...good, clubs: [{ ...good.clubs[0], carry: { metres: 'far' } }] }), /damaged/],
    ['no version', JSON.stringify({ ...good, version: undefined }), /damaged/],
    ['launch numbers that aren’t numbers', JSON.stringify({ ...good, clubs: [{ ...good.clubs[0], monitor: { launchDeg: 'abc' } }] }), /damaged/],
    ['an impossible temperature', JSON.stringify({ ...good, bags: [{ ...bag, measuredTempC: -300 }] }), /damaged/],
    ['a club from no bag', JSON.stringify({ ...good, bags: [] }), /damaged/],
  ])('refuses %s', (_, text, message) => expect(() => parseBackup(text)).toThrow(message));
  it('reads back a bag whose guesses are wild because one ball speed was mistyped', () => {
    const lob = { ...make('lw'), monitor: { ballSpeedMph: 210, launchDeg: 30, spinRpm: 2000 } };
    const clubs = refreshEstimates([make('driver'), make('3w'), lob]);
    expect(clubs[0]!.carry!.metres).toBeGreaterThan(500);
    expect(parseBackup(JSON.stringify({ ...good, clubs })).clubs).toEqual(clubs);
  });
  it('only takes what is new or newer', () => {
    const at = (id: string, updatedAt: number) => ({ id, updatedAt });
    expect(newerOnly([at('a', 5), at('b', 5)], [at('a', 4), at('b', 6), at('c', 1)])).toEqual([at('b', 6), at('c', 1)]);
  });
  it('swaps odd settings for the usual ones and still loads', () => {
    expect(parseBackup(JSON.stringify({ ...good, settings: { units: 'furlongs', theme: 'dark' } })).settings).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark' });
  });
  it('never lets a guess replace a confirmed distance, whichever is newer', () => {
    const mine = { ...make('8i', sure(118)), updatedAt: 5 };
    const guess = { ...make('8i', { metres: 131, estimate: true }), name: 'Renamed', updatedAt: 9 };
    expect(mergeClub(mine, guess)).toMatchObject({ name: 'Renamed', carry: sure(118) });
    expect(mergeClub(guess, mine)).toMatchObject({ name: 'Renamed', carry: sure(118) });
    expect(mergeClub(mine, { ...guess, carry: sure(125) }).carry).toEqual(sure(125));
  });
});

describe('clubs kept on the phone', () => {
  const on = (key: string, carry: Club['carry'] = null): Club => ({ ...make(key, carry), id: key });
  const carries = async () => Object.fromEntries((await bagClubs('b')).map((c) => [c.id, c.carry]));
  beforeEach(async () => {
    await Promise.all([db.bags.clear(), db.clubs.clear(), db.settings.clear(), db.deleted.clear()]);
  });

  it('re-does the guesses when a club they came from is deleted or put back', async () => {
    await db.bags.put(bag);
    await saveClubs('b', [on('driver', sure(200)), on('7i', sure(130)), on('pw', sure(60)), on('sw')]);
    const wrong = (await carries()).sw!.metres;
    const pw = (await bagClubs('b')).find((c) => c.id === 'pw')!;
    await deleteClub(pw);
    expect((await carries()).sw!.metres).toBeGreaterThan(wrong + 15);
    await undeleteClub(pw);
    expect((await carries()).sw!.metres).toBe(wrong);
  });
  it('keeps a distance confirmed on one copy when a later backup from another copy only guesses it', async () => {
    await db.bags.put(bag);
    await saveClubs('b', [on('7i', sure(130)), on('8i')]);
    const start = await bagClubs('b');
    while (Date.now() <= start[0]!.updatedAt); // both saves can fall in the same millisecond here, and never do in anyone's hand
    await saveClubs('b', [{ ...start[0]!, carry: sure(140) }]); // the other copy, later
    const other = { app: BACKUP_APP, version: 1, exportedAt: '', bags: [bag], clubs: await bagClubs('b'), settings: DEFAULT_SETTINGS } satisfies Backup;
    await db.clubs.bulkPut([start[0]!, { ...start[1]!, carry: sure(118), updatedAt: start[1]!.updatedAt }]);
    await loadBackup(other);
    expect(await carries()).toEqual({ '7i': sure(140), '8i': sure(118) });
  });
  it('does not call clubs newer because they moved in the list', async () => {
    await db.bags.put(bag);
    await saveClubs('b', [on('7i', sure(130)), on('8i', sure(120))]);
    const start = await bagClubs('b');
    await saveClubs('b', start.map((c, i) => ({ ...c, order: 5 - i })));
    expect((await bagClubs('b')).map((c) => [c.id, c.updatedAt])).toEqual([['8i', start[1]!.updatedAt], ['7i', start[0]!.updatedAt]]);
  });
  it('never puts a club back into a bag that has gone', async () => {
    await undeleteClub(on('7i', sure(130)));
    await saveClubs('b', [on('8i', sure(120))]);
    expect(await db.clubs.count()).toBe(0);
  });
  it('becomes the backup when the phone has no clubs yet', async () => {
    await db.bags.put({ ...bag, id: 'empty', updatedAt: 99 });
    await db.deleted.put({ id: '7i', table: 'clubs', at: 1 });
    await loadBackup({ app: BACKUP_APP, version: 1, exportedAt: '', bags: [bag], clubs: [on('7i', sure(130))], settings: { ...DEFAULT_SETTINGS, units: 'yards', activeBagId: 'b', lastBackupAt: 5 } });
    expect((await db.bags.toArray()).map((b) => b.id)).toEqual(['b']);
    expect(await getSettings()).toMatchObject({ units: 'yards', activeBagId: 'b', lastBackupAt: null });
    expect(await db.deleted.count()).toBe(0);
  });
  it('takes the carry from a ball speed, and counts it as known for the other clubs', async () => {
    await db.bags.put(bag);
    await saveClubs('b', [{ ...on('7i', { metres: 118, estimate: true }), monitor: { ballSpeedMph: 104 } }, on('8i'), { ...on('pw'), half: { metres: 0, estimate: true } }]);
    const [seven, eight, wedge] = await bagClubs('b');
    expect(seven!.carry!.estimate).toBe(false);
    expect(eight!.carry!.metres).toBeLessThan(seven!.carry!.metres);
    expect(wedge!.half!.metres).toBeLessThan(wedge!.carry!.metres);
    await saveBag('b', { measuredAltitudeM: 1000 });
    expect((await bagClubs('b'))[0]!.carry!.metres).not.toBe(seven!.carry!.metres);
  });
});

it('a change that can’t be saved is heard about even when nobody waits for it', async () => {
  await db.bags.put(bag);
  const heard: unknown[] = [];
  const listen = (e: unknown) => heard.push((e as Error).message);
  process.on('unhandledRejection', listen);
  const full = () => {
    throw new Error('full');
  };
  const hooks = [db.settings.hook('creating'), db.settings.hook('updating'), db.bags.hook('updating'), db.clubs.hook('creating')];
  for (const h of hooks) h.subscribe(full as never);
  void saveSettings({ units: 'yards' });
  void saveBag('b', { name: 'New' });
  void saveClubs('b', [{ ...make('7i'), id: 'another' }]);
  await vi.waitFor(() => expect(heard).toHaveLength(3));
  for (const h of hooks) h.unsubscribe(full as never);
  process.off('unhandledRejection', listen);
});
