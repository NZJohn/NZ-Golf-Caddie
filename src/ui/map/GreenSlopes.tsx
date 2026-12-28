import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { FeatureCollection } from 'geojson';
import type { Course } from '../../course/mine.ts';
import { approach, arrows, slopeOf, slopeOfHole, summary, type GreenSlope } from '../../course/slope.ts';
import type { Terrain } from '../../course/terrain.ts';
import { bearing, localFrame, type LngLat, type XY } from '../../geo/geo.ts';
import { fromNZTM } from '../../geo/nztm.ts';
import { useMap } from './CourseMap.tsx';
import type { ImageSource } from './maplibre.ts';
import { Shapes } from './overlays.tsx';
import { ARROW, ARROW_SIZE, INK, layersOf } from './slopeLook.tsx';

export { hasSlopes } from '../../course/slope.ts';
export { SlopeKey } from './slopeLook.tsx';

interface Shown {
  id: string;
  g: GreenSlope;
  facing: number;
}

/**
 * Heat map and downhill arrows on the greens. A child of CourseMap. A hole's own green comes first and
 * the rest follow, so no green nearby is left looking as if it were flat. With a null hole, every green.
 */
export function GreenSlopes({ course, terrain, hole }: { course: Course; terrain: Terrain; hole: string | null }) {
  const greens = useGreens(course, terrain, hole);
  const data = useMemo(() => arrowShapes(greens), [greens]);
  useMarks();
  return (
    <>
      {greens.map((s) => (
        <Heat key={s.id} {...s} />
      ))}
      <Shapes id="slope-arrows" data={data} layers={ARROW_LAYERS} />
    </>
  );
}

/** Works them out one at a time, letting the phone breathe in between. */
function useGreens(course: Course, terrain: Terrain, hole: string | null): Shown[] {
  const { pack } = course;
  const work = useMemo(() => {
    const list: { id: string; make: () => Shown | null }[] = [];
    const used = new Set<string>();
    const add = (id: string, facing: number, get: () => GreenSlope | string) => {
      if (used.has(id)) return;
      used.add(id);
      list.push({ id, make: () => ((g) => (typeof g === 'string' ? null : { id, g, facing }))(get()) });
    };
    for (const h of [...pack.holes].sort((a, b) => Number(b.id === hole) - Number(a.id === hole))) {
      if (h.green.featureId) add(h.green.featureId, approach(h), () => slopeOfHole(course, terrain, h));
    }
    for (const f of pack.features) {
      if (f.kind === 'green' && f.geometry.type === 'Polygon') {
        const outline = f.geometry.coordinates;
        add(f.id, 0, () => slopeOf(course, terrain, outline));
      }
    }
    return list;
  }, [pack, terrain, hole]);

  const [done, setDone] = useState<{ work: unknown; greens: Shown[] }>({ work: null, greens: [] });
  useEffect(() => {
    let timer = 0;
    let at = 0;
    const greens: Shown[] = [];
    const go = () => {
      const stop = performance.now() + 12;
      do {
        const s = work[at++]?.make();
        if (s) greens.push(s);
      } while (at < work.length && performance.now() < stop);
      const finished = at >= work.length;
      // The first green straight away, then the rest together.
      if (finished || at === 1 || greens.length === 1) setDone({ work, greens: [...greens] });
      if (!finished) timer = window.setTimeout(go, 16);
    };
    go();
    return () => window.clearTimeout(timer);
  }, [work]);
  return done.greens;
}

/** The colours, as a picture pinned to the ground by its corners. */
function Heat({ id, g }: Shown) {
  const map = useMap();
  useEffect(() => {
    if (!map.style) return;
    const name = `slope-${id}`;
    const corner = (x: number, y: number): LngLat => fromNZTM([g.originE + x * g.width * g.stepM, g.originN - y * g.height * g.stepM]);
    map.addSource(name, { type: 'image', coordinates: [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)] });
    map.getSource<ImageSource>(name)!.updateImage({ image: paint(g) });
    // Under the outlines of the greens, so those stay crisp.
    map.addLayer({ id: name, type: 'raster', source: name, paint: { 'raster-fade-duration': 0 } }, map.getLayer('green-edge') ? 'green-edge' : undefined);
    return () => {
      if (!map.style) return; // the map went first
      if (map.getLayer(name)) map.removeLayer(name);
      if (map.getSource(name)) map.removeSource(name);
    };
  }, [map, id, g]);
  return null;
}

