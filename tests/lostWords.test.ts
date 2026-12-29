import { describe, expect, it } from 'vitest';
import type { CaddieCheck, PartLoss, WhereLost } from '../src/stats/lost.ts';
import { sayAgainstSelf, sayCaddieCheck, sayLoss, sayLuck, sayMoreHoles, sayWhereLost } from '../src/stats/lostWords.ts';
import { sayPlayer, sayShots } from '../src/stats/practise.ts';
import { PARTS, type Part } from '../src/stats/types.ts';

const loss = (part: Part, lost: number, more: Partial<PartLoss> = {}): PartLoss => ({ part, lost, luck: 1, stands: false, againstSelf: null, changed: null, shots: 100, ...more });
const where = (lost: number[], more: Partial<WhereLost> = {}): WhereLost => ({
  target: 18, parts: PARTS.map((p, i) => loss(p, lost[i]!)), worst: [], most: false, practise: [], holesUsed: 180, holesPlayed: 180, noPutt: 0, holesNeeded: 0, unlike: 0, needsToBe: { least: 1, most: 3 }, self: null, ...more,
});
const side = (well: number, shots: number) => ({ well, shots, lost: 0 });
const check = (more: Partial<CaddieCheck>): CaddieCheck => ({ parts: [{ part: 'driving', followed: side(40, 80), own: side(20, 40) }], followed: 80, own: 40, saves: 0, says: 'close', needed: 0, ...more });

