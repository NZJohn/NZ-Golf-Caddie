/**
 * Whether a shot gets past the trees. Pure, and quick enough to ask for hundreds of shots from one spot.
 *
 * The heights come from the laser survey, which saw the tops from above. It can't see the gap under the branches, and the trees
 * have grown or been felled since, so nothing here is certain and the words say so.
 */
import { localFrame, type LngLat } from '../geo/geo.ts';
import type { Units } from '../ui/units.ts';
import type { TreeCheck } from './caddie.ts';
import { cellAt, heightAt, ON, TREE_M, type Scene } from './scene.ts';

const DEG = Math.PI / 180;
/** Metres between looks along a flight. */
const STEP = 2;
/** A wire, a pole or a bird is one square wide. A tree has this many tall squares round each of its own. */
const CROWD = 3;
/** Estimates: a tree this tall has a gap under its branches this high. Anything shorter is taken to be solid to the ground. */
const TALL_M = 6;
export const BRANCHES_M = 2;
/** Growth since the survey, and leaves the laser went through. A ball this near the top might not make it. */
const GROWN_M = 1;
/** With no laser, what is mapped as trees or scrub is at least this tall, and could be this tall. Its real height isn't known. */
const WOOD_M = { least: 3, most: 20 };
/** A position a few metres out can put the ball inside a tree that is really beside it. */
const OWN_TREE = 6;

/** How high things stand above the ground in every square. A ball that only clips the outside of a tree can slip between two looks, as it often does. */
const kept = new WeakMap<Scene, Float32Array>();
export function treesOf(s: Scene): Float32Array {
  let out = kept.get(s);
  if (out) return out;
  const { canopy, surface, columns, rows } = s;
  kept.set(s, (out = new Float32Array(columns * rows)));
  const mapped = s.known.trees === 'map';
  for (let r = 1; r < rows - 1; r++)
    for (let i = r * columns + 1; i < (r + 1) * columns - 1; i++) {
      if (!canopy) {
        if (mapped && surface[i] === ON.trees) out[i] = WOOD_M.least;
        continue;
      }
      const h = canopy[i]!;
      if (!(h >= TREE_M)) continue;
      let round = -1;
      for (let k = i - columns; k <= i + columns; k += columns) round += +(canopy[k - 1]! >= TREE_M) + +(canopy[k]! >= TREE_M) + +(canopy[k + 1]! >= TREE_M);
      if (round >= CROWD) out[i] = h;
    }
  return out;
}

/** The view from one ball along one line, to try flights against. */
export interface Skyline {
  scene: Scene;
  trees: Float32Array;
  /** The compass way that 0° is. */
  bearing: number;
  /** The ball, in the scene's metres, and its height above the sea. */
  x: number;
  y: number;
  level: number;
  /** The player says they are under trees, so the one over the ball is real. */
  underTrees: boolean;
}
export function skyline(scene: Scene, from: LngLat, bearing: number, { underTrees = false }: { underTrees?: boolean } = {}): Skyline {
  const [x, y] = localFrame(scene.origin).toXY(from);
  return { scene, trees: treesOf(scene), bearing, x, y, level: heightAt(scene, x, y), underTrees };
}

/** A flight as heights and sideways drift at even steps, to lay down over and over. */
export interface Track {
  /** Metres above the ball. */
  z: Float32Array;
  /** Metres right of the way it was aimed. */
  side: Float32Array;
}
/** From `Flight.path`: x, y, z triples. */
export function trackOf(path: readonly number[]): Track {
  const n = Math.max(1, Math.floor((path.at(-3) ?? 0) / STEP) + 1);
  const [z, side] = [new Float32Array(n), new Float32Array(n)];
  let k = 3;
  for (let i = 1; i < n; i++) {
    const x = i * STEP;
    while (k + 5 < path.length && path[k]! < x) k += 3;
    const [a, b] = [path[k - 3]!, path[k]!];
    const f = b > a ? Math.min(1, (x - a) / (b - a)) : 1;
    z[i] = path[k - 1]! + (path[k + 2]! - path[k - 1]!) * f;
    side[i] = path[k - 2]! + (path[k + 1]! - path[k - 2]!) * f;
  }
  return { z, side };
}
/** The same from an `Option`'s path of distance and height, which doesn't say which way it curved. */
export const trackAlong = (path: readonly (readonly [number, number])[]): Track => trackOf(path.flatMap(([x, z]) => [x, 0, z]));

