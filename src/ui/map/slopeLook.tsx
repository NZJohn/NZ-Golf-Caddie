/** How slopes are coloured and explained. Kept clear of the map library, so the close-up of a green stays light. */
import type { Course } from '../../course/mine.ts';
import { BAND_EDGES, steeperThan, surveyWords, type GreenSlope } from '../../course/slope.ts';
import type { XY } from '../../geo/geo.ts';
import type { Units } from '../units.ts';
import './slopes.css';

/**
 * Pale is flat and dark is steep, so the order reads in glare, in black and white, and without full
 * colour vision. Every pair was checked for that, not only neighbours: see DECISIONS.md.
 */
export const SLOPE_COLOURS = ['#fdfaf0', '#f9d24a', '#f08c22', '#c93024', '#560d2e'] as const;
/** No heights there. */
export const UNKNOWN = '#8b8f94';
export const INK = '#111111';

const WORDS = ['Near flat', 'Gentle', 'Clear', 'Steep', 'Severe'];
/** Short enough for five across the smallest phone. */
const RANGES = [`0–${BAND_EDGES[0]}%`, ...BAND_EDGES.slice(1).map((to, i) => `${BAND_EDGES[i]}–${to}%`), `${BAND_EDGES.at(-1)}%+`];

/** Points up, one unit long, around its middle. */
export const ARROW = 'M0-.5.36-.04.13-.04.13.5-.13.5-.13-.04-.36-.04Z';
/** Steeper ground gets a bigger arrow. */
export const ARROW_SIZE = [0, 0.7, 0.85, 1, 1.15] as const;

/** Each band is painted over the one before, from the whole green down to its steepest parts. */
export const layersOf = (g: GreenSlope): { colour: string; rings: XY[][] }[] => [
  { colour: SLOPE_COLOURS[0], rings: g.outline },
  ...BAND_EDGES.map((from, i) => ({ colour: SLOPE_COLOURS[i + 1]!, rings: steeperThan(g, from) })),
  { colour: UNKNOWN, rings: steeperThan(g, null) },
];

/** On a green, heights are too small for whole metres or yards. */
export const sayRise = (metres: number, units: Units): string => (units.short === 'yd' ? `${(metres / 0.3048).toFixed(1)}\u00a0ft` : `${metres.toFixed(1)}\u00a0m`);

/** What the colours mean, and that this isn't the break of a putt. Always shown with the slopes. */
export function SlopeKey({ course }: { course?: Course }) {
  return (
    <figure className="slope-key">
      <ul aria-label="What the slope colours mean">
        {SLOPE_COLOURS.map((colour, band) => (
          <li key={colour}>
            <svg viewBox="-6 -6 12 12" style={{ background: colour }} aria-hidden="true">
              {band === 0 ? <circle r="1.7" className="slope-dot" /> : <path d={ARROW} className="slope-arrow" transform={`scale(${9 * ARROW_SIZE[band]!})`} />}
            </svg>
            <b>{WORDS[band]}</b>
            <span>{RANGES[band]}</span>
          </li>
        ))}
      </ul>
      <figcaption>
        Arrows point downhill. A ring is flat, or too small to tell. Shows the general tilt, not the break of a putt. {course ? surveyWords(course) : 'From a laser survey.'}
      </figcaption>
    </figure>
  );
}
