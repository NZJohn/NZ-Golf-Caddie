import { useMemo, type ComponentProps } from 'react';
import type { Feature, FeatureCollection } from 'geojson';
import type { LngLat } from '../../geo/geo.ts';
import { finishOf } from '../../round/holes.ts';
import type { RoundState, Shot } from '../../round/types.ts';
import { Icon } from '../controls.tsx';
import { Pin, Shapes } from '../map/overlays.tsx';

type Layers = ComponentProps<typeof Shapes>['layers'];
const ROUND = { 'line-join': 'round', 'line-cap': 'round' } as const;
const line = (coordinates: LngLat[], properties = {}): Feature => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });
const collect = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features });
const half = (a: LngLat, b: LngLat): LngLat => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

const TRAIL = [
  { type: 'line', layout: ROUND, paint: { 'line-color': '#000000', 'line-width': 5, 'line-opacity': 0.6 } },
  { type: 'line', layout: ROUND, paint: { 'line-color': '#ffffff', 'line-width': 2.5 } },
] as unknown as Layers;

/** The shots hit on this hole so far, joined up, with a number where each was hit from. */
export function Trail({ state, shots, skip }: { state: RoundState; shots: Shot[]; skip?: string | undefined }) {
  const data = useMemo(
    () =>
      collect(
        shots.flatMap((s) => {
          const end = finishOf(state, s);
          return end ? [line([s.from, end])] : [];
        }),
      ),
    [shots],
  );
  return (
    <>
      <Shapes id="trail" data={data} layers={TRAIL} />
      {shots.map(
        (s, i) =>
          s.id !== skip && (
            <Pin key={s.id} at={s.from} passive>
              <span className={s.dead ? 'shot-dot dead' : 'shot-dot'} aria-hidden>
                {i + 1}
              </span>
            </Pin>
          ),
      )}
    </>
  );
}

const AIM = [
  { type: 'line', layout: ROUND, paint: { 'line-color': '#000000', 'line-width': 7, 'line-opacity': 0.7 } },
  { type: 'line', filter: ['!', ['get', 'on']], layout: ROUND, paint: { 'line-color': '#ffe600', 'line-width': 3.5 } },
  { type: 'line', filter: ['get', 'on'], layout: ROUND, paint: { 'line-color': '#ffe600', 'line-width': 3.5, 'line-dasharray': [0.2, 2.2] } },
] as unknown as Layers;

interface AimProps {
  from: LngLat;
  target: LngLat;
  flag: LngLat;
  /** The target is somewhere short of the flag. */
  onTheWay: boolean;
  /** How far is left from the target to the flag, in words. Null when there's no room for it. */
  then: string | null;
  /** Null while something else is being placed. */
  onMove: ((to: LngLat) => void) | undefined;
  onDrag: (to: LngLat) => void;
}
/** From the ball to the target, and on to the flag. The target can be dragged. */
export function AimLine({ from, target, flag, onTheWay, then, onMove, onDrag }: AimProps) {
  const data = useMemo(
    () => collect([line([from, target], { on: false }), ...(onTheWay ? [line([target, flag], { on: true })] : [])]),
    [from[0], from[1], target[0], target[1], flag[0], flag[1], onTheWay],
  );
  return (
    <>
      <Shapes id="aim" data={data} layers={AIM} />
      {onTheWay && then && (
        <Pin at={half(target, flag)} passive>
          <span className="map-label" aria-hidden>
            {then}
          </span>
        </Pin>
      )}
      <Pin at={target} onMove={onMove} onDrag={onDrag} passive={!onMove}>
        {/* At the flag it would hide the green, so there it is only something to take hold of. */}
        <span className={onTheWay ? 'aim-pin' : 'aim-pin bare'} role="img" aria-label={onTheWay ? 'Where to aim. Drag it, or tap the map, to change it.' : 'Aiming at the flag. Drag this to aim somewhere else.'} />
      </Pin>
    </>
  );
}

export const FlagPin = ({ at, onMove, onDrag }: { at: LngLat; onMove?: ((to: LngLat) => void) | undefined; onDrag?: (to: LngLat) => void }) => (
  <Pin at={at} anchor="bottom" onMove={onMove} onDrag={onDrag} passive={!onMove}>
    <svg className={onMove ? 'flag-pin loose' : 'flag-pin'} viewBox="0 0 30 40" role="img" aria-label="Flag">
      <path className="cloth" d="M7 3l19 6.500L7 16z" />
      <path className="stick" d="M7 2v36" />
    </svg>
  </Pin>
);

/** A ball or shot put on the map by hand. */
export const BallPin = ({ at, onMove }: { at: LngLat; onMove?: ((to: LngLat) => void) | undefined }) => (
  <Pin at={at} onMove={onMove} passive={!onMove}>
    <span className={onMove ? 'ball-pin loose' : 'ball-pin'} role="img" aria-label="Your ball">
      {onMove && <Icon name="move" />}
    </span>
  </Pin>
);
