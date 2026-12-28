/** The photo with the player's drawing on it, and the cross they place things with. */
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { Feature, FeatureCollection } from 'geojson';
import { circle, cornersOf } from '../../../course/draw.ts';
import { fitView, holeBearing, holeView, metresPerPixel } from '../../../course/measure.ts';
import type { Course } from '../../../course/mine.ts';
import type { PhotoPack } from '../../../course/photo.ts';
import type { CourseFeature, Hole } from '../../../course/types.ts';
import { boxOf, localFrame, type LngLat } from '../../../geo/geo.ts';
import CourseMap, { useMap, type Edges } from '../../map/CourseMap.tsx';
import { Pin, Shapes } from '../../map/overlays.tsx';
import { isMine, shapesOf, teesOf, type Part } from './about.ts';
import { holeOf, movesPoints, pointsOf, preview, ringFor, type Draft } from './tools.ts';

/** Where the cross is, for anything that has to follow it. Kept out of React's state, because it changes on every frame of a drag. */
export class Cross {
  at: LngLat | null = null;
  mPerPx = 1;
  private value: { at: LngLat; mPerPx: number } | null = null;
  private listeners = new Set<() => void>();
  subscribe = (f: () => void): (() => void) => {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  };
  get = () => this.value;
  set(at: LngLat | null, mPerPx: number): void {
    this.at = at;
    this.mPerPx = mPerPx;
    this.value = at && { at, mPerPx };
    for (const f of this.listeners) f();
  }
}
export const useCross = (c: Cross) => useSyncExternalStore(c.subscribe, c.get);

/** What the buttons can do to the map. */
export interface MapHands {
  /** Brings a place under the cross. `mPerPx` is how close in to be. It never zooms out to get there, unless `exact`. */
  go: (p: LngLat, mPerPx?: number, exact?: boolean) => void;
  /** Fits these points around the cross. */
  fit: (points: LngLat[]) => void;
  /** The whole hole. */
  home: (hole: Hole) => void;
  /** Moves the cross over the ground, in metres right and up the screen. */
  nudge: (right: number, up: number) => void;
  zoom: (by: number) => void;
}

