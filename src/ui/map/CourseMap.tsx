import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Course } from '../../course/mine.ts';
import type { PhotoPack } from '../../course/photo.ts';
import { bearing, localFrame, type LngLat } from '../../geo/geo.ts';
import { Map as MapLibre, LngLatBounds, showPhoto, type StyleSpecification } from './maplibre.ts';

const MapContext = createContext<MapLibre | null>(null);
/** The map around this component. Only used inside a CourseMap, and only once the map is ready. */
export const useMap = (): MapLibre => useContext(MapContext)!;

export interface CourseMapProps {
  course: Course;
  photo: PhotoPack | null;
  look: 'photo' | 'drawn';
  /** Fills the screen with this hole, green at the top. Null shows the whole course, north up. */
  hole: string | null;
  /** A tap, not a drag or a pinch. */
  onTap?: (at: LngLat) => void;
  /** Extra layers and markers, drawn over the course. They get the map from `useMap`. */
  children?: ReactNode;
}

export default function CourseMap({ course, photo, look, hole, onTap, children }: CourseMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre | null>(null);
  const tap = useRef(onTap);
  tap.current = onTap;

  useEffect(() => {
    showPhoto(course.id, photo);
    const m = new MapLibre({ container: box.current!, style: baseStyle(course, look === 'photo' ? photo : null), attributionControl: { compact: true }, maxPitch: 0, ...view(course, hole) });
    m.touchZoomRotate.disableRotation();
    m.on('click', (e) => tap.current?.([e.lngLat.lng, e.lngLat.lat]));
    m.once('load', () => setMap(m));
    return () => {
      setMap(null);
      m.remove();
    };
  }, [course.id, photo, look]);
  useEffect(() => {
    map?.fitBounds(view(course, hole).bounds, { ...view(course, hole).fitBoundsOptions, bearing: view(course, hole).bearing, duration: 0 });
  }, [map, hole]);

  return (
    <div className="map" ref={box}>
      {map && <MapContext value={map}>{children}</MapContext>}
    </div>
  );
}

function view(course: Course, holeId: string | null) {
  const h = course.pack.holes.find((x) => x.id === holeId);
  const points = h ? [...h.line, h.green.centre] : course.pack.holes.length ? course.pack.holes.flatMap((x) => x.line) : course.pack.boundary.flatMap((p) => p[0]!);
  const bounds = points.reduce((b, p) => b.extend(p), new LngLatBounds(points[0]!, points[0]!));
  const f = localFrame(points[0]!);
  return { bounds, bearing: h ? bearing(f.toXY(h.line[0]!), f.toXY(h.green.centre)) : 0, fitBoundsOptions: { padding: 40 } };
}

function baseStyle(course: Course, photo: PhotoPack | null): StyleSpecification {
  const shapes = {
    type: 'FeatureCollection' as const,
    features: course.pack.features.map((x) => ({ type: 'Feature' as const, id: undefined, properties: { id: x.id, kind: x.kind }, geometry: x.geometry })),
  };
  return {
    version: 8,
    sources: {
      shapes: { type: 'geojson', data: shapes, attribution: '© OpenStreetMap contributors, ODbL' },
      ...(photo && {
        photo: { type: 'raster', tiles: [`photo://${course.id}/{z}/{x}/{y}`], tileSize: 512, minzoom: photo.meta.minZoom, maxzoom: photo.meta.maxZoom, attribution: photo.meta.attribution },
      }),
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': '#8fb573' } },
      ...(photo ? [{ id: 'photo', type: 'raster' as const, source: 'photo' }] : []),
      ...(photo
        ? []
        : [{ id: 'greens', type: 'fill' as const, source: 'shapes', filter: ['==', ['get', 'kind'], 'green'] as never, paint: { 'fill-color': '#4f9d4a' } }]),
    ],
  };
}
