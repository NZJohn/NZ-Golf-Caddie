/** What is drawn on the map, and the words for it. Pure: `probe.ts` asks the map. */
import type { FeatureKind } from '../../../course/types.ts';
import type { Now, Said } from './things.ts';

type Sort =
  | 'number' | 'line' | 'way-on' | 'plan' | 'trail' | 'finishes' | 'centre' | 'hole' | 'other-hole' | 'accuracy'
  | 'bunker' | 'green' | 'tee' | 'water' | 'fairway' | 'trees' | 'path' | 'building' | 'range' | 'rough' | 'out' | 'edge';
/** Something drawn at a spot. `hole` is the number on it, for another hole's. */
export interface Drawn {
  sort: Sort;
  hole?: string;
}

/** Which kind of ground is which. Every kind the maps have is here, or the types don't fit. */
export const SORTS: Record<FeatureKind, Sort | null> = {
  tee: 'tee', green: 'green', fairway: 'fairway', bunker: 'bunker', rough: 'rough', scrub: 'rough', water: 'water', water_hazard: 'water', lateral_water_hazard: 'water',
  stream: 'water', wood: 'trees', tree_row: 'trees', tree: 'trees', building: 'building', clubhouse: 'building', path: 'path', cart_track: 'path', driving_range: 'range',
  out_of_bounds: 'out',
  // Neither is drawn.
  pin: null, other: null,
};
/** What someone means when they tap where several things are: what is written or drawn on top, then the ground, the smallest kinds first. */
const ORDER: Sort[] = ['number', 'centre', 'line', 'way-on', 'plan', 'trail', 'bunker', 'green', 'tee', 'water', 'out', 'finishes', 'hole', 'building', 'path', 'trees', 'fairway', 'range', 'rough', 'other-hole', 'accuracy', 'edge'];
/** The same thing once, and the likeliest first. */
export const inOrder = (all: Drawn[]): Drawn[] =>
  all.filter((d, i) => all.findIndex((x) => x.sort === d.sort && x.hole === d.hole) === i).sort((a, b) => ORDER.indexOf(a.sort) - ORDER.indexOf(b.sort));

/** A layer of the map and what the thing drawn has written on it, as what it is. Null for what isn't there to be seen. */
export function sortOf(layer: string, p: Record<string, unknown>, mine: string | null): Drawn | null {
  const kind = String(p.kind ?? '');
  if (layer.startsWith('me-')) return { sort: 'accuracy' };
  if (layer.startsWith('aim-')) return { sort: p.on === true ? 'way-on' : 'line' };
  if (layer.startsWith('plan-')) return { sort: 'plan' };
  if (layer.startsWith('trail-')) return { sort: 'trail' };
  if (layer.startsWith('finishes-')) return { sort: 'finishes' };
  if (kind === 'number') return { sort: 'number', hole: String(p.label) };
  if (kind === 'centre') return p.hole === mine ? { sort: 'centre' } : null;
  if (kind === 'hole') return { sort: p.hole === mine ? 'hole' : 'other-hole' };
  if (kind === 'boundary') return { sort: 'edge' };
  if (kind === 'shore') return { sort: 'water' };
  const sort = SORTS[kind as FeatureKind];
  return sort ? { sort } : null;
}

/** On the photo most things are only an outline, and the ground between shows as it is. */
export function sayDrawn({ sort, hole }: Drawn, { photo, strict }: Now): Said {
  const seen = (onPhoto: string, drawn = '') => (photo ? onPhoto : drawn);
  const say = (name: string, ...says: string[]): Said => ({ name, says: says.filter(Boolean) });
  switch (sort) {
    case 'number':
      if (hole === undefined) return say('The numbers', 'The other holes on the course, to help you find your way.');
      return say(hole === '?' ? 'Another hole' : `Hole ${hole}`, 'Another hole on the course. Its number is there to help you find your way.');
    case 'line':
      return strict ? say('The yellow line', 'Goes from you to where this shot is measured to.') : { ...say('The yellow line', 'The way to send this shot, from you to where to aim.'), more: 'aim' };
    case 'way-on':
      return say('The dotted line', 'The rest of the way, from the yellow ring to the flag.');
    case 'plan':
      return say('The dotted line', 'The shots after this one, if they go to plan. The labels say which club and about how far.');
    case 'trail':
      return say('The white line', 'Where one of your shots on this hole went.');
    case 'finishes':
      return { ...say('Where the ball is likely to finish', 'About two shots in three with this club finish inside this oval. The rest finish outside it, so look at what’s round it too.'), more: 'estimate' };
    case 'centre':
      return say('Middle of the green', 'The red dot is the middle of the green, as the map has it.');
    case 'hole':
      return say('The line of this hole', 'The dashed white line is the way the hole is meant to be played, from the tee to the green.');
    case 'other-hole':
      return say('Another hole', 'The thin line is the way another hole is played.');
    case 'accuracy':
      return { ...say('How far out the GPS could be', 'You’re somewhere inside this pale circle.'), more: 'gps' };
    case 'bunker':
      return say('Bunker', `Sand. ${seen('Bunkers have a yellow line round them.', 'Bunkers are pale with dots in them.')}`, 'Don’t touch the sand with your club before you hit.');
    case 'green':
      return say('Green', `The very short grass with the hole in it, where you putt. ${seen('It has a white line round it.', 'It’s the brightest patch, with a dark edge.')}`);
    case 'tee':
      return say('Tee', `Where a hole starts. ${seen('Tees have a dashed white line round them.', 'Tees are the small pale patches.')}`);
    case 'water':
      return say('Water', `A pond, a river or a ditch. ${seen('Water has a blue line round it.', 'Water is dark blue with a pale edge.')}`, 'If your ball goes in, it usually costs 1 penalty stroke.');
    case 'fairway':
      return say('Fairway', 'The short, mown grass between the tee and the green, and the best place to be.', seen('The photo shows it as it is, so it has no line round it.'));
    case 'range':
      return say('Driving range', 'Where people practise. It’s not part of any hole.');
    case 'trees':
      return say('Trees', 'The map has trees here.', seen('The photo shows them as they were on the day it was taken.', 'They’re the darkest patches, with spots in them.'));
    case 'path':
      return say('Path', 'A path or a cart track.');
    case 'building':
      return say('Building', 'A building, such as the clubhouse or a shed.');
    case 'rough':
      return say('Rough', 'Longer grass or scrub beside the fairway.');
    case 'out':
      return { ...say('Out of bounds', 'The dashed red line is the edge of the course for this hole. A ball over it costs 1 stroke, and you hit again from the same place.'), more: 'lost' };
    case 'edge':
      return say('Nothing drawn just here', photo ? 'You’re looking at the photo, inside the course. Nobody has drawn anything at this spot, so it’s most likely rough.' : 'It’s inside the course, but nobody has drawn anything at this spot, so it’s most likely rough.');
  }
}
export const nothing = (near: Drawn[], now: Now): Said => ({
  name: 'Nothing drawn just here',
  says: [now.photo ? 'What you see here is the photo. Nobody has drawn anything on the map at this spot.' : 'Nobody has drawn anything on the map at this spot.', ...(near.length ? [`Close by you can tap: ${near.map((d) => lower(sayDrawn(d, now).name)).join(', ')}.`] : [])],
  more: 'mapped',
});
const lower = (s: string): string => s[0]!.toLowerCase() + s.slice(1);
