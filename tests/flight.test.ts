import { describe, expect, it } from 'vitest';
import { naturalShot, speedForCarry, swingFor, type ClubKind } from '../src/flight/clubs.ts';
import { airDensity, pressureAt, simulate, STILL_AIR, type Air, type Launch } from '../src/flight/physics.ts';
import { roll } from '../src/flight/roll.ts';

const KMH = 1 / 3.6;
const wind = (along: number, across = 0): Air => ({ density: 1.225, windAlong: along * KMH, windAcross: across * KMH });
const carry = (l: Launch, air = STILL_AIR, targetHeight = 0) => simulate(l, air, { targetHeight }).landing!.carry;

const DRIVER: Launch = { ballSpeedMph: 140, launchDeg: 13.2, spinRpm: 2611 };
const SEVEN: Launch = { ballSpeedMph: 104, launchDeg: 19, spinRpm: 6699 };
const WEDGE: Launch = { ballSpeedMph: 86, launchDeg: 25.7, spinRpm: 8403 };

describe("the brief's flight table, ±1 m", () => {
  it.each([
    ['driver', DRIVER, 196.7, 24.3, -15.6, 12.4, -16.0, 10.9, 14.2, 3.7],
    ['7-iron', SEVEN, 129.3, 22.5, -12.1, 9.8, -13.9, 7.7, 12.0, 3.2],
    ['pitching wedge', WEDGE, 98.0, 20.0, -11.7, 9.2, -11.4, 6.9, 9.3, 2.1],
  ])('%s', (_, l, flat, apex, up, down, head, tail, drift, thin) => {
    const f = simulate(l);
    const near = (got: number, want: number) => expect(Math.abs(got - want)).toBeLessThanOrEqual(1);
    near(f.landing!.carry, flat);
    near(f.apex, apex);
    near(carry(l, STILL_AIR, 10) - flat, up);
    near(carry(l, STILL_AIR, -10) - flat, down);
    near(carry(l, wind(-20)) - flat, head);
    near(carry(l, wind(20)) - flat, tail);
    near(simulate(l, wind(0, 20)).landing!.side, drift);
    near(carry(l, { ...STILL_AIR, density: 1.15 }) - flat, thin);
  });
});

describe("the brief's plays-like table for a 130 m 7-iron, ±1.5 m", () => {
  it.each([
    ['10 m up', 10, 0, 141],
    ['10 m down', -10, 0, 120],
    ['20 m up', 20, 0, 155],
    ['20 m down', -20, 0, 111],
    ['20 km/h headwind', 0, -20, 148],
    ['20 km/h tailwind', 0, 20, 123],
    ['10 m up into 20 km/h', 10, -20, 156],
  ])('%s', (_, height, along, want) => {
    const swing = swingFor('iron', 34);
    const v = speedForCarry(swing, 130, wind(along), height)!;
    expect(Math.abs(carry(swing(v)) - want)).toBeLessThanOrEqual(1.5);
  });
});

describe('tour averages', () => {
  // Carry in metres from the brief. The model is a fit, so 5% is the stated worst case.
  it.each([
    ['driver', 10.5, 199, 251],
    ['wood', 15, 178, 222],
    ['wood', 18, 169, 210],
    ['iron', 24, 155, 186],
    ['iron', 27, 147, 177],
    ['iron', 30.5, 139, 167],
    ['iron', 34, 129, 157],
    ['iron', 38, 119, 146],
    ['iron', 42, 109, 135],
    ['iron', 46, 98, 124],
  ] as [ClubKind, number, number, number][])('%s %f° is within 5.5%%', (kind, loft, lpga, pga) => {
    const n = naturalShot(kind, loft);
    expect(n.estimate).toBe(false);
    expect(Math.abs(carry(n.lpga) / lpga - 1)).toBeLessThan(0.055);
    expect(Math.abs(carry(n.pga) / pga - 1)).toBeLessThan(0.055);
  });
  it('marks clubs with no published figures as estimates', () => {
    expect(naturalShot('iron', 60).estimate).toBe(true);
    expect(naturalShot('wood', 21).estimate).toBe(true);
    expect(naturalShot('hybrid', 20).estimate).toBe(true);
  });
});

const ALL: [ClubKind, number][] = [
  ['driver', 10.5], ['driver', 12], ['wood', 15], ['wood', 18], ['wood', 21], ['wood', 24],
  ['hybrid', 17], ['hybrid', 20], ['hybrid', 23], ['hybrid', 27],
  ['iron', 18], ['iron', 21], ['iron', 24], ['iron', 27], ['iron', 30.5], ['iron', 34], ['iron', 38], ['iron', 42],
  ['wedge', 46], ['wedge', 50], ['wedge', 55], ['wedge', 60], ['wedge', 64],
];

