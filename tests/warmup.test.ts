/** The smart caddie's practice before the first real question. */
import { expect, it } from 'vitest';
import { chooseShot } from '../src/caddie/caddie.ts';
import { warmUp } from '../src/caddie/warmup.ts';
import { low, mid, question, realHole } from './caddieHelp.ts';

it('goes through a hole with something of everything, in steps, and changes no answer', () => {
  const { course, terrain, hole, scene, from } = first();
  const q = question(course, terrain, hole, scene, from, { lie: 'tee' });
  const before = JSON.stringify(chooseShot(q, scene, mid.bag, mid.tuned));
  let steps = 0;
  for (const _ of warmUp(low.bag, low.tuned)) steps++;
  expect(steps).toBe(2);
  expect(JSON.stringify(chooseShot(q, scene, mid.bag, mid.tuned))).toBe(before);
});
it('has nothing to do without clubs', () => {
  expect([...warmUp(mid.bag, [])]).toEqual([]);
});
function first() {
  const h = realHole('queenstown-golf-club', 1);
  return { ...h, from: h.hole.line[0]! };
}
