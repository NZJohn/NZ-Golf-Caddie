import type { CourseFeature, FeatureKind } from '../../src/course/types.ts';
import type { OsmElement } from './overpass.ts';
import { geometriesOf, osmId } from './osm.ts';

const GOLF_KIND: Record<string, FeatureKind> = {
  tee: 'tee',
  green: 'green',
  fairway: 'fairway',
  bunker: 'bunker',
  rough: 'rough',
  pin: 'pin',
  water_hazard: 'water_hazard',
  lateral_water_hazard: 'lateral_water_hazard',
  driving_range: 'driving_range',
  clubhouse: 'clubhouse',
  out_of_bounds: 'out_of_bounds',
  cartpath: 'cart_track',
  path: 'path',
};

/** What an OSM object is for golf purposes, or null when it is irrelevant. Hole lines are handled separately. */
export function kindOf(t: Record<string, string>): FeatureKind | null {
  if (t.golf === 'hole') return null;
  if (t.golf) return GOLF_KIND[t.golf] ?? 'other';
  if (t.building && t.building !== 'no') return 'building';
  if (t.natural === 'water' || t.landuse === 'reservoir' || t.landuse === 'basin') return 'water';
  if (t.waterway && !['dam', 'weir', 'waterfall'].includes(t.waterway)) return 'stream';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'wood';
  if (t.natural === 'tree_row') return 'tree_row';
  if (t.natural === 'tree') return 'tree';
  if (t.natural === 'scrub' || t.natural === 'heath') return 'scrub';
  // Not bunkers and not open water: on links courses these are often dunes and damp hollows.
  if (t.natural === 'sand' || t.natural === 'wetland') return 'other';
  if (t.highway === 'track' || t.golf_cart) return 'cart_track';
  if (t.highway) return 'path';
  return null;
}

const KEEP = ['natural', 'golf', 'tee', 'ref', 'name', 'surface', 'intermittent', 'waterway', 'height', 'leaf_type', 'highway', 'service', 'location', 'tunnel'];

export function toFeatures(elements: OsmElement[]): CourseFeature[] {
  return elements.flatMap((e) => {
    const t = e.tags ?? {};
    const kind = kindOf(t);
    // Culverts and piped streams are not hazards.
    if (!kind || (kind === 'stream' && (t.tunnel || t.location === 'underground'))) return [];
    const geoms = geometriesOf(e);
    return geoms.map((geometry, i) => {
      const id = geoms.length > 1 ? `${osmId(e)}/${i + 1}` : osmId(e);
      const tags = Object.fromEntries(Object.entries(t).filter(([k]) => KEEP.includes(k) && k !== 'name'));
      return {
        id,
        kind,
        geometry,
        ...(t.name ? { name: t.name } : {}),
        ...(Object.keys(tags).length ? { tags } : {}),
      };
    });
  });
}
