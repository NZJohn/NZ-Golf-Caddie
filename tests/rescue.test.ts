/** The crash screen is on its own on purpose, so what it shares with the app is held together here. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { BACKUP_APP, BACKUP_VERSION, parseBackup } from '../src/store/backup.ts';
import { DATABASE } from '../src/store/db.ts';
import { DEFAULT_SETTINGS } from '../src/bag/model.ts';
import { courseBag } from '../e2e/bag.ts';
import { roundOf } from '../e2e/play-steps.ts';

const code = readFileSync(new URL('../src/rescue.ts', import.meta.url), 'utf8');

it('knows the same database, kind of file and tables as the app', () => {
  expect(DATABASE).toBe('golf-caddie');
  expect(code).toContain(`FIRST = '${DATABASE}'`);
  expect(code).toContain(`app: '${BACKUP_APP}', version: ${BACKUP_VERSION}, rescued: true`);
  // Every list that a backup has.
  const lists = /LISTS = \[([^\]]+)\]/.exec(code)![1]!;
  for (const list of ['bags', 'clubs', 'scorecards', 'courseEdits', 'myCourses', 'rounds', 'roundEvents', 'ranges']) expect(lists).toContain(`'${list}'`);
  const store = (file: string) => readFileSync(new URL(`../src/store/${file}`, import.meta.url), 'utf8');
  expect(store('held.ts')).toContain("KEY = 'golf-caddie-tap-'");
  expect(store('aside.ts')).toContain("KEY = 'golf-caddie-aside'");
  expect(store('db.ts')).toContain("getItem('golf-caddie-database')");
});

it('uses nothing of the app’s, so that it works when the app doesn’t', () => {
  expect(code).not.toMatch(/^\s*(import|export)\b/m);
});

const bag = { id: 'bag', name: 'My bag', handicap: null, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 1 };
const file = (more: object) =>
  JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, rescued: true, exportedAt: 'now', bags: [bag], clubs: courseBag(), settings: DEFAULT_SETTINGS, scorecards: [], courseEdits: [], myCourses: [], rounds: [], roundEvents: [], ranges: [], ...more });

it('a file from it loads with everything sound in it, and says how much wasn’t', () => {
  const good = roundOf('good');
  const finish = { kind: 'finish', id: 'f', roundId: 'good', n: 1, at: 1 };
  const got = parseBackup(file({
    rounds: [good, roundOf('bad', { players: [] }), 'nonsense'],
    // One from a round that couldn't be read, one twice, and one with another's number.
    roundEvents: [finish, { ...finish, id: 'g', roundId: 'bad' }, finish, { ...finish, id: 'h' }, { ...finish, id: 'i', n: 2, kind: 'dance' }],
    clubs: [...courseBag(), { ...courseBag()[0], id: 'lost', bagId: 'gone' }],
  }));
  expect(got.rounds).toEqual([good]);
  expect(got.roundEvents).toEqual([finish]);
  expect(got.clubs).toHaveLength(courseBag().length);
  expect(got.lost).toBe(2 + 4 + 1);
  expect(parseBackup(file({})).lost).toBe(0);
});
it('an ordinary backup with something wrong in it is still turned down', () => {
  expect(() => parseBackup(file({ rounds: ['nonsense'] }).replace('"rescued":true,', ''))).toThrow(/damaged/);
});
