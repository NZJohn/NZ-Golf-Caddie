import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { FeatureCollection } from 'geojson';
import type { LngLat } from '../../geo/geo.ts';
import { useMap } from './CourseMap.tsx';
import { Marker, type AddLayerObject, type GeoJSONSource } from './maplibre.ts';

type Layer = Omit<Extract<AddLayerObject, { type: string }>, 'source' | 'id'> & { id?: never };

/** Shapes drawn over the map. `layers` is fixed when it first appears. `data` can change at any time. */
export function Shapes({ id, data, layers }: { id: string; data: FeatureCollection; layers: Layer[] }) {
  const map = useMap();
  useEffect(() => {
    map.addSource(id, { type: 'geojson', data });
    layers.forEach((l, i) => map.addLayer({ ...l, id: `${id}-${i}`, source: id } as AddLayerObject));
    return () => {
      if (!map.style) return; // the map went first
      layers.forEach((_, i) => map.getLayer(`${id}-${i}`) && map.removeLayer(`${id}-${i}`));
      if (map.getSource(id)) map.removeSource(id);
    };
  }, [map, id]);
  useEffect(() => {
    (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
  }, [map, id, data]);
  return null;
}

interface PinProps {
  at: LngLat;
  /** Makes it draggable. Called once, when it is let go. */
  onMove?: (to: LngLat) => void;
  anchor?: 'center' | 'bottom';
  children: ReactNode;
}
/** Anything from React stuck to a place on the map. */
export function Pin({ at, onMove, anchor = 'center', children }: PinProps) {
  const map = useMap();
  const [el] = useState(() => document.createElement('div'));
  const marker = useRef<Marker | null>(null);
  const moved = useRef(onMove);
  moved.current = onMove;
  useEffect(() => {
    const m = new Marker({ element: el, anchor }).setLngLat(at).addTo(map);
    m.on('dragend', () => moved.current?.([m.getLngLat().lng, m.getLngLat().lat]));
    marker.current = m;
    return () => void m.remove();
  }, [map]);
  useEffect(() => {
    marker.current?.setLngLat(at);
  }, [at[0], at[1]]);
  useEffect(() => {
    marker.current?.setDraggable(!!onMove);
  }, [!!onMove]);
  return createPortal(children, el);
}
