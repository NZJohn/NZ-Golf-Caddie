/**
 * Whether a shot gets past the trees. Pure, and quick enough to ask for hundreds of shots from one spot.
 *
 * The heights come from the laser survey, which saw the tops from above. It can't see the gap under the branches, and the trees
 * have grown or been felled since, so nothing here is certain and the words say so.
 */
import { localFrame, type LngLat } from '../geo/geo.ts';
import type { TreeCheck } from './caddie.ts';
import { SURFACES, type Scene } from './scene.ts';

const DEG = Math.PI / 180;
/** Metres between looks along a flight. */
const STEP = 2;
/** Lower than this is long grass, a bush to hit over, or the survey's own noise. */
const TREE_M = 2;
/** A wire, a pole or a bird is one square wide. A tree has this many tall squares round each of its own. */
const CROWD = 3;
/** Estimates: a tree this tall has a gap under its branches this high. Anything shorter is taken to be solid to the ground. */
const TALL_M = 6;
export const BRANCHES_M = 2;
/** Growth since the survey, and leaves the laser went through. A ball this near the top might not make it. */
const GROWN_M = 1;
/** With no laser, a mapped wood is at least this tall, and could be this tall. Its real height isn't known. */
const WOOD_M = { least: 5, most: 20 };
/** A position a few metres out can put the ball inside a tree that is really beside it. */
const OWN_TREE = 10;

