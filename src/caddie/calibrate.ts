import { usesPartSwings, type Bag, type Club } from '../bag/model.ts';
import { partSwing, speedForCarry, swingFor, type ClubKind, type Swing } from '../flight/clubs.ts';
import { measuredAir } from '../bag/estimate.ts';
import { simulate, type Flight, type Launch } from '../flight/physics.ts';
import { defaultRoll } from '../flight/roll.ts';

export type SwingSize = 'full' | 'threeQuarter' | 'half';

/** One swing with one club, tuned so it carries what the player says it does. */
export interface TunedSwing {
  clubId: string;
  size: SwingSize;
  launch: Launch;
  /** How this club launches at other speeds. Used for plays-like. */
  swing: Swing;
  /** Flat, still, in the conditions the distances were measured in. */
  carry: number;
  landingDeg: number;
  roll: number;
  rollIsEstimate: boolean;
  carryIsEstimate: boolean;
  /** Share of the usual carry it goes from where the ball is lying. `carry` stays the usual one. Missing on a good lie. */
  lie?: number;
}

/** The same swing from a poor lie. Null if it can't be worked out. */
export function fromLie(t: TunedSwing, lie: { carry: number; spin: number }, bag: Bag): TunedSwing | null {
  if (lie.carry === 1 && lie.spin === 1) return t;
  const usual = t.size === 'full' ? t.swing : partSwing(t.launch);
  const swing: Swing = (v) => {
    const l = usual(v);
    return { ...l, spinRpm: l.spinRpm * lie.spin };
  };
  const v = speedForCarry(swing, t.carry * lie.carry, measuredAir(bag));
  return v === null ? null : { ...t, launch: swing(v), swing, lie: lie.carry };
}

/** Every swing the club offers. Empty for a putter or a club with no usable distance. */
export function tuneClub(club: Club, bag: Bag): TunedSwing[] {
  if (club.kind === 'putter') return [];
  const kind: ClubKind = club.kind;
  const air = measuredAir(bag);
  const swing = swingFor(kind, club.loft, club.trajectory, club.monitor ?? {});
  // A typed ball speed beats a typed carry: see carryFromSpeed.
  const speed = club.monitor?.ballSpeedMph ?? (club.carry ? speedForCarry(swing, club.carry.metres, air) : null);
  if (!speed) return [];
  const launch = swing(speed);
  const full = simulate(launch, air).landing;
  if (!full) return [];
  const ownRoll = club.total !== null ? Math.max(0, club.total - full.carry) : null;
  const out: TunedSwing[] = [
    {
      clubId: club.id,
      size: 'full',
      launch,
      swing,
      carry: full.carry,
      landingDeg: full.landingDeg,
      roll: ownRoll ?? defaultRoll(kind, club.loft, full.carry),
      rollIsEstimate: ownRoll === null,
      carryIsEstimate: club.monitor?.ballSpeedMph ? false : !!club.carry?.estimate,
    },
  ];
  for (const size of ['threeQuarter', 'half'] as const) {
    const d = club[size];
    if (!d || !usesPartSwings(club)) continue; // a loft change can hide part swings the player once set
    const part = partSwing(launch);
    const v = speedForCarry(part, d.metres, air);
    const l = v === null ? null : simulate(part(v), air).landing;
    if (v === null || !l) continue;
    out.push({
      clubId: club.id,
      size,
      launch: part(v),
      swing,
      carry: l.carry,
      landingDeg: l.landingDeg,
      roll: defaultRoll(kind, club.loft, l.carry),
      rollIsEstimate: true,
      carryIsEstimate: d.estimate,
    });
  }
  return out;
}

/** A distance no ball leaves this club fast enough to reach. Almost always a typing slip. */
export const tooFar = (club: Club, bag: Bag): boolean => !!club.carry && club.kind !== 'putter' && tuneClub(club, bag).length === 0;

export interface ClubFlight {
  clubId: string;
  size: SwingSize;
  carry: number;
  total: number;
  apex: number;
  landingDeg: number;
  ballSpeedMph: number;
  launchDeg: number;
  spinRpm: number;
  estimate: boolean;
  /** Distance and height pairs for drawing. */
  path: [number, number][];
}

/** Side-on, still air. Draw and fade are not drawn: from the side they look the same. */
export function flatFlight(t: TunedSwing, bag: Bag): ClubFlight {
  const f: Flight = simulate(t.launch, measuredAir(bag), { pathStep: 0.1 });
  const path: [number, number][] = [];
  for (let i = 0; i < f.path.length; i += 3) path.push([f.path[i]!, f.path[i + 2]!]);
  return {
    clubId: t.clubId,
    size: t.size,
    carry: t.carry,
    total: t.carry + t.roll,
    apex: f.apex,
    landingDeg: t.landingDeg,
    ballSpeedMph: t.launch.ballSpeedMph,
    launchDeg: t.launch.launchDeg,
    spinRpm: t.launch.spinRpm,
    estimate: t.carryIsEstimate,
    path,
  };
}
