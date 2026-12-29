import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { clearMiddle, courseView, fitView, greenView, holeView, limits, numberSpots, type Space, type View } from '../../course/measure.ts';
import type { Course } from '../../course/mine.ts';
import type { PhotoPack } from '../../course/photo.ts';
import type { LngLat } from '../../geo/geo.ts';
import { layers, patterns, shapes, type Look, type Theme } from './drawn.ts';
import './map.css';
import {
  LngLat as MapLngLat,
  Map as MapLibre,
  setSharper,
  showPhoto,
  type GeoJSONSource,
  type LayerSpecification,
  type RasterSourceSpecification,
  type StyleSpecification,
} from './maplibre.ts';

const MapContext = createContext<MapLibre | null>(null);
/** The map around this component. Only used inside a CourseMap, and only once the map is ready. */
export const useMap = (): MapLibre => useContext(MapContext)!;

export type Edges = Pick<Space, 'top' | 'right' | 'bottom' | 'left'>;

export interface CourseMapProps {
  course: Course;
  photo: PhotoPack | null;
  look: Look;
  /** Fills the screen with this hole, green at the top. Null shows the whole course, north up. */
  hole: string | null;
  /** A tap, not a drag or a pinch. With the keyboard, Enter taps the cross in the middle. */
  onTap?: ((at: LngLat) => void) | undefined;
  /** Extra layers and markers, drawn over the course. They get the map from `useMap`. */
  children?: ReactNode;
  /** How much of each side is under buttons and panels, in pixels. The hole is fitted into the rest. */
  padding?: Edges | undefined;
  /** Close on this hole's green instead of all of it. */
  close?: boolean | undefined;
  /**
   * What to fit on the screen instead of all of the hole, and which way is up. A new `key` moves the map there even if
   * the player has moved it. Points that change under the same key don't move it.
   */
  fit?: { key: string; points: LngLat[]; up: number } | null | undefined;
  /** With the whole course in view, a tap on a hole's number or its line. */
  onHole?: ((id: string) => void) | undefined;
  /** Address of sharper photos, with {z}, {x} and {y} in it. Used only with signal, and only closer in than the course's own photo. */
  sharper?: string | null | undefined;
  /** One short line of credits, where the full ones are a tap away. */
  brief?: boolean | undefined;
  /** What a screen reader calls the map. */
  label?: string | undefined;
}

const CLEAR: Edges = { top: 40, right: 40, bottom: 40, left: 40 };
const FADE = 220;
const MUCH_PX = 90;

