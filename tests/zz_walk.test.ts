import { it } from 'vitest';
import { positionFilter, type Fix } from '../src/course/fix.ts';
import type { Course } from '../src/course/mine.ts';
import { distanceM, localFrame, type LngLat } from '../src/geo/geo.ts';
import { aimAt } from '../src/round/aim.ts';
import { holeWatcher } from '../src/round/detect.ts';
import { keyOf } from '../src/round/holes.ts';
import { onGreen } from '../src/round/practice.ts';
import { chance } from '../src/round/simulate.ts';
import { readPack } from './packs.ts';
import { gpsError, noise } from './sky.ts';

let SHEETX = 0;
const near = (p: LngLat, east: number, north: number): LngLat => [p[0] + east / 79_000, p[1] + north / 111_200];
function play(id: string, laps: number, seed: number, acc: number, speed: boolean) {
  const pack = readPack(id);
  const course: Course = { id, pack, original: pack, teeSpots: {}, cards: [], edits: [], orphans: [] };
  const order = pack.loops[0]!.holeIds.map((x) => pack.holes.find((h) => h.id === x)!);
  const holes = Array.from({ length: laps }, (_, l) => order.map((h) => ({ key: keyOf(h.id, (l + 1) as 1 | 2), holeId: h.id, lap: (l + 1) as 1 | 2, number: h.number! + l * 9 }))).flat();
  const watcher = holeWatcher(course, holes);
  const filter = positionFilter();
  const err = gpsError(noise(seed), acc);
  const u = chance(id.startsWith('frank') ? 'twice round' : 'a fine day');
  let t = 1_800_000_000_000;
  let at = near(order[0]!.line[0]!, 20, 15);
  let fix: Fix | null = null;
  let still = true;
  let touched = 0;
  let cur = 0;
  const done: string[] = [];
  let offer: any = null;
  const log: string[] = [];
  const step = (p: LngLat, v: number) => {
    t += 1000;
    at = p;
    const e = err();
    const r = { at: near(p, e[0], e[1]), accuracyM: acc, time: t, speed: speed ? v : null };
    const q = filter.add(r);
    if (q?.time !== r.time) return;
    const same = fix && distanceM(q.at, fix.at) < 0.5 && Math.abs(q.accuracyM - fix.accuracyM) < 1;
    if (same && q.still === still && t - fix!.time < 10_000) return;
    fix = same ? { ...fix!, time: t } : { at: q.at, accuracyM: q.accuracyM, time: t };
    still = q.still;
    offer = watcher.see({ ...fix, still }, { hole: holes[cur]!.key, done, touched }).offer;
  };
  const walkTo = (to: LngLat, v = 1.35) => {
    const f = localFrame(at);
    const [x, y] = f.toXY(to);
    const n = Math.max(1, Math.ceil(Math.hypot(x, y) / v));
    for (let i = 1; i <= n; i++) step(f.toLngLat([(x * i) / n, (y * i) / n]), v);
    at = to;
  };
  const stand = (s: number) => { for (let i = 0; i < s; i++) step(at, 0); };
  walkTo(near(order[0]!.line[0]!, 1, 1));
  for (const [i, h] of holes.entries()) {
    const hole = pack.holes.find((x) => x.id === h.holeId)!;
    const putts = 1 + Math.floor(u() * 3);
    stand(12);
    for (let n = 0; n < 9 && !onGreen(course, hole, at); n++) {
      touched = t;
      stand(15);
      const f = localFrame(at);
      const [x, y] = f.toXY(aimAt(hole, at, hole.green.centre, 190).at);
      const far = 0.93 + u() * 0.1;
      const off = ((u() - 0.5) * 12 * Math.PI) / 180;
      walkTo(f.toLngLat([(x * Math.cos(off) - y * Math.sin(off)) * far, (x * Math.sin(off) + y * Math.cos(off)) * far]));
      stand(12);
      if (offer) log.push(`${h.number}: early ${offer.kind} on shot ${n + 1}`);
    }
    stand(20);
    walkTo(hole.green.centre, 0.8);
    stand(15 * putts);
    const next = holes[i + 1];
    const to = next ? near(pack.holes.find((x) => x.id === next.holeId)!.line[0]!, -1, 1) : near(at, 50, 50);
    walkTo(to);
    let w = 0;
    while (!offer && w < 200) { stand(1); w++; }
    if (w > 0) log.push(`${h.number}: waited ${w}${offer ? '' : ' NEVER'}`);
    stand(3);
    done.push(h.key);
    stand(SHEET);
    if (next) cur++;
    offer = null;
  }
  return log;
}
const SHEET = 20;
it('walks', () => {
  for (const [id, laps, acc, speed] of [['frankton-golf-centre', 2, 7, false], ['wanaka-golf-club', 1, 5, true]] as const) {
    const waits: number[] = []; const holes: Record<string, number[]> = {}; let never = 0; let early = 0;
    for (let s = 1; s <= 60; s++) for (const l of play(id, laps, s, acc, speed)) {
      const m = /^(\d+): waited (\d+)( NEVER)?/.exec(l);
      if (m) { waits.push(+m[2]!); (holes[m[1]!] ??= []).push(+m[2]!); if (m[3]) never++; } else { early++; if (early < 8) console.log(l); }
    }
    console.log(id, 'never', never, 'early', early, Object.entries(holes).map(([h, w]) => `${h}: n=${w.length} max=${Math.max(...w)} over45=${w.filter((x) => x > 45).length}`).join(' | '));
  }
}, 100_000);
