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
/** Share that is neither: any distance at all. */
const ODD = 0.02;
/** How many shots what is usual counts for, for the scatter and for the share of bad ones. */
const [KNOWN, KNOWN_BAD] = [4, 12];

export function middleOf(shots: Seen[], usual: Usual): Middle | null {
  if (!shots.length) return null;
  const sorted = shots.map((s) => s.m).sort((a, b) => a - b);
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
      const near = (keeps: number, share: number) => (share * Math.exp(-((s.m - m * keeps) ** 2) / (2 * v))) / Math.sqrt(2 * Math.PI * v);
      const isGood = near(1, 1 - bad - ODD);
      const isBad = KEEPS.map((k) => near(k, bad / KEEPS.length));
      const odd = ODD / (2 * m);
      const sum = isBad.reduce((a, b) => a + b, isGood + odd);
      good[i] = isGood / sum;
      fits += Math.log(sum);
      let [pull, pull2] = [0, 0];
      [1, ...KEEPS].forEach((k, j) => {
        const w = (j ? isBad[j - 1]! : isGood) / sum;
        const e = s.m - m * k;
        top += (w * k * s.m) / v;
        under += (w * k * k) / v;
        // The part of the error that is the player's, and not the phone's or the wind's.
        const mine = own / v;
        gap += (w * ((mine * e) ** 2 + own * (1 - mine))) / (s.wild * s.wild);
        sure += w;
        if (j) poor += w;
        pull += (w * k * e) / v;
        pull2 += w * ((k * e) / v) ** 2;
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
  const least = good.reduce((a, g, i) => a + (0.4 * g) / (spread * shots[i]!.wild ** 2 + shots[i]!.unsureM ** 2), 1e-9);
  return { m, scatterM: Math.sqrt(spread), bad, unsureM: 1 / Math.sqrt(Math.max(known, least)), good: Array.from(good, (g) => g > 0.5), fits };
}
