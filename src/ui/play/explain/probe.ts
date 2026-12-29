/** Asks the round's map what is drawn at a spot. `MapEar` hands the map over, so nothing here loads the map library. */
import type { MapGeoJSONFeature, Map as MapLibre } from 'maplibre-gl';
import { inOrder, sortOf, type Drawn } from './ground.ts';

let map: MapLibre | null = null;
export const hold = (m: MapLibre | null): void => void (map = m);

/** Half the size of a fingertip, for lines and for what is only a few pixels wide. */
const REACH = 11;
/** How far round a spot with nothing drawn on it to look for something to name. */
const NEAR = 70;
/** Areas you have to be inside of. The others are small, so close is near enough. */
const WIDE = new Set<Drawn['sort']>(['fairway', 'rough', 'trees', 'range', 'edge', 'accuracy', 'finishes']);

const sorts = (features: MapGeoJSONFeature[], mine: string | null): Drawn[] => features.map((f) => sortOf(f.layer.id, f.properties, mine)).filter((d) => d !== null);
function ask(box: [number, number, number, number] | null, mine: string | null): Drawn[] {
  try {
    if (!map?.style) return [];
    return sorts(box ? map.queryRenderedFeatures([[box[0], box[1]], [box[2], box[3]]]) : map.queryRenderedFeatures(), mine);
  } catch {
    return []; // the phone has just dropped the map
  }
}
/** What is drawn here, and what is close by. `x` and `y` are on the screen, and `mine` is the hole being played. */
export function drawnAt(x: number, y: number, mine: string | null): { here: Drawn[]; near: Drawn[] } {
  if (!map) return { here: [], near: [] };
  const r = map.getContainer().getBoundingClientRect();
  const [px, py] = [x - r.left, y - r.top];
  const round = (by: number) => ask([px - by, py - by, px + by, py + by], mine);
  const here = inOrder([...round(1), ...round(REACH).filter((d) => !WIDE.has(d.sort))]);
  const near = inOrder(round(NEAR)).filter((d) => !['edge', 'accuracy', 'other-hole'].includes(d.sort) && !here.some((h) => h.sort === d.sort));
  return { here, near: near.slice(0, 4) };
}
/** Each sort of thing between these edges, once. */
export function drawnIn(box: { left: number; top: number; right: number; bottom: number }, mine: string | null): Drawn[] {
  if (!map) return [];
  const r = map.getContainer().getBoundingClientRect();
  return inOrder(ask([box.left - r.left, box.top - r.top, box.right - r.left, box.bottom - r.top], mine).map(({ sort }) => ({ sort }))).filter((d) => d.sort !== 'edge');
}
