/** The map in the round, and what is drawn on it. Loaded by itself, after the distances and the club are already up. */
import { useLayoutEffect, useMemo, type ComponentProps } from 'react';
import type { Feature, FeatureCollection } from 'geojson';
import type { Choice } from '../../caddie/caddie.ts';
import type { HolePlan } from '../../caddie/plan.ts';
import { distanceM, localFrame, type LngLat } from '../../geo/geo.ts';
import type { Aim } from '../../round/aim.ts';
import { finishOf } from '../../round/holes.ts';
import type { RoundState, Shot } from '../../round/types.ts';
import { Icon } from '../controls.tsx';
import type { Gps } from '../gps.ts';
import CourseMap, { useMap, type CourseMapProps } from '../map/CourseMap.tsx';
import { Pin, Shapes } from '../map/overlays.tsx';
import { WhereAmI } from '../map/WhereAmI.tsx';
import type { Units } from '../units.ts';
import { MapEar } from './explain/MapEar.tsx';
import { PlanOnMap } from './PlanOnMap.tsx';
import type { Practice } from './Practice.tsx';
import { LandingSpot } from './ShortMark.tsx';

/** Something being put on the map: the ball (and then marked, or not), the flag, where a shot was hit from, or one nobody marked. */
export type Placing = { what: 'ball'; at: LngLat; mark: boolean } | { what: 'flag'; at: LngLat } | { what: 'shot'; id: string; at: LngLat } | { what: 'forgotten'; at: LngLat };

interface Props extends Pick<CourseMapProps, 'course' | 'photo' | 'look' | 'sharper' | 'hole' | 'padding' | 'fit' | 'label'> {
  state: RoundState;
  shots: Shot[];
  placing: Placing | null;
  /** Where distances are measured from. */
  from: LngLat | null;
  aim: Aim | null;
  flag: LngLat | null;
  /** The smart caddie's club: where it says to aim, and where those shots finish. Null in a competition, and until there is one. */
  smart: Choice | null;
  /** The shots after this one. Null in a competition, and when this one gets there. */
  plan: HolePlan | null;
  /** Where to land a chip or a pitch. */
  land: LngLat | null;
  /** Null while the GPS is off. */
  gps: Gps | null;
  /** A ball put on the map by hand, and a spot being measured to. */
  ball: LngLat | null;
  spot: LngLat | null;
  practice: Practice | null;
  units: Units;
  onTap: (at: LngLat) => void;
  onTarget: (at: LngLat) => void;
  onDrag: (at: LngLat) => void;
}
export default function RoundMap({ state, shots, placing, from, aim, flag, smart, plan, land, gps, ball, spot, practice, units, onTap, onTarget, onDrag, ...map }: Props) {
  const left = aim && flag ? distanceM(aim.at, flag) : 0;
  return (
    <CourseMap {...map} brief onTap={onTap}>
      <MapEar />
      <QuietHoles />
      <Trail state={state} shots={shots} skip={placing?.what === 'shot' ? placing.id : undefined} />
      {smart && from && aim && !placing && <Finishes {...smart.lands} />}
      {plan && !placing && <PlanOnMap plan={plan} units={units} />}
      {from && aim && flag && !placing && (
        <AimLine from={from} target={aim.at} towards={smart?.aim ?? null} flag={flag} onTheWay={aim.onTheWay} planned={!!plan} then={left > distanceM(from, aim.at) * 0.3 ? units.say(left) : null} onMove={onTarget} onDrag={onDrag} />
      )}
      {flag && <FlagPin at={flag} onMove={placing?.what === 'flag' ? onTap : undefined} />}
      {land && from && !placing && <LandingSpot at={land} />}
      {gps?.fix && <WhereAmI gps={gps} units={units} />}
      {placing && placing.what !== 'flag' ? <BallPin at={placing.at} onMove={onTap} /> : ball && <BallPin at={ball} />}
      {spot && <BallPin at={spot} />}
      {practice && !practice.holed && distanceM(practice.me, practice.at) >= 2 && (
        <Pin at={practice.at} passive>
          <span className="practice-ball" role="img" aria-label="Your ball" />
        </Pin>
      )}
    </CourseMap>
  );
}

const OTHERS = ['holes-under', 'holes', 'number-spot', 'number'];
/** Levels of zoom out from where the hole fills the map: a bit under two thirds of the size. */
const LOOK_ROUND = 0.7;
/**
 * The other holes' numbers and lines would crowd the one being played, and a number beside this green isn't this green's. Someone
 * who zooms out is looking for another hole, or for the way to it, and then they are all there.
 */
