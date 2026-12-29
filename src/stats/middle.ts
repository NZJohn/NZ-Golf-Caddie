/**
 * Where the middle of a player's good shots with a club is, and how far they scatter. Pure.
 *
 * Not a plain average, and not quite a median either. A share of anyone's shots are caught badly and come up well short, so
 * both sit below what a good one does, by a couple of metres for an 18 handicapper. Here each shot is weighed by how likely it
 * is to have been a good one, a bad one or something odd, such as the wrong club written down. It starts from what is usual for
 * the handicap, so it says something sensible from half a dozen shots, and that counts for less with every shot.
 */
import { LEAST_LOST, MOST_LOST } from '../caddie/spread.ts';

export interface Seen {
  m: number;
  /** When all that is known is that it was somewhere from `m` to here. */
  to?: number;
  /** How many times wider than usual shots like this one scatter, from a poor lie. */
  wild: number;
  /** How far out this figure itself could be, two times in three. */
  unsureM: number;
}
export interface Usual {
  /** Two good shots in three are within this of the middle. */
  scatterM: number;
  /** Share caught badly. */
  bad: number;
}
export interface Middle {
  m: number;
  scatterM: number;
  bad: number;
  /** How far out the middle could still be, two times in three. */
  unsureM: number;
  /** For each shot, whether it was most likely a good one. */
  good: boolean[];
  /** How well these figures explain the shots: the log of how likely they make them. */
  fits: number;
}

/** What a badly caught shot keeps of its distance, in steps as likely as each other. The caddie's own figures. */
const KEEPS = Array.from({ length: 6 }, (_, i) => 1 - (LEAST_LOST + (MOST_LOST - LEAST_LOST) * ((i + 0.5) / 6) ** 2));
/** A good strike, and then those. */
const STRIKES = [1, ...KEEPS];
/** Share that is neither: any distance at all. */
const ODD = 0.02;
/** How many shots what is usual counts for, for the scatter and for the share of bad ones. */
const [KNOWN, KNOWN_BAD] = [4, 12];

/** What it says of itself is a little too sure, because the scatter and the bad ones are guessed at as well. By trying it: see the tests. */
const WIDER = 1.2;

const ROOT_TAU = Math.sqrt(2 * Math.PI);
const height = (z: number): number => Math.exp(-(z * z) / 2) / ROOT_TAU;
/** Share of a bell curve below `z`. Hastings' sum, good to 0.0000001. */
function below(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail = height(z) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - tail : tail;
}
/**
 * A figure from a bell curve of which only the two ends are known: how likely that is for each metre between them, and what it
 * then was on average and how much it could vary. With no `to`, it is known.
 */
export function between(middle: number, spread: number, from: number, to?: number): { near: number; mean: number; vary: number } {
  if (to === undefined || to - from < 0.01) return { near: height((from - middle) / spread) / spread, mean: from, vary: 0 };
  const [a, b] = [(from - middle) / spread, (to - middle) / spread];
  const share = b < 0 ? below(b) - below(a) : below(-a) - below(-b);
  // Far out in the tail there is nothing left to divide by, and it was hard up against the nearer end.
  if (share < 1e-9) return { near: 0, mean: Math.abs(a) < Math.abs(b) ? from : to, vary: 0 };
  const lean = (height(a) - height(b)) / share;
  return { near: share / (to - from), mean: middle + spread * lean, vary: spread * spread * Math.max(0, 1 + (a * height(a) - b * height(b)) / share - lean * lean) };
}
const about = (s: Seen): number => (s.to === undefined ? s.m : (s.m + s.to) / 2);

export function middleOf(shots: Seen[], usual: Usual): Middle | null {
  if (!shots.length) return null;
  const sorted = shots.map(about).sort((a, b) => a - b);
  // From two places, because a few bad ones in a handful of shots can look like the good ones to it.
  const from = [0.5, 0.75].map((q) => fit(shots, usual, sorted[Math.floor(q * (sorted.length - 1))]!));
  return from[1]!.fits > from[0]!.fits + 1e-6 ? from[1]! : from[0]!;
}

/**
 * How many times over two in three (1, 2, 3 "sigmas") the shots speak against the middle being at `m`. The scatter and the share of
 * bad ones may be whatever suits `m` best, so a run of bad luck isn't taken for a shorter club.
 */
export const against = (shots: Seen[], usual: Usual, found: Middle, m: number): number => Math.sqrt(2 * Math.max(0, found.fits - fit(shots, usual, m, true).fits));

/** `held` keeps the middle where it starts. */
function fit(shots: Seen[], usual: Usual, start: number, held = false): Middle {
  let [m, spread, bad] = [start, usual.scatterM ** 2, usual.bad];
  const good = new Float64Array(shots.length);
  let [known, fits] = [0, 0];
  for (let turn = 0; turn < 60; turn++) {
    let [top, under, gap, sure, poor, all] = [0, 0, 0, 0, 0, 0];
    known = fits = 0;
    shots.forEach((s, i) => {
      const own = spread * s.wild * s.wild;
      const v = own + s.unsureM ** 2;
      const as = STRIKES.map((k) => between(m * k, Math.sqrt(v), s.m, s.to));
      const isGood = (1 - bad - ODD) * as[0]!.near;
      const isBad = KEEPS.map((_, j) => (bad / KEEPS.length) * as[j + 1]!.near);
      const odd = ODD / (2 * m);
      const sum = isBad.reduce((a, b) => a + b, isGood + odd);
      good[i] = isGood / sum;
      fits += Math.log(sum);
      let [pull, pull2] = [0, 0];
      STRIKES.forEach((k, j) => {
        const w = (j ? isBad[j - 1]! : isGood) / sum;
        const { mean, vary } = as[j]!;
        const e = mean - m * k;
        top += (w * k * mean) / v;
        under += (w * k * k) / v;
        // The part of the error that is the player's, and not the phone's or the wind's.
        const mine = own / v;
        gap += (w * (mine * mine * (e * e + vary) + own * (1 - mine))) / (s.wild * s.wild);
        sure += w;
        if (j) poor += w;
        pull += (w * k * e) / v;
        pull2 += (w * k * k * (e * e + vary)) / (v * v);
      });
      all += sure ? 1 : 0;
      known += pull2 - pull * pull;
    });
    known = under - known;
    const next = held ? m : top / under;
    const wider = (gap + KNOWN * usual.scatterM ** 2) / (sure + KNOWN);
    const worse = (poor + KNOWN_BAD * usual.bad) / (all + KNOWN_BAD);
    const moved = Math.abs(next - m) + Math.abs(Math.sqrt(wider) - Math.sqrt(spread)) + 10 * Math.abs(worse - bad);
    [m, spread, bad] = [next, wider, worse];
    if (moved < 0.005) break;
  }
  fits -= KNOWN * (Math.log(spread) / 2 + usual.scatterM ** 2 / (2 * spread)) - KNOWN_BAD * (usual.bad * Math.log(bad) + (1 - usual.bad) * Math.log(1 - bad));
  const least = good.reduce((a, g, i) => a + ((shots[i]!.to === undefined ? 0.4 : 0.1) * g) / (spread * shots[i]!.wild ** 2 + shots[i]!.unsureM ** 2), 1e-9);
  return { m, scatterM: Math.sqrt(spread), bad, unsureM: WIDER / Math.sqrt(Math.max(known, least)), good: Array.from(good, (g) => g > 0.5), fits };
}
