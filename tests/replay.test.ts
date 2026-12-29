import { describe, expect, it } from 'vitest';
import { finishOf, holesLeft, nextHole, shotLength, shotsOn, tally } from '../src/round/holes.ts';
import { replay } from '../src/round/replay.ts';
import type { EventBody, HoleScore, RoundEvent } from '../src/round/types.ts';
import { aRound, aShot, diary, dice, MINUTE, north, player, START } from './round.ts';

const score = (strokes: number): HoleScore => ({ strokes, putts: 2, penalties: 0, pickedUp: false });
const ids = (r: { shots: { id: string }[] }) => r.shots.map((s) => s.id);

describe('going through a round', () => {
  it('starts on the first hole with nothing done', () => {
    expect(replay(aRound(), [])).toMatchObject({ hole: 'h1', shots: [], penalties: [], scores: { me: {} }, skipped: [], paused: false, finished: false, lastEvent: null });
    expect(replay(aRound({ holes: [] }), []).hole).toBe('');
  });
  it('keeps shots, scores, pins, notes and wind, each where it belongs', () => {
    const { events, add } = diary();
    add({ kind: 'shot', shot: aShot('a') });
    add({ kind: 'pin', hole: 'h1', pin: { where: 'back' } });
    add({ kind: 'shot', shot: aShot('b') });
    add({ kind: 'shotChange', shot: 'a', change: { clubId: 'driver' } });
    add({ kind: 'note', hole: 'h1', text: 'Miss left' });
    add({ kind: 'wind', wind: { kmh: 20, fromDeg: 270, source: 'player' } });
    add({ kind: 'score', hole: 'h1', player: 'me', score: score(4) });
    const last = add({ kind: 'goto', hole: 'h2', why: 'player' });
    const s = replay(aRound(), events);
    expect(ids(s)).toEqual(['a', 'b']);
    expect(s.shots[0]).toMatchObject({ id: 'a', clubId: 'driver' });
    expect(s).toMatchObject({ hole: 'h2', pins: { h1: { where: 'back' } }, notes: { h1: 'Miss left' }, wind: { kmh: 20 }, scores: { me: { h1: { strokes: 4 } } } });
    expect(s.lastEvent!.id).toBe(last);
    expect(s.moves).toEqual([{ hole: 'h1', at: START }, { hole: 'h2', at: START + 8 * MINUTE }]);
  });
  it('can put a forgotten shot in its place', () => {
    const { events, add } = diary();
    for (const [id, hole] of [['a', 'h1'], ['c', 'h1'], ['x', 'h2']] as const) add({ kind: 'shot', shot: aShot(id, hole) });
    add({ kind: 'shot', shot: aShot('b'), after: 'a' });
    add({ kind: 'shot', shot: aShot('w', 'h2'), after: null });
    add({ kind: 'shot', shot: aShot('z', 'h3'), after: null });
    add({ kind: 'shot', shot: aShot('q', 'h3'), after: 'gone' });
    expect(ids(replay(aRound(), events))).toEqual(['a', 'b', 'c', 'w', 'x', 'z', 'q']);
  });
  it('takes later changes to the players and format, but never turns competition mode off', () => {
    const { events, add } = diary();
    add({ kind: 'score', hole: 'h1', player: 'sam', score: score(6) });
    add({ kind: 'setup', change: { format: 'stableford', players: [player('me'), player('sam')], competition: false } as never });
    const s = replay(aRound({ competition: true }), events);
    expect(s.round).toMatchObject({ format: 'stableford', competition: true });
    expect(s.scores.sam).toEqual({ h1: score(6) });
  });
  it('knows a skipped hole, until something is played on it', () => {
    const { events, add } = diary();
    add({ kind: 'goto', hole: 'h2', why: 'skip' });
    expect(replay(aRound(), events)).toMatchObject({ hole: 'h2', skipped: ['h1'] });
    expect(holesLeft(replay(aRound(), events))).toHaveLength(17);
    add({ kind: 'goto', hole: 'h1', why: 'player' });
    expect(replay(aRound(), events)).toMatchObject({ hole: 'h1', skipped: [] });
  });
  it('adds up the time spent paused', () => {
    const { events, add } = diary();
    add({ kind: 'pause' }, START + 10 * MINUTE);
    expect(replay(aRound(), events)).toMatchObject({ paused: true, pausedMs: 0, pauses: [{ from: START + 10 * MINUTE, to: null }] });
    add({ kind: 'pause' }, START + 15 * MINUTE);
    add({ kind: 'resume' }, START + 25 * MINUTE);
    add({ kind: 'pause' }, START + 60 * MINUTE);
    // The phone's clock went back an hour.
    add({ kind: 'finish' }, START);
    expect(replay(aRound(), events)).toMatchObject({ paused: false, finished: true, pausedMs: 15 * MINUTE });
  });
  it('can be finished, carried on with, and finished again', () => {
    const { events, add } = diary();
    const first = add({ kind: 'finish' });
    expect(replay(aRound(), events)).toMatchObject({ finished: true, round: { finishedAt: START + MINUTE } });
    add({ kind: 'undo', event: first });
    expect(replay(aRound({ finishedAt: START + MINUTE }), events)).toMatchObject({ finished: false, round: { finishedAt: null } });
    add({ kind: 'finish' });
    add({ kind: 'resume' });
    expect(replay(aRound(), events).finished).toBe(false);
  });
});

