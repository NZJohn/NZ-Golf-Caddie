import { useMemo, useState } from 'react';
import type { FeatureCollection } from 'geojson';
import { LIE_NAMES } from '../../caddie/lies.ts';
import type { Course } from '../../course/mine.ts';
import { finishOf, shotLength, shotsOn } from '../../round/holes.ts';
import { holeLabel } from '../../round/scoreWords.ts';
import { cardOrder } from '../../round/scoring.ts';
import type { RoundHole, RoundState, Shot } from '../../round/types.ts';
import { usePhoto } from '../../store/courses.ts';
import { announce } from '../announce.tsx';
import { Icon } from '../controls.tsx';
import CourseMap from '../map/CourseMap.tsx';
import { Pin, Shapes } from '../map/overlays.tsx';
import type { Units } from '../units.ts';

const EDGES = { top: 46, right: 30, bottom: 46, left: 30 };
const tag = (s: Shot): string => (s.provisional ? (s.dead ? 'provisional, not used' : 'provisional') : s.dead ? 'ball lost or not used' : '');

/** Every shot that was marked, over the course. It stays still, so a thumb on it scrolls the page. */
export default function ShotMap({ course, state, units, look }: { course: Course; state: RoundState; units: Units; look: 'photo' | 'drawn' }) {
  const photo = usePhoto(course.id);
  const holes = useMemo(() => cardOrder(state.round.holes).filter((h) => shotsOn(state, h.key).length), [state]);
  const [at, setAt] = useState(-1);
  const hole = holes[at] ?? null;
  const shots = hole ? shotsOn(state, hole.key) : state.shots;
  const data = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: shots.flatMap((s): FeatureCollection['features'] => {
        const end = finishOf(state, s);
        const properties = { counts: !s.dead };
        return [
          { type: 'Feature', properties, geometry: { type: 'Point', coordinates: s.from } },
          ...(end ? [{ type: 'Feature' as const, properties, geometry: { type: 'LineString' as const, coordinates: [s.from, end] } }] : []),
        ];
      }),
    }),
    [state, hole],
  );
  if (photo === undefined) return null;
  const say = (h: RoundHole | null) => (h ? holeLabel(state.round, h) : 'Whole course');
  const step = (by: 1 | -1) => {
    const n = holes.length + 1;
    const next = ((at + 1 + by + n) % n) - 1;
    setAt(next);
    announce(say(holes[next] ?? null));
  };
  return (
    <section className="section" aria-label="Your shots">
      <h2>Your shots</h2>
      <div className="group">
        <div className="shot-map">
          <CourseMap course={course} photo={photo} look={photo ? look : 'drawn'} hole={hole?.holeId ?? null} padding={EDGES} label={`Shots on ${say(hole).toLowerCase()}`}>
            <Shapes
              id="shots"
              data={data}
              onTop
              layers={[
                { type: 'line', filter: ['get', 'counts'], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#000000', 'line-width': 6, 'line-opacity': 0.75 } },
                { type: 'line', filter: ['get', 'counts'], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#ffe600', 'line-width': 3 } },
                { type: 'line', filter: ['!', ['get', 'counts']], paint: { 'line-color': '#ffffff', 'line-width': 3, 'line-dasharray': [2, 2] } },
                { type: 'circle', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#ffe600', 'circle-stroke-color': '#000000', 'circle-stroke-width': 2 } },
              ]}
            />
            {hole &&
              shots.map((s, i) => (
                <Pin key={s.id} at={s.from} anchor="bottom" passive>
                  <span className="map-label shot-number" aria-hidden>
                    {i + 1}
                  </span>
                </Pin>
              ))}
          </CourseMap>
        </div>
        <div className="shot-step">
          <button aria-label="Previous hole" onClick={() => step(-1)}>
            <Icon name="back" />
          </button>
          <b>{say(hole)}</b>
          <button aria-label="Next hole" onClick={() => step(1)}>
            <Icon name="next" />
          </button>
        </div>
        {hole && (
          <ol className="shot-list">
            {shots.map((s, i) => {
              const length = shotLength(state, s);
              return (
                <li key={s.id} className="row">
                  <span className="shot-n">{i + 1}</span>
                  <span className="row-text">
                    {s.clubName ?? (s.lie === 'green' ? 'Putt' : 'Club not noted')}
                    <small>{[s.lie && LIE_NAMES[s.lie], tag(s)].filter(Boolean).join(', ')}</small>
                  </span>
                  <b>{length === null ? '' : units.say(length)}</b>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
