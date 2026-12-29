import { useId, useMemo } from 'react';
import type { Course } from '../../course/mine.ts';
import { approach, arrows, hasSlopes, NO_SLOPE_WORDS, slopeOfHole, slopeWords, summary } from '../../course/slope.ts';
import type { Terrain } from '../../course/terrain.ts';
import type { Hole } from '../../course/types.ts';
import { boxOf, chordThrough, dist, distanceM, type XY } from '../../geo/geo.ts';
import { toNZTM } from '../../geo/nztm.ts';
import type { Units } from '../units.ts';
import { ARROW, ARROW_SIZE, layersOf, sayRise, SlopeKey } from './slopeLook.tsx';

interface Props {
  course: Course;
  /** Null while it loads. */
  terrain: Terrain | null;
  /** The hole's id. */
  hole: string;
  units: Units;
  /** Leave out the colour key, when it is already on screen. */
  noKey?: boolean;
}

/** One green filling the width, seen as you walk up to it, with its slopes in colour and in words. */
export function GreenCloseUp({ course, terrain, hole: id, units, noKey }: Props) {
  const hole = course.pack.holes.find((h) => h.id === id);
  const view = useMemo(() => (hole && terrain ? look(course, terrain, hole) : null), [course.pack, terrain, id]);
  const clip = useId();
  if (!hole) return null;
  if (!hasSlopes(course)) return <p className="green-close">{NO_SLOPE_WORDS['no-survey']}</p>;
  if (typeof view === 'string') return <p className="green-close">{view}</p>;
  if (!view) return <p className="green-close" aria-busy="true">Working out the slopes…</p>;
  const { picture, words, depthM, widthM } = view;
  const [x, y, w, h] = picture.box;
  return (
    <figure className="green-close">
      <div className="green-picture">
        <span>Back</span>
        <svg viewBox={`${x} ${y} ${w} ${h}`} style={{ aspectRatio: `${w} / ${h}` }} aria-hidden="true">
          <defs>
            <clipPath id={`${clip}c`}>
              <path d={picture.outline} clipRule="evenodd" />
            </clipPath>
            <pattern id={`${clip}s`} width="1.6" height="1.6" patternUnits="userSpaceOnUse">
              <circle cx=".4" cy=".4" r=".17" />
              <circle cx="1.2" cy="1.2" r=".17" />
            </pattern>
          </defs>
          {picture.near.map((n) => (
            <g key={n.id} className={`near-${n.kind}`}>
              <path d={n.d} />
              {n.kind === 'bunker' && <path d={n.d} fill={`url(#${clip}s)`} />}
            </g>
          ))}
          <g clipPath={`url(#${clip}c)`} fillRule="evenodd">
            {picture.bands.map((b) => (
              <path key={b.colour} d={b.d} fill={b.colour} />
            ))}
          </g>
          <path d={picture.outline} className="green-edge-under" />
          <path d={picture.outline} className="green-edge" />
          {picture.arrows.map((a) =>
            a.band === 0 ? (
              <circle key={`${a.x},${a.y}`} cx={a.x} cy={a.y} r=".32" className="slope-dot" />
            ) : (
              <path key={`${a.x},${a.y}`} d={ARROW} className="slope-arrow" transform={`translate(${a.x} ${a.y}) rotate(${a.turn}) scale(${picture.spacing * 0.68 * ARROW_SIZE[a.band]!})`} />
            ),
          )}
          {picture.ends.map(([ex, ey]) => (
            <circle key={ey} cx={ex} cy={ey} r=".7" className="green-end" />
          ))}
        </svg>
        <span>Front</span>
      </div>
      <figcaption>
        <p>
          <b>{units.say(depthM)}</b> front to back, <b>{units.say(widthM)}</b> across.
        </p>
        <p>{words((m) => sayRise(m, units)).join(' ')}</p>
        <p className="slope-hint">A 5% slope drops 5&nbsp;cm in every metre.</p>
      </figcaption>
      {!noKey && <SlopeKey course={course} />}
    </figure>
  );
}

const MARGIN = 3;
/** What lies beside the green shows out to the edges of the card, which can be this much further. */
const BESIDE = 60;

/** Everything on the picture in metres, turned so the player comes in from the bottom. Or why there isn't one. */
function look(course: Course, terrain: Terrain, hole: Hole) {
  const g = slopeOfHole(course, terrain, hole);
  if (typeof g === 'string') return NO_SLOPE_WORDS[g];
  const facing = approach(hole);
  const a = (facing * Math.PI) / 180;
  const edge = boxOf(g.outline[0]!);
  const mid: XY = [(edge.minX + edge.maxX) / 2, (edge.minY + edge.maxY) / 2];
  const cm = (v: number): number => Math.round(v * 100) / 100;
  const seen = ([e, n]: XY): XY => {
    const [dx, dy] = [e - mid[0], n - mid[1]];
    return [cm(dx * Math.cos(a) - dy * Math.sin(a)), cm(-dx * Math.sin(a) - dy * Math.cos(a))];
  };
  const path = (rings: XY[][]): string => rings.map((r) => `M${r.map((p) => seen(p).join(' ')).join('L')}Z`).join('');

  const box = boxOf(g.outline[0]!.map(seen));
  const [w, h] = [box.maxX - box.minX, box.maxY - box.minY];
  const spacing = Math.max(3, Math.max(w, h) / 12);
  const { front, back, depthM, centre } = hole.green;
  const across = chordThrough(g.outline[0]!, toNZTM(centre), [Math.cos(a), -Math.sin(a)]);
  const s = summary(g, facing);
  return {
    depthM: front && back ? distanceM(front, back) : (depthM ?? h),
    widthM: across ? dist(across.enter, across.exit) : w,
    words: (say: (m: number) => string) => slopeWords(s, say),
    picture: {
      box: [box.minX - MARGIN, box.minY - MARGIN, w + 2 * MARGIN, h + 2 * MARGIN] as const,
      spacing,
      outline: path(g.outline),
      bands: layersOf(g).map((b) => ({ colour: b.colour, d: path(b.rings) })),
      arrows: arrows(g, spacing, facing).map((r) => ({ x: seen(r.at)[0], y: seen(r.at)[1], turn: Math.round(r.downhill - facing), band: r.band })),
      ends: [front, back].filter((p) => p !== null).map((p) => seen(toNZTM(p))),
      near: course.pack.features.flatMap((f) => {
        const kind = f.kind === 'bunker' ? 'bunker' : f.kind === 'water' || f.kind === 'water_hazard' || f.kind === 'lateral_water_hazard' ? 'water' : null;
        if (!kind || f.geometry.type !== 'Polygon') return [];
        const rings = f.geometry.coordinates.map((r) => r.map(toNZTM));
        const b = boxOf(rings[0]!.map(seen));
        const touches = b.maxX > box.minX - BESIDE && b.minX < box.maxX + BESIDE && b.maxY > box.minY - MARGIN && b.minY < box.maxY + MARGIN;
        return touches ? [{ id: f.id, kind, d: path(rings) }] : [];
      }),
    },
  };
}
