import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import type { FeatureCollection } from 'geojson';
import { isRough } from '../../course/fix.ts';
import { localFrame, type LngLat } from '../../geo/geo.ts';
import type { Gps } from '../gps.ts';
import type { Units } from '../units.ts';
import { useMap } from './CourseMap.tsx';
import { Pin, Shapes } from './overlays.tsx';
import './whereami.css';

const CORNERS = 48;
function circle(at: LngLat, radiusM: number, old: boolean): FeatureCollection {
  const f = localFrame(at);
  const ring = Array.from({ length: CORNERS + 1 }, (_, i) => {
    const a = (2 * Math.PI * (i % CORNERS)) / CORNERS;
    return f.toLngLat([radiusM * Math.sin(a), radiusM * Math.cos(a)]);
  });
  return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { old }, geometry: { type: 'Polygon', coordinates: [ring] } }] };
}
const colour = ['case', ['get', 'old'], '#4a4a50', '#0a5bd8'];
const LAYERS = [
  { type: 'fill', paint: { 'fill-color': colour, 'fill-opacity': 0.16 } },
  { type: 'line', paint: { 'line-color': '#ffffff', 'line-width': 4, 'line-opacity': 0.8 } },
  { type: 'line', paint: { 'line-color': colour, 'line-width': 2 } },
] as unknown as ComponentProps<typeof Shapes>['layers'];

interface Props {
  /** From `useGps`. */
  gps: Gps;
  units?: Units;
}
/**
 * The player's dot, with a circle for how far out it could be. A child of CourseMap. It draws only
 * when `gps` changes, and there is no pulsing: that would keep the map redrawing and eat the battery.
 */
export function WhereAmI({ gps: { fix, old }, units }: Props) {
  const at = fix?.at;
  const accuracyM = fix?.accuracyM ?? 0;
  const shape = useMemo(() => at && circle(at, accuracyM, old), [at, accuracyM, old]);
  const note = fix && (old || isRough(fix));

  // The note goes beside the dot, on whichever side has room: the hole runs up from it and the credits sit below.
  const map = useMap();
  const [left, setLeft] = useState(false);
  useEffect(() => {
    if (!at || !note) return;
    const look = () => setLeft(map.project(at).x > map.getContainer().clientWidth * 0.55);
    look();
    map.on('moveend', look);
    return () => void map.off('moveend', look);
  }, [map, at, note]);

  if (!fix || !at || !shape) return null;
  const within = units ? units.say(accuracyM) : `${Math.round(accuracyM)}\u00a0m`;
  return (
    <>
      <Shapes id="me" data={shape} layers={LAYERS} />
      <Pin at={at} passive>
        <div className={old ? 'me old' : 'me'} role="img" aria-label={old ? 'Where you were. There’s no newer position.' : `You are here, to within ${within}`}>
          {note && <span className={left ? 'left' : ''}>{old ? 'Old position' : `±${within}`}</span>}
        </div>
      </Pin>
    </>
  );
}
