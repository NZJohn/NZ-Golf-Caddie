import { describe, expect, it } from 'vitest';
import { measuredAir } from '../src/bag/estimate.ts';
import { after, chooseShot, hit, range, STRATEGIES, type CaddieAnswer, type CaddieQuestion } from '../src/caddie/caddie.ts';
import { beyond, cellAt, groundAlong, ON, type Scene } from '../src/caddie/scene.ts';
import { bell, curveAt, spaced } from '../src/caddie/spread.ts';
import { treesOf } from '../src/caddie/trees.ts';
import { speedForCarry } from '../src/flight/clubs.ts';
import { simulate } from '../src/flight/physics.ts';
import { roll, runOut } from '../src/flight/roll.ts';
import { localFrame, type LngLat } from '../src/geo/geo.ts';
import { box, golfer, low, madeUp, mid, question, realHole, spot, up, type Asked, type Golfer } from './caddieHelp.ts';

const frame = localFrame(up(0));
/** Metres right of the middle of the made-up hole. */
const rightOf = (p: LngLat): number => frame.toXY(p)[0];
function ask(hole: ReturnType<typeof madeUp>, from: LngLat, more: Asked = {}): CaddieAnswer {
  const who = more.who ?? mid;
  const a = chooseShot(question(hole.course, null, hole.hole, hole.scene, from, more), hole.scene, who.bag, who.tuned);
  if (!a) throw new Error('no answer');
  return a;
}
const wind = (kmh: number, fromDeg: number) => ({ wind: { kmh, fromDeg, source: 'forecast' as const } });

