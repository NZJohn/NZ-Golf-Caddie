import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { estimateCarry, refreshEstimates, startingPartSwings } from '../src/bag/estimate.ts';
import { CATALOGUE, newClub, type Bag, type Club } from '../src/bag/model.ts';
import { recommend, tuneBag, type Conditions } from '../src/caddie/calculator.ts';
import { tuneClub } from '../src/caddie/calibrate.ts';
import { HYBRID, IRONS, WOODS, type ClubKind, type TourRow } from '../src/flight/clubs.ts';
import { simulate } from '../src/flight/physics.ts';

/** The same random numbers every run. */
function random(seed: number) {
  const next = (lo: number, hi: number): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return lo + ((hi - lo) * seed) / 2147483648;
  };
  return { next, pick: <T>(list: readonly T[]): T => list[Math.floor(next(0, list.length - 1e-9))]! };
}
const bag: Bag = { id: 'b', name: 'Test', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 0 };
const hitters = CATALOGUE.filter((c) => c.kind !== 'putter');
const make = (key: string, metres: number | null, extra: Partial<Club> = {}): Club => ({
  ...newClub('b', CATALOGUE.find((c) => c.key === key)!, 0, key, 0),
  carry: metres === null ? null : { metres, estimate: false },
  ...extra,
});

describe('the launch table', () => {
  const rows: [string, TourRow][] = [
    ['Driver', WOODS[0]!], ['3-wood', WOODS[1]!], ['5-wood', WOODS[2]!], ['7-wood', WOODS[3]!], ['Hybrid', HYBRID],
    ...['3-iron', '4-iron', '5-iron', '6-iron', '7-iron', '8-iron', '9-iron', 'PW'].map((n, i): [string, TourRow] => [n, IRONS[i]!]),
  ];
  const lines = readFileSync(new URL('../docs/BRIEF.md', import.meta.url), 'utf8').split('\n').map((l) => l.split('|').map((s) => s.trim()));
  it.each(rows)('%s matches the brief exactly, and anything the brief leaves out is an estimate', (name, row) => {
    const cells = lines.find((l) => l[1] === name && l.length === 5)!;
    for (const [cell, shot] of [[cells[2]!, row.lpga], [cells[3]!, row.pga]] as const) {
      if (cell === '-') expect(shot.estimate).toBe(true);
      else {
        expect(shot.estimate).toBeUndefined();
        expect([shot.ballSpeedMph, shot.launchDeg, shot.spinRpm]).toEqual(cell.split('/').slice(0, 3).map(Number));
      }
    }
  });
});

/**
 * A second flight model, written from the brief and not from physics.ts: fourth-order steps,
 * right-handed axes (y to the LEFT) and the spin vector worked out from which way the ball turns.
 */
type V = [number, number, number];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a: V, b: V, k: number): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
function secondOpinion(s: { mph: number; launch: number; rpm: number; axis: number; start: number; density: number; tail: number; right: number }, height: number) {
  const rad = Math.PI / 180;
  const h: V = [Math.cos(s.start * rad), -Math.sin(s.start * rad), 0];
  const r: V = [h[1], -h[0], 0];
  const spin: V = [r[0] * Math.cos(s.axis * rad), r[1] * Math.cos(s.axis * rad), -Math.sin(s.axis * rad)];
  const dt = 0.004;
  const acc = (t: number, v: V): V => {
    const u: V = [v[0] - s.tail, v[1] + s.right, v[2]];
    const speed = Math.hypot(...u);
    const S = Math.min((0.02135 * ((s.rpm * 2 * Math.PI) / 60) * Math.exp(-t / 60)) / speed, 0.6);
    const lift = cross(spin, u);
    const q = (0.5 * s.density * Math.PI * 0.02135 ** 2 * speed * speed) / 0.04593;
    const a = add([0, 0, -9.81], u, (-q * (0.225 + 0.292 * S)) / speed);
    return add(a, lift, (q * ((0.443 * S) / (0.153 + S))) / (Math.hypot(...lift) || 1));
  };
  const v0 = s.mph * 0.44704;
  let p: V = [0, 0, 0];
  let v: V = add([0, 0, v0 * Math.sin(s.launch * rad)], h, v0 * Math.cos(s.launch * rad));
  for (let t = 0; t < 20; t += dt) {
    const a1 = acc(t, v);
    const v2 = add(v, a1, dt / 2);
    const a2 = acc(t + dt / 2, v2);
    const v3 = add(v, a2, dt / 2);
    const a3 = acc(t + dt / 2, v3);
    const v4 = add(v, a3, dt);
    const a4 = acc(t + dt, v4);
    const np = add(add(add(add(p, v, dt / 6), v2, dt / 3), v3, dt / 3), v4, dt / 6);
    v = add(add(add(add(v, a1, dt / 6), a2, dt / 3), a3, dt / 3), a4, dt / 6);
    if (p[2] >= height && np[2] < height && v[2] < 0) {
      const f = (p[2] - height) / (p[2] - np[2]);
      return { carry: p[0] + f * (np[0] - p[0]), side: -(p[1] + f * (np[1] - p[1])) };
    }
    p = np;
  }
  return null;
}