export default function CourseMap(props: CourseMapProps) {
  const { course, photo, look, hole, padding = CLEAR, close = false, fit = null, sharper = null, brief = false, label = 'Course map', children } = props;
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [broken, setBroken] = useState(false);
  const theme = useTheme();
  const now = useRef(props);
  now.current = props;

  /** Set once the player has moved the map, so nothing pulls it back until they change hole. */
  const moved = useRef(false);
  const showing = useRef('');
  /** Where the map was when the phone dropped it. */
  const keep = useRef<View | null>(null);
  const drops = useRef<number[]>([]);
  const want = `${hole}/${close}/${fit?.key ?? ''}`;
  const applied = useRef<{ look: Look; layers: LayerSpecification[]; pack: unknown }>({ look, layers: [], pack: null });

  const target = (): View => {
    const { course: c, hole: id, close: near, fit: f, padding: p = CLEAR } = now.current;
    const el = box.current!;
    const space = { width: el.clientWidth, height: el.clientHeight, ...p };
    if (f && !near) return fitView(f.points, f.up, space);
    const h = c.pack.holes.find((x) => x.id === id);
    return h ? (near ? greenView : holeView)(c.pack, h, space) : courseView(c.pack, space);
  };
  /** Which way up the map is about to be. A jump puts the middle in place before it turns, and `stayNear` has to know. */
  const turningTo = useRef<number | null>(null);
  const show = (m: MapLibre, ms: number) => {
    moved.current = false;
    const to = target();
    // One of the app's own, for what is drawn on the map to know that the player isn't looking elsewhere any more.
    m.fire('fitted' as 'move', { zoom: to.zoom } as never);
    if (ms) return void m.easeTo({ ...to, duration: ms });
    turningTo.current = to.bearing;
    m.jumpTo(to);
    turningTo.current = null;
  };

  // The map is only ever rebuilt for another course, or when the phone has dropped it.
  useEffect(() => {
    const el = box.current!;
    const first = layers({ look, theme, hole, close });
    const start = keep.current ?? target();
    keep.current = null;
    let made: MapLibre | null = null;
    let m: MapLibre;
    try {
      made = m = new MapLibre({
        container: el,
        style: style(course, first),
        ...start,
        maxPitch: 0,
        maxZoom: 21,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        attributionControl: false,
        fadeDuration: 0,
        // Three pixels to the point costs battery and looks the same in the sun.
        pixelRatio: Math.min(devicePixelRatio, 2),
        canvasContextAttributes: { powerPreference: 'low-power' },
        locale: { 'Map.Title': label },
        transformConstrain: stayNear(() => now.current.course, () => now.current.padding ?? CLEAR, el, () => turningTo.current ?? made?.getBearing() ?? start.bearing),
      });
    } catch {
      el.replaceChildren();
      setBroken(true);
      return;
    }
    setBroken(false);
    applied.current = { look, layers: first, pack: course.pack };
    showing.current = want;
    m.touchZoomRotate.disableRotation();
    m.keyboard.disableRotation();
    m.setMissingStyleImageResolver((id) => {
      const p = (['light', 'dark', 'outdoor'] as const).flatMap((t) => (id.endsWith(t) ? patterns(t) : [])).find((x) => x.id === id);
      if (p && !m.hasImage(id)) m.addImage(id, p.image, { pixelRatio: 2 });
      return Promise.resolve();
    });
    m.on('movestart', (e) => {
      if (e.originalEvent) moved.current = true;
    });
    m.on('resize', () => {
      // Taking the map off the screen is a resize too, the last one.
      if (!moved.current && box.current) show(m, 0);
    });
    const tapped = (point: { x: number; y: number }, at: LngLat) => {
      const { hole: id, onHole, onTap, course: c } = now.current;
      const found = id === null && onHole ? holeAt(m, c, point) : null;
      if (found) onHole!(found);
      else onTap?.(at);
    };
    m.on('click', (e) => tapped(e.point, [e.lngLat.lng, e.lngLat.lat]));
    m.getCanvas().addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const p = middle(el, now.current.padding ?? CLEAR);
      const at = m.unproject([p.x, p.y]);
      tapped(p, [at.lng, at.lat]);
    });
    m.once('style.load', () => setMap(m));
    m.on('error', ({ error }) => console.warn('Map:', error.message));

    // iPhones take the graphics memory back while the app is in the background. Start again from the same view.
    let revive = () => undefined as void;
    m.on('webglcontextlost', () => {
      const c = m.getCenter();
      keep.current = { center: [c.lng, c.lat], zoom: m.getZoom(), bearing: m.getBearing() };
      setMap(null);
      drops.current = [...drops.current.filter((t) => t > Date.now() - 60_000), Date.now()];
      if (drops.current.length > 3) return setBroken(true);
      revive = () => {
        if (document.visibilityState === 'visible') setAttempt((n) => n + 1);
      };
      document.addEventListener('visibilitychange', revive);
      window.setTimeout(revive, 200);
    });
    return () => {
      document.removeEventListener('visibilitychange', revive);
      setMap(null);
      try {
        m.remove();
      } catch {
        // It was already half gone.
      }
      el.replaceChildren();
    };
  }, [course.id, attempt]);

  useEffect(() => {
    if (!map) return;
    if (showing.current === want) return;
    showing.current = want;
    show(map, calm() ? 0 : 650);
  }, [map, want]);
  const room = useRef(padding);
  useEffect(() => {
    // Much more room or much less is the player's doing, and then the map goes along with what they moved.
    const much = Math.abs(room.current.bottom - padding.bottom) > MUCH_PX;
    room.current = padding;
    if (map && !moved.current) show(map, much && !calm() ? 300 : 0);
  }, [map, padding.top, padding.right, padding.bottom, padding.left]);

  useEffect(() => {
    if (!map || applied.current.pack === course.pack) return;
    applied.current.pack = course.pack;
    void map.getSource<GeoJSONSource>('course')?.setData(shapes(course.pack));
  }, [map, course.pack]);

  showPhoto(course.id, photo);
  setSharper(sharper);
  useEffect(() => () => showPhoto(course.id, null), [course.id]);
  const seen = look === 'photo';
  const closest = photo ? photo.meta.maxZoom + 0.4 : 0;
  usePhotoLayer(map, 'photo', seen && photo ? photo : null, () => ({
    source: { type: 'raster', tiles: [`photo://${course.id}/{z}/{x}/{y}`], tileSize: 512, minzoom: photo!.meta.minZoom, maxzoom: photo!.meta.maxZoom },
    minzoom: 0,
  }));
  // A long course on a small phone is seen from further out than the photo has tiles for, and there the map shows none.
  // Calling the furthest ones a quarter of their size makes it use them all the way out.
  usePhotoLayer(map, 'photo-far', seen && photo ? photo : null, () => ({
    source: { type: 'raster', tiles: [`photo://${course.id}/{z}/{x}/{y}`], tileSize: 128, minzoom: photo!.meta.minZoom, maxzoom: photo!.meta.minZoom },
    minzoom: 0,
    maxzoom: photo!.meta.minZoom - 0.5,
  }));
  usePhotoLayer(map, 'sharper', seen && sharper ? `${sharper} ${closest}` : null, () => ({
    source: { type: 'raster', tiles: ['sharper://{z}/{x}/{y}'], tileSize: 256, maxzoom: 22 },
    minzoom: closest,
  }));

  useEffect(() => {
    if (!map) return;
    const next = layers({ look, theme, hole, close });
    const change = () => {
      restyle(map, applied.current.layers, next);
      applied.current = { ...applied.current, look, layers: next };
    };
    if (look !== 'photo' || applied.current.look === 'photo') return change();
    // Keep the drawn course up until the photo is there to take its place.
    map.once('idle', change);
    const late = window.setTimeout(change, 1500);
    return () => {
      map.off('idle', change);
      window.clearTimeout(late);
    };
  }, [map, look, theme, hole, close]);

  useEffect(() => {
    map?.getCanvas().setAttribute('aria-label', label);
  }, [map, label]);

  const cross = { '--top': `${padding.top}px`, '--right': `${padding.right}px`, '--bottom': `${padding.bottom}px`, '--left': `${padding.left}px` } as React.CSSProperties;
  return (
    <div className="map" style={cross} data-look={look} data-ready={!!map || undefined}>
      <div className="map-gl" ref={box} />
      {map && <MapContext value={map}>{children}</MapContext>}
      {broken ? (
        <div className="map-broken" role="alert">
          <p>
            <b>The map can’t be drawn right now.</b> The phone has run short of graphics memory, or this browser can’t draw maps. Distances and hole details still work.
          </p>
          <button className="btn small" onClick={() => ((drops.current = []), setAttempt((n) => n + 1))}>
            Try again
          </button>
        </div>
      ) : (
        <p className="map-credit">{(brief ? briefCredit : credit)(look === 'photo' ? photo : null, look === 'photo' && !!sharper)}</p>
      )}
    </div>
  );
}

