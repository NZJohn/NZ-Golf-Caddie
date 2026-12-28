/** What to do about trees in the way: go over with a higher club, round them, under the branches, or back out to grass. Pure, for the worker. */
import type { Bag } from '../bag/model.ts';
import { simulate, type Launch } from '../flight/physics.ts';
import { roll } from '../flight/roll.ts';
import { distanceM, localFrame, type LngLat } from '../geo/geo.ts';
import { airFor, type TunedBag } from './calculator.ts';
import type { CaddieQuestion } from './caddie.ts';
import type { SwingSize } from './calibrate.ts';
import { canHit, effectOf } from './lies.ts';
import { cellAt, groundAlong, ON, type Scene } from './scene.ts';
import { fromHere, lineOf } from './shot.ts';
import { estimateSpread } from '../bag/estimate.ts';
import { fromSlope, LEVEL, slopeSpread, stanceAt } from './stance.ts';
import { checkTrees, skyline, trackOf, treesOf, underTo, type Track, type TreeLook } from './trees.ts';
import { relativeWind } from './wind.ts';
import type { Units } from '../ui/units.ts';

const DEG = Math.PI / 180;

export interface Way {
  kind: 'over' | 'around' | 'under' | 'out';
  clubId: string;
  name: string;
  size: SwingSize;
  /** Degrees right (+) or left (−) of the line to the target. */
  aimDeg: number;
  /** Where it finishes, run and all: from the ball, short of the target and wide of it. */
  finishM: number;
  shortM: number;
  wideM: number;
  /** For a punch: how far it has to stay low for. */
  lowToM: number | null;
}
export interface TreeAdvice {
  /** The club that fits the distance, hit straight at the target, and how it gets on. */
  straight: { clubId: string; name: string; look: TreeLook };
  /** Best first. Empty when nothing is in the way, or nothing gets past it. */
  ways: Way[];
}

/** Estimates: a ball punched low off the back foot, as a share of the club's usual launch, speed and spin. */
const PUNCH = { launch: 0.42, speed: 0.72, spin: 0.55 };
/** Clubs people punch with. */
const PUNCHES = (loft: number, kind: string): boolean => (kind === 'iron' || kind === 'hybrid') && loft >= 19 && loft <= 36;
/** Low and straight is easier to aim, so a punch strays less than a full swing for its length. */
const PUNCH_SIDE = 0.7;
export const punch = (l: Launch): Launch => ({ ...l, launchDeg: Math.max(4, l.launchDeg * PUNCH.launch), ballSpeedMph: l.ballSpeedMph * PUNCH.speed, spinRpm: l.spinRpm * PUNCH.spin });

/** Aimed further off than this, a full shot isn't going at the hole any more. */
const FURTHEST_DEG = 25;
const FURTHEST_M = 45;
/** Aimed this little off, nothing is lost. */
const SLIGHT_DEG = 10;
/** Trees that only might be hit aren't worth giving up more of the distance than this. */
const NOT_WORTH_IT = 0.75;
/** A way that gets less than this far isn't one. */
const WORTH_M = 30;
/** Playing out is worth this much further to go. A fairway is worth this much more than rough, and so is an open next shot. Estimates. */
const BACK_M = 40;
const ROUGH_M = 30;
const SHUT_M = 30;
const MOWN = new Set([ON.green, ON.fairway]);
/** How steeply an ordinary iron gets up, metres for each metre. */
const CLIMB = 0.33;

interface Sent {
  track: Track;
  finish: number;
  look: TreeLook;
}

