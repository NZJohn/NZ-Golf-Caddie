import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { FeatureCollection } from 'geojson';
import type { LngLat } from '../../geo/geo.ts';
import { useMap } from './CourseMap.tsx';
import { BELOW_NUMBERS } from './drawn.ts';
import { Marker, type AddLayerObject, type GeoJSONSource, type LayerSpecification } from './maplibre.ts';

type Without<T, K extends string> = T extends unknown ? Omit<T, K> : never;
type Layer = Without<LayerSpecification, 'id' | 'source'>;

/** Shapes drawn over the map. `layers` is fixed when it first appears. `data` can change at any time. */
export function Shapes({ id, data, layers, onTop }: { id: string; data: FeatureCollection; layers: Layer[]; onTop?: boolean }) {
  const map = useMap();
  const drawn = useRef<FeatureCollection | null>(null);
  useEffect(() => {
    if (!map.style) return; // the phone has just dropped the map. It comes back as a new one
    map.addSource(id, { type: 'geojson', data });
    drawn.current = data;
    const before = !onTop && map.getLayer(BELOW_NUMBERS) ? BELOW_NUMBERS : undefined;
    layers.forEach((l, i) => map.addLayer({ ...l, id: `${id}-${i}`, source: id } as AddLayerObject, before));
    return () => {
      if (!map.style) return; // the map went first
      layers.forEach((_, i) => map.getLayer(`${id}-${i}`) && map.removeLayer(`${id}-${i}`));
      if (map.getSource(id)) map.removeSource(id);
    };
  }, [map, id]);
  useEffect(() => {
    if (!map.style || drawn.current === data) return;
    drawn.current = data;
    void map.getSource<GeoJSONSource>(id)?.setData(data);
  }, [map, id, data]);
  return null;
}

interface PinProps {
  at: LngLat;
  /** Makes it draggable. Called once, when it is let go. */
  onMove?: ((to: LngLat) => void) | undefined;
  /** Called all the way along a drag. */
  onDrag?: ((to: LngLat) => void) | undefined;
  anchor?: 'center' | 'bottom';
  /** Lets taps through to the map. For things that are only there to be read. */
  passive?: boolean;
  children: ReactNode;
}
/** Anything from React stuck to a place on the map. */
export function Pin({ at, onMove, onDrag, anchor = 'center', passive, children }: PinProps) {
  const map = useMap();
  const [el] = useState(() => document.createElement('div'));
  const marker = useRef<Marker | null>(null);
  const latest = useRef({ onMove, onDrag });
  latest.current = { onMove, onDrag };
  const dragging = useRef(false);
  useEffect(() => {
    const m = new Marker({ element: el, anchor, draggable: !!onMove }).setLngLat(at).addTo(map);
    const where = (): LngLat => [m.getLngLat().lng, m.getLngLat().lat];
    m.on('dragstart', () => (dragging.current = true));
    m.on('drag', () => latest.current.onDrag?.(where()));
    m.on('dragend', () => {
      dragging.current = false;
      latest.current.onMove?.(where());
    });
    marker.current = m;
    return () => void m.remove();
  }, [map]);
  useEffect(() => {
    if (!dragging.current) marker.current?.setLngLat(at); // a save finishing mustn't pull it out from under a finger
  }, [at[0], at[1]]);
  useEffect(() => {
    marker.current?.setDraggable(!!onMove);
  }, [!!onMove]);
  el.style.pointerEvents = passive ? 'none' : '';
  return createPortal(children, el);
}
