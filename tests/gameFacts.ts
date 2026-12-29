/** Finished rounds as facts, straight from the types, for tests of the numbers and the screens. */
import { FACTS_VERSION, type HoleFact, type RoundFacts, type ShotFact } from '../src/stats/types.ts';
import { INDEX, PARS } from './roundHelp.ts';

export const DAY = 86_400_000;
export const FIRST = new Date(2026, 0, 10, 9).getTime();

export const shotFact = (more: Partial<ShotFact> = {}): ShotFact => ({
  id: 's', at: 0, clubId: 'd', clubName: 'Driver', size: 'full', lie: 'tee', after: 'fairway', leftM: 380, nextM: 180, lengthM: 200, unsureM: 6, target: null, climbM: 0, wind: null,
  tempC: null, altitudeM: null, part: 'driving', advised: null, penalties: 0, ...more,
});
export const holeFact = (i: number, strokes: number | null, more: Partial<HoleFact> = {}): HoleFact => ({
  key: `h${i + 1}`, holeId: `h${i + 1}`, number: i + 1, par: PARS[i]!, strokeIndex: INDEX[i]!, lengthM: 300, strokes, pickedUp: false, putts: null, penalties: 0, gets: 1,
  gir: null, fairway: null, upAndDown: null, sandSave: null, whole: false, shots: [], ...more,
});
/** Adds up what a round adds up to. */
export function roundFact(n: number, holes: HoleFact[], more: Partial<RoundFacts> = {}): RoundFacts {
  const all = (of: 'strokes' | 'par' | 'putts') => (holes.every((h) => h[of] !== null) ? holes.reduce((a, h) => a + h[of]!, 0) : null);
  return {
    id: `r${n}`, version: FACTS_VERSION, madeFrom: '', courseId: 'c', courseName: 'Tarn Links', startedAt: FIRST + n * 7 * DAY, competition: false, format: 'stroke',
    tees: { cardId: 'white', name: 'White', gender: 'men', rating: 70, slope: 120 }, handicapIndex: 16, courseHandicap: 17, bagId: 'bag', layout: '18', holes, missing: [], ...more,
    strokes: all('strokes'), par: all('par'), putts: all('putts'),
  };
}
/** Eighteen holes, each so many over par. */
export const eighteen = (over: number[], more: (i: number) => Partial<HoleFact> = () => ({})): HoleFact[] => PARS.map((par, i) => holeFact(i, par + over[i % over.length]!, more(i)));