function QuietHoles() {
  const map = useMap();
  useLayoutEffect(() => {
    let byHand = false;
    let fitted = map.getZoom();
    let last = fitted;
    let shown: boolean | null = null;
    const look = () => {
      const show = byHand && map.getZoom() < fitted - LOOK_ROUND;
      if (show === shown) return;
      shown = show;
      map.getContainer().dataset.others = show ? 'shown' : 'hidden';
      for (const id of OTHERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', show ? 'visible' : 'none');
    };
    const start = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) byHand = true;
    };
    const end = (e: { originalEvent?: unknown }) => {
      const zoom = map.getZoom();
      // The app has fitted the hole again. A change in the size of the page alone leaves the zoom as it was.
      if (!e.originalEvent && Math.abs(zoom - last) > 0.01) {
        byHand = false;
        fitted = zoom;
      }
      last = zoom;
      look();
    };
    look();
    map.on('movestart', start);
    map.on('zoom', look);
    map.on('moveend', end);
    return () => {
      map.off('movestart', start);
      map.off('zoom', look);
      map.off('moveend', end);
    };
  }, [map]);
  return null;
}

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
function Trail({ state, shots, skip }: { state: RoundState; shots: Shot[]; skip?: string | undefined }) {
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

const FINISHES = [
  { type: 'fill', paint: { 'fill-color': '#ffe600', 'fill-opacity': 0.2 } },
  { type: 'line', layout: ROUND, paint: { 'line-color': '#000000', 'line-width': 5, 'line-opacity': 0.6 } },
  { type: 'line', layout: ROUND, paint: { 'line-color': '#ffffff', 'line-width': 2.5 } },
] as unknown as Layers;
/** The ring about two shots in three finish inside. */
function Finishes({ at, alongM, acrossM, bearing }: Choice['lands']) {
  const data = useMemo(() => {
    const f = localFrame(at);
    const turn = (bearing * Math.PI) / 180;
    const ring = Array.from({ length: 49 }, (_, i): LngLat => {
      const [along, across] = [alongM * Math.cos((i * Math.PI) / 24), acrossM * Math.sin((i * Math.PI) / 24)];
      return f.toLngLat([along * Math.sin(turn) + across * Math.cos(turn), along * Math.cos(turn) - across * Math.sin(turn)]);
    });
    return collect([{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }]);
  }, [at[0], at[1], alongM, acrossM, bearing]);
  return <Shapes id="finishes" data={data} layers={FINISHES} />;
}

interface AimProps {
  from: LngLat;
  target: LngLat;
  /** Where to send it, when that isn't straight at the target. */
  towards: LngLat | null;
  flag: LngLat;
  /** The target is somewhere short of the flag. */
  onTheWay: boolean;
  /** The plan draws the way on from there. */
  planned: boolean;
  /** How far is left from the target to the flag, in words. Null when there's no room for it. */
  then: string | null;
  onMove: (to: LngLat) => void;
  onDrag: (to: LngLat) => void;
}
/** From the ball to the target, and on to the flag. The target can be dragged. */
function AimLine({ from, target, towards, flag, onTheWay, planned, then, onMove, onDrag }: AimProps) {
  const data = useMemo(
    () => collect([line([from, towards ?? target], { on: false }), ...(onTheWay && !planned ? [line([target, flag], { on: true })] : [])]),
    [from[0], from[1], target[0], target[1], towards?.[0], towards?.[1], flag[0], flag[1], onTheWay, planned],
  );
  return (
    <>
      <Shapes id="aim" data={data} layers={AIM} />
      {onTheWay && !planned && then && (
        <Pin at={half(target, flag)} passive>
          <span className="map-label plan-next" aria-hidden>
            {then}
          </span>
        </Pin>
      )}
      <Pin at={target} onMove={onMove} onDrag={onDrag}>
        {/* At the flag it would hide the green, so there it is only something to take hold of. */}
        <span className={onTheWay ? 'aim-pin' : 'aim-pin bare'} role="img" aria-label={onTheWay ? 'Where to aim. Drag it, or tap the map, to change it.' : 'Aiming at the flag. Drag this to aim somewhere else.'} />
      </Pin>
    </>
  );
}

const FlagPin = ({ at, onMove }: { at: LngLat; onMove: ((to: LngLat) => void) | undefined }) => (
  <Pin at={at} anchor="bottom" onMove={onMove} passive={!onMove}>
    <svg className={onMove ? 'flag-pin loose' : 'flag-pin'} viewBox="0 0 30 40" role="img" aria-label="Flag">
      <path className="cloth" d="M7 3l19 6.500L7 16z" />
      <path className="stick" d="M7 2v36" />
    </svg>
  </Pin>
);

/** A ball or shot put on the map by hand. */
const BallPin = ({ at, onMove }: { at: LngLat; onMove?: ((to: LngLat) => void) | undefined }) => (
  <Pin at={at} onMove={onMove} passive={!onMove}>
    <span className={onMove ? 'ball-pin loose' : 'ball-pin'} role="img" aria-label="Your ball">
      {onMove && <Icon name="move" />}
    </span>
  </Pin>
);