/** How high things stand above the ground in every square. A ball that only clips the outside of a tree can slip between two looks, as it often does. */
const kept = new WeakMap<Scene, Float32Array>();
function treesOf(s: Scene): Float32Array {
  let out = kept.get(s);
  if (out) return out;
  const { canopy, surface, columns, rows } = s;
  kept.set(s, (out = new Float32Array(columns * rows)));
  const mapped = s.known.trees === 'map';
  const TREES = SURFACES.indexOf('trees');
  for (let r = 1; r < rows - 1; r++)
    for (let i = r * columns + 1; i < (r + 1) * columns - 1; i++) {
      if (!canopy) {
        if (mapped && surface[i] === TREES) out[i] = WOOD_M.least;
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
  /** The ball, in the scene's metres from its south-west corner, and its height above the sea. */
  x: number;
  y: number;
  level: number;
  /** The player says they are under trees, so the one over the ball is real. */
  underTrees: boolean;
}
export function skyline(scene: Scene, from: LngLat, bearing: number, { underTrees = false }: { underTrees?: boolean } = {}): Skyline {
  const [bx, by] = localFrame(scene.origin).toXY(from);
  const [x, y] = [bx - scene.west, by - scene.south];
  const level = scene.ground?.[Math.floor(y / scene.stepM) * scene.columns + Math.floor(x / scene.stepM)] ?? 0;
  return { scene, trees: treesOf(scene), bearing, x, y, level: Number.isNaN(level) ? 0 : level, underTrees };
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
}
type Met = 'top' | 'maybe' | 'under';
/** Follows one shot and says each time it meets a tree, or passes `within` metres over one. `met` returns true to stop there. */
function meets(sky: Skyline, { z, side }: Track, { turnDeg, reach = 1, shiftM = 0 }: Strike, met: (alongM: number, how: Met, tree: number, ball: number) => boolean, within?: number): void {
  const { trees, level } = sky;
  const { stepM, columns, rows, ground, known } = sky.scene;
  const low = reach < 1 ? reach * reach : 1;
  const spare = within ?? (known.trees === 'map' ? WOOD_M.most - WOOD_M.least : GROWN_M);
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
    const col = Math.floor((sky.x + ux * x + uy * y) / stepM);
    const row = Math.floor((sky.y + uy * x - ux * y) / stepM);
    if (col < 0 || row < 0 || col >= columns || row >= rows) return;
    const cell = row * columns + col;
    const tree = trees[cell]!;
    if (!tree) {
      own = false;
      continue;
    }
    if (own && x <= OWN_TREE) continue;
    const up = ground ? ground[cell]! - level : 0;
    const ball = (z[j]! * (1 - f) + z[k]! * f) * low - (up || 0);
    if (ball >= tree + spare) continue;
    if (met(x, ball >= tree ? 'maybe' : tree >= TALL_M && ball < BRANCHES_M ? 'under' : 'top', tree, ball)) return;
  }
}

/** Where one shot hits a tree, metres from the ball. Null if it gets past, over the top or under the branches. For judging hundreds of shots. */
export function hitsTree(sky: Skyline, track: Track, strike: Strike): number | null {
  let hit: number | null = null;
  meets(sky, track, strike, (alongM, how) => {
    if (how === 'top') hit = alongM;
    return how === 'top';
  });
  return hit;
}

export interface TreeLook extends TreeCheck {
  /** About what share of these shots would catch something. An estimate. */
  share: number;
  /** The middle shot goes under the branches, if the gap there is as big as is usual. */
  under: boolean;
  /** Where the trouble is when the middle shot misses it: off to one side. */
  side: 'left' | 'right' | null;
  /** The heights aren't known: a wood on the map, with no laser. `at.heightM` is then only a stand-in and must not be shown. */
  guessed: boolean;
}
/** How much shots from here vary: the share of the carry they come up short or long, and degrees wide. About two in three are inside both. */
export interface Vary {
  reach: number;
  sideDeg: number;
  /** How far out the ball's position could be. */
  accuracyM?: number;
}

/** Five shots across, three deep and three places the ball might really be, each counting for about as many as finish near it. */
const ACROSS: [sd: number, weight: number][] = [[-1.4, 0.16], [-0.6, 0.22], [0, 0.24], [0.6, 0.22], [1.4, 0.16]];
const THREE: [sd: number, weight: number][] = [[-1.2, 0.25], [0, 0.5], [1.2, 0.25]];
/** What a shot counts for that would only just clear, or would go under the branches. */
const HALF: Record<Met, number> = { top: 1, maybe: 0.5, under: 0.35 };
/** In the way of the middle shot and of this many of the rest is blocked. So is this many whatever the middle does. */
const BLOCKED = { middle: 0.35, any: 0.8 };
const RISKY = 0.12;

/** The usual shot, and what the ones around it would do. `aimDeg` is right (+) or left (−) of the skyline's bearing. */
export function checkTrees(sky: Skyline, track: Track, aimDeg: number, vary: Vary): TreeLook {
  let share = 0;
  let middle: Met | null = null;
  const sides = { left: 0, right: 0 };
  let beside: TreeCheck['at'] = null;
  for (const [sd, w] of ACROSS)
    for (const [far, wf] of THREE)
      for (const [off, wo] of vary.accuracyM ? THREE : ALONE) {
        let worst = 0;
        meets(sky, track, { turnDeg: aimDeg + sd * vary.sideDeg, reach: Math.max(0.3, 1 + far * vary.reach), shiftM: off * (vary.accuracyM ?? 0) }, (alongM, how, heightM, ballM) => {
          if (HALF[how] > worst) {
            worst = HALF[how];
            if (!sd && !far && !off) middle = how;
            if (!beside || heightM - ballM > beside.heightM - beside.ballM) beside = { alongM, heightM, ballM };
          }
          return worst === 1;
        });
        share += w * wf * wo * worst;
        const way = sd * vary.sideDeg + off;
        if (worst && way) sides[way < 0 ? 'left' : 'right'] += worst * w * wf * wo;
      }
  const how = middle as Met | null;
  const verdict = (how === 'top' && share >= BLOCKED.middle) || share >= BLOCKED.any ? 'blocked' : how || share >= RISKY ? 'risky' : 'clear';
  return {
    verdict,
    at: how || verdict === 'clear' ? closest(sky, track, aimDeg) : beside,
    share,
    under: how === 'under',
    side: how || verdict === 'clear' || sides.left === sides.right ? null : sides.left > sides.right * 1.5 ? 'left' : sides.right > sides.left * 1.5 ? 'right' : null,
    guessed: sky.scene.known.trees === 'map',
  };
}
const ALONE: [number, number][] = [[0, 1]];

/** The thing under the middle of the flight that it clears by least, or that is most in its way. Null when it crosses nothing. */
function closest(sky: Skyline, track: Track, aimDeg: number): TreeCheck['at'] {
  let best: TreeCheck['at'] = null;
  meets(
    sky,
    track,
    { turnDeg: aimDeg },
    (alongM, _, heightM, ballM) => {
      if (!best || ballM - heightM < best.ballM - best.heightM) best = { alongM, heightM, ballM };
      return false;
    },
    Infinity,
  );
  return best;
}