function paint(g: GreenSlope): HTMLCanvasElement {
  const perMetre = Math.min(12, 1024 / (Math.max(g.width, g.height) * g.stepM));
  const canvas = Object.assign(document.createElement('canvas'), {
    width: Math.round(g.width * g.stepM * perMetre),
    height: Math.round(g.height * g.stepM * perMetre),
  });
  const c = canvas.getContext('2d')!;
  const trace = (rings: XY[][]): Path2D => {
    const p = new Path2D();
    for (const r of rings) {
      r.forEach(([e, n], i) => p[i ? 'lineTo' : 'moveTo']((e - g.originE) * perMetre, (g.originN - n) * perMetre));
      p.closePath();
    }
    return p;
  };
  c.clip(trace(g.outline), 'evenodd');
  for (const { colour, rings } of layersOf(g)) {
    c.fillStyle = colour;
    c.fill(trace(rings), 'evenodd');
  }
  return canvas;
}

/** Arrows for each stretch of zoom, spaced so they never crowd: far out there is one for the whole green. `e2e/slopes.spec.ts` has a copy. */
const NETS = [
  { from: 15.6, to: 16.6, metres: 0, sizes: [0.8, 1.1] },
  { from: 16.6, to: 17.5, metres: 9, sizes: [0.8, 1.1] },
  { from: 17.5, to: 18.6, metres: 5, sizes: [0.7, 1.15] },
  { from: 18.6, to: 24, metres: 3, sizes: [0.75, 1.8] },
] as const;

/** Sizes grow a little through each stretch. */
const ARROW_LAYERS = NETS.map((net, i) => ({
  type: 'symbol' as const,
  minzoom: net.from,
  maxzoom: net.to,
  filter: ['==', ['get', 'net'], i] as never,
  layout: {
    'icon-image': ['get', 'mark'] as never,
    'icon-size': ['interpolate', ['linear'], ['zoom'], net.from, ['*', ['get', 'size'], net.sizes[0]], Math.min(net.to, 21), ['*', ['get', 'size'], net.sizes[1]]] as never,
    'icon-rotate': ['get', 'turn'] as never,
    'icon-rotation-alignment': 'map' as const,
    'icon-allow-overlap': true,
    'icon-ignore-placement': true,
  },
}));

function arrowShapes(greens: Shown[]): FeatureCollection {
  const out: FeatureCollection = { type: 'FeatureCollection', features: [] };
  const add = (net: number, at: XY, downhill: number, band: number) => {
    const p = fromNZTM(at);
    const a = (downhill * Math.PI) / 180;
    // The survey's grid leans up to 4 degrees from true north down here, and the map goes by true north.
    const turn = bearing([0, 0], localFrame(p).toXY(fromNZTM([at[0] + 20 * Math.sin(a), at[1] + 20 * Math.cos(a)])));
    out.features.push({
      type: 'Feature',
      properties: { net, turn, mark: band ? 'slope-arrow' : 'slope-dot', size: band ? ARROW_SIZE[band] : 1 },
      geometry: { type: 'Point', coordinates: p },
    });
  };
  for (const { g, facing } of greens) {
    NETS.forEach((net, i) => {
      if (net.metres) {
        for (const a of arrows(g, net.metres, facing)) if (a.band || i === NETS.length - 1) add(i, a.at, a.downhill, a.band);
        return;
      }
      const { fall } = summary(g, facing);
      if (fall) add(i, [g.originE + (g.width * g.stepM) / 2, g.originN - (g.height * g.stepM) / 2], fall.downhill, 3);
    });
  }
  return out;
}

const MARK = 26;
/** The arrow and the ring, drawn once for each map. */
function useMarks(): void {
  const map = useMap();
  // Before the arrows are added, which happens in an effect.
  useLayoutEffect(() => {
    if (!map.style) return;
    const make = (id: string, path: string, size: number, filled: boolean) => {
      if (map.hasImage(id)) return;
      const c = Object.assign(document.createElement('canvas'), { width: MARK * 3, height: MARK * 3 }).getContext('2d')!;
      c.scale(3, 3);
      c.translate(MARK / 2, MARK / 2);
      c.scale(size, size);
      const p = new Path2D(path);
      c.lineJoin = 'round';
      if (filled) {
        c.strokeStyle = '#ffffff';
        c.lineWidth = 3.4 / size;
        c.stroke(p);
        c.fillStyle = INK;
        c.fill(p);
      } else {
        c.strokeStyle = INK;
        c.lineWidth = 1.6 / size;
        c.stroke(p);
      }
      map.addImage(id, c.getImageData(0, 0, MARK * 3, MARK * 3), { pixelRatio: 3 });
    };
    make('slope-arrow', ARROW, MARK - 6, true);
    make('slope-dot', 'M1 0A1 1 0 1 1-1 0A1 1 0 1 1 1 0Z', 2.6, false);
  }, [map]);
}