describe('undo', () => {
  it('goes back one thing at a time, and an undo can be undone', () => {
    const { events, add } = diary();
    const a = add({ kind: 'shot', shot: aShot('a') });
    const b = add({ kind: 'shot', shot: aShot('b') });
    const undoB = add({ kind: 'undo', event: b });
    let s = replay(aRound(), events);
    expect(ids(s)).toEqual(['a']);
    expect(s.lastEvent!.id).toBe(a);
    add({ kind: 'undo', event: a });
    s = replay(aRound(), events);
    expect(ids(s)).toEqual([]);
    expect(s.lastEvent).toBeNull();
    const redo = add({ kind: 'undo', event: undoB });
    expect(ids(replay(aRound(), events))).toEqual(['b']);
    add({ kind: 'undo', event: redo });
    expect(ids(replay(aRound(), events))).toEqual([]);
  });
  it('shrugs off a second tap on Undo', () => {
    const { events, add } = diary();
    const a = add({ kind: 'shot', shot: aShot('a') });
    const undo = add({ kind: 'undo', event: a });
    const again = add({ kind: 'undo', event: a });
    expect(ids(replay(aRound(), events))).toEqual([]);
    add({ kind: 'undo', event: again });
    expect(ids(replay(aRound(), events)), 'undoing a tap that did nothing does nothing').toEqual([]);
    add({ kind: 'undo', event: undo });
    expect(ids(replay(aRound(), events))).toEqual(['a']);
  });
  it('brings back a deleted shot where it was, with its changes', () => {
    const { events, add } = diary();
    for (const id of ['a', 'b', 'c']) add({ kind: 'shot', shot: aShot(id) });
    add({ kind: 'shotChange', shot: 'b', change: { lie: 'heavyRough' } });
    const gone = add({ kind: 'shotDelete', shot: 'b' });
    expect(ids(replay(aRound(), events))).toEqual(['a', 'c']);
    add({ kind: 'undo', event: gone });
    const s = replay(aRound(), events);
    expect(ids(s)).toEqual(['a', 'b', 'c']);
    expect(s.shots[1]!.lie).toBe('heavyRough');
  });
  it('takes the app back to the hole when its score is taken back straight away', () => {
    const { events, add } = diary();
    const scored = add({ kind: 'score', hole: 'h1', player: 'me', score: score(4) });
    add({ kind: 'goto', hole: 'h2', why: 'auto' });
    expect(replay(aRound(), events).lastEvent!.id, "not the app's own move").toBe(scored);
    const undo = add({ kind: 'undo', event: scored });
    expect(replay(aRound(), events)).toMatchObject({ hole: 'h1', scores: { me: {} } });
    // What happens next must not wake the move up again.
    add({ kind: 'shot', shot: aShot('a') });
    expect(replay(aRound(), events).hole).toBe('h1');
    add({ kind: 'undo', event: undo });
    expect(replay(aRound(), events)).toMatchObject({ hole: 'h2', scores: { me: { h1: { strokes: 4 } } } });
  });
  it('leaves the app where it is once something has been done there', () => {
    const { events, add } = diary();
    const scored = add({ kind: 'score', hole: 'h1', player: 'me', score: score(4) });
    add({ kind: 'goto', hole: 'h2', why: 'auto' });
    add({ kind: 'shot', shot: aShot('a', 'h2') });
    add({ kind: 'undo', event: scored });
    expect(replay(aRound(), events)).toMatchObject({ hole: 'h2', scores: { me: {} } });
  });
  it('passes over a break, which has its own button', () => {
    const { events, add } = diary();
    const a = add({ kind: 'shot', shot: aShot('a') });
    add({ kind: 'pause' });
    add({ kind: 'resume' });
    expect(replay(aRound(), events).lastEvent!.id).toBe(a);
  });
  it('passes over things that changed nothing', () => {
    const { events, add } = diary();
    const a = add({ kind: 'shot', shot: aShot('a') });
    add({ kind: 'shotDelete', shot: 'nobody' });
    add({ kind: 'shot', shot: aShot('b', 'another course') });
    add({ kind: 'score', hole: 'h1', player: 'me', score: null });
    expect(replay(aRound(), events).lastEvent!.id).toBe(a);
  });
});

