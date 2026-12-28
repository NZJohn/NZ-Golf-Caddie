/**
 * Whether a shot gets past the trees. Pure, and quick enough to ask for hundreds of shots from one spot.
 *
 * `skyline` looks round from the ball: how high the trees stand in each direction, every couple of metres. A flight is then
 * laid along one direction of it. The heights come from the laser survey, which saw the tops from above. It can't see the gap
 * under the branches, and the trees have grown or been felled since, so nothing here is certain and the words say so.
 */
import { localFrame, type LngLat } from '../geo/geo.ts';
import type { TreeCheck } from './caddie.ts';
import type { Scene } from './scene.ts';

const DEG = Math.PI / 180;
/** Metres between looks along each direction, and degrees between directions. */
const STEP = 2;
const TURN = 0.5;
/** Lower than this is long grass, a bush to hit over, or the survey's own noise. */
const TREE_M = 2;
/** A wire, a pole or a bird is one square wide. A tree has this many tall squares round each of its own. */
const CROWD = 3;
/** Estimates: a tree this tall has a gap under its branches this high. Anything shorter is taken to be solid to the ground. */
const TALL_M = 6;
export const BRANCHES_M = 2;
/** How far under branches anyone would try to thread a ball. */
const UNDER_FAR = 20;
/** Growth since the survey, and leaves the laser went through. A ball this near the top might not make it. */
const GROWN_M = 1;
/** With no laser, a mapped wood is at least this tall, and could be this tall. Its real height isn't known. */
const WOOD_M = { least: 5, most: 20 };
/** A position a few metres out can put the ball inside a tree that is really beside it. */
const OWN_TREE = 10;

/** One direction from the ball. Heights are above the ground at each step. */
interface Row {
  tree: Float32Array;
  /** The ground there, above (+) or below (−) the ball. */
  ground: Float32Array;
  /** First and last steps with anything standing on them. */
  first: number;
  last: number;
}
export interface Skyline {
  /** The compass way that 0° is. */
  bearing: number;
  known: Scene['known']['trees'];
  /** Year of the survey, where there is one. */
  year: string | null;
  /** What stands in one direction, degrees right (+) or left (−) of `bearing`. Null when nothing does. */
  row: (turnDeg: number) => Row | null;
}

/** Looks round from the ball. Each direction is only worked out when it is asked for, and then kept. */
export function skyline(scene: Scene, from: LngLat, bearing: number, { underTrees = false }: { underTrees?: boolean } = {}): Skyline {
  const { stepM, columns, rows: height, west, south, canopy, ground, surface } = scene;
  const [bx, by] = localFrame(scene.origin).toXY(from);
  const cell = (x: number, y: number): number => {
    const col = Math.floor((x - west) / stepM);
    const row = Math.floor((y - south) / stepM);
    return col < 0 || row < 0 || col >= columns || row >= height ? -1 : row * columns + col;
  };
  const mapped = scene.known.trees === 'map';
  const tall = (i: number): boolean => {
    let n = 0;
    for (let dy = -columns; dy <= columns; dy += columns) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && canopy![i + dx + dy]! >= TREE_M) n++;
    return n >= CROWD;
  };
  const treeAt = (i: number): number => {
    if (canopy) return canopy[i]! >= TREE_M && tall(i) ? canopy[i]! : 0;
    return mapped && surface[i] === TREES ? WOOD_M.least : 0;
  };
  const here = cell(bx, by);
  const level = ground && here >= 0 && !Number.isNaN(ground[here]!) ? ground[here]! : 0;
  const steps = Math.ceil(Math.hypot(columns, height) * stepM / STEP);

  const look = (deg: number): Row | null => {
    const [ux, uy] = [Math.sin(deg * DEG), Math.cos(deg * DEG)];
    let tree: Float32Array | null = null;
    const floor = new Float32Array(steps);
    let [first, last] = [-1, -1];
    let own = !underTrees;
    let was = 0;
    for (let i = 0; i < steps; i++) {
      const r = i * STEP;
      const i0 = cell(bx + ux * r, by + uy * r);
      if (i0 < 0) break;
      if (ground && !Number.isNaN(ground[i0]!)) was = ground[i0]! - level;
      floor[i] = was;
      // Wide enough that nothing stands between this direction and the next.
      const wide = Math.max(0.75, r * Math.tan((TURN / 2) * DEG));
      const n = Math.ceil(wide);
      let top = 0;
      for (let k = -n; k <= n; k++) {
        const s = (k * wide) / n;
        for (let a = r - STEP / 4; a < r + STEP / 2; a += STEP / 2) {
          const j = cell(bx + ux * a + uy * s, by + uy * a - ux * s);
          if (j >= 0) top = Math.max(top, treeAt(j));
        }
      }
      if (own && (top === 0 || r > OWN_TREE)) own = false;
      if (!top || own) continue;
      tree ??= new Float32Array(steps);
      tree[i] = top;
      if (first < 0) first = i;
      last = i;
    }
    return tree && { tree, ground: floor, first, last };
  };
  const kept = new Map<number, Row | null>();
  return {
    bearing,
    known: scene.known.trees,
    year: scene.known.treesFrom,
    row: (turnDeg) => {
      const k = Math.round(turnDeg / TURN);
      let r = kept.get(k);
      if (r === undefined) kept.set(k, (r = look(bearing + k * TURN)));
      return r;
    },
  };
}
const TREES = 6; // SURFACES.indexOf('trees'), kept as a number because this runs in the inner loop