describe('on a plain hole', () => {
  const par3 = madeUp(140);
  it('picks a club that gets there, aimed at the middle', () => {
    const { best, others, why } = ask(par3, up(0), { lie: 'tee' });
    expect(['6i', '7i']).toContain(best.option.clubId);
    expect(Math.abs(rightOf(best.lands.at))).toBeLessThan(4);
    expect(best.chances.green).toBeGreaterThan(0.3);
    expect(best.layUp).toBe(false);
    expect(why).toBe('Best chance of the green');
    expect(others.map((o) => o.option.finish).some((m) => m > best.option.finish)).toBe(true);
    expect(others.map((o) => o.option.finish).some((m) => m < best.option.finish)).toBe(true);
    for (const c of [best, ...others]) {
      expect(Object.values(c.chances).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
      expect(c.option.past).toBeCloseTo(c.option.finish - 140, 0);
      expect(c.trees.verdict).toBe('clear');
    }
  });
  it('takes more club into the wind and less with it, and aims off for a side wind', () => {
    const club = (more: Asked) => ask(par3, up(0), { lie: 'tee', ...more }).best;
    const still = club({}).option.finish;
    expect(mid.tuned.find((x) => x.club.id === club(wind(35, 0)).option.clubId)!.t.carry).toBeGreaterThan(150);
    expect(mid.tuned.find((x) => x.club.id === club(wind(35, 180)).option.clubId)!.t.carry).toBeLessThan(125);
    const across = club(wind(30, 90));
    expect(across.aimDeg).toBeGreaterThan(4);
    expect(across.option.drift).toBeLessThan(-10);
    expect(Math.abs(rightOf(across.lands.at))).toBeLessThan(5);
    expect(Math.abs(across.option.finish - still)).toBeLessThan(12);
  });
  it('goes as far as it can up a long open hole', () => {
    const { best, why } = ask(madeUp(420), up(0), { lie: 'tee' });
    expect(best.option.clubId).toBe('driver');
    expect(best.layUp).toBe(false);
    expect(why).toBe('Gets you furthest up the hole');
  });
  it('a better player hits more greens in fewer strokes', () => {
    const far = golfer(30, { driver: 200, '5i': 152, '6i': 142, '7i': 132, '8i': 121 });
    const [good, poor] = [ask(par3, up(0), { lie: 'tee', who: low }).best, ask(par3, up(0), { lie: 'tee', who: far }).best];
    expect(good.chances.green).toBeGreaterThan(poor.chances.green + 0.1);
    expect(good.strokes).toBeLessThan(poor.strokes - 0.5);
  });
});

describe('trouble', () => {
  it('aims away from water down one side, further the safer they play', () => {
    const lake = madeUp(150, [box('water', 90, 175, -60, -15)]);
    const lands = STRATEGIES.map((strategy) => rightOf(ask(lake, up(0), { lie: 'tee', strategy }).best.lands.at));
    expect(lands[1]).toBeGreaterThan(2);
    expect(lands[0]).toBeGreaterThanOrEqual(lands[1]!);
    expect(lands[2]).toBeLessThanOrEqual(lands[1]!);
    expect(lands[0]! - lands[2]!).toBeGreaterThan(1);
    const wet = STRATEGIES.map((strategy) => ask(lake, up(0), { lie: 'tee', strategy }).best.chances.water);
    expect(wet[0]).toBeLessThan(wet[2]!);
  });
  it('takes enough club when all the trouble is short', () => {
    const [plain, pond] = [madeUp(136), madeUp(136, [box('water', 85, 121, -60, 60)])].map((h) => ask(h, up(0), { lie: 'tee', strategy: 'safe' }));
    expect(pond!.best.option.finish).toBeGreaterThan(plain!.best.option.finish);
    expect(pond!.best.option.finish).toBeGreaterThan(144);
    expect(pond!.best.risk).toMatch(/water/i);
  });
  it('lays up short of a creek it can’t be sure to carry, and says why', () => {
    // 215 m left, the 3-wood lands about 180, and the creek runs from 165 to 195.
    const creek = madeUp(420, [box('water', 370, 400, -80, 80)]);
    const a = ask(creek, up(205), { strategy: 'safe' });
    expect(a.best.option.finish).toBeLessThan(150);
    expect(a.best.chances.water).toBeLessThan(0.05);
    expect(a.why).toBe('3-wood brings water in front into play');
  });
  it('leaves driver in the bag when the fairway runs out into a lake', () => {
    const lake = madeUp(380, [box('water', 185, 270, -80, 80)]);
    const a = ask(lake, up(0), { lie: 'tee' });
    expect(a.best.option.clubId).not.toBe('driver');
    expect(a.best.option.finish).toBeLessThan(180);
    expect(a.why).toMatch(/^Driver brings water .* into play$/);
  });
  it('never leaves a ball in a hazard to save distance, whatever the player typed in the table', () => {
    const sand = madeUp(150, [box('bunker', 110, 131, -13, 13)]);
    const q = question(sand.course, null, sand.hole, sand.scene, up(0), { lie: 'tee' });
    const { usual, silly } = { usual: chooseShot(q, sand.scene, mid.bag, mid.tuned)!, silly: chooseShot({ ...q, strokes: { tee: [], fairway: [[10, 3]], rough: [[10, 3]], sand: [[10, 1]], recovery: [[10, 1]], green: [[10, 5]] } }, sand.scene, mid.bag, mid.tuned)! };
    expect(usual.best.chances.bunker).toBeLessThan(0.25);
    expect(silly.best.chances.bunker).toBeLessThan(0.45);
  });
  it('gets out of trees sideways when they are in the way', () => {
    // A belt of trees across the way with a gap to the left of it, and no heights known.
    const wood = madeUp(300, [box('wood', 123, 150, -5, 70)], { fairway: false });
    const a = ask(wood, up(110), { lie: 'lightRough' });
    expect(a.best.chances.trees).toBeLessThan(0.35);
    expect(rightOf(a.best.lands.at)).toBeLessThan(-8);
  });
});

describe('what the player asks for', () => {
  const long = madeUp(420);
  it('leaves their favourite distance when the green is out of reach', () => {
    const left = (favouriteM: number | null) => 220 - ask(long, up(200), { favouriteM }).best.option.finish;
    expect(left(null)).toBeLessThan(45);
    expect(Math.abs(left(90) - 90)).toBeLessThan(12);
  });
  it('plays to the spot they put the target on', () => {
    const spotted = ask(long, up(0), { lie: 'tee', target: up(150, 12), picked: true });
    expect(Math.abs(spotted.best.option.finish - 150)).toBeLessThan(12);
    expect(Math.abs(spotted.best.aimDeg)).toBeLessThan(4);
  });
  it('believes a laser over the map', () => {
    const par3 = madeUp(140);
    const [near, far] = [ask(par3, up(0), { lie: 'tee', laserM: 118 }), ask(par3, up(0), { lie: 'tee', laserM: 160 })];
    expect(far.best.option.finish - near.best.option.finish).toBeGreaterThan(30);
    expect(near.best.chances.green).toBeGreaterThan(0.3);
  });
  it('keeps to clubs that suit the lie', () => {
    const tuned = (id: string) => mid.clubs.find((c) => c.id === id)!;
    for (const [lie, ok] of [['fairwayBunker', ['iron', 'wedge']], ['greensideBunker', ['wedge']], ['heavyRough', ['hybrid', 'iron', 'wedge']]] as const) {
      const a = ask(long, up(200), { lie });
      for (const c of [a.best, ...a.others]) expect(ok).toContain(tuned(c.option.clubId).kind);
    }
  });
});

describe('what counts as the green', () => {
  it('is this hole’s, and not one it passes on the way', () => {
    const shared = madeUp(420, [box('green', 170, 230, -40, 40, 'other')]);
    const { best } = ask(shared, up(0), { lie: 'tee' });
    expect(best.option.finish).toBeGreaterThan(180);
    expect(best.chances.green).toBe(0);
    expect(best.chances.fairway).toBeGreaterThan(0.5);
  });
});

describe('when it can’t say', () => {
  const par3 = madeUp(140);
  const asked = (from: LngLat, more: Asked = {}) => chooseShot(question(par3.course, null, par3.hole, par3.scene, from, more), par3.scene, mid.bag, mid.tuned);
  it('says nothing in a competition, on the green, up close, off the map or with no clubs', () => {
    expect(asked(up(0), { competition: true })).toBeNull();
    expect(asked(up(135), { lie: 'green' })).toBeNull();
    expect(asked(up(115))).toBeNull(); // 25 m: that is a chip
    expect(asked(up(-900))).toBeNull();
    expect(chooseShot(question(par3.course, null, par3.hole, par3.scene, up(0)), par3.scene, mid.bag, [])).toBeNull();
  });
  it('lists what isn’t mapped, and is less sure', () => {
    const bare = madeUp(140, [], { fairway: false });
    const a = ask(bare, up(0), { lie: 'tee', wind: null, accuracyM: 30 });
    expect(a.missing.join()).toMatch(/heights.*forecast.*Bunkers aren’t mapped.*Water isn’t mapped.*Trees aren’t mapped/);
    expect(a.confidence).toBe('low');
  });
  it('a poor position widens the scatter', () => {
    const [good, poor] = [ask(par3, up(0), { accuracyM: 4 }), ask(par3, up(0), { accuracyM: 30 })];
    expect(poor.best.lands.acrossM).toBeGreaterThan(good.best.lands.acrossM * 1.3);
  });
});

describe('how sure it is', () => {
  it('is high for a clear choice on a hole that is well mapped, and low when the position is no good', () => {
    const h = realHole('queenstown-golf-club', 11);
    const sure = (more: Asked) => chooseShot(question(h.course, h.terrain, h.hole, h.scene, spot(h.hole, 0), { lie: 'tee', accuracyM: 4, ...more }), h.scene, mid.bag, mid.tuned)!.confidence;
    expect(sure({})).toBe('high');
    expect(sure({ wind: null })).toBe('medium');
    expect(sure({ accuracyM: 40 })).toBe('low');
  });
});

describe('it keeps still', () => {
  it('gives the same answer to the same question', () => {
    const h = realHole('clearwater-golf-club', 16);
    const q = question(h.course, h.terrain, h.hole, h.scene, spot(h.hole, 0), { lie: 'tee' });
    expect(chooseShot(q, h.scene, mid.bag, mid.tuned)).toEqual(chooseShot(q, h.scene, mid.bag, mid.tuned));
  });
  it('doesn’t flip between clubs as the player walks and the position wanders', () => {
    for (const [id, number, m] of [['clearwater-golf-club', 18, 225], ['jacks-point-golf-course', 14, 250], ['balclutha-golf-club', 5, 225]] as const) {
      const h = realHole(id, number);
      const said: string[] = [];
      let was: CaddieQuestion['was'];
      for (let i = 0; i < 16; i++) {
        const from = spot(h.hole, m + i * 0.6 + ((i * 7) % 5) - 2, ((i * 3) % 5) - 2);
        const { best } = chooseShot(question(h.course, h.terrain, h.hole, h.scene, from, { was, accuracyM: 4 }), h.scene, mid.bag, mid.tuned)!;
        was = { clubId: best.option.clubId, size: best.option.size, to: best.aim };
        if (said.at(-1) !== best.option.clubId) said.push(best.option.clubId);
      }
      expect(new Set(said).size, `${id}: ${said.join(' ')}`).toBe(said.length); // never back to one it had left
      expect(said.length).toBeLessThan(4);
    }
  });
});

// ---- Against flying every shot ----

const RAD = Math.PI / 180;
/** Every one of the shots through the whole flight simulation, over the real ground, and what becomes of each. */
function flyThemAll(q: CaddieQuestion, scene: Scene, who: Golfer, r: NonNullable<ReturnType<typeof range>>, x: Parameters<typeof hit>[1], line: Parameters<typeof hit>[2], n: number) {
  const ground = groundAlong(scene, r.ball, line.deg);
  const air = r.air(line.deg);
  const { startDeg } = hit(r.here, x, line, 1)!.flown;
  const [ux, uy] = [Math.sin(line.deg * RAD), Math.cos(line.deg * RAD)];
  const trees = treesOf(scene);
  const base = ground(0, 0);
  const cell = (m: number, side: number) => cellAt(scene, r.ball[0] + ux * m + uy * side, r.ball[1] + uy * m - ux * side);
  const kind = (m: number, side: number) => scene.surface[cell(m, side)] ?? beyond(scene, r.ball[0] + ux * m + uy * side, r.ball[1] + uy * m - ux * side);
  const counts = new Array<number>(10).fill(0);
  let strokes = 1;
  for (let i = 0; i < n; i++) {
    const swing = (v: number) => ({ ...x.t.launch, ballSpeedMph: v });
    const carry = x.pattern.carryM + x.shots[2 * i]!;
    const f = simulate({ ...swing(speedForCarry(swing, carry, measuredAir(who.bag))!), startDeg: startDeg + Math.atan(x.shots[2 * i + 1]! / x.pattern.carryM) / RAD }, air, { ground, pathStep: 0.04 });
    const l = f.landing!;
    let [end, side, caught, clear, own] = [l.carry, l.side, false, 1, true];
    for (let k = 3; k < f.path.length && !caught; k += 3) {
      const m = f.path[k]!;
      const off = f.path[k + 1]! + curveAt(x.club.shape, l.carry, m / l.carry) + ((bell(spaced(i, 13)) / 1.5) * (q.setup.accuracyM ?? 0) * (l.carry - m)) / l.carry;
      const c = cell(m, off);
      const tree = trees[c] ?? 0;
      if (!tree) own = false;
      const z = f.path[k + 2]! - (scene.ground ? ground(Math.max(15, m), off) - base : 0);
      if (!tree || z >= tree || (own && m <= 10) || (tree > 6 && z < 2)) continue;
      clear *= Math.exp((f.path[k - 3]! - m) / 5);
      if (clear < spaced(i, 11)) [caught, end, side] = [true, m, off];
    }
    if (!caught && !l.hitWhileRising) {
      const slope = (ground(end + 2, side) - ground(end - 2, side)) / 4;
      const usual = roll({ base: x.t.roll, baseLandingDeg: x.t.landingDeg, landingDeg: l.landingDeg, firmness: q.setup.firmness, slope });
      const grips: number[] = scene.known.fairways ? [ON.bunker, ON.rough, ON.path] : [ON.bunker];
      const stops: number[] = [ON.water, ON.trees, ON.building];
      end += runOut(ground, end, side, usual, (m) => grips.includes(kind(m, side)), (m) => stops.includes(kind(m, side)));
    }
    const k = caught && kind(end, side) !== ON.out ? ON.trees : kind(end, side);
    counts[k]!++;
    strokes += after(r.here, r.ball[0] + ux * end + uy * side, r.ball[1] + uy * end - ux * side, k, ux, uy, end) / n;
  }
  return { strokes, shares: counts.map((c) => c / n) };
}

describe('against flying every shot', () => {
  const N = 200;
  it.each([
    ['wanaka-golf-club', 1, 0, { lie: 'tee' }],
    ['clearwater-golf-club', 16, 0, { lie: 'tee', ...wind(35, 90) }],
    ['jacks-point-golf-course', 7, 0, { lie: 'tee', ...wind(25, 200) }],
    ['the-hills', 17, 300, { ...wind(15, 0) }],
    ['akaroa-golf-club', 6, 60, { lie: 'lightRough', accuracyM: 4 }],
    ['queenstown-golf-club', 11, 0, { lie: 'tee', ...wind(20, 300) }],
  ] as [string, number, number, Asked][])('%s %i finds the same', (id, number, m, more) => {
    const h = realHole(id, number);
    const q = question(h.course, h.terrain, h.hole, h.scene, spot(h.hole, m), more);
    const r = range(q, h.scene, mid.bag, mid.tuned)!;
    let total = 0;
    let tried = 0;
    for (const x of r.swings.filter((s) => s.t.size === 'full').filter((_, i) => i % 3 === 1))
      for (const line of [r.lines(x)[3]!, r.lines(x)[5]!]) {
        const quick = hit(r.here, x, line, N)!;
        const slow = flyThemAll(q, h.scene, mid, r, x, line, N);
        const off = Math.max(...slow.shares.map((v, i) => Math.abs(v - quick.counts[i]! / N)));
        expect(off, `${x.club.name} ${line.off}: ${slow.shares.join(' ')} | ${[...quick.counts].map((c) => c / N).join(' ')}`).toBeLessThan(0.13);
        expect(Math.abs(slow.strokes - quick.strokes), x.club.name).toBeLessThan(0.15);
        total += off;
        tried++;
      }
    expect(total / tried).toBeLessThan(0.05);
  });
});
