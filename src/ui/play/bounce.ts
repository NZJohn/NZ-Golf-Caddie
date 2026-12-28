/**
 * A cold thumb or a glove can tap one spot twice. When the first tap changed what is there, the second must not count: Save
 * turns into Mark shot, and Mark shot into "Mark shot here".
 */
interface Touch {
  at: number;
  x: number;
  y: number;
}
let before: Touch | null = null;
let last: Touch | null = null;
window.addEventListener(
  'pointerdown',
  (e) => {
    before = last;
    last = { at: e.timeStamp, x: e.clientX, y: e.clientY }; // when it was touched, however busy the phone was
  },
  true,
);
/** Whether this click is the second of two taps on the same spot, no further apart than this. */
export const bounced = (click: { timeStamp: number }, withinMs = 600): boolean =>
  !!before && !!last && click.timeStamp - last.at < 1000 && last.at - before.at < withinMs && Math.hypot(last.x - before.x, last.y - before.y) < 40;
