/** Whether the GPS can rest between shots with nobody any the worse for it: the app's own GPS code, on rounds walked twice. */
import { describe, expect, it } from 'vitest';
import type { Course } from '../src/course/mine.ts';
import { holeSets } from '../src/round/holes.ts';
import type { RoundHole } from '../src/round/types.ts';
import { readPack } from './packs.ts';
import { PHONES, phoneRound, type Walked } from './phoneGps.ts';
import { follow, markAll, walk, type Trouble } from './walk.ts';

const COURSES = ['wanaka-golf-club', 'te-anau-golf-club', 'tokarahi-golf-club', '12-oaks-golf-club', 'jacks-point-golf-course', 'otago-golf-club'];
const open = (id: string): { course: Course; holes: RoundHole[] } => {
  const pack = readPack(id);
  const course: Course = { id, pack, original: pack, teeSpots: {}, cards: [], edits: [], orphans: [] };
  return { course, holes: holeSets(course).find((s) => s.holes.length === 18)!.holes };
};
const size = (list: number[]): number => Math.sqrt(list.reduce((s, x) => s + x * x, 0) / list.length);
const worst = (list: number[], share: number): number => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * share))]!;

interface Sum {
  onShare: number;
  readings: number;
  /** Metres out, by the usual kind of average, and what 19 in 20 are within. */
  marks: [number, number];
  arrived: [number, number];
  /** Share of touches after which the place was new within 2 seconds, which leaves the caddie one. */
  quick: number;
  slowest: number;
  old: number;
  /** Tee shots with the right hole up, wrong offers, and moves to a wrong hole. */
  holes: { tees: number; right: number; wrong: number; strayed: number };
  /** Shots saved on a wrong hole, and questions about it that weren't needed. */
  saved: { shots: number; wrong: number; needless: number; strayed: number };
}
async function rounds(name: keyof typeof PHONES, rests: boolean, cold = false, trouble: Record<number, Trouble> = {}): Promise<Sum> {
  const all: Walked[] = [];
  const holes = { tees: 0, right: 0, wrong: 0, strayed: 0 };
  const saved = { shots: 0, wrong: 0, needless: 0, strayed: 0 };
  for (const [i, id] of COURSES.entries()) {
    const { course, holes: list } = open(id);
    const moments = walk(course, list, 900 + i, trouble);
    const w = await phoneRound(course, list, moments, 40 + i, PHONES[name], rests, cold);
    all.push(w);
    const f = follow(course, list, moments, w.seen, trouble);
    for (const k of ['tees', 'right', 'strayed'] as const) holes[k] += f[k];
    holes.wrong += f.wrong.length;
    const m = markAll(course, list, moments, w.seen, 5 + i);
    for (const k of ['shots', 'wrong', 'needless', 'strayed'] as const) saved[k] += m[k];
  }
  const flat = (g: (w: Walked) => number[]) => all.flatMap(g);
  const total = (g: (w: Walked) => number) => all.reduce((s, w) => s + g(w), 0);
  const [marks, arrived, caught] = [flat((w) => w.marks.map((m) => m.off)), flat((w) => w.arrived), flat((w) => w.caught)];
  const sum: Sum = {
    onShare: total((w) => w.on) / total((w) => w.seconds), readings: total((w) => w.readings) / all.length,
    marks: [size(marks), worst(marks, 0.95)], arrived: [size(arrived), worst(arrived, 0.95)],
    quick: caught.filter((s) => s <= 2).length / caught.length, slowest: Math.max(...caught), old: total((w) => w.old), holes, saved,
  };
  console.log(
    `${name}${rests ? ', resting' : ''}${cold ? ', first touched to mark' : ''}${Object.keys(trouble).length ? ', with things going wrong' : ''}: GPS on ${(total((w) => w.on) / all.length / 60).toFixed(0)} of ${(total((w) => w.seconds) / all.length / 60).toFixed(0)} min a round, ${sum.readings.toFixed(0)} readings. ` +
      `Marks ${sum.marks.map((x) => x.toFixed(1)).join(', 19 in 20 within ')} m out. 3 s after stopping ${sum.arrived.map((x) => x.toFixed(1)).join(', ')} m. ` +
      `New within 2 s of ${(sum.quick * 100).toFixed(1)}% of touches, slowest ${sum.slowest} s. Right hole at ${holes.right} of ${holes.tees} tee shots, ${saved.wrong} of ${saved.shots} shots on a wrong hole`,
  );
  return sum;
}

describe('the GPS resting between shots', { timeout: 180_000 }, () => {
  it('is as good as leaving it on, on phones as they usually are', async () => {
    const now = await rounds('usual', false);
    for (const cold of [false, true]) {
      const r = await rounds('usual', true, cold);
      expect(now.onShare).toBe(1);
      expect(r.onShare).toBeLessThan(0.92);
      expect(r.marks[0]).toBeLessThan(now.marks[0] * 1.03);
      expect(r.marks[1]).toBeLessThan(now.marks[1] + 0.3);
      expect(r.arrived[0]).toBeLessThan(now.arrived[0] * 1.04);
      expect(r.quick).toBeGreaterThan(0.98);
      expect(r.slowest).toBeLessThanOrEqual(3);
      expect(r.old).toBe(0);
      expect(r.holes).toEqual(now.holes);
      expect(r.saved).toEqual(now.saved);
    }
  });
  it('waits for a real position when the phone starts with a guess from the phone masts', async () => {
    const [now, r] = [await rounds('masts', false), await rounds('masts', true, true)];
    expect(r.marks[0]).toBeLessThan(now.marks[0] * 1.05);
    expect(r.slowest).toBeLessThanOrEqual(5);
    expect(r.holes).toEqual(now.holes);
    expect(r.saved.wrong).toBe(0);
  });
  it('gives up resting on a phone that takes long to come back, or comes back wild', async () => {
    const slow = await rounds('slow', true, true);
    expect(slow.onShare).toBeGreaterThan(0.98);
    const [now, wild] = [await rounds('wild', false), await rounds('wild', true, true)];
    expect(wild.onShare).toBeGreaterThan(0.93);
    expect(wild.marks[0]).toBeLessThan(now.marks[0] * 1.1);
    expect(wild.holes).toEqual(now.holes);
  });
  it('follows them as well as before when they look for a ball next door, walk off the wrong way, go back for a club or miss out holes', async () => {
    const trouble: Record<number, Trouble> = { 1: 'search', 4: 'wrongWay', 7: 'club', 10: 'cut', 14: 'search', 15: 'wrongWay' };
    const [now, r] = [await rounds('usual', false, false, trouble), await rounds('usual', true, true, trouble)];
    expect(r.onShare).toBeLessThan(0.92);
    expect(r.holes).toEqual(now.holes);
    expect(r.saved).toEqual(now.saved);
    expect(r.marks[0]).toBeLessThan(now.marks[0] * 1.05);
    expect(r.slowest).toBeLessThanOrEqual(3);
  });
  it('never rests with a poor signal', async () => {
    expect((await rounds('rough', true)).onShare).toBe(1);
  });
});
