import { describe, expect, it } from 'vitest';
import { estimateCarry, estimateSpread, refreshEstimates } from '../src/bag/estimate.ts';
import { CATALOGUE, newClub, usesPartSwings, type Bag, type Club } from '../src/bag/model.ts';
import { recommend, tuneBag, type Answer, type Conditions } from '../src/caddie/calculator.ts';
import { tuneClub } from '../src/caddie/calibrate.ts';
import { relativeWind, windParts, windWords } from '../src/caddie/wind.ts';
import type { ClubKind } from '../src/flight/clubs.ts';

const bag: Bag = { id: 'b', name: 'Test', handicap: 18, measuredTempC: 15, measuredAltitudeM: 0, updatedAt: 0 };
const CARRY: Record<string, number> = {
  driver: 200, '3w': 180, '4h': 165, '5i': 152, '6i': 142, '7i': 132, '8i': 121, '9i': 110, pw: 99, gw: 86, sw: 71,
};
const clubs: Club[] = CATALOGUE.filter((c) => CARRY[c.key] || c.key === 'putter').map((c, i) => ({
  ...newClub('b', c, i, c.key, 0),
  carry: CARRY[c.key] ? { metres: CARRY[c.key]!, estimate: false } : null,
}));
const flat: Conditions = {
  distance: 132, height: 0, windKmh: 0, windFromDeg: 0, tempC: 15, altitudeM: 0,
  firmness: 'normal', from: 'ground', aimFor: 'land', windGrowsWithHeight: false,
};
const tunedOnce = new Map<string, ReturnType<typeof tuneBag>>();
const tuned = (b: Bag, list: Club[]) => {
  const key = JSON.stringify([b, list]);
  if (!tunedOnce.has(key)) tunedOnce.set(key, tuneBag(b, list));
  return tunedOnce.get(key)!;
};
const ask = (c: Partial<Conditions>, list = clubs, b = bag): Answer => {
  const r = recommend(b, tuned(b, list), { ...flat, ...c });
  if (r.problem) throw new Error(r.problem);
  return r;
};

describe('calibration returns the distance that was entered, within 0.5 m', () => {
  it.each(CATALOGUE.filter((c) => c.kind !== 'putter').map((c) => [c.name, c] as const))('%s', (_, c) => {
    const typical = estimateCarry(c.kind as ClubKind, c.loft, [{ kind: 'iron', loft: 34, carry: 130 }])!;
    for (const share of [0.6, 0.8, 1, 1.25]) {
      for (const trajectory of ['low', 'normal', 'high'] as const) {
        const metres = typical * share;
        const club: Club = { ...newClub('b', c, 0, 'x', 0), trajectory, carry: { metres, estimate: false } };
        expect(Math.abs(tuneClub(club, bag)[0]!.carry - metres)).toBeLessThan(0.5);
      }
    }
  });
  it('works for distances measured somewhere cold and high', () => {
    const cold = { ...bag, measuredTempC: 2, measuredAltitudeM: 600 };
    expect(tuneClub(clubs.find((c) => c.id === '7i')!, cold)[0]!.carry).toBeCloseTo(132, 0);
  });
  it('tunes part swings too', () => {
    const w: Club = { ...clubs.find((c) => c.id === 'pw')!, threeQuarter: { metres: 85, estimate: true }, half: { metres: 66, estimate: true } };
    expect(tuneClub(w, bag).map((t) => [t.size, Math.round(t.carry), t.carryIsEstimate])).toEqual([
      ['full', 99, false], ['threeQuarter', 85, true], ['half', 66, true],
    ]);
  });
  it('believes a launch monitor over the table', () => {
    const c: Club = { ...clubs.find((x) => x.id === '7i')!, monitor: { ballSpeedMph: 104, launchDeg: 19, spinRpm: 6699 } };
    expect(tuneClub(c, bag)[0]!.carry).toBeCloseTo(129.3, 0);
  });
});

describe('wind direction means where it comes FROM', () => {
  it('splits into headwind and crosswind', () => {
    expect(windParts(36, 0)).toEqual({ along: -10, across: 0 }); // in your face
    expect(windParts(36, 180).along).toBeCloseTo(10); // behind
    expect(windParts(36, 90).across).toBeCloseTo(-10); // from the right, so it blows left
    expect(windParts(36, 270).across).toBeCloseTo(10);
  });
  it('a westerly is a headwind when playing west and a tailwind when playing east', () => {
    expect(relativeWind(270, 270)).toBe(0);
    expect(relativeWind(270, 90)).toBe(180);
    expect(relativeWind(270, 0)).toBe(270); // playing north, it comes from the left
    expect(relativeWind(10, 350)).toBe(20);
  });
  it('says it in words', () => {
    expect(windWords(20, 0)).toBe('into the wind');
    expect(windWords(20, 45)).toBe('into the wind from the right');
    expect(windWords(20, 270)).toBe('across from the left');
    expect(windWords(20, 180)).toBe('downwind');
    expect(windWords(0, 90)).toBe('no wind');
  });
});

