import { describe, expect, it } from 'vitest';
import type { Bag, Club } from '../src/bag/model.ts';
import { curveAt, oneShot, patternOf } from '../src/caddie/spread.ts';
import { onSlope, stanceWords } from '../src/caddie/stance.ts';
import { tuneBag } from '../src/caddie/calculator.ts';
import { chooseShot } from '../src/caddie/caddie.ts';
import { BACKUP_APP, BACKUP_VERSION, parseBackup } from '../src/store/backup.ts';
import { DEFAULT_SETTINGS } from '../src/bag/model.ts';
import { madeUp, mid, question, up } from './caddieHelp.ts';
import { dice } from './round.ts';

const seven = mid.clubs.find((c) => c.id === '7i')!;
const pattern = (club: Partial<Club>, leftHanded?: boolean) => patternOf({ club: { ...seven, ...club }, size: 'full', carryM: 132, handicap: 18, leftHanded, lieSpread: 1, accuracyM: null });

describe('a left-hander is a right-hander in a mirror', () => {
  it.each(['draw', 'fade', 'straight'] as const)('every shot with a usual %s finishes as far the other side', (shape) => {
    const [right, left] = [pattern({ shape }, false), pattern({ shape }, true)];
    const next = dice(4);
    for (let i = 0; i < 200; i++) {
      const [a, b, c, d] = [next(), next(), next(), next()];
      const feed = (...n: number[]) => () => n.shift()!;
      const one = oneShot(right, feed(a, b, c, d));
      const other = oneShot(left, feed(a, 1 - b, c, d));
      expect(other[0]).toBeCloseTo(one[0], 6);
      expect(other[1]).toBeCloseTo(-one[1], 6);
    }
    expect(curveAt(left.shape, 132, 0.4)).toBeCloseTo(-curveAt(right.shape, 132, 0.4), 9);
  });
  it('a miss to the left is to the left for everyone', () => {
    expect(pattern({ miss: 'left' }, true).pull).toEqual(pattern({ miss: 'left' }).pull);
  });
  it('nobody who hasn’t said is taken for one', () => {
    expect(pattern({ shape: 'draw' })).toEqual(pattern({ shape: 'draw' }, false));
  });
});

describe('on a side slope', () => {
  const s = { upPct: 0, rightPct: 9 };
  it('the ball goes to the low side for both, from above the feet of one and below the feet of the other', () => {
    expect(onSlope({ ballSpeedMph: 100, launchDeg: 18, spinRpm: 6000 }, s).startDeg).toBeLessThan(0);
    expect(stanceWords(s, true)).toEqual(['Side slope, about 9%. The ball is below your feet, and tends to go left.']);
    expect(stanceWords({ upPct: 0, rightPct: -9 }, true)).toEqual(['Side slope, about 9%. The ball is above your feet, and tends to go right.']);
  });
});

it('the caddie is told which hand', () => {
  const { course, hole, scene } = madeUp(230);
  const best = (shape: Club['shape'], leftHanded: boolean) => {
    const clubs = mid.clubs.filter((c) => c.id === '7i').map((c) => ({ ...c, shape }));
    const bag: Bag = { ...mid.bag, leftHanded };
    return chooseShot(question(course, null, hole, scene, up(100), { target: up(230), picked: true, who: { bag, clubs, tuned: [] } }), scene, bag, tuneBag(bag, clubs))!.best;
  };
  const [right, left] = [best('draw', false), best('draw', true)];
  expect(left.lands).not.toEqual(right.lands);
  expect(best('straight', true).lands).toEqual(best('straight', false).lands);
});

it('a backup holds which hand, and one that says something silly is turned down', () => {
  const file = (leftHanded: unknown) => JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: '', bags: [{ ...mid.bag, leftHanded }], clubs: [], settings: DEFAULT_SETTINGS, scorecards: [], courseEdits: [], myCourses: [], rounds: [], roundEvents: [], ranges: [] });
  expect(parseBackup(file(true)).bags[0]!.leftHanded).toBe(true);
  expect(parseBackup(file(undefined)).bags[0]!.leftHanded).toBeUndefined();
  expect(() => parseBackup(file('yes'))).toThrow('damaged');
});
