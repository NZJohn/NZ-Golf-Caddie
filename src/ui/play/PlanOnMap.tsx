/** The shots after this one, as the plan has them: a dotted line to each place, with the club for it. Loaded with the map. */
import { useMemo, type ComponentProps } from 'react';
import { shortName } from '../../bag/model.ts';
import type { HolePlan } from '../../caddie/plan.ts';
import type { LngLat } from '../../geo/geo.ts';
import { Pin, Shapes } from '../map/overlays.tsx';
import type { Units } from '../units.ts';

const ROUND = { 'line-join': 'round', 'line-cap': 'round' } as const;
const DOTTED = [
  { type: 'line', layout: ROUND, paint: { 'line-color': '#000000', 'line-width': 7, 'line-opacity': 0.7 } },
  { type: 'line', layout: ROUND, paint: { 'line-color': '#ffe600', 'line-width': 3.5, 'line-dasharray': [0.2, 2.2] } },
] as unknown as ComponentProps<typeof Shapes>['layers'];
const half = (a: LngLat, b: LngLat): LngLat => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

export function PlanOnMap({ plan, units }: { plan: HolePlan; units: Units }) {
  const next = plan.shots.slice(1);
  const data = useMemo(
    () => ({ type: 'FeatureCollection' as const, features: next.map((s) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: [s.from, s.to] } })) }),
    [plan],
  );
  if (!next.length) return null;
  // With two or more still to come there is only room for the short names.
  const name = (s: (typeof next)[number]) => (s.clubId === null ? 'Chip' : next.length > 1 ? shortName({ name: s.clubName }) : s.clubName);
  return (
    <>
      <Shapes id="plan" data={data} layers={DOTTED} />
      {next.map((s, i) => (
        <Pin key={i} at={half(s.from, s.to)} passive>
          <span className={`map-label plan-next${i ? ' plan-later' : ''}`} aria-hidden>
            {name(s)} {units.show(s.distanceM)}
          </span>
        </Pin>
      ))}
      {next.slice(1).map((s, i) => (
        <Pin key={i} at={s.from} passive>
          <span className="plan-dot" aria-hidden />
        </Pin>
      ))}
    </>
  );
}