export const YOURS = '#ff4fd0';
const DARK = 'rgba(0, 0, 0, 0.7)';
const role = (...r: string[]) => ['match', ['get', 'role'], r, true, false] as never;
const LAYERS = [
  { type: 'line', filter: role('on'), layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 11, 'line-opacity': 0.55, 'line-blur': 2 } },
  { type: 'fill', filter: ['all', role('new', 'bad'), ['==', ['geometry-type'], 'Polygon']] as never, paint: { 'fill-color': ['match', ['get', 'role'], 'bad', '#e02020', YOURS] as never, 'fill-opacity': 0.16 } },
  { type: 'line', filter: role('mine', 'new', 'bad', 'around'), layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': DARK, 'line-width': 6 } },
  { type: 'line', filter: role('mine', 'new', 'around'), layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': YOURS, 'line-width': 3 } },
  { type: 'line', filter: role('bad'), layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 3, 'line-dasharray': [1.5, 1.5] } },
  { type: 'circle', filter: role('dot'), paint: { 'circle-radius': 8, 'circle-color': '#ffffff', 'circle-stroke-color': '#000000', 'circle-stroke-width': 2.5 } },
  { type: 'circle', filter: role('small'), paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-color': '#000000', 'circle-stroke-width': 2 } },
] as unknown as React.ComponentProps<typeof Shapes>['layers'];

interface Props {
  course: Course;
  photo: PhotoPack | null;
  look: 'photo' | 'drawn';
  /** Address of sharper photos, for a player with their own LINZ key. */
  sharper: string | null;
  hole: Hole | null;
  part: Part | null;
  /** The shape the player is looking at. */
  selected: string | null;
  draft: Draft | null;
  cross: Cross;
  hands: React.RefObject<MapHands | null>;
  /** How sure the phone was, when the cross is where they're standing. */
  standing: { at: LngLat; accuracyM: number } | null;
  showCross: boolean;
  onTap: (at: LngLat) => void;
  onHole: (id: string) => void;
  /** The player has moved the map with a finger. */
  onDrag: () => void;
  /** The map is up and `hands` work. */
  onReady: () => void;
  padding: Edges;
}
export function EditMap({ course, photo, look, sharper, hole, part, selected, draft, cross, hands, standing, showCross, onTap, onHole, onDrag, onReady, padding }: Props) {
  return (
    <CourseMap
      course={course}
      photo={photo}
      look={look}
      sharper={sharper}
      hole={hole?.id ?? null}
      onTap={onTap}
      onHole={draft ? undefined : onHole}
      padding={padding}
      label={hole ? `Map of hole ${hole.number ?? 'with no number'}` : 'Map of the course'}
    >
      <Hands cross={cross} hands={hands} course={course} padding={padding} onDrag={onDrag} onReady={onReady} />
      <Yours course={course} hole={hole} part={part} selected={selected} draft={draft} />
      {draft && <Drawing course={course} draft={draft} cross={cross} standing={standing} />}
      {hole && !draft && part === 'tee' && <TeePins course={course} hole={hole} />}
      {showCross && <CrossMark cross={cross} />}
    </CourseMap>
  );
}

/** Open in the middle, so the ground it is on can be seen. */
function CrossMark({ cross }: { cross: Cross }) {
  const ref = useRef<SVGSVGElement>(null);
  const map = useMap();
  // Where it is, for the browser tests to aim with. Set by hand, so nothing is drawn again for it.
  useEffect(() => {
    const tell = () => cross.at && ref.current && Object.assign(ref.current.dataset, { at: cross.at.join(), scale: String(cross.mPerPx), turn: String(map.getBearing()) });
    tell();
    return cross.subscribe(tell);
  }, [cross, map]);
  return (
    <svg ref={ref} className="cross" viewBox="-44 -44 88 88" aria-hidden>
      {['under', 'over'].map((c) => (
        <g key={c} className={c}>
          <circle r="25" />
          <path d="M0-40V-7M0 40V7M-40 0H-7M40 0H7" />
        </g>
      ))}
      <circle r="2.2" fill="#fff" stroke="#000" />
    </svg>
  );
}

const EASE = 380;
function Hands({ cross, hands, course, padding, onDrag, onReady }: Pick<Props, 'cross' | 'hands' | 'course' | 'padding' | 'onDrag' | 'onReady'>) {
  const map = useMap();
  const pad = useRef(padding);
  pad.current = padding;
  const latest = useRef(course);
  latest.current = course;
  const drag = useRef(onDrag);
  drag.current = onDrag;
  useEffect(() => {
    const dragged = () => drag.current();
    const box = () => {
      const el = map.getContainer();
      return { width: el.clientWidth, height: el.clientHeight, ...pad.current };
    };
    /** The cross sits in the middle of what the buttons leave clear, which isn't the middle of the map. */
    const offset = (): [number, number] => [(pad.current.left - pad.current.right) / 2, (pad.current.top - pad.current.bottom) / 2];
    const look = () => {
      const b = box();
      const [dx, dy] = offset();
      const p = map.unproject([b.width / 2 + dx, b.height / 2 + dy]);
      cross.set([p.lng, p.lat], metresPerPixel(map.getZoom(), p.lat));
    };
    // Said to be the player's own move, so that the map doesn't jump back to the whole hole by itself.
    const own = { originalEvent: new Event('edit') };
    const zoomFor = (mPerPx: number, lat: number) => Math.log2(metresPerPixel(0, lat) / mPerPx);
    hands.current = {
      go: (p, mPerPx, exact) => {
        const want = mPerPx ? zoomFor(mPerPx, p[1]) : map.getZoom();
        map.easeTo({ center: p, offset: offset(), zoom: exact ? want : Math.max(map.getZoom(), want), duration: EASE }, own);
      },
      fit: (points) => {
        const b = box();
        const f = localFrame(points[0]!);
        const e = boxOf(points.map((p) => f.toXY(p)));
        const wide = Math.max(e.maxX - e.minX, e.maxY - e.minY, 8);
        const room = Math.min(b.width - b.left - b.right, b.height - b.top - b.bottom);
        const middle = f.toLngLat([(e.minX + e.maxX) / 2, (e.minY + e.maxY) / 2]);
        map.easeTo({ center: middle, offset: offset(), zoom: zoomFor(wide / Math.max(60, room * 0.8), middle[1]), duration: EASE }, own);
      },
      home: (h) => {
        const c = latest.current;
        const spots = teesOf(c, h).flatMap((t) => (t.spot ? [t.point] : []));
        // The player's own tees can be behind the map's.
        const points = [...h.line, ...(['tee', 'green'] as const).flatMap((k) => shapesOf(c, h, k).flatMap((x) => cornersOf(x.geometry))), ...spots];
        map.easeTo({ ...(spots.length ? fitView(points, holeBearing(h), box()) : holeView(c.pack, h, box())), duration: EASE });
      },
      nudge: (right, up) => {
        const px = metresPerPixel(map.getZoom(), map.getCenter().lat);
        map.panBy([right / px, -up / px], { duration: 0 }, own);
      },
      zoom: (by) => {
        const [dx, dy] = offset();
        const b = box();
        map.easeTo({ zoom: map.getZoom() + by, around: map.unproject([b.width / 2 + dx, b.height / 2 + dy]), duration: 220 }, own);
      },
    };
    look();
    map.on('move', look);
    map.on('resize', look);
    map.on('dragstart', dragged);
    onReady();
    return () => {
      hands.current = null;
      map.off('move', look);
      map.off('resize', look);
      map.off('dragstart', dragged);
    };
  }, [map, cross, hands]);
  return null;
}

const feature = (r: string, geometry: Feature['geometry']): Feature => ({ type: 'Feature', properties: { role: r }, geometry });
const collection = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features });
/** Lines only: a filled shape would hide the ground under it. */
const edge = (r: string, x: CourseFeature): Feature[] => (x.geometry.type === 'Point' ? [feature('small', x.geometry)] : [feature(r, x.geometry)]);

