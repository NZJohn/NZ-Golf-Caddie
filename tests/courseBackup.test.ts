import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { CATALOGUE, DEFAULT_SETTINGS, newClub, type Bag, type Club } from '../src/bag/model.ts';
import { usualStrokes } from '../src/caddie/strokes.ts';
import { editId, type Change, type CourseEdit, type MyCourse, type Scorecard } from '../src/course/mine.ts';
import { BACKUP_APP, parseBackup, type Backup } from '../src/store/backup.ts';
import { deleteCard, dropEdits, saveCard, saveEdits, saveMyCourse } from '../src/store/courses.ts';
import { bagClubs, db, getSettings, loadBackup, makeBackup, saveBag, saveSettings } from '../src/store/db.ts';

const W = 'wanaka-golf-club';
const bag: Bag = { id: 'b', name: 'Mine', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 };
const club: Club = { ...newClub('b', CATALOGUE.find((c) => c.key === '7i')!, 0, 'seven', 1), carry: { metres: 130, estimate: false } };
const card = (id: string, updatedAt = 1): Scorecard => ({
  id, courseId: W, loopId: 'all', tee: 'White', colour: 'white', gender: 'men', rating: 69.4, slope: 121, updatedAt,
  holes: [{ number: 1, par: 4, strokeIndex: 7, lengthM: 341.5 }, { number: 2, par: null, strokeIndex: null, lengthM: null }],
});
const edit = (c: Change, updatedAt = 1): CourseEdit => ({ ...c, id: editId(W, c), courseId: W, updatedAt });
const CHANGES: Change[] = [
  { field: 'hole', target: 'user:1', value: { number: 19, line: [[169.1, -44.7], [169.101, -44.701]] } },
  { field: 'hole', target: 'osm:w9', value: null },
  { field: 'number', target: 'osm:w1#3', value: 4 },
  { field: 'line', target: 'osm:w2', value: [[169.1, -44.7], [169.102, -44.7]] },
  { field: 'green', target: 'osm:w2', value: { centre: [169.1, -44.7], front: null, back: null } },
  { field: 'tee', target: 'osm:w2', key: 'white', value: { name: 'White', colour: 'white', point: [169.1, -44.7], accuracyM: 4 } },
  { field: 'shape', target: 'user:2', value: { kind: 'bunker', geometry: { type: 'Polygon', coordinates: [[[169.1, -44.7], [169.1, -44.71], [169.11, -44.7], [169.1, -44.7]]] } } },
];
const star: MyCourse = { id: W, favourite: true, openedAt: 5, updatedAt: 1 };
const good: Backup = {
  app: BACKUP_APP, version: 2, exportedAt: '2026-12-28', bags: [bag], clubs: [club], settings: DEFAULT_SETTINGS,
  scorecards: [card('one')], courseEdits: CHANGES.map((c) => edit(c)), myCourses: [star],
};
const read = (b: unknown) => parseBackup(JSON.stringify(b));
const wipe = () => Promise.all(db.tables.map((t) => t.clear()));
const everything = async () => ({
  bags: await db.bags.toArray(), clubs: await db.clubs.toArray(), cards: await db.scorecards.toArray(), edits: await db.courseEdits.toArray(), stars: await db.myCourses.toArray(),
});
beforeEach(wipe);

