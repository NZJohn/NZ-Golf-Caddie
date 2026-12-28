/**
 * A cold thumb or a glove can tap one spot twice. When the first tap changed what is there, the second must not count: Save
 * turns into Mark shot, and a sheet comes up under the thumb with something else to tap.
 */
type Click = Pick<MouseEvent, 'timeStamp' | 'clientX' | 'clientY'>;
let before: Click | null = null;
let last: Click | null = null;
window.addEventListener(
  'click',
  (e) => {
    // Not one made by a keyboard. The time is when it was tapped, however long a busy phone took to get to it.
    if (e.detail) [before, last] = [last, { timeStamp: e.timeStamp, clientX: e.clientX, clientY: e.clientY }];
  },
  true,
);
/** Whether this tap is the second of two on the same spot, no further apart than this. With `until`, only if the first came before then. */
export const bounced = (click: Pick<Click, 'timeStamp'>, withinMs = 500, until = Infinity): boolean =>
  !!before && last?.timeStamp === click.timeStamp && before.timeStamp < until && last.timeStamp - before.timeStamp < withinMs && Math.hypot(last.clientX - before.clientX, last.clientY - before.clientY) < 40;
