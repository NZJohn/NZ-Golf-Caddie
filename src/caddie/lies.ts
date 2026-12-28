/** What the ball is sitting in: what that does to a shot, which clubs suit it, and a guess at it from the map. */
import type { Club } from '../bag/model.ts';
import type { Course } from '../course/mine.ts';
import { sampleTerrain, type Terrain } from '../course/terrain.ts';
import { distToPolygon, localFrame, nearestOnLine, type LngLat } from '../geo/geo.ts';
import { toNZTM } from '../geo/nztm.ts';
import type { Lie } from '../round/types.ts';

export interface LieEffect {
  /** Share of the usual carry. */
  carry: number;
  /** Share of the usual backspin. */
  spin: number;
  /** How many times wider and longer the shots scatter. */
  spread: number;
}
/**
 * Estimates, every one of them, until the player's own shots say better. Published tests with irons in US Open
 * rough, which is as heavy as it gets, lost about 12 to 15% of the carry.
 */
export const LIE_EFFECTS: Record<Lie, LieEffect> = {
  tee: { carry: 1, spin: 1, spread: 1 },
  fairway: { carry: 1, spin: 1, spread: 1 },
  lightRough: { carry: 0.95, spin: 0.8, spread: 1.2 },
  heavyRough: { carry: 0.85, spin: 0.6, spread: 1.6 },
  fairwayBunker: { carry: 0.9, spin: 0.9, spread: 1.4 },
  greensideBunker: { carry: 0.7, spin: 0.9, spread: 1.5 },
  bare: { carry: 0.97, spin: 1, spread: 1.25 },
  trees: { carry: 0.9, spin: 0.8, spread: 1.4 },
  green: { carry: 1, spin: 1, spread: 1 },
};
export type LieChanges = Partial<Record<Lie, LieEffect>>;
export const effectOf = (lie: Lie, mine?: LieChanges): LieEffect => mine?.[lie] ?? LIE_EFFECTS[lie];

export const LIE_NAMES: Record<Lie, string> = {
  tee: 'Tee',
  fairway: 'Fairway',
  lightRough: 'Light rough',
  heavyRough: 'Heavy rough',
  fairwayBunker: 'Fairway bunker',
  greensideBunker: 'Greenside bunker',
  bare: 'Bare ground',
  trees: 'Under trees',
  green: 'Green',
};

/** Whether the player would hit this club from here. Lofts are estimates of what gets out of deep grass and sand. */
export function canHit(club: Pick<Club, 'kind' | 'loft' | 'offGround' | 'fromRough'>, lie: Lie): boolean {
  if (club.kind === 'putter') return lie === 'green';
  if (lie === 'green') return false;
  if (lie === 'tee') return true;
  if (club.kind === 'driver' && !club.offGround) return false;
  if ((lie === 'lightRough' || lie === 'heavyRough' || lie === 'trees') && !club.fromRough) return false;
  if (lie === 'heavyRough') return club.kind === 'hybrid' || club.loft >= 27;
  if (lie === 'fairwayBunker') return club.kind === 'iron' || club.kind === 'wedge';
  if (lie === 'greensideBunker') return club.kind === 'wedge';
  return true;
}

export interface LieGuess {
  lie: Lie;
  /** Shapes on the map say so. Otherwise it is only the likeliest. */
  sure: boolean;
}
/** Metres round the edge of a green where a bunker counts as beside it. */
const GREENSIDE = 30;
/** And from the middle of this hole's green, a green under the ball is taken to be this one, however it was drawn. */
const OWN_GREEN = 40;
/** Metres round a tee where a first shot is taken from it. Tees move from day to day, and so does GPS. */
const TEE_AREA = 40;
/** Leaves and branches this high over the ball are trees and not a bush. */
const TREE_M = 3;

/**
 * What the map has where the ball is. `first` is the first shot on a hole, which starts on the tee whatever is mapped there.
 * Rough is hardly ever mapped, so being off a mapped fairway is what counts as light rough.
 */
export function guessLie(course: Course, holeId: string, at: LngLat, terrain: Terrain | null, first: boolean): LieGuess {
  const { pack } = course;
  const hole = pack.holes.find((h) => h.id === holeId);
  const f = localFrame(at);
  const here: [number, number] = [0, 0];
  const away = (id: string | null): number => {
    const g = id === null ? undefined : pack.features.find((x) => x.id === id)?.geometry;
    return g?.type === 'Polygon' ? distToPolygon(here, g.coordinates.map((r) => r.map(f.toXY))) : Infinity;
  };
  const on = (...kinds: string[]): boolean =>
    pack.features.some((x) => x.geometry.type === 'Polygon' && kinds.includes(x.kind) && nearRing(x.geometry.coordinates[0], at) && away(x.id) === 0);

  if (first && hole) {
    const spots = [hole.line[0]!, ...(course.teeSpots[hole.id] ?? []).map((t) => t.point)].map((p) => Math.hypot(...f.toXY(p)));
    if (Math.min(...spots, ...hole.teeIds.map(away)) <= TEE_AREA) return { lie: 'tee', sure: true };
  }
  // Nobody putts from another hole's green: the Rules have them drop beside it.
  if (on('green')) return !hole || away(hole.green.featureId) === 0 || Math.hypot(...f.toXY(hole.green.centre)) < OWN_GREEN ? { lie: 'green', sure: true } : { lie: 'fairway', sure: false };
  if (on('bunker')) {
    const toGreen = hole ? Math.min(away(hole.green.featureId), Math.hypot(...f.toXY(hole.green.centre)) - 12) : Infinity;
    return { lie: toGreen <= GREENSIDE ? 'greensideBunker' : 'fairwayBunker', sure: true };
  }
  if (on('fairway')) return { lie: 'fairway', sure: true };
  const canopy = terrain ? sampleTerrain(terrain, 'canopy', ...toNZTM(at)) : NaN;
  if (canopy >= TREE_M || on('wood')) return { lie: 'trees', sure: canopy >= TREE_M };
  if (on('rough')) return { lie: 'lightRough', sure: true };
  if (on('tee')) return { lie: 'fairway', sure: false };
  // With no fairway drawn on this hole, the middle of it is the likeliest place for one.
  if (hole?.fairwayIds.length) return { lie: 'lightRough', sure: false };
  const off = hole ? nearestOnLine(here, hole.line.map(f.toXY)).distance : 0;
  return { lie: off > 25 ? 'lightRough' : 'fairway', sure: false };
}
/** A quick look at the box round a shape, so that most of a course is never measured. */
function nearRing(ring: LngLat[] | undefined, [lng, lat]: LngLat): boolean {
  if (!ring?.length) return false;
  let [w, e, s, n] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, y] of ring) {
    w = Math.min(w, x);
    e = Math.max(e, x);
    s = Math.min(s, y);
    n = Math.max(n, y);
  }
  return lng >= w && lng <= e && lat >= s && lat <= n;
}