describe('reading a backup with course work in it', () => {
  it('gives back exactly what was written', () => expect(read(good)).toEqual(good));
  it('keeps how the player wants the caddie to decide, and drops what makes no sense', () => {
    const strokes = usualStrokes(12);
    const mine = { strategy: 'safe', strokes, favouriteM: 85, targetHandicap: 9 } as const;
    expect(read({ ...good, settings: { ...DEFAULT_SETTINGS, ...mine } }).settings).toMatchObject(mine);
    const { green: _, ...short } = strokes;
    for (const bad of [short, { ...strokes, sand: [[10, 'two'], [20, 3]] }, { ...strokes, tee: [] }, 7]) {
      const got = read({ ...good, settings: { ...DEFAULT_SETTINGS, strategy: 'wild', strokes: bad, favouriteM: -3, targetHandicap: 90 } }).settings;
      expect([got.strategy, got.strokes, got.favouriteM, got.targetHandicap]).toEqual([undefined, undefined, undefined, undefined]);
    }
  });
  it('keeps what the player said about lies and the ground, and drops what makes no sense', () => {
    const lies = { heavyRough: { carry: 0.7, spin: 0.5, spread: 2 } };
    expect(read({ ...good, settings: { ...DEFAULT_SETTINGS, lies, firmness: 'firm' } }).settings).toMatchObject({ lies, firmness: 'firm' });
    const odd = read({ ...good, settings: { ...DEFAULT_SETTINGS, lies: { ...lies, bare: { carry: 0, spin: 1, spread: 1 }, trees: 'thick', moon: lies.heavyRough }, firmness: 'icy' } }).settings;
    expect(odd.lies).toEqual(lies);
    expect(odd.firmness).toBeUndefined();
  });
  it('still reads a version 1 file, whatever else is in it', () => {
    const { scorecards: _s, courseEdits: _e, myCourses: _m, ...rest } = good;
    expect(read({ ...rest, version: 1, scorecards: 'rubbish' })).toEqual({ ...rest, version: 1 });
  });
  it('course work with no clubs is fine, and so are clubs with no course work', () => {
    expect(() => read({ ...good, bags: [], clubs: [] })).not.toThrow();
    expect(() => read({ ...good, scorecards: [], courseEdits: [], myCourses: [] })).not.toThrow();
  });
  it('leaves behind a LINZ key someone has put in the file', () => {
    expect(read({ ...good, settings: { ...DEFAULT_SETTINGS, linzKey: 'c00FAKE', linzKeyAt: 5 } }).settings).toMatchObject({ linzKey: null, linzKeyAt: null });
  });
  const c = card('one');
  const [hole, , number, , green, tee, shape] = good.courseEdits as [CourseEdit, CourseEdit, CourseEdit, CourseEdit, CourseEdit, CourseEdit, CourseEdit];
  it.each<[string, object]>([
    ['no scorecards at all', { scorecards: undefined }],
    ['scorecards that aren’t a list', { scorecards: { 0: c } }],
    ['a par of 40', { scorecards: [{ ...c, holes: [{ number: 1, par: 40, strokeIndex: 1, lengthM: 300 }] }] }],
    ['a par in words', { scorecards: [{ ...c, holes: [{ number: 1, par: 'four', strokeIndex: 1, lengthM: 300 }] }] }],
    ['a card for nobody', { scorecards: [{ ...c, gender: undefined }] }],
    ['a card with no course', { scorecards: [{ ...c, courseId: '' }] }],
    ['one bad card among good ones', { scorecards: [c, card('two'), { ...c, updatedAt: 'today' }] }],
    ['a change to something that can’t be changed', { courseEdits: [{ ...number, field: 'par' }] }],
    ['a change saved under the wrong name', { courseEdits: [{ ...number, id: 'other' }] }],
    ['a green in the wrong place in the file', { courseEdits: [{ ...green, value: { centre: [-44.7, 169.1], front: null, back: null } }] }],
    ['a hole with a one-point line', { courseEdits: [{ ...hole, value: { number: 1, line: [[169, -44]] } }] }],
    ['a tee with no name', { courseEdits: [{ ...tee, value: { ...(tee.value as object), name: 5 } }] }],
    ['a kind of shape nobody has heard of', { courseEdits: [{ ...shape, value: { ...(shape.value as object), kind: 'volcano' } }] }],
    ['a kind of shape that is a trick', { courseEdits: [{ ...shape, value: { ...(shape.value as object), kind: 'constructor' } }] }],
    ['a star that isn’t yes or no', { myCourses: [{ ...star, favourite: 'yes' }] }],
  ])('refuses %s', (_, damage) => expect(() => read({ ...good, ...damage })).toThrow('That backup is damaged, so nothing was imported.'));
});