describe('provisional and lost balls', () => {
  const tee = { lie: 'tee' as const };
  it('counts only the first ball until someone says', () => {
    const { events, add } = diary();
    add({ kind: 'shot', shot: aShot('a', 'h1', tee) });
    add({ kind: 'shot', shot: aShot('p', 'h1', { ...tee, provisional: true }) });
    expect(tally(replay(aRound(), events))).toEqual({ strokes: 1, putts: 0, penalties: 0, undecided: true });
  });
  it('kept: the stroke, the penalty and the provisional, so the next is the 4th', () => {
    const { events, add } = diary();
    add({ kind: 'shot', shot: aShot('a', 'h1', tee) });
    add({ kind: 'shot', shot: aShot('p', 'h1', { ...tee, provisional: true }) });
    const keep = add({ kind: 'provisional', hole: 'h1', use: 'keep' });
    let s = replay(aRound(), events);
    expect(tally(s)).toEqual({ strokes: 3, putts: 0, penalties: 1, undecided: false });
    expect(s.shots.map((x) => [x.id, x.dead, x.provisional])).toEqual([['a', true, false], ['p', false, false]]);
    expect(s.penalties).toMatchObject([{ why: 'lost', strokes: 1, event: keep, after: 'a' }]);
    // The next shot starts where the provisional finished, and says nothing about the lost one.
    add({ kind: 'shot', shot: aShot('b', 'h1', { from: north(180) }) });
    s = replay(aRound(), events);
    expect(finishOf(s, s.shots[0]!)).toBeNull();
    expect(shotLength(s, s.shots[1]!)).toBeCloseTo(180, 0);
    add({ kind: 'undo', event: keep });
    expect(tally(replay(aRound(), events)), 'as if nobody had said').toMatchObject({ strokes: 2, penalties: 0, undecided: true });
  });
  it('left: only the first ball', () => {
    const { events, add } = diary();
    add({ kind: 'shot', shot: aShot('a', 'h1', tee) });
    add({ kind: 'shot', shot: aShot('p', 'h1', { ...tee, provisional: true }) });
    add({ kind: 'provisional', hole: 'h1', use: 'leave' });
    add({ kind: 'shot', shot: aShot('b', 'h1', { from: north(150) }) });
    const s = replay(aRound(), events);
    expect(tally(s)).toEqual({ strokes: 2, putts: 0, penalties: 0, undecided: false });
    expect(shotLength(s, s.shots[0]!)).toBeCloseTo(150, 0);
    expect(finishOf(s, s.shots[1]!)).toBeNull();
  });
  it('is one penalty however it was tapped: lost, or kept, or both', () => {
    const both: EventBody[] = [{ kind: 'penalty', hole: 'h1', why: 'lost', strokes: 1, at: null }, { kind: 'provisional', hole: 'h1', use: 'keep' }];
    for (const taps of [both, [both[0]!], [both[1]!]]) {
      const { events, add } = diary();
      add({ kind: 'shot', shot: aShot('a', 'h1', tee) });
      add({ kind: 'shot', shot: aShot('p', 'h1', { ...tee, provisional: true }) });
      for (const t of taps) add(t);
      expect(tally(replay(aRound(), events))).toEqual({ strokes: 3, putts: 0, penalties: 1, undecided: false });
    }
  });
  it('lost with no provisional: back to the tee for the third', () => {
    const { events, add } = diary();
    add({ kind: 'shot', shot: aShot('a', 'h1', tee) });
    add({ kind: 'penalty', hole: 'h1', why: 'outOfBounds', strokes: 1, at: null });
    add({ kind: 'shot', shot: aShot('b', 'h1', tee) });
    let s = replay(aRound(), events);
    expect(tally(s)).toMatchObject({ strokes: 3, penalties: 1 });
    expect(s.shots.map((x) => x.dead)).toEqual([true, false]);
    expect(shotLength(s, s.shots[0]!), 'not nought metres').toBeNull();
    // Said after the next one was hit.
    events.length = 0;
    add({ kind: 'shot', shot: aShot('a', 'h1', tee) });
    add({ kind: 'shot', shot: aShot('b', 'h1', tee) });
    add({ kind: 'penalty', hole: 'h1', why: 'lost', strokes: 1, at: null, shot: 'a' });
    s = replay(aRound(), events);
    expect(s.shots.map((x) => x.dead)).toEqual([true, false]);
    expect(tally(s).strokes).toBe(3);
  });
  it('a drop from water: a penalty, and no length for the shot that went in unless its end was marked', () => {
    const { events, add } = diary();
    add({ kind: 'shot', shot: aShot('a', 'h1', tee) });
    add({ kind: 'penalty', hole: 'h1', why: 'water', strokes: 1, at: north(120) });
    add({ kind: 'shot', shot: aShot('b', 'h1', { from: north(118) }) });
    add({ kind: 'shot', shot: aShot('c', 'h1', { from: north(300), lie: 'green' }) });
    add({ kind: 'shot', shot: aShot('d', 'h1', { from: north(303), lie: 'green' }) });
    let s = replay(aRound(), events);
    expect(tally(s)).toEqual({ strokes: 5, putts: 2, penalties: 1, undecided: false });
    expect(s.penalties[0]!.at, 'where, not when').toEqual(north(120));
    expect(shotLength(s, s.shots[0]!)).toBeNull();
    expect(shotLength(s, s.shots[1]!)).toBeCloseTo(182, 0);
    expect(shotLength(s, s.shots[3]!), 'nobody knows where the last one finished').toBeNull();
    add({ kind: 'shotChange', shot: 'a', change: { end: north(125) } });
    s = replay(aRound(), events);
    expect(shotLength(s, s.shots[0]!)).toBeCloseTo(125, 0);
  });
  it('a penalty that moves no ball leaves the length alone', () => {
    const { events, add } = diary();
    add({ kind: 'shot', shot: aShot('a') });
    add({ kind: 'penalty', hole: 'h1', why: 'other', strokes: 2, at: null });
    add({ kind: 'shot', shot: aShot('b', 'h1', { from: north(90) }) });
    const s = replay(aRound(), events);
    expect(shotLength(s, s.shots[0]!)).toBeCloseTo(90, 0);
    expect(tally(s).strokes).toBe(4);
  });
});