/** A flight as heights and sideways turn at even steps along the ground, to lay against a skyline over and over. */
export interface Track {
  /** Metres above the ball. */
  z: Float32Array;
  /** Degrees right of the way it was aimed. */
  turn: Float32Array;
}
/** From `Flight.path`: x, y, z triples. */
export function trackOf(path: readonly number[]): Track {
  const far = path.length ? Math.hypot(path.at(-3)!, path.at(-2)!) : 0;
  const n = Math.floor(far / STEP) + 1;
  const [z, turn] = [new Float32Array(n), new Float32Array(n)];
  let k = 3;
  for (let i = 1; i < n; i++) {
    const r = i * STEP;
    while (k + 5 < path.length && Math.hypot(path[k]!, path[k + 1]!) < r) k += 3;
    const [a, b] = [Math.hypot(path[k - 3]!, path[k - 2]!), Math.hypot(path[k]!, path[k + 1]!)];
    const f = b > a ? Math.min(1, (r - a) / (b - a)) : 1;
    z[i] = path[k - 1]! + (path[k + 2]! - path[k - 1]!) * f;
    turn[i] = Math.atan2(path[k - 2]! + (path[k + 1]! - path[k - 2]!) * f, path[k - 3]! + (path[k]! - path[k - 3]!) * f) / DEG;
  }
  return { z, turn };
}
/** The same from an `Option`'s path of distance and height, which doesn't say which way it curved. */
export const trackAlong = (path: readonly (readonly [number, number])[]): Track => trackOf(path.flatMap(([x, z]) => [x, 0, z]));

/** One shot of many: the middle of them, turned and stretched. */
export interface Strike {
  /** Degrees right of the skyline's bearing that it sets off, or finishes, wide of. */
  turnDeg: number;
  /** Where it lands, as a share of the middle shot's carry. A short one is a mishit, and flies lower too. */
  reach?: number;
  /** The ball is this far right of where it was thought to be, metres. */
  shiftM?: number;
}
type Met = 'top' | 'maybe' | 'under';
function meets(sky: Skyline, { z, turn }: Track, { turnDeg, reach = 1, shiftM = 0 }: Strike, met: (i: number, how: Met, row: Row, ball: number) => boolean): void {
  const low = reach < 1 ? reach * reach : 1;
  const n = Math.min(Math.floor((z.length - 1) * reach), 10_000);
  const spare = sky.known === 'laser' ? GROWN_M : WOOD_M.most - WOOD_M.least;
  for (let i = 1; i <= n; i++) {
    const at = i / reach;
    const j = Math.floor(at);
    const f = at - j;
    const row = sky.row(turnDeg + turn[j]! + (shiftM ? Math.atan2(shiftM, i * STEP) / DEG : 0));
    if (!row || i > row.last || i >= row.tree.length) continue;
    const tree = row.tree[i]!;
    if (!tree) continue;
    const ball = (z[j]! * (1 - f) + (z[j + 1] ?? z[j]!) * f) * low - row.ground[i]!;
    if (ball >= tree + spare) continue;
    if (met(i, ball >= tree ? 'maybe' : tree >= TALL_M && ball < BRANCHES_M ? 'under' : 'top', row, ball)) return;
  }
}

