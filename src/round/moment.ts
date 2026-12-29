/**
 * What the player does next, at every moment of a hole: one line of plain words, and what the big button does about it. Pure.
 *
 * It is for someone who has never seen the app, so each line says what to tap and when. Once they have marked a good few shots
 * they get shorter ones.
 */
export interface Now {
  paused: boolean;
  /** Something is being put on the map. `mark` is the ball of a shot being marked. */
  placing: 'flag' | 'ball' | 'shot' | 'forgotten' | 'mark' | null;
  /** Set in a practice round, where the app hits the ball. */
  practice: { penalty: 'water' | 'outOfBounds' | null; onGreen: boolean; walking: boolean } | null;
  /** The hole has a score, or was skipped. */
  done: 'scored' | 'skipped' | null;
  /** The number of the hole being played. */
  hole: number;
  /** The number of the next hole still to play. */
  next: number | null;
  /** Marked on this hole so far. */
  shots: number;
  provisional: boolean;
  /** The big button was tapped before the GPS had caught up. `soon` is when that is only a moment. */
  waiting: 'soon' | 'long' | null;
  /** The GPS is on and hasn't said where they are yet. */
  finding: boolean;
  /** How they still have to walk to the tee, such as "85 m, straight ahead". */
  toTee: string | null;
  /** Since the last mark they have hardly moved. */
  still: boolean;
  /** A shot has been marked, and the app has no way to know where the ball is now. */
  lost: boolean;
  /** On the green, or a few steps from the flag, so the hole can be finished. */
  near: boolean;
  /** The next one is a putt. */
  putting: boolean;
  /** The last mark was a putt. */
  putted: boolean;
  /** Marked shots before, so they needn't be told how. */
  knows: boolean;
}

export type Act = 'resume' | 'put' | 'mark' | 'place' | 'instead' | 'next' | 'finish';
export interface Step {
  kind: 'paused' | 'placing' | 'penalty' | 'puttOut' | 'watch' | 'hitIt' | 'done' | 'finding' | 'toTee' | 'ball' | 'hit' | 'where' | 'green';
  line: string;
  label: string;
  /** The small words on the button. Null leaves the club and the lie there. */
  small: string | null;
  act: Act;
  /** Not the thing to tap now, though it works. */
  quiet?: boolean;
  /** "In the hole" stands beside it. */
  holed?: boolean;
}

const PLACE: Record<NonNullable<Now['placing']>, string> = {
  flag: 'Tap the green where the flag is, or drag the flag there.',
  shot: 'Tap where you hit this shot from, or drag the dot there.',
  forgotten: 'Tap where you hit the shot you forgot, or drag the dot there.',
  ball: 'Tap the map where your ball is, or drag the dot there.',
  mark: 'Tap the map where your ball is, or drag the dot there.',
};

/** "2nd", "11th", "13th" */
export function nth(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${(!teen && { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10]) || 'th'}`;
}

export function stepOf(n: Now): Step {
  if (n.placing) return { kind: 'placing', line: PLACE[n.placing], label: n.placing === 'mark' ? (n.putting ? 'Mark putt here' : 'Mark shot here') : 'Put it here', small: null, act: 'put' };
  if (n.paused) return { kind: 'paused', line: 'Tap Carry on when you’re ready to play.', label: 'Carry on', small: null, act: 'resume' };
  if (n.done) {
    const got = n.done === 'skipped' ? `You skipped hole ${n.hole}.` : `Hole ${n.hole} is done.`;
    if (n.next === null) return { kind: 'done', line: `${got} That was the last one.`, label: 'Finish the round', small: null, act: 'finish' };
    return { kind: 'done', line: `${got} ${n.practice ? 'On to the next one.' : `Now walk to the ${nth(n.next)} tee.`}`, label: `Go to hole ${n.next}`, small: null, act: 'next' };
  }
  const shot = n.shots + 1;
  if (n.practice) {
    if (n.practice.penalty === 'water') return { kind: 'penalty', line: 'It’s in the water. Drop another ball, for 1 penalty stroke.', label: 'Take a drop', small: null, act: 'instead' };
    if (n.practice.penalty) return { kind: 'penalty', line: 'It’s off the course. Hit again from the same place, for 1 penalty stroke.', label: 'Play it again', small: null, act: 'instead' };
    if (n.practice.onGreen) return { kind: 'puttOut', line: 'You’re on the green. Tap Putt out to finish the hole.', label: 'Putt out', small: null, act: 'instead' };
    if (n.practice.walking) return { kind: 'watch', line: n.shots ? 'Walking to your ball.' : 'Having a look at the hole.', label: 'Hit it', small: null, act: 'mark' };
    return { kind: 'hitIt', line: n.shots ? 'Tap Hit it to play your next shot.' : 'Tap Hit it, and see where the ball goes.', label: 'Hit it', small: null, act: 'mark' };
  }
  if (n.waiting) return { kind: 'finding', line: 'Finding you. It marks the shot when it has.', label: 'Finding you…', small: n.waiting === 'soon' ? 'One moment' : 'Tap again to use the map', act: 'mark' };
  const mark = { label: n.provisional ? 'Mark provisional' : n.putting ? 'Mark putt' : `Mark shot ${shot}`, small: null, act: 'mark' as const };
  if (n.near && !n.provisional) {
    const line = n.putted ? 'Did it drop? Tap In the hole. If not, putt again.' : n.knows ? 'Tap In the hole when it drops.' : 'Putt until it drops, then tap In the hole.';
    return { kind: 'green', line: n.putting ? line : 'Once it drops, tap In the hole.', ...mark, ...(n.putting && { small: `shot ${shot}` }), holed: true };
  }
  if (n.finding && n.shots) return { kind: 'finding', line: 'Finding you. Stand at your ball.', ...mark };
  if (n.lost && !n.provisional) return { kind: 'where', line: 'Hit it. Then show the app where your ball is.', label: 'Put ball on map', small: `for shot ${shot}`, act: 'place' };
  if (n.toTee) return { kind: 'toTee', line: `Walk to the tee. It’s ${n.toTee}.`, ...mark, small: 'when you’re on the tee', quiet: true };
  if (n.shots && n.still && !n.provisional) return { kind: 'hit', line: 'Hit it, then walk to your ball.', ...mark, small: 'when you’re at your ball', quiet: true };
  const tap = n.provisional ? 'Tap Mark provisional, then hit it.' : 'Tap Mark shot, then hit.';
  return { kind: 'ball', line: n.knows || n.provisional ? tap : n.shots ? `At your ball? ${tap}` : `Ball on the tee? ${tap}`, ...mark };
}
