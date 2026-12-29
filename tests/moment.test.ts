import { describe, expect, it } from 'vitest';
import { nth, stepOf, type Now } from '../src/round/moment.ts';

const NOW: Now = {
  paused: false, placing: null, practice: null, done: null, hole: 1, next: 2, shots: 0, provisional: false, waiting: null, finding: false, toTee: null, still: false, lost: false, near: false,
  putting: false, putted: false, knows: false,
};
const at = (now: Partial<Now>) => {
  const s = stepOf({ ...NOW, ...now });
  return [s.line, s.label, s.act, ...(s.quiet ? ['quiet'] : []), ...(s.holed ? ['holed'] : [])];
};

describe('the next step on a hole', () => {
  it('goes from the tee to the next tee', () => {
    expect(at({ toTee: '85 m, straight ahead' })).toEqual(['Walk to the tee. It’s 85 m, straight ahead.', 'Mark shot 1', 'mark', 'quiet']);
    expect(at({})).toEqual(['Ball on the tee? Tap Mark shot, then hit.', 'Mark shot 1', 'mark']);
    expect(at({ shots: 1, still: true })).toEqual(['Hit it, then walk to your ball.', 'Mark shot 2', 'mark', 'quiet']);
    expect(at({ shots: 1 })).toEqual(['At your ball? Tap Mark shot, then hit.', 'Mark shot 2', 'mark']);
    expect(at({ shots: 2, near: true, putting: true })).toEqual(['Putt until it drops, then tap In the hole.', 'Mark putt', 'mark', 'holed']);
    expect(at({ shots: 3, near: true, putting: true, putted: true, still: true })).toEqual(['Did it drop? Tap In the hole. If not, putt again.', 'Mark putt', 'mark', 'holed']);
    expect(at({ shots: 3, done: 'scored' })).toEqual(['Hole 1 is done. Now walk to the 2nd tee.', 'Go to hole 2', 'next']);
    expect(at({ shots: 3, done: 'scored', next: null, hole: 18 })).toEqual(['Hole 18 is done. That was the last one.', 'Finish the round', 'finish']);
  });
  it('has the player say where the ball is when nothing else can', () => {
    expect(at({ shots: 1, still: true, lost: true })).toEqual(['Hit it. Then show the app where your ball is.', 'Put ball on map', 'place']);
    // But on the green the hole can be finished, wherever the phone is.
    expect(at({ shots: 2, still: true, lost: true, near: true, putting: true, putted: true })).toContain('holed');
    // A GPS that is on its way is worth a moment.
    expect(at({ shots: 1, lost: true, finding: true })[0]).toBe('Finding you. Stand at your ball.');
  });
  it('keeps Mark shot for a chip beside the flag, with In the hole next to it', () => {
    expect(at({ shots: 2, near: true })).toEqual(['Once it drops, tap In the hole.', 'Mark shot 3', 'mark', 'holed']);
  });
  it('uses fewer words for someone who has marked plenty', () => {
    expect(at({ knows: true })[0]).toBe('Tap Mark shot, then hit.');
    expect(at({ knows: true, shots: 2, near: true, putting: true })[0]).toBe('Tap In the hole when it drops.');
  });
  it('puts first what has to be finished first', () => {
    expect(at({ placing: 'mark', shots: 1, putting: true })).toEqual(['Tap the map where your ball is, or drag the dot there.', 'Mark putt here', 'put']);
    expect(at({ paused: true, shots: 1 })).toEqual(['Tap Carry on when you’re ready to play.', 'Carry on', 'resume']);
    expect(at({ provisional: true, shots: 1, still: true, lost: true })).toEqual(['Tap Mark provisional, then hit it.', 'Mark provisional', 'mark']);
    expect(at({ waiting: 'long' })[1]).toBe('Finding you…');
    expect(at({ done: 'skipped', hole: 3, next: 4 })[0]).toBe('You skipped hole 3. Now walk to the 4th tee.');
  });
  it('knows what practice does by itself', () => {
    const practice = { penalty: null, onGreen: false, walking: false };
    expect(at({ practice })).toEqual(['Tap Hit it, and see where the ball goes.', 'Hit it', 'mark']);
    expect(at({ practice: { ...practice, penalty: 'water' }, shots: 1 }).slice(1)).toEqual(['Take a drop', 'instead']);
    expect(at({ practice: { ...practice, onGreen: true }, shots: 2 }).slice(1)).toEqual(['Putt out', 'instead']);
    expect(at({ practice, done: 'scored', shots: 3 })).toEqual(['Hole 1 is done. On to the next one.', 'Go to hole 2', 'next']);
  });
  it('always names the button it means', () => {
    for (const shots of [0, 1, 3]) for (const near of [false, true]) for (const putting of [false, true]) for (const still of [false, true]) for (const lost of [false, true]) for (const knows of [false, true]) {
      const s = stepOf({ ...NOW, shots, near: near || putting, putting, still, lost, knows });
      const named = /[Tt]ap (Mark shot|In the hole)/.exec(s.line)?.[1];
      if (named) expect([s.label, s.holed ? 'In the hole' : ''].some((b) => b.startsWith(named)), s.line).toBe(true);
      expect(s.line.length).toBeLessThan(52);
    }
  });
  it('counts tees', () => expect([1, 2, 3, 4, 11, 12, 13, 18].map(nth)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '18th']));
});