it('a second flight model, written separately, agrees within 10 cm', () => {
  const { next } = random(7);
  for (let i = 0; i < 300; i++) {
    const s = { mph: next(30, 190), launch: next(4, 45), rpm: next(1000, 12000), axis: next(-25, 25), start: next(-15, 15), density: next(0.95, 1.33), tail: next(-20, 20), right: next(-20, 20) };
    const height = next(-80, 40);
    const theirs = secondOpinion(s, height);
    const ours = simulate(
      { ballSpeedMph: s.mph, launchDeg: s.launch, spinRpm: s.rpm, axisDeg: s.axis, startDeg: s.start },
      { density: s.density, windAlong: s.tail, windAcross: s.right },
      { targetHeight: height },
    ).landing;
    expect(!!ours).toBe(!!theirs);
    if (!ours || !theirs) continue;
    expect(Math.abs(ours.carry - theirs.carry)).toBeLessThan(0.1);
    expect(Math.abs(ours.side - theirs.side)).toBeLessThan(0.1);
  }
});

it('any believable carry comes back within 0.5 m, wherever it was measured', () => {
  for (const [measuredTempC, measuredAltitudeM] of [[15, 0], [-5, 0], [40, 1500]] as const) {
    for (const c of hitters) {
      const longest = c.kind === 'wedge' ? 145 : c.kind === 'iron' ? 215 : 270;
      for (let metres = 10; metres <= longest; metres += 45) {
        for (const trajectory of ['low', 'normal', 'high'] as const) {
          const t = tuneClub(make(c.key, metres, { trajectory }), { ...bag, measuredTempC, measuredAltitudeM })[0];
          expect(Math.abs((t?.carry ?? NaN) - metres), `${c.name} ${metres} m`).toBeLessThan(0.5);
        }
      }
    }
  }
});

describe('hundreds of random shots', () => {
  const { next, pick } = random(5);
  const estimated = (seven: number) => refreshEstimates(hitters.map((c) => startingPartSwings(make(c.key, c.key === '7i' ? seven : null))));
  const bags: [string, Club[]][] = [
    ['a beginner', estimated(90)],
    ['a strong player', estimated(165)],
    ['one club', [make('7i', 130)]],
    ['launch monitor numbers with gaps', [
      make('driver', 200, { monitor: { launchDeg: 14 } }), make('5i', null, { monitor: { ballSpeedMph: 112 } }),
      make('7i', 130, { monitor: { spinRpm: 5200, launchDeg: null } }), make('pw', 100, { monitor: { ballSpeedMph: 86, launchDeg: 27, spinRpm: 8000 } }),
    ]],
  ];
  const numbers = (v: unknown): number[] => (typeof v === 'number' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(numbers) : []);

  it.each(bags)('%s: real numbers, parts that add up, neighbours on the right side', (_, clubs) => {
    const tuned = tuneBag(bag, clubs);
    expect(new Set(tuned.map((x) => x.club.id)).size).toBe(clubs.length);
    let answers = 0;
    for (let i = 0; i < 150; i++) {
      const c: Conditions = {
        distance: Math.round(next(1, 400)), height: Math.round(next(-80, 40)), windKmh: Math.round(next(0, 90)), windFromDeg: Math.round(next(0, 360)),
        tempC: Math.round(next(-5, 40)), altitudeM: Math.round(next(0, 1500)), firmness: pick(['soft', 'normal', 'firm']), from: 'tee',
        aimFor: pick(['stop', 'land']), windGrowsWithHeight: pick([true, false]),
      };
      const r = recommend(bag, tuned, c);
      if (r.problem !== null) continue;
      answers++;
      expect(numbers(r).every(Number.isFinite), JSON.stringify(c)).toBe(true);
      expect(r.best.finish).toBeGreaterThanOrEqual(r.best.carry);
      if (r.longer) expect(r.longer.past).toBeGreaterThan(r.best.past);
      if (r.shorter) expect(r.shorter.past).toBeLessThan(r.best.past);
      const p = r.playsLike;
      if (p) expect(c.distance + p.elevation + p.wind + p.air).toBeCloseTo(p.total, 6);
    }
    expect(answers).toBeGreaterThan(50);
  });
});

it('a bag filled in from driver, 7-iron and pitching wedge is in order, and hybrids go at least as far as the iron they replace', () => {
  const order = ['driver', '5w', '7w', '4i', '5i', '6i', '7i', '8i', '9i', 'pw', 'gw', 'sw', 'lw'];
  for (const [driver, seven, pw] of [[130, 90, 65], [160, 110, 85], [200, 130, 100], [220, 145, 115], [260, 165, 130]] as const) {
    const known = [make('driver', driver), make('7i', seven), make('pw', pw)].map((c) => ({ kind: c.kind as ClubKind, loft: c.loft, carry: c.carry!.metres }));
    const carry = (key: string): number => {
      const c = CATALOGUE.find((x) => x.key === key)!;
      return estimateCarry(c.kind as ClubKind, c.loft, known)!;
    };
    for (let i = 1; i < order.length; i++) expect(carry(order[i]!), `${order[i]} for a ${seven} m 7-iron`).toBeLessThan(carry(order[i - 1]!));
    for (const [hybrid, iron] of [['3h', '3i'], ['4h', '4i'], ['5h', '5i']] as const) expect(carry(hybrid)).toBeGreaterThanOrEqual(carry(iron));
  }
});