/** Runs in the worker. Null when it isn't known where the trees are, or there is no full shot to play. */
export function treeAdvice(q: CaddieQuestion, scene: Scene, bag: Bag, tuned: TunedBag): TreeAdvice | null {
  const { setup: s } = q;
  if (s.competition || s.lie === 'green' || scene.known.trees === 'none') return null;
  const effect = effectOf(s.lie, s.effect && { [s.lie]: s.effect });
  const from = localFrame(scene.origin).toXY(s.from);
  if (cellAt(scene, ...from) < 0) return null;
  const line = lineOf(s.from, s.target);
  const slope = stanceAt(scene, s.from, line, { lie: s.lie, accuracyM: s.accuracyM ?? null }) ?? LEVEL;
  const swings = fromHere(tuned.filter(({ club }) => canHit(club, s.lie)), effect, bag).map(({ club, t }) => ({ club, t: fromSlope(t, slope) }));
  if (!swings.length) return null;
  const targetM = distanceM(s.from, s.target);
  const sky = skyline(scene, s.from, line, { underTrees: s.lie === 'trees' });
  const accuracyM = s.lie === 'tee' ? null : (s.accuracyM ?? null);

  const send = ({ club, t }: TunedBag[number], turn: number, low = false): Sent | null => {
    const air = airFor({
      windKmh: s.wind?.kmh ?? 0,
      windFromDeg: s.wind ? relativeWind(s.wind.fromDeg, line + turn) : 0,
      tempC: s.tempC ?? bag.measuredTempC,
      altitudeM: q.altitudeM ?? bag.measuredAltitudeM,
      pressureHpa: s.pressureHpa,
      windGrowsWithHeight: s.windGrowsWithHeight,
    });
    const launch = low ? punch(t.launch) : t.launch;
    const flight = simulate(launch, air, { ground: groundAlong(scene, from, line + turn), pathStep: 0.08 });
    const l = flight.landing;
    if (!l) return null;
    const run = l.hitWhileRising ? 0 : roll({ base: low ? t.roll * PUNCH.speed : t.roll, baseLandingDeg: t.landingDeg, landingDeg: l.landingDeg, firmness: s.firmness, slope: 0 });
    // It is aimed off for the wind and the slope, so what is left is only the bend in it.
    const track = trackOf(flight.path);
    const lean = l.carry > 0 ? l.side / l.carry : 0;
    track.side.forEach((y, i) => (track.side[i] = y - lean * i * 2));
    const { depth, side } = estimateSpread(club.kind as Exclude<typeof club.kind, 'putter'>, 100, bag.handicap);
    const wild = effect.spread * slopeSpread(slope);
    const vary = { reach: (depth * wild) / 100, sideDeg: Math.atan((side * wild * (low ? PUNCH_SIDE : 1)) / 100) / DEG, accuracyM, low };
    return { track, finish: l.carry + run, look: checkTrees(sky, track, turn, vary) };
  };

  const full = swings.filter((x) => x.t.size === 'full').flatMap((x) => {
    const sent = send(x, 0);
    return sent ? [{ x, sent }] : [];
  });
  if (!full.length) return null;
  const fits = full.reduce((a, b) => (Math.abs(b.sent.finish - targetM) < Math.abs(a.sent.finish - targetM) ? b : a));
  const straight = { clubId: fits.x.club.id, name: fits.x.club.name, look: fits.sent.look };
  const { verdict } = straight.look;
  if (verdict === 'clear') return { straight, ways: [] };

  const way = (kind: Way['kind'], { club, t }: TunedBag[number], turn: number, finish: number, lowToM: number | null = null): Way => ({
    kind,
    clubId: club.id,
    name: club.name,
    size: t.size,
    aimDeg: turn,
    finishM: finish,
    shortM: targetM - finish * Math.cos(turn * DEG),
    wideM: finish * Math.sin(turn * DEG),
    lowToM,
  });
  /** What is where a shot sent that way stops. Nobody is sent into water to get round a tree. */
  const ends = (turn: number, finish: number): number => {
    const a = (line + turn) * DEG;
    const c = cellAt(scene, from[0] + finish * Math.sin(a), from[1] + finish * Math.cos(a));
    return c < 0 ? ON.out : scene.surface[c]!;
  };
  const fine = (turn: number, finish: number): boolean => ![ON.water, ON.out, ON.trees, ON.building].includes(ends(turn, finish));

  const trees = treesOf(scene);
  /** Whether trees stand in the way of the next shot from there, for an ordinary iron. */
  const shut = (turn: number, finish: number): boolean => {
    const [a, b] = [(line + turn) * DEG, line * DEG];
    const p = [from[0] + finish * Math.sin(a), from[1] + finish * Math.cos(a)] as const;
    const [dx, dy] = [from[0] + targetM * Math.sin(b) - p[0], from[1] + targetM * Math.cos(b) - p[1]];
    const d = Math.hypot(dx, dy);
    for (let m = 6; m < Math.min(d - 10, 100); m += 3) {
      const c = cellAt(scene, p[0] + (dx * m) / d, p[1] + (dy * m) / d);
      if (c >= 0 && trees[c]! > Math.min(m * CLIMB, 18)) return true;
    }
    return false;
  };

  const over = full
    .filter(({ sent }) => sent.look.verdict === 'clear' && sent.finish < fits.sent.finish && sent.finish > (verdict === 'risky' ? fits.sent.finish * NOT_WORTH_IT : WORTH_M) && fine(0, sent.finish))
    .sort((a, b) => b.sent.finish - a.sent.finish)[0];

  let around: Way | null = null;
  for (let a = 2; a <= (verdict === 'risky' ? SLIGHT_DEG : FURTHEST_DEG) && !around; a += a < 10 ? 1 : 2) {
    const both = [a, -a].flatMap((turn) => {
      const got = send(fits.x, turn);
      return got?.look.verdict === 'clear' && got.finish * Math.sin(a * DEG) <= FURTHEST_M && fine(turn, got.finish) ? [{ turn, finish: got.finish }] : [];
    });
    const better = both.find((x) => MOWN.has(ends(x.turn, x.finish))) ?? both[0];
    if (better) around = way('around', fits.x, better.turn, better.finish);
  }

  // A shot that usually gets past needs no rescue.
  const low = verdict === 'risky' ? null : lowOne(swings);
  const straightLow = low && send(low, 0, true);
  let under: Way | null = null;
  if (low && straightLow) {
    const to = underTo(sky, straightLow.track, 0);
    if (to !== null && straightLow.look.verdict !== 'blocked' && straightLow.finish > WORTH_M && fine(0, straightLow.finish)) under = way('under', low, 0, straightLow.finish, to);
  }

  let out: Way | null = null;
  if (!over && !around && low) {
    let least = targetM + BACK_M;
    for (let turn = -165; turn <= 180; turn += 5) {
      const got = send(low, turn, true);
      if (!got || got.look.verdict === 'blocked' || got.look.share > 0.3) continue;
      // A punch can be hit softer, so it can stop on good grass and not in the trees on the other side.
      for (const k of [1, 0.8, 0.6]) {
        const stop = k * got.finish;
        if (stop < WORTH_M || !fine(turn, stop)) continue;
        const left = Math.hypot(targetM - stop * Math.cos(turn * DEG), stop * Math.sin(turn * DEG));
        const cost = left + 60 * got.look.share + (ends(turn, stop) === ON.fairway ? 0 : ROUGH_M) + (shut(turn, stop) ? SHUT_M : 0);
        if (cost < least) [least, out] = [cost, way('out', low, turn, stop)];
      }
    }
  }
  // A small change of line costs less than a club, and a big one costs more.
  const higher = over ? way('over', over.x, 0, over.sent.finish) : null;
  const ways = around && Math.abs(around.aimDeg) <= SLIGHT_DEG ? [around, higher] : [higher, around];
  return { straight, ways: [...ways, under, out].filter((w): w is Way => w !== null) };
}