/**
 * A photo under everything drawn. It is in the map only while it shows, and goes only after the
 * drawn course has faded in over it. `key` changes when it is a different photo.
 */
function usePhotoLayer(map: MapLibre | null, id: 'photo' | 'photo-far' | 'sharper', key: unknown, make: () => { source: RasterSourceSpecification; minzoom: number; maxzoom?: number }): void {
  const there = useRef<{ map: MapLibre; key: unknown } | null>(null);
  useEffect(() => {
    if (!map?.style) return;
    const had = there.current?.map === map ? there.current : null;
    const take = () => {
      there.current = null;
      if (!map.style) return;
      if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(id)) map.removeSource(id);
    };
    if (!key) {
      if (!had) return;
      const t = window.setTimeout(take, FADE + 80);
      return () => window.clearTimeout(t);
    }
    if (had?.key === key) return;
    if (had) take();
    const { source, ...zooms } = make();
    map.addSource(id, source);
    map.addLayer({ id, type: 'raster', source: id, ...zooms, paint: { 'raster-fade-duration': 0 } }, id !== 'sharper' && map.getLayer('sharper') ? 'sharper' : 'ground');
    there.current = { map, key };
  }, [map, key]);
}

/** The credits the map has to show. The photo's own names its year. */
export const credit = (photo: PhotoPack | null, sharper: boolean): string =>
  ['© OpenStreetMap contributors, ODbL', photo?.meta.attribution ?? (sharper && 'Photo: LINZ, CC BY 4.0')].filter(Boolean).join(' · ');

