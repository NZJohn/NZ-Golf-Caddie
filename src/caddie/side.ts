/** The shot seen from the side: the ground, the trees and the ball's flight over them. Pure. */
import { bearing, dist, localFrame, type LngLat, type XY } from '../geo/geo.ts';
import type { Units } from '../ui/units.ts';
import type { Option } from './calculator.ts';
import type { Choice } from './caddie.ts';
import { cellAt, heightAt, SURFACES, WAY_OUT, type Scene, type Surface } from './scene.ts';
import { checkTrees, skyline, trackAlong, treesOf, type TreeLook } from './trees.ts';

export interface SideView {
  /** Every couple of metres from the ball. Heights are from the ball. `treeM` stands on the ground, and is 0 where the height isn't known. */
  ground: { alongM: number; heightM: number; treeM: number; on: Surface }[];
  flight: [alongM: number, heightM: number][];
  apex: { alongM: number; heightM: number };
  landing: { alongM: number; heightM: number; deg: number };
  /** Where it stops. */
  finish: { alongM: number; heightM: number };
  /** The flag, unless the shot goes nowhere near it. */
  flag: { alongM: number; heightM: number } | null;
  trees: TreeLook;
  known: Scene['known'];
  /** The ball is where the survey's trees were taken out, close in front of a tee. Any that are really there aren't drawn or counted. */
  leftOut: boolean;
  /** Null heights are drawn level, and that has to be said. */
  hills: boolean;
}

const STEP = 2;
/** Ground shown behind the ball, and past where it all ends. */
const BEHIND = 6;
const PAST = 14;
/** Seen from the side, a flag further off the line than this is somewhere else. */
const OFF_DEG = 12;
/** And one a long way past where the ball stops would only squash the picture. */
const TOO_FAR = 1.35;
const DEG = Math.PI / 180;

/** `choice` is what the caddie answered for a ball at `from`. Null off the edge of the scene. */
export function sideView(scene: Scene, from: LngLat, choice: Pick<Choice, 'option' | 'lands'>, flag: LngLat, underTrees = false): SideView | null {
  const { option, lands } = choice;
  const f = localFrame(scene.origin);
  const ball = f.toXY(from);
  if (cellAt(scene, ...ball) < 0 || option.path.length < 2) return null;
  const line = lands.bearing;
  const [ux, uy] = [Math.sin(line * DEG), Math.cos(line * DEG)];
  const at = (m: number): XY => [ball[0] + ux * m, ball[1] + uy * m];
  const level = heightAt(scene, ...ball);
  const height = (p: XY): number => heightAt(scene, ...p) - level;
  const pin = f.toXY(flag);
  const flagM = dist(ball, pin);
  const off = Math.abs(((bearing(ball, pin) - line + 540) % 360) - 180);
  const shown = off < OFF_DEG && flagM < TOO_FAR * option.finish;
  const flight = toGround(option.path, option.landingDeg, (m) => height(at(m)));
  const top = flight.reduce((a, b) => (b[1] > a[1] ? b : a));
  const down = flight.at(-1)!;
  const trees = treesOf(scene);
  const ground: SideView['ground'] = [];
  for (let m = -BEHIND; m <= Math.max(option.finish, shown ? flagM : 0, down[0]) + PAST; m += STEP) {
    const p = at(m);
    const c = cellAt(scene, ...p);
    // Past the edge of what is known the ground goes on level, with nothing on it.
    ground.push({ alongM: m, heightM: height(p), treeM: scene.canopy && c >= 0 ? trees[c]! : 0, on: c < 0 ? 'rough' : SURFACES[scene.surface[c]!]! });
  }
  const far = Math.max(20, option.finish);
  return {
    ground,
    flight,
    apex: { alongM: top[0], heightM: top[1] },
    landing: { alongM: down[0], heightM: down[1], deg: option.landingDeg },
    finish: { alongM: option.finish, heightM: height(at(option.finish)) },
    flag: shown ? { alongM: flagM, heightM: height(pin) } : null,
    trees: checkTrees(skyline(scene, from, line, { underTrees }), trackAlong(flight), 0, { reach: Math.min(0.4, lands.alongM / far), sideDeg: Math.atan(lands.acrossM / far) / DEG }),
    known: scene.known,
    leftOut: !!scene.known.treesLeftOut && dist(ball, scene.line[0]!) < WAY_OUT.long,
    hills: scene.ground !== null,
  };
}

/**
 * The flight, ended on the ground that is drawn. It was worked out over ground a few degrees to one side, near enough for the
 * club but enough to finish in the air or under the turf on a hillside.
 */
function toGround(path: Option['path'], deg: number, ground: (alongM: number) => number): Option['path'] {
  const out: Option['path'] = [];
  const top = path.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  for (const p of path) {
    const was = out.at(-1);
    if (was && p[0] > top && p[1] < ground(p[0])) {
      const [a, b] = [was[1] - ground(was[0]), ground(p[0]) - p[1]];
      const f = a / (a + b || 1);
      out.push([was[0] + (p[0] - was[0]) * f, was[1] + (p[1] - was[1]) * f]);
      return out;
    }
    out.push(p);
  }
  const fall = Math.tan(Math.max(10, deg) * DEG);
  let [m, h] = out.at(-1)!;
  for (let k = 0; k < 200 && h > ground(m) + 0.05; k++) [m, h] = [m + 0.5, Math.max(ground(m + 0.5), h - fall / 2)];
  if (m > out.at(-1)![0]) out.push([m, h]);
  return out;
}

/** Stretches of something along the line, for labels and for words: "water, 80 to 95 m". */
export function stretches(v: SideView, ...kinds: Surface[]): { on: Surface; from: number; to: number }[] {
  const out: { on: Surface; from: number; to: number }[] = [];
  let was: Surface | null = null;
  for (const { alongM, on } of v.ground) {
    if (alongM >= 0 && kinds.includes(on)) {
      if (on === was) out.at(-1)!.to = alongM + STEP / 2;
      else out.push({ on, from: Math.max(0, alongM - STEP / 2), to: alongM + STEP / 2 });
    }
    was = alongM >= 0 ? on : null;
  }
  return out;
}

const climbWords = (m: number, u: Units): string => (u.show(Math.abs(m)) < 1 ? 'level with you' : `${u.say(Math.abs(m))} ${m > 0 ? 'above' : 'below'} you`);
/** The picture in a sentence or two, for anyone who can't see it. */
export function sideWords(v: SideView, name: string, u: Units): string {
  const parts = [
    `${name} from the side. It climbs to ${u.say(v.apex.heightM)}, ${u.say(v.apex.alongM)} away, and lands ${u.say(v.landing.alongM)} away at ${Math.round(v.landing.deg)} degrees`,
    v.flag && `The flag is ${u.say(v.flag.alongM)} away${v.hills ? `, ${climbWords(v.flag.heightM, u)}` : ''}`,
  ];
  return `${parts.filter(Boolean).join('. ')}.`;
}
export { climbWords };