/** Where one shot hits a tree, metres from the ball. Null if it gets past, over the top or under the branches. For judging hundreds of shots. */
export function hitsTree(sky: Skyline, track: Track, strike: Strike): number | null {
  let hit: number | null = null;
  meets(sky, track, strike, (i, how) => {
    if (how === 'top') hit = i * STEP;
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
const BLOCKED = { middle: 0.35, any: 0.6 };
const RISKY = 0.12;

/** The usual shot, and what the ones around it would do. `aimDeg` is right (+) or left (−) of the skyline's bearing. */
export function checkTrees(sky: Skyline, track: Track, aimDeg: number, vary: Vary): TreeLook {
  let share = 0;
  let middle: Met | null = null;
  const sides = { left: 0, right: 0 };
  let beside: { i: number; tree: number; ball: number } | null = null;
  for (const [sd, w] of ACROSS)
    for (const [far, wf] of THREE)
      for (const [off, wo] of vary.accuracyM ? THREE : ALONE) {
        let worst = 0;
        meets(sky, track, { turnDeg: aimDeg + sd * vary.sideDeg, reach: Math.max(0.3, 1 + far * vary.reach), shiftM: off * (vary.accuracyM ?? 0) }, (i, how, row, ball) => {
          if (HALF[how] > worst) {
            worst = HALF[how];
            if (!sd && !far && !off) middle = how;
            if (!beside || row.tree[i]! - ball > beside.tree - beside.ball) beside = { i, tree: row.tree[i]!, ball };
          }
          return worst === 1;
        });
        share += w * wf * wo * worst;
        const way = sd * vary.sideDeg + off;
        if (worst && way) sides[way < 0 ? 'left' : 'right'] += worst * w * wf * wo;
      }
  const how = middle as Met | null;
  const verdict = (how === 'top' && share >= BLOCKED.middle) || share >= BLOCKED.any ? 'blocked' : how || share >= RISKY ? 'risky' : 'clear';
  const b = beside as { i: number; tree: number; ball: number } | null;
  const near = closest(sky, track, aimDeg) ?? (verdict === 'clear' || !b ? null : { alongM: b.i * STEP, heightM: b.tree, ballM: b.ball });
  return {
    verdict,
    at: near,
    share,
    under: how === 'under',
    side: how || verdict === 'clear' || sides.left === sides.right ? null : sides.left > sides.right * 1.5 ? 'left' : sides.right > sides.left * 1.5 ? 'right' : null,
    guessed: sky.known === 'map',
  };
}
const ALONE: [number, number][] = [[0, 1]];

/** The thing under the middle of the flight that it clears by least, or that is most in its way. Null when it crosses nothing. */
function closest(sky: Skyline, { z, turn }: Track, aimDeg: number): TreeCheck['at'] {
  let best: TreeCheck['at'] = null;
  for (let i = 1; i < z.length; i++) {
    const row = sky.row(aimDeg + turn[i]!);
    const tree = row?.tree[i];
    if (!tree) continue;
    const ball = z[i]! - row!.ground[i]!;
    if (!best || ball - tree < best.ballM - best.heightM) best = { alongM: i * STEP, heightM: tree, ballM: ball };
  }
  return best;
}
