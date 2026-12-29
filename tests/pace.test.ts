import { describe, expect, it } from 'vitest';
import { pace, sayMinutes, sayPace } from '../src/round/pace.ts';
import { replay } from '../src/round/replay.ts';
import type { Round } from '../src/round/types.ts';
import { aRound, aShot, diary, MINUTE, player, START } from './round.ts';

const four = ['me', 'sam', 'alex', 'kim'].map((p) => player(p));
/** Plays holes at so many minutes each, from the first shot 40 minutes after setting up. */
function played(holes: number, minutes: number, more: Partial<Round> = {}, shot = true) {
  const { events, add } = diary();
  const first = START + 40 * MINUTE;
  if (shot) add({ kind: 'shot', shot: aShot('a', 'h1', { at: first }) }, first);
  for (let h = 1; h <= holes; h++) {
    const at = first + h * minutes * MINUTE;
    add({ kind: 'score', hole: `h${h}`, player: 'me', score: { strokes: 5, putts: 2, penalties: 0, pickedUp: false } }, at);
    if (h < 18) add({ kind: 'goto', hole: `h${h + 1}`, why: 'auto' }, at);
  }
  return { events, add, first, state: () => replay(aRound({ players: four, ...more }), events) };
}
// Four players take 240 minutes for 18 holes with no pars known, so 13 min 20 s a hole.
const EACH = 240 / 18;

describe('pace of play', () => {
  it('is on pace at the usual pace, and finishes in the usual time', () => {
    const r = played(9, EACH);
    const now = r.first + 9 * EACH * MINUTE;
    const p = pace(r.state(), now);
    expect(p.startedAt).toBe(r.first);
    expect(p.round).toBeCloseTo(120, 5);
    expect(p.usualSoFar).toBeCloseTo(120, 5);
    expect(p.usualRound).toBeCloseTo(240, 5);
    expect(p.behind).toBeCloseTo(0, 5);
    expect((p.finish! - r.first) / MINUTE).toBeCloseTo(240, 5);
    expect(sayPace(p)).toBe('About on pace');
  });
  it('falls behind on a slow hole only once it goes over its time', () => {
    const r = played(3, EACH);
    const at = r.first + 3 * EACH * MINUTE;
    expect(pace(r.state(), at + 10 * MINUTE)).toMatchObject({ hole: 10 });
    expect(pace(r.state(), at + 10 * MINUTE).behind).toBeCloseTo(0, 5);
    expect(pace(r.state(), at + 25 * MINUTE).behind).toBeCloseTo(25 - EACH, 5);
    expect(sayPace(pace(r.state(), at + 25 * MINUTE))).toBe('12\u00a0min behind');
  });
  it("trusts this round's own pace more as it goes on", () => {
    const slow = EACH * 1.5;
    const finish = (holes: number) => {
      const r = played(holes, slow);
      return (pace(r.state(), r.first + holes * slow * MINUTE).finish! - r.first) / MINUTE;
    };
    expect(finish(1)).toBeGreaterThan(240);
    expect(finish(1)).toBeLessThan(320);
    expect(finish(12)).toBeGreaterThan(345);
    expect(finish(12)).toBeLessThan(360);
  });
  it('leaves lunch out', () => {
    const r = played(9, EACH);
    const turn = r.first + 9 * EACH * MINUTE;
    r.add({ kind: 'pause' }, turn);
    expect(pace(r.state(), turn + 20 * MINUTE)).toMatchObject({ hole: 0 });
    r.add({ kind: 'resume' }, turn + 30 * MINUTE);
    const p = pace(r.state(), turn + 35 * MINUTE);
    expect(p.hole).toBeCloseTo(5, 5);
    expect(p.round).toBeCloseTo(125, 5);
    expect(p.behind).toBeCloseTo(0, 5);
  });
  it("doesn't count the morning before the first tee when no shots are marked", () => {
    const r = played(2, EACH, { startedAt: START - 300 * MINUTE }, false);
    const p = pace(r.state(), r.first + 2 * EACH * MINUTE);
    expect(p.round).toBeCloseTo(3 * EACH, 5);
    const none = played(0, EACH, { startedAt: START - 300 * MINUTE }, false);
    expect(pace(none.state(), START).behind).toBeLessThan(EACH + 0.01);
  });
  it('adds up two visits to a hole, and drops a skipped one', () => {
    const { events, add } = diary();
    add({ kind: 'shot', shot: aShot('a', 'h1', { at: START }) }, START);
    add({ kind: 'goto', hole: 'h2', why: 'player' }, START + 4 * MINUTE);
    add({ kind: 'goto', hole: 'h1', why: 'player' }, START + 5 * MINUTE);
    const s = replay(aRound({ players: four }), events);
    expect(pace(s, START + 8 * MINUTE).hole).toBeCloseTo(7, 5);
    add({ kind: 'goto', hole: 'h2', why: 'skip' }, START + 8 * MINUTE);
    const p = pace(replay(aRound({ players: four }), events), START + 8 * MINUTE);
    expect(p.usualSoFar).toBe(0);
  });
  it('stops at the end, and has no finish to give once every hole is done', () => {
    const r = played(18, EACH);
    const end = r.first + 240 * MINUTE;
    expect(pace(r.state(), end).finish).toBeNull();
    r.add({ kind: 'finish' }, end);
    expect(pace(r.state(), end + 999 * MINUTE)).toMatchObject({ finish: null });
    expect(pace(r.state(), end + 999 * MINUTE).round).toBeCloseTo(240, 5);
  });
  it('is quicker for fewer players', () => {
    expect(pace(replay(aRound(), []), START).usualRound).toBeCloseTo(165, 5);
  });
  it('speaks plainly', () => {
    expect([0, 45, 60, 125].map(sayMinutes)).toEqual(['0\u00a0min', '45\u00a0min', '1\u00a0h', '2\u00a0h 5\u00a0min']);
    expect(sayPace({ behind: -8.4 })).toBe('8\u00a0min ahead');
  });
});