describe('saving and loading', () => {
  it('a lost phone gets everything back', async () => {
    await db.bags.put(bag);
    await db.clubs.put(club);
    await saveCard(card('one'));
    await saveEdits(W, CHANGES);
    await saveMyCourse(W, { favourite: true });
    await saveSettings({ activeBagId: 'b', units: 'yards' });
    const before = await everything();
    const file = JSON.stringify(await makeBackup(new Date()));
    await wipe();
    expect(await loadBackup(parseBackup(file))).toBe(1 + 1 + 1 + CHANGES.length + 1);
    expect(await everything()).toEqual(before);
    expect((await getSettings()).units).toBe('yards');
    expect(await loadBackup(parseBackup(file))).toBe(0);
  });
  it('the LINZ key is not in the file, and loading one leaves the key on the phone alone', async () => {
    await db.bags.put(bag);
    await db.clubs.put(club);
    await saveSettings({ linzKey: 'c00FAKEFAKEFAKE', linzKeyAt: 7 });
    const file = JSON.stringify(await makeBackup(new Date()));
    expect(file).not.toContain('c00FAKE');
    await loadBackup(parseBackup(file));
    expect(await getSettings()).toMatchObject({ linzKey: 'c00FAKEFAKEFAKE', linzKeyAt: 7 });
    // The same on a phone with no clubs yet, where the file's settings are taken too.
    await db.clubs.clear();
    await loadBackup(parseBackup(file));
    expect(await getSettings()).toMatchObject({ linzKey: 'c00FAKEFAKEFAKE', linzKeyAt: 7 });
  });
  it('downloaded courses are not in the file', async () => {
    await db.packs.put({ id: W, pack: { name: 'BIG' } as never });
    expect(JSON.stringify(await makeBackup(new Date()))).not.toContain('BIG');
  });
  it('the newer copy of each thing wins, whichever side it is on', async () => {
    await db.scorecards.bulkPut([{ ...card('mine', 9), tee: 'New' }, card('theirs', 1)]);
    await db.myCourses.put({ ...star, favourite: false, updatedAt: 9 });
    await db.courseEdits.put(edit({ field: 'number', target: 'x', value: 5 }, 1));
    const n = await loadBackup({
      ...good, bags: [], clubs: [],
      scorecards: [{ ...card('mine', 3), tee: 'Old' }, { ...card('theirs', 3), tee: 'Newer' }, card('extra', 3)],
      courseEdits: [edit({ field: 'number', target: 'x', value: 6 }, 2)],
    });
    expect(n).toBe(3);
    expect(Object.fromEntries((await db.scorecards.toArray()).map((c) => [c.id, c.tee]))).toEqual({ mine: 'New', theirs: 'Newer', extra: 'White' });
    expect((await db.myCourses.get(W))!.favourite).toBe(false);
    expect((await db.courseEdits.toArray()).map((e) => e.value)).toEqual([6]);
  });
  it('a star in the backup comes back even if the course has been opened on the new phone first', async () => {
    await saveMyCourse(W, { favourite: true });
    const file = JSON.stringify(await makeBackup(new Date()));
    await wipe();
    await new Promise((r) => setTimeout(r, 5));
    await saveMyCourse(W, { openedAt: Date.now() });
    const { openedAt } = (await db.myCourses.get(W))!;
    expect(await loadBackup(parseBackup(file))).toBe(1);
    expect(await db.myCourses.get(W)).toMatchObject({ favourite: true, openedAt });
    expect(await loadBackup(parseBackup(file))).toBe(0);
    // One taken off since stays off, however often it has been opened.
    await new Promise((r) => setTimeout(r, 5));
    await saveMyCourse(W, { favourite: false });
    await saveMyCourse(W, { openedAt: Date.now() });
    expect(await loadBackup(parseBackup(file))).toBe(0);
    expect((await db.myCourses.get(W))!.favourite).toBe(false);
  });
  it('two phones that load each other’s backup end up the same', async () => {
    const one = { ...good, scorecards: [card('a', 5), { ...card('b', 9), tee: 'Blue' }], myCourses: [{ ...star, favourite: false, openedAt: 90, updatedAt: 3 }], courseEdits: [edit(CHANGES[2]!, 7)] };
    const two = { ...good, scorecards: [{ ...card('a', 6), tee: 'Red' }, card('b', 2), card('c', 4)], myCourses: [{ ...star, openedAt: 20, updatedAt: 8 }, { ...star, id: 'other' }], courseEdits: [edit({ ...CHANGES[2]!, value: 11 } as Change, 8), edit(CHANGES[5]!, 1)], clubs: [{ ...club, name: 'Seven', carry: { metres: 120, estimate: true }, updatedAt: 9 }] };
    await loadBackup(one);
    await loadBackup(two);
    const first = await everything();
    await wipe();
    await loadBackup(two);
    await loadBackup(one);
    expect(await everything()).toEqual(first);
    expect(first.clubs[0]).toMatchObject({ name: 'Seven', carry: { metres: 130, estimate: false } });
    expect(first.stars[1]).toMatchObject({ favourite: true, openedAt: 90 });
  });
  it('course work alone leaves the clubs here alone, and an empty phone still asks for a bag', async () => {
    const work = { ...good, bags: [], clubs: [] };
    await loadBackup(work);
    expect([await db.bags.count(), (await getSettings()).activeBagId, await db.scorecards.count()]).toEqual([0, null, 1]);
    await wipe();
    await db.bags.put(bag);
    await db.clubs.put(club);
    await saveSettings({ activeBagId: 'b' });
    await loadBackup(work);
    expect([(await bagClubs('b')).length, (await getSettings()).activeBagId]).toEqual([1, 'b']);
  });
  it('a card or change deleted since comes back, as a club does', async () => {
    await saveCard(card('one'));
    await saveEdits(W, CHANGES);
    const file = parseBackup(JSON.stringify(await makeBackup(new Date())));
    await deleteCard('one');
    await dropEdits((await db.courseEdits.toArray()).map((e) => e.id));
    expect(await db.deleted.count()).toBe(1 + CHANGES.length);
    await loadBackup(file);
    expect([await db.scorecards.count(), await db.courseEdits.count(), await db.deleted.count()]).toEqual([1, CHANGES.length, 0]);
  });
  it('if saving fails partway, none of it is loaded', async () => {
    await db.bags.put({ ...bag, name: 'Before' });
    await saveBag('b', { handicap: 10 });
    const before = await everything();
    const stop = () => {
      throw new Error('stop');
    };
    db.myCourses.hook('creating', stop);
    await expect(loadBackup({ ...good, bags: [{ ...bag, updatedAt: Date.now() + 1e6 }] })).rejects.toThrow();
    db.myCourses.hook('creating').unsubscribe(stop);
    expect(await everything()).toEqual(before);
  });
});