describe('physics that must always hold', () => {
  it.each(ALL)('carry rises with ball speed: %s %f°', (kind, loft) => {
    for (const trajectory of ['low', 'normal', 'high'] as const) {
      const swing = swingFor(kind, loft, trajectory);
      let last = 0;
      for (let v = 30; v <= 185; v += 5) {
        const c = carry(swing(v));
        expect(c).toBeGreaterThan(last);
        last = c;
      }
    }
  });
  it('is symmetrical left and right in still air', () => {
    expect(simulate(SEVEN).landing!.side).toBeCloseTo(0, 9);
    const l = simulate(SEVEN, wind(0, -25)).landing!;
    const r = simulate(SEVEN, wind(0, 25)).landing!;
    expect(l.side).toBeCloseTo(-r.side, 9);
    expect(l.carry).toBeCloseTo(r.carry, 9);
  });
  it('a draw and a fade mirror each other, and a fade goes right', () => {
    const fade = simulate({ ...DRIVER, axisDeg: 8 }).landing!;
    const draw = simulate({ ...DRIVER, axisDeg: -8 }).landing!;
    expect(fade.side).toBeGreaterThan(5);
    expect(draw.side).toBeCloseTo(-fade.side, 9);
    expect(draw.carry).toBeCloseTo(fade.carry, 9);
  });
  it('a start line to the right goes right', () => {
    expect(simulate({ ...SEVEN, startDeg: 5 }).landing!.side).toBeCloseTo(Math.tan((5 * Math.PI) / 180) * 128.8, 0);
  });
  it("will not say it can reach a target above the ball's highest point", () => {
    expect(simulate(WEDGE, STILL_AIR, { targetHeight: 30 }).landing).toBeNull();
    expect(speedForCarry(swingFor('driver', 10.5), 60, STILL_AIR, 40)).toBeNull();
    expect(speedForCarry(swingFor('wedge', 60), 400)).toBeNull();
  });
  it('wind that grows with height matters more to a high ball', () => {
    const steady = carry(WEDGE, wind(-25));
    const real = carry(WEDGE, { ...wind(-25), windGrowsWithHeight: true });
    expect(Math.abs(real - steady)).toBeGreaterThan(0.3);
  });
});

describe('real ground', () => {
  it('matches the level target when the ground is level there', () => {
    const plateau = (x: number) => (x > 90 ? 10 : 0);
    const a = simulate(SEVEN, STILL_AIR, { ground: plateau }).landing!;
    expect(a.carry).toBeCloseTo(carry(SEVEN, STILL_AIR, 10), 6);
    expect(a.hitWhileRising).toBe(false);
  });
  it('stops at a bank in front of the ball instead of flying through it', () => {
    const bank = (x: number) => (x > 20 && x < 30 ? 15 : 0);
    const l = simulate(DRIVER, STILL_AIR, { ground: bank }).landing!;
    expect(l.carry).toBeLessThan(21);
    expect(l.hitWhileRising).toBe(true);
  });
  it('a steep wedge loses less than a flat drive on rising ground', () => {
    const slope = (x: number) => x * 0.08;
    const loss = (l: Launch) => 1 - simulate(l, STILL_AIR, { ground: slope }).landing!.carry / carry(l);
    expect(loss(WEDGE)).toBeLessThan(loss(DRIVER));
  });
  it('stops when it runs off the edge of the known ground', () => {
    expect(simulate(SEVEN, STILL_AIR, { ground: (x) => (x > 60 ? NaN : 0) }).landing).toBeNull();
  });
});

describe('air', () => {
  it('knows standard air, cold air and thin air', () => {
    expect(airDensity(15, 1013.25)).toBeCloseTo(1.225, 3);
    expect(airDensity(0, 1013.25)).toBeCloseTo(1.292, 2);
    expect(pressureAt(0)).toBeCloseTo(1013.25, 2);
    expect(pressureAt(1000)).toBeCloseTo(898.7, 0);
  });
});

describe('roll', () => {
  const base = { base: 10, baseLandingDeg: 40, landingDeg: 40, firmness: 'normal', slope: 0 } as const;
  it('gives the club its own roll in normal conditions', () => expect(roll(base)).toBeCloseTo(10));
  it('runs further on firm ground, flat landings and downslopes, and less the other way', () => {
    expect(roll({ ...base, firmness: 'firm' })).toBeGreaterThan(10);
    expect(roll({ ...base, firmness: 'soft' })).toBeLessThan(10);
    expect(roll({ ...base, landingDeg: 32 })).toBeGreaterThan(10);
    expect(roll({ ...base, landingDeg: 50 })).toBeLessThan(10);
    expect(roll({ ...base, slope: -0.1 })).toBeGreaterThan(10);
    expect(roll({ ...base, slope: 0.1 })).toBeLessThan(10);
  });
  it('never rolls backwards or forever', () => {
    expect(roll({ ...base, slope: -0.9 })).toBeLessThanOrEqual(30);
    expect(roll({ ...base, base: -4 })).toBe(0);
  });
});

it('a bank rising from the player’s feet stops the ball at once', () => {
  const bank = (x: number): number => Math.min(3, Math.max(0, x) * Math.tan((15 * Math.PI) / 180));
  const f = simulate({ ballSpeedMph: 150, launchDeg: 10, spinRpm: 2700 }, STILL_AIR, { ground: bank });
  expect(f.landing!.carry).toBeLessThan(1);
  // A touch of rounding in the ground height under the ball is not a bank.
  expect(simulate({ ballSpeedMph: 150, launchDeg: 10, spinRpm: 2700 }, STILL_AIR, { ground: () => 0.02 }).landing!.carry).toBeGreaterThan(150);
});

it('steps twice as long, as the smart caddie takes them, land within a hand’s width', () => {
  for (const l of [DRIVER, SEVEN, WEDGE, { ...DRIVER, axisDeg: 8, startDeg: -6 }])
    for (const air of [STILL_AIR, wind(-40), wind(35, 25), { ...wind(0, 40), windGrowsWithHeight: true }])
      for (const targetHeight of [0, 15, -40]) {
        const [fine, coarse] = [simulate(l, air, { targetHeight }).landing, simulate(l, air, { targetHeight, step: 0.02 }).landing];
        expect(!coarse).toBe(!fine);
        if (fine) expect(Math.hypot(coarse!.carry - fine.carry, coarse!.side - fine.side)).toBeLessThan(0.1);
      }
});