const briefCredit = (photo: PhotoPack | null, sharper: boolean): string => `© OpenStreetMap${photo || sharper ? ' · Photo LINZ, CC BY 4.0' : ''}`;

const calm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The colours in use, whether picked in Settings or taken from the phone. */
const useTheme = (): Theme =>
  useSyncExternalStore(
    (changed) => {
      const attribute = new MutationObserver(changed);
      attribute.observe(document.documentElement, { attributeFilter: ['data-theme'] });
      const dark = matchMedia('(prefers-color-scheme: dark)');
      dark.addEventListener('change', changed);
      return () => {
        attribute.disconnect();
        dark.removeEventListener('change', changed);
      };
    },
    () => {
      const t = document.documentElement.dataset.theme;
      if (t === 'outdoor' || t === 'dark' || t === 'light') return t;
      return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    },
  );

function style(course: Course, first: LayerSpecification[]): StyleSpecification {
  return {
    version: 8,
    transition: { duration: calm() ? 0 : FADE, delay: 0 },
    sources: { course: { type: 'geojson', data: shapes(course.pack), tolerance: 0.2 } },
    // Shows for a moment before a photo has loaded, and past its edges.
    layers: [{ id: 'under-photo', type: 'background', paint: { 'background-color': '#3a3e3a' } }, ...first],
  };
}

/** Changes only what differs, so the map never starts again. */
function restyle(m: MapLibre, from: LayerSpecification[], to: LayerSpecification[]): void {
  if (!m.style) return;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  to.forEach((b, i) => {
    const a = from[i]!;
    const [pa, pb, la, lb] = [a.paint ?? {}, b.paint ?? {}, a.layout ?? {}, b.layout ?? {}] as Record<string, unknown>[];
    for (const k of Object.keys({ ...pa, ...pb })) if (!same(pa![k], pb![k])) m.setPaintProperty(b.id, k as never, pb![k] as never);
    for (const k of Object.keys({ ...la, ...lb })) if (!same(la![k], lb![k])) m.setLayoutProperty(b.id, k as never, lb![k] as never);
    if ('filter' in a && 'filter' in b && !same(a.filter, b.filter)) m.setFilter(b.id, b.filter);
  });
}

const middle = (el: HTMLElement, p: Edges) => ({ x: (p.left + el.clientWidth - p.right) / 2, y: (p.top + el.clientHeight - p.bottom) / 2 });

/** Keeps the course on screen: no further out than all of it, and with some of it always in the clear part of the map. */
function stayNear(course: () => Course, padding: () => Edges, el: HTMLElement, facing: () => number) {
  let done: { pack: unknown; size: string; box: ReturnType<typeof limits>; least: number } | null = null;
  return (at: MapLngLat, wanted: number) => {
    const { pack } = course();
    const p = padding();
    const size = [el.clientWidth, el.clientHeight, p.top, p.right, p.bottom, p.left].join();
    if (done?.pack !== pack || done.size !== size) {
      done = { pack, size, box: limits(pack), least: courseView(pack, { width: el.clientWidth, height: el.clientHeight, ...p }).zoom - 0.3 };
    }
    const zoom = Math.max(done.least, Math.min(21, wanted));
    const away = clearMiddle([at.lng, at.lat], zoom, facing(), p);
    const [w, s, e, n] = done.box;
    const [lng, lat] = [Math.max(w, Math.min(e, away[0])), Math.max(s, Math.min(n, away[1]))];
    return { center: new MapLngLat(at.lng + lng - away[0], at.lat + lat - away[1]), zoom };
  };
}

/** The hole whose number or line is under a finger. */
function holeAt(m: MapLibre, course: Course, p: { x: number; y: number }): string | null {
  let best: { id: string; d: number } | null = null;
  for (const [id, at] of numberSpots(course.pack.holes)) {
    const q = m.project(at);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < 30 && d < (best?.d ?? Infinity)) best = { id, d };
  }
  if (best) return best.id;
  const r = 14;
  const line = m.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: ['holes'] })[0];
  return (line?.properties?.hole as string | undefined) ?? null;
}