describe('damaged and odd lists', () => {
  it('counts nothing twice, whatever order it comes in', () => {
    const { events, add } = diary();
    for (const id of ['a', 'b', 'c']) add({ kind: 'shot', shot: aShot(id) });
    add({ kind: 'penalty', hole: 'h1', why: 'water', strokes: 1, at: null });
    add({ kind: 'score', hole: 'h1', player: 'me', score: score(5) });
    // The same shot saved by a second tab.
    add({ kind: 'shot', shot: aShot('b') });
    const want = replay(aRound(), events);
    expect(ids(want)).toEqual(['a', 'b', 'c']);
    expect(replay(aRound(), [...events].reverse())).toEqual(want);
    expect(replay(aRound(), [...events, ...events])).toEqual(want);
  });
  it("ignores what it doesn't know, other rounds, and undoing the future", () => {
    const { events, add } = diary();
    add({ kind: 'undo', event: 'e2' });
    add({ kind: 'shot', shot: aShot('a') });
    add({ kind: 'teleport', where: 'the bar' } as unknown as EventBody);
    add({ kind: 'undo', event: 'nothing' });
    add({ kind: 'shot' } as unknown as EventBody);
    add({ kind: 'score', hole: 'h99', player: 'me', score: score(1) });
    add({ kind: 'goto', hole: 'h99', why: 'player' });
    events.push({ ...events[1]!, id: 'zz', roundId: 'another', n: 99 });
    expect(replay(aRound(), events)).toMatchObject({ hole: 'h1', shots: [{ id: 'a' }], scores: { me: {} }, lastEvent: { id: 'e2' } });
  });
});