/** One shot of many: the middle of them, turned and stretched. */
export interface Strike {
  /** Degrees right (+) or left (−) of the skyline's bearing that it finishes, before any curve of its own. */
  turnDeg: number;
  /** Where it lands, as a share of the middle shot's carry. A short one is a mishit, and flies lower too. */
  reach?: number;
  /** The ball is this far right of where it was thought to be, metres. */
  shiftM?: number;
  /** Punched low on purpose, to go under the branches. Any other shot is stopped by a tree it is lower than. */
  low?: boolean;
}
type Met = 'top' | 'maybe' | 'under';
/** Follows one shot and says each time it meets a tree, or passes `within` metres over one. `met` returns true to stop there. */
function meets(sky: Skyline, { z, side }: Track, { turnDeg, reach = 1, shiftM = 0, low: punched = false }: Strike, met: (alongM: number, how: Met, tree: number, ball: number, cell: number) => boolean, within?: number): void {
  const { trees, level, scene } = sky;
  const { ground } = scene;
  const low = reach < 1 ? reach * reach : 1;
  const spare = within ?? (scene.known.trees === 'map' ? WOOD_M.most - WOOD_M.least : GROWN_M);
  const [ux, uy] = [Math.sin((sky.bearing + turnDeg) * DEG), Math.cos((sky.bearing + turnDeg) * DEG)];
  const n = Math.floor((z.length - 1) * reach);
  let own = !sky.underTrees;
  for (let i = 1; i <= n; i++) {
    const at = i / reach;
    const j = Math.floor(at);
    const f = j + 1 < z.length ? at - j : 0;
    const k = f ? j + 1 : j;
    const y = (side[j]! * (1 - f) + side[k]! * f) * reach + shiftM;
    const x = i * STEP;
    const cell = cellAt(scene, sky.x + ux * x + uy * y, sky.y + uy * x - ux * y);
    if (cell < 0) return;
    const tree = trees[cell]!;
    if (!tree) {
      own = false;
      continue;
    }
    if (own && x <= OWN_TREE) continue;
    const ball = (z[j]! * (1 - f) + z[k]! * f) * low - (ground ? ground[cell]! - level : 0);
    if (ball >= tree + spare) continue;
    if (met(x, ball >= tree ? 'maybe' : punched && tree >= TALL_M && ball < BRANCHES_M ? 'under' : 'top', tree, ball, cell)) return;
  }
}

/** Where one shot hits a tree, metres from the ball. Null if it gets past. For judging hundreds of shots. */
export function hitsTree(sky: Skyline, track: Track, strike: Strike): number | null {
  let hit: number | null = null;
  meets(sky, track, strike, (alongM, how) => {
    if (how === 'top') hit = alongM;
    return how === 'top';
  });
  return hit;
}

/** Trees deeper than this have too many trunks in them to thread. */
const DEEP_M = 20;
/** How far along the last branches are that a punch has to stay under. Null if it hits one, the trees are too deep, or there are none to go under. */
export function underTo(sky: Skyline, track: Track, turnDeg: number): number | null {
  let from = 0;
  let to: number | null = null;
  meets(sky, track, { turnDeg, low: true }, (alongM, how) => {
    from ||= alongM;
    to = how === 'under' && alongM - from <= DEEP_M ? alongM : null;
    return to === null;
  });
  return to;
}

export interface TreeLook extends TreeCheck {
  /** About what share of these shots would catch something. An estimate. */
  share: number;
  /** A punch that goes under the branches, if the gap there is as big as is usual. */
  under: boolean;
  /** What the middle shot goes over with least to spare, or into, whatever the others do. Null when there is nothing under it. */
  over: TreeCheck['at'];
  /** Where the trouble is when the middle shot misses it: off to one side. */
  side: 'left' | 'right' | null;
  /** What `at` is. The laser sees roofs as well. */
  what: 'trees' | 'building';
  /** The heights aren't known: trees on the map, with no laser. `at.heightM` is then only a stand-in and must not be shown. */
  guessed: boolean;
}
/** How much shots from here vary: the share of the carry they come up short or long, and degrees wide. About two in three are inside each. */
export interface Vary {
  reach: number;
  sideDeg: number;
  /** How far out the ball's position could be. */
  accuracyM?: number | null;
  /** Punched low, to go under the branches. */
  low?: boolean;
}

/** Five shots across, three deep and three places the ball might really be, each counting for about as many as finish near it. */
const ACROSS: [sd: number, weight: number][] = [[-1.4, 0.16], [-0.6, 0.22], [0, 0.24], [0.6, 0.22], [1.4, 0.16]];
const THREE: [sd: number, weight: number][] = [[-1.2, 0.25], [0, 0.5], [1.2, 0.25]];
const ALONE: [sd: number, weight: number][] = [[0, 1]];
/** What a shot counts for that would only just clear, or would go under the branches. */
const COUNTS: Record<Met, number> = { top: 1, maybe: 0.5, under: 0.35 };
/** Blocked is the middle shot hitting something and this many of the rest with it, or this many whatever the middle does. */
const BLOCKED = { middle: 0.35, any: 0.8 };
const RISKY = 0.12;