describe('where shots are lost, in words', () => {
  it('names the worst part, and says "most" only when it is', () => {
    expect(sayWhereLost(where([0, 0.4, 2.3, 0.2], { worst: ['short'], most: true }))).toEqual({ title: 'You lose most shots round the green', text: 'About 2.5 shots a round more than an 18 handicapper.' });
    const maybe = sayWhereLost(where([2, 1.8, 0.2, 0], { worst: ['driving'] }));
    expect(maybe.title).toBe('You lose shots off the tee');
    expect(maybe.text).toBe('About 2 shots a round more than an 18 handicapper. Your shots to the green may cost you as much, but that isn’t certain.');
  });
  it('names two or more that can’t be told apart', () => {
    expect(sayWhereLost(where([4, 6.2, 0, 0], { worst: ['driving', 'approach'], target: 5 }))).toEqual({
      title: 'You lose shots off the tee and on the way to the green', text: 'About 4 shots and 6 shots a round more than a 5 handicapper. A poor tee shot makes the next one harder, so start with the tee.',
    });
    expect(sayWhereLost(where([0, 0, 2, 2.1], { worst: ['short', 'putting'] })).text).toBe('Each costs you about 2 shots a round more than an 18 handicapper. A poor chip leaves a longer putt, so work on both.');
    expect(sayWhereLost(where([2, 0, 0, 2.1], { worst: ['putting', 'driving'] })).text).toContain('too close to say which is worse');
    const all = sayWhereLost(where([4, 6, 3, 3], { worst: ['driving', 'approach', 'short', 'putting'], target: 0 }));
    expect(all).toEqual({ title: 'You lose shots in most parts', text: 'Off the tee, on the way to the green, round the green and with the putter, it takes you clearly more shots than a scratch player. No one of them is clearly the worst.' });
  });
  it('says so when the holes that count aren’t like the rest', () => {
    const said = sayWhereLost(where([0, -7, 0, 1], { holesUsed: 90, unlike: 6.2 }));
    expect(said.title).toBe('Not enough of your holes count');
    expect(said.text).toContain('The 90 that do went about 6 shots a round better than your usual, so they can’t say where your shots go.');
  });
  it('says so when nothing stands out', () => {
    expect(sayWhereLost(where([-1, 0.1, -0.4, 0.2]))).toEqual({ title: 'No part stands out', text: 'Nothing costs you more than it costs an 18 handicapper.' });
    expect(sayWhereLost(where([-1, 1.4, 0, 0])).text).toBe('Your shots to the green cost about 1.5 shots a round more than an 18 handicapper’s, the most of the four. That could still be luck, or our figures being out.');
    expect(sayWhereLost(where([0, 0, 0, 0.6])).text).toMatch(/^Your putting costs about half a shot a round more/);
  });
  it('says how many holes there are, and how to get more', () => {
    expect(sayWhereLost(where([9, 0, 0, 0], { holesUsed: 20, holesNeeded: 34 })).title).toBe('20 of 54 holes so far');
    expect(sayWhereLost(where([0, 0, 0, 0], { holesUsed: 0, holesNeeded: 54 })).title).toBe('No holes to go by so far');
    expect(sayMoreHoles(where([0, 0, 0, 0]))).toBeNull();
    expect(sayMoreHoles(where([0, 0, 0, 0], { holesUsed: 100, noPutt: 60 }))).toBe('60 more holes would count if you had marked your first putt as well.');
    expect(sayMoreHoles(where([0, 0, 0, 0], { holesUsed: 100, noPutt: 1 }))).toMatch(/^1 more hole would/);
    expect(sayMoreHoles(where([0, 0, 0, 0], { holesUsed: 100 }))).toMatch(/^The other 80 holes/);
  });
  it('rounds to half a shot, because it isn’t known any better', () => {
    expect([1.6, 0.6, 0.2, -0.1, -0.5, -2.2].map(sayLoss)).toEqual(['1.5 more', 'Half a shot more', 'Level', 'Level', 'Half a shot fewer', '2 fewer']);
    expect([0.1, 0.8, 2.4].map(sayLuck)).toEqual(['Give or take half a shot', 'Give or take 1 shot', 'Give or take 2.5 shots']);
    expect(sayShots(0.1)).toBe('next to nothing');
    expect(sayAgainstSelf(loss('short', 0, { againstSelf: 1.4 }))).toBe('No clear change');
    expect(sayAgainstSelf(loss('short', 0, { againstSelf: 1.4, changed: 'worse' }))).toBe('1.5 worse');
    expect(sayAgainstSelf(loss('short', 0, { againstSelf: -2, changed: 'better' }))).toBe('2 better');
    expect([0, 8, 11, 12, 18, 18.4, -2].map(sayPlayer)).toEqual(['a scratch player', 'an 8 handicapper', 'an 11 handicapper', 'a 12 handicapper', 'an 18 handicapper', 'an 18 handicapper', 'a +2 handicapper']);
  });
});

describe('the caddie’s club or theirs, in words', () => {
  it('says as much about their own choice as about the caddie’s', () => {
    expect(sayCaddieCheck(check({}))).toEqual({ title: 'Nothing much between them', text: 'Over 120 shots, your own choices have done about as well as the caddie’s. Any difference could be luck.' });
    expect(sayCaddieCheck(check({ says: 'caddie', saves: 0.1 }))).toMatchObject({ title: 'The caddie’s club has done a bit better', text: expect.stringContaining('about 1 shot in every 10,') as string });
    expect(sayCaddieCheck(check({ says: 'own', saves: -0.06 }))).toMatchObject({ title: 'Your own choice has done better', text: expect.stringContaining('about 1 shot in every 15,') as string });
  });
  it('waits for enough of both, without sending anyone after them', () => {
    expect(sayCaddieCheck(null).title).toBe('No shots to go by yet');
    expect(sayCaddieCheck(check({ says: 'few', own: 4, needed: 26 })).text).toBe('It takes 26 more shots with a club you chose yourself before the two can be compared. There’s no need to go looking for them.');
    expect(sayCaddieCheck(check({ says: 'few', followed: 29, own: 60, needed: 1 })).text).toMatch(/^It takes 1 more shot with the caddie’s club /);
    expect(sayCaddieCheck(check({ says: 'few', saves: null })).text).toContain('the same kinds of shot');
  });
});