/** The club to punch with: the longest iron that isn't too hard to keep low. */
function lowOne(swings: TunedBag): TunedBag[number] | null {
  const could = swings.filter(({ club, t }) => t.size === 'full' && PUNCHES(club.loft, club.kind)).sort((a, b) => a.club.loft - b.club.loft);
  return could.find(({ club }) => club.kind === 'iron') ?? could[0] ?? null;
}

/** Which way a shot is sent, for one too far off the target to give in metres. */
const wayWord = (deg: number): string => {
  const [a, side] = [Math.abs(deg), deg < 0 ? 'left' : 'right'];
  if (a < 3) return 'at the target';
  if (a <= 15) return `just ${side} of the target`;
  if (a <= 40) return `well ${side} of the target`;
  if (a <= 115) return `out to the ${side}`;
  return a > 165 ? 'straight back' : `back and to the ${side}`;
};
/** One way past, as a label and what it does: "Over", "7-iron clears them, and stops about 38 m short." */
export function wayWords(w: Way, u: Units): [label: string, what: string] {
  if (w.kind === 'over') return ['Over', `${w.name} clears them, and stops about ${u.say(w.shortM)} short.`];
  if (w.kind === 'around') return ['Round', `${w.name}, aimed ${u.say(Math.abs((w.finishM * Math.cos(w.aimDeg * DEG) + w.shortM) * Math.tan(w.aimDeg * DEG)))} ${w.aimDeg < 0 ? 'left' : 'right'}.`];
  if (w.kind === 'under') return ['Under', `${w.name} punched low goes about ${u.say(w.finishM)}. Keep it under the branches for ${u.say(w.lowToM ?? 0)}, if you can see a gap.`];
  return ['Out', `${w.name} punched low, ${wayWord(w.aimDeg)}, about ${u.say(w.finishM)}.`];
}