type Thing = NonNullable<TreeCheck['at']> & { cell: number };
/** The usual shot, and what the ones around it would do. `aimDeg` is right (+) or left (−) of the skyline's bearing. */
export function checkTrees(sky: Skyline, track: Track, aimDeg: number, vary: Vary): TreeLook {
  let share = 0;
  let middle = null as Met | null;
  let beside = null as Thing | null;
  const sides = { left: 0, right: 0 };
  for (const [sd, w] of ACROSS)
    for (const [far, wf] of THREE)
      for (const [off, wo] of vary.accuracyM ? THREE : ALONE) {
        const wide = sd * vary.sideDeg;
        let worst = 0;
        meets(sky, track, { turnDeg: aimDeg + wide, reach: Math.max(0.3, 1 + far * vary.reach), shiftM: off * (vary.accuracyM ?? 0), low: vary.low ?? false }, (alongM, how, heightM, ballM, cell) => {
          if (COUNTS[how] <= worst) return false;
          worst = COUNTS[how];
          if (!sd && !far && !off) middle = how;
          if (!beside || heightM - ballM > beside.heightM - beside.ballM) beside = { alongM, heightM, ballM, cell };
          return worst === 1;
        });
        const n = w * wf * wo * worst;
        share += n;
        if (wide + off) sides[wide + off < 0 ? 'left' : 'right'] += n;
      }
  const verdict = (middle === 'top' && share >= BLOCKED.middle) || share >= BLOCKED.any ? 'blocked' : middle || share >= RISKY ? 'risky' : 'clear';
  const { left, right } = sides;
  const over = closest(sky, track, aimDeg);
  const it = middle || verdict === 'clear' ? over : beside;
  const only = (x: Thing | null) => x && { alongM: x.alongM, heightM: x.heightM, ballM: x.ballM };
  return {
    verdict,
    at: only(it),
    over: only(over),
    share,
    under: middle === 'under',
    side: middle || verdict === 'clear' ? null : left > 1.5 * right ? 'left' : right > 1.5 * left ? 'right' : null,
    what: it && sky.scene.surface[it.cell] === ON.building ? 'building' : 'trees',
    guessed: sky.scene.known.trees === 'map',
  };
}

/** The thing under the middle of the flight that it clears by least, or that is most in its way. Null when it crosses nothing. */
function closest(sky: Skyline, track: Track, aimDeg: number): Thing | null {
  let best: Thing | null = null;
  meets(
    sky,
    track,
    { turnDeg: aimDeg },
    (alongM, _, heightM, ballM, cell) => {
      if (!best || ballM - heightM < best.ballM - best.heightM) best = { alongM, heightM, ballM, cell };
      return false;
    },
    Infinity,
  );
  return best;
}

/** Trees this far apart along the line are one lot of trees. */
const NEAR_M = 25;
/** How a shot gets on with the trees, as a sentence. Null when there is nothing over there to speak of. */
export function treeWords(l: TreeLook, u: Units): string | null {
  const { at, verdict } = l;
  if (!at) return null;
  const them = l.what === 'building' ? 'the building' : 'the trees';
  const it = l.what === 'building' ? 'it' : 'them';
  const away = `${u.say(at.alongM)} away`;
  const thing = l.what === 'building' ? 'A building' : 'Trees';
  if (verdict === 'clear') return l.guessed ? `Goes high over ${them} ${away}. Their height isn’t known.` : `Clears ${them} ${away} by about ${u.say(at.ballM - at.heightM)}.`;
  if (l.guessed) return `${thing} on the map ${away}${l.side ? `, on the ${l.side}` : ''}. How tall isn’t known, so check they’re not in your way.`;
  if (verdict === 'risky') {
    if (l.under) return `Goes under the branches ${away}, if there’s a gap. The survey can’t see one.`;
    const spare = l.over ? l.over.ballM - l.over.heightM : -1;
    const same = !!l.over && Math.abs(l.over.alongM - at.alongM) < NEAR_M;
    // What is drawn under the flight comes first, or the picture and the words would be about different trees.
    const over = spare >= 0 ? `Clears ${them} ${u.say(l.over!.alongM)} away by ${spare < 2 ? 'only ' : ''}about ${u.say(Math.max(1, spare))}. ` : '';
    if (l.side) return `${over}${over && same ? '' : `${thing} on the ${l.side}, ${away}. `}One that strays ${l.side} could catch ${it}.`;
    if (over && same) return `${over}A thin one could catch ${it}.`;
  }
  if (verdict === 'risky' || at.ballM > at.heightM) return `${thing} either side of the line, ${away}. There isn’t much room.`;
  const high = at.heightM - at.ballM < 1.5 ? 'about level with the top' : at.ballM < 1 ? 'hardly off the ground' : `only about ${u.say(at.ballM)} up`;
  return `${thing} in the way ${away}, about ${u.say(at.heightM)} tall. The ball is ${high} there.`;
}
/** Where the trees come from, and how far to trust that. */
export function treeSource({ trees, treesFrom }: Scene['known'], leftOut = false): string {
  if (trees === 'laser') return `Trees are from a laser survey${treesFrom ? ` in ${treesFrom}` : ''}. They grow, and some get felled.${leftOut ? ' It shows some close in front of this tee, and they are left out, so look for yourself.' : ''}`;
  return trees === 'map' ? 'Trees are from the map, which doesn’t say how tall they are.' : 'Trees aren’t mapped here.';
}