describe('recommendation', () => {
  it('gives back the right club on a calm flat day, and its neighbours', () => {
    const a = ask({});
    expect([a.best.name, a.longer!.name, a.shorter!.name]).toEqual(['7-iron', '6-iron', '8-iron']);
    expect(Math.abs(a.best.past)).toBeLessThan(0.6);
    expect(a.playsLike!.total).toBeCloseTo(132, 0);
  });
  it('takes more club uphill and into the wind, less downhill and downwind', () => {
    expect(ask({ height: 10, windKmh: 20 }).best.name).toBe('5-iron');
    // The brief has 10 m down as about 10 m less and 20 km/h behind as about 7 m less: 132 plays about 114.
    expect(ask({ height: -10, windKmh: 20, windFromDeg: 180 }).best.name).toBe('9-iron');
  });
  it('plays-like parts add up', () => {
    const p = ask({ height: 8, windKmh: 15, windFromDeg: 30, tempC: 4 }).playsLike!;
    expect(132 + p.elevation + p.wind + p.air).toBeCloseTo(p.total, 6);
    expect(p.elevation).toBeGreaterThan(5);
    expect(p.wind).toBeGreaterThan(5);
    expect(p.air).toBeGreaterThan(0.5);
  });
  it('plays-like matches the brief for a bag with only a 7-iron in it', () => {
    const seven = clubs.filter((k) => k.id === '7i').map((k) => ({ ...k, carry: { metres: 130, estimate: false } }));
    const p = ask({ distance: 130, height: 10, windKmh: 20 }, seven).playsLike!;
    expect(Math.abs(p.total - 156)).toBeLessThanOrEqual(1.5);
  });
  it.each([
    ['calm', {}],
    ['a stiff headwind', { windKmh: 30 }],
    ['a gale in the face', { windKmh: 40 }],
    ['a gale behind', { windKmh: 40, windFromDeg: 180 }],
    ['well below', { height: -20 }],
    ['well above, into the wind', { height: 20, windKmh: 20 }],
  ])('plays-like never jumps, goes missing or argues with the club: %s', (_, where) => {
    let last: number | null = null;
    for (let distance = 75; distance <= 190; distance++) {
      const a = ask({ ...where, distance, from: 'tee' });
      if (a.verdict !== 'ok') continue;
      const total = a.playsLike!.total;
      if (last !== null) {
        expect(total).toBeGreaterThan(last - 0.01);
        expect(total - last).toBeLessThan(5);
      }
      last = total;
      // Judged by where it lands, the club to hit is one of the two whose usual distances are nearest.
      const byCarry = clubs.filter((k) => k.carry).sort((x, y) => Math.abs(x.carry!.metres - total) - Math.abs(y.carry!.metres - total));
      expect(byCarry.slice(0, 2).map((k) => k.id)).toContain(a.best.clubId);
    }
    expect(last).not.toBeNull();
  });
  it('after a part swing, the next longer choice is a full swing with the same club', () => {
    const wedges = clubs.map((k) => (k.id === 'sw' ? { ...k, half: { metres: 48, estimate: true } } : k));
    const a = ask({ distance: 48 }, wedges);
    expect([a.best.clubId, a.best.size]).toEqual(['sw', 'half']);
    expect([a.longer!.clubId, a.longer!.size]).toEqual(['sw', 'full']);
  });
  it('keeps a long club that clears a high target with room to spare', () => {
    // The 5-wood lands level with the 3-wood up here, but the 3-wood clears the height easily and runs on.
    const known: Record<string, number> = { driver: 200, '7i': 130, pw: 95 };
    const list = refreshEstimates(
      CATALOGUE.filter((k) => k.common || k.key === '5w').map((k, i) => ({ ...newClub('b', k, i, k.key, 0), carry: known[k.key] ? { metres: known[k.key]!, estimate: false } : null })),
    );
    for (const [distance, height] of [[185, 15], [190, 10]] as const) {
      const a = ask({ distance, height, aimFor: 'stop' }, list);
      expect([a.verdict, a.best.clubId]).toEqual(['ok', '3w']);
    }
  });
  it('takes the shorter club up a bank when it lands as far, and says what that club plays', () => {
    const known: Record<string, number> = { driver: 200, '7i': 130, pw: 95 };
    const list = refreshEstimates(
      CATALOGUE.filter((k) => k.common).map((k, i) => ({ ...newClub('b', k, i, k.key, 0), carry: known[k.key] ? { metres: known[k.key]!, estimate: false } : null })),
    );
    // The 5-iron would land closer by a metre and a half, but a slightly thin one never gets up there.
    const a = ask({ distance: 110, height: 18, aimFor: 'land' }, list);
    expect(a.best.clubId).toBe('6i');
    expect(Math.abs(a.playsLike!.total - list.find((k) => k.id === '6i')!.carry!.metres)).toBeLessThan(6);
  });
  it('forgets a part swing once the club no longer offers them', () => {
    const eight = { ...clubs.find((k) => k.id === '8i')!, threeQuarter: { metres: 104, estimate: true } };
    expect(tuneClub(eight, bag).length).toBe(2);
    expect(tuneClub({ ...eight, loft: 36 }, bag).length).toBe(1);
  });
  it('judges the wind by height above the slope, not above the ball', () => {
    // 20 m below is still 20 m of air to fall through, all of it windy.
    const steady = ask({ distance: 130, height: -20, windKmh: 40 });
    const rising = ask({ distance: 130, height: -20, windKmh: 40, windGrowsWithHeight: true });
    const carry = (a: Answer, id: string) => [a.best, a.longer, a.shorter].find((o) => o?.clubId === id)?.carry;
    const id = steady.best.clubId;
    expect(carry(rising, id)! - carry(steady, id)!).toBeLessThan(4);
  });
  it('aims into a crosswind', () => {
    expect(ask({ windKmh: 20, windFromDeg: 90 }).best.drift).toBeLessThan(-8);
    expect(ask({ windKmh: 20, windFromDeg: 270 }).best.drift).toBeGreaterThan(8);
  });
  it('counts roll when asked where the ball stops', () => {
    const land = ask({ distance: 215, from: 'tee' });
    const stop = ask({ distance: 215, from: 'tee', aimFor: 'stop' });
    expect(land.best.name).toBe('Driver');
    expect(stop.best.past).toBeGreaterThan(land.best.past + 10);
    expect(ask({ distance: 215, from: 'tee', aimFor: 'stop', firmness: 'soft' }).best.finish).toBeLessThan(stop.best.finish);
  });
  it('leaves the driver out off the ground unless the player is willing', () => {
    expect(ask({ distance: 230 }).best.name).toBe('3-wood');
    const brave = clubs.map((c) => (c.id === 'driver' ? { ...c, offGround: true } : c));
    expect(ask({ distance: 230 }, brave).best.name).toBe('Driver');
  });
  it('says so when the target is out of range', () => {
    expect(ask({ distance: 300 }).verdict).toBe('too-far');
    expect(ask({ distance: 40 }).verdict).toBe('too-close');
  });
  it('never makes up a number it cannot support', () => {
    expect(recommend(bag, [], flat)).toEqual({ problem: 'no-clubs' });
    expect(recommend(bag, tuneBag(bag, clubs.map((c) => ({ ...c, enabled: false }))), flat)).toEqual({ problem: 'no-clubs' });
    expect(recommend(bag, tuneBag(bag, clubs), { ...flat, height: 60 })).toEqual({ problem: 'cannot-reach-height' });
  });
  it('prefers a full swing unless a part swing is clearly closer', () => {
    const list = clubs.map((c) => (c.id === 'pw' ? { ...c, threeQuarter: { metres: 87, estimate: true } } : c));
    expect(ask({ distance: 86.5 }, list).best).toMatchObject({ name: 'Gap wedge', size: 'full' });
    expect(ask({ distance: 90 }, list.filter((c) => c.id !== 'gw')).best).toMatchObject({ name: 'Pitching wedge', size: 'threeQuarter' });
  });
});