/** Any taps at all, in any order. Mostly sensible, some not. */
function chaos(seed: number, length: number): RoundEvent[] {
  const roll = dice(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
  const { events, add } = diary();
  const shots: string[] = ['none'];
  for (let i = 0; i < length; i++) {
    const hole = `h${1 + Math.floor(roll() * 19)}`; // h19 isn't in the round
    const make: (() => EventBody)[] = [
      () => {
        const id = roll() < 0.05 ? pick(shots) : `s${i}`;
        shots.push(id);
        return { kind: 'shot', shot: aShot(id, hole, { provisional: roll() < 0.15 }), ...(roll() < 0.2 && { after: roll() < 0.3 ? null : pick(shots) }) };
      },
      () => ({ kind: 'shotChange', shot: pick(shots), change: { lie: 'bare', ...(roll() < 0.2 && { hole }) } }),
      () => ({ kind: 'shotDelete', shot: pick(shots) }),
      () => ({ kind: 'penalty', hole, why: pick(['lost', 'outOfBounds', 'water', 'unplayable', 'other'] as const), strokes: 1 + Math.floor(roll() * 2), at: null }),
      () => ({ kind: 'provisional', hole, use: pick(['keep', 'leave'] as const) }),
      () => ({ kind: 'score', hole, player: pick(['me', 'sam', 'nobody']), score: roll() < 0.2 ? null : score(4) }),
      () => ({ kind: 'goto', hole, why: pick(['auto', 'auto', 'player', 'skip'] as const) }),
      () => pick([{ kind: 'pause' }, { kind: 'resume' }, { kind: 'finish' }, { kind: 'wind', wind: null }] as const),
      () => ({ kind: 'undo', event: `e${1 + Math.floor(roll() * (i + 3))}` }),
      () => ({ kind: 'undo', event: `e${Math.max(1, i - Math.floor(roll() * 3))}` }),
    ];
    add(pick(make)());
  }
  return events;
}
/** Undo done the slow, obvious way: an event counts unless the last word on it was to take it back. */
function lost(events: RoundEvent[]): Set<string> {
  const off = new Set<string>();
  const did = new Map<string, boolean>();
  const set = (id: string, on: boolean): void => {
    if (on !== off.has(id)) return;
    if (on) off.delete(id);
    else off.add(id);
    const e = events.find((x) => x.id === id)!;
    if (e.kind === 'undo' && did.get(id)) set(e.event, !on);
  };
  events.forEach((e, i) => {
    if (e.kind !== 'undo') return;
    const t = events.slice(0, i).find((x) => x.id === e.event);
    const works = !!t && !off.has(t.id) && (t.kind !== 'undo' || did.get(t.id) === true);
    did.set(e.id, works);
    if (works) set(e.event, false);
  });
  return off;
}

describe('three thousand rounds of random tapping', () => {
  it('never breaks, never loses a shot that was not deleted, and never counts one twice', () => {
    const round = aRound({ players: [player('me'), player('sam')] });
    const keys = new Set(round.holes.map((h) => h.key));
    for (let seed = 1; seed <= 3000; seed++) {
      const events = chaos(seed, 60);
      const s = replay(round, events);
      const off = lost(events);
      const want = new Set<string>();
      for (const e of events) {
        if (off.has(e.id)) continue;
        if (e.kind === 'shot' && keys.has(e.shot.hole)) want.add(e.shot.id);
        if (e.kind === 'shotDelete') want.delete(e.shot);
      }
      expect(new Set(ids(s)), `seed ${seed}`).toEqual(want);
      expect(s.shots).toHaveLength(want.size);
      expect(keys.has(s.hole)).toBe(true);
      expect(s.pausedMs).toBeGreaterThanOrEqual(0);
      for (const h of round.holes) {
        const t = tally(s, h.key);
        expect(t.strokes).toBe(shotsOn(s, h.key).filter((x) => !x.provisional).length + t.penalties);
        nextHole(s, h.key);
      }
      for (const x of s.shots) shotLength(s, x);
    }
  });
  it('gets back to the start by pressing Undo, and then all the way forward again', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const events = chaos(seed, 40);
      const undos: string[] = [];
      const press = (event: string): void => {
        const n = events.length + 1;
        events.push({ kind: 'undo', event, id: `e${n}`, roundId: 'r1', n, at: START + n * MINUTE });
        undos.push(`e${n}`);
      };
      const before = replay(aRound(), events);
      let s = before;
      while (s.lastEvent && undos.length < 100) {
        press(s.lastEvent.id);
        s = replay(aRound(), events);
      }
      expect(s, `seed ${seed}`).toMatchObject({ lastEvent: null, shots: [], penalties: [], skipped: [], scores: { me: {} } });
      for (const u of [...undos].reverse()) press(u);
      expect(replay(aRound(), events), `seed ${seed}`).toEqual(before);
    }
  });
});

it('goes through a full round for four in well under 10 ms', () => {
  const { events, add } = diary();
  const four = ['me', 'sam', 'alex', 'kim'];
  for (let h = 1; h <= 18; h++) {
    for (let i = 0; i < 7; i++) {
      add({ kind: 'shot', shot: aShot(`${h}-${i}`, `h${h}`) });
      add({ kind: 'shotChange', shot: `${h}-${i}`, change: { lie: 'fairway' } });
    }
    for (const p of four) add({ kind: 'score', hole: `h${h}`, player: p, score: score(5) });
    if (h < 18) add({ kind: 'goto', hole: `h${h + 1}`, why: 'auto' });
  }
  const round = aRound({ players: four.map((p) => player(p)) });
  replay(round, events);
  // The best of a few goes. Anything else the computer is busy with can hold up any one of them.
  const ms = Math.min(...Array.from({ length: 5 }, () => {
    const t = performance.now();
    for (let i = 0; i < 5; i++) replay(round, events);
    return (performance.now() - t) / 5;
  }));
  console.log(`${events.length} events in ${ms.toFixed(2)} ms`);
  expect(ms).toBeLessThan(10);
});