/** What the player has changed, in pink, and whatever they are looking at. */
function Yours({ course, hole, part, selected, draft }: Pick<Props, 'course' | 'hole' | 'part' | 'selected' | 'draft'>) {
  const data = useMemo(() => {
    const busy = draft?.tool.do === 'reshape' ? draft.tool.id : null;
    const mine = course.pack.features.filter((x) => x.id !== busy && isMine(course, x.id));
    const on = selected && !draft ? course.pack.features.filter((x) => x.id === selected) : [];
    const lines = course.pack.holes.filter(
      (h) => !(draft?.tool.do === 'line' && draft.hole === h.id) && course.edits.some((e) => e.target === h.id && (e.field === 'line' || e.field === 'hole' || e.field === 'green')),
    );
    const edges = hole && part === 'green' && !draft ? [hole.green.front, hole.green.back].flatMap((p) => (p ? [feature('small', { type: 'Point', coordinates: p })] : [])) : [];
    return collection([
      ...on.flatMap((x) => edge('on', x)),
      ...lines.map((h) => feature('mine', { type: 'LineString', coordinates: h.line })),
      ...mine.flatMap((x) => edge('mine', x)),
      ...edges,
    ]);
  }, [course, hole, part, selected, draft]);
  return <Shapes id="yours" data={data} layers={LAYERS} />;
}

/** The shape as it grows. Follows the cross, so it has its own source and nothing else is redrawn. */
function Drawing({ course, draft, cross, standing }: Pick<Props, 'course' | 'cross' | 'standing'> & { draft: Draft }) {
  const now = useCross(cross);
  const data = useMemo(() => {
    const p = preview(course, draft, now?.at ?? null);
    const r = p.bad ? 'bad' : 'new';
    const out: Feature[] = [];
    if (p.closed) out.push(feature(r, { type: 'Polygon', coordinates: [ringFor(p)] }));
    else if (p.line.length > 1) out.push(feature(r, { type: 'LineString', coordinates: p.line }));
    const dots = movesPoints(draft.tool) ? pointsOf(course, draft).points : draft.points;
    // A detailed outline has a point every metre or two, so its dots are smaller.
    dots.forEach((q, i) => i !== draft.picked && out.push(feature(dots.length > 24 ? 'small' : 'dot', { type: 'Point', coordinates: q })));
    if (standing) out.push(feature('around', { type: 'LineString', coordinates: ring(standing.at, standing.accuracyM) }));
    return collection(out);
  }, [course, draft, now, standing]);
  return <Shapes id="drawing" data={data} layers={LAYERS} />;
}
const ring = (p: LngLat, r: number): LngLat[] => {
  const c = circle(p, localFrame(p).toLngLat([Math.max(0.5, r), 0]), 40);
  return [...c, c[0]!];
};

function TeePins({ course, hole }: { course: Course; hole: Hole }) {
  return teesOf(course, hole)
    .filter((t) => t.spot)
    .map((t) => (
      <Pin key={t.key} at={t.point} passive>
        <span className={`tee-pin tee-${t.colour ?? 'none'}`} aria-hidden>
          {t.name.slice(0, 1)}
        </span>
      </Pin>
    ));
}

/** The nearest point of the shape being changed that is under a finger. */
export function dotUnder(course: Course, draft: Draft, at: LngLat, mPerPx: number): number | null {
  const { points } = pointsOf(course, draft);
  const f = localFrame(at);
  let best: number | null = null;
  let bestPx = 28;
  points.forEach((p, i) => {
    const [x, y] = f.toXY(p);
    const px = Math.hypot(x, y) / mPerPx;
    if (px < bestPx) {
      bestPx = px;
      best = i;
    }
  });
  return best;
}
/** Everything a tool might need in view when it opens. */
export function startAt(course: Course, d: Draft, hands: MapHands): void {
  const hole = holeOf(course, d.hole);
  const t = d.tool;
  if (t.do === 'reshape') {
    const x = course.pack.features.find((f) => f.id === t.id);
    if (x) hands.fit(cornersOf(x.geometry));
  } else if (!hole) return;
  else if (t.do === 'line') hands.home(hole);
  else if (t.do === 'start') hands.go(hole.line[0]!, CLOSE);
  else if (t.do === 'middle') hands.go(hole.green.centre, CLOSE);
  else if (t.do === 'front') hands.go(hole.green.front ?? hole.green.centre, CLOSE);
  else if (t.do === 'back') hands.go(hole.green.back ?? hole.green.centre, CLOSE);
  else if (t.do === 'tee') hands.go(teesOf(course, hole).find((x) => x.key === t.name.toLowerCase())?.point ?? hole.line[0]!, CLOSE);
}
/** Metres to a pixel when placing something the size of a tee or a bunker: about 60 m across a phone. */
export const CLOSE = 0.15;
/** Further out than this a pixel is more than a big step, so placing waits for a closer look. */
export const TOO_FAR = 1.3;