describe('filling in a bag from a few clubs', () => {
  const known = [
    { kind: 'driver', loft: 10.5, carry: 200 },
    { kind: 'iron', loft: 34, carry: 130 },
    { kind: 'wedge', loft: 46, carry: 100 },
  ] as const;
  it('returns the known clubs unchanged', () => {
    for (const k of known) expect(Math.abs(estimateCarry(k.kind, k.loft, [...known])! - k.carry)).toBeLessThanOrEqual(1);
  });
  it.each([80, 105, 130, 150, 170])('is always in order for a %i m 7-iron', (seven) => {
    const order = ['driver', '3w', '5w', '4i', '5i', '6i', '7i', '8i', '9i', 'pw', 'gw', 'sw', 'lw'];
    const list = order.map((k) => {
      const c = CATALOGUE.find((x) => x.key === k)!;
      return estimateCarry(c.kind as ClubKind, c.loft, [{ kind: 'iron', loft: 34, carry: seven }])!;
    });
    for (let i = 1; i < list.length; i++) expect(list[i]).toBeLessThan(list[i - 1]!);
  });
  it('knows nothing from nothing', () => expect(estimateCarry('iron', 34, [])).toBeNull());
  it('spread grows with handicap and distance', () => {
    expect(estimateSpread('iron', 130, 25).side).toBeGreaterThan(estimateSpread('iron', 130, 5).side);
    expect(estimateSpread('driver', 200, 18).side).toBeGreaterThan(estimateSpread('iron', 130, 18).side);
  });
  it('offers part swings only with short clubs', () => {
    expect(CATALOGUE.filter(usesPartSwings).map((c) => c.key)).toEqual(['8i', '9i', 'pw', 'gw', 'sw', 'lw']);
  });
});
