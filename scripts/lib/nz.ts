import type { Box } from '../../src/geo/geo.ts';
import { overpass, type OverpassResult } from './overpass.ts';

/**
 * Boxes instead of an "area inside NZ" filter: far cheaper for the shared Overpass servers,
 * and nothing but NZ and ocean is inside them. The second box is the Chatham Islands.
 */
const BOXES = ['-47.5,166.0,-34.0,179.0', '-44.6,-177.2,-43.4,-175.8'];
const both = (filter: string) => BOXES.map((b) => `${filter}(${b});`).join('');

export const nzCourses = (refresh: boolean): Promise<OverpassResult> =>
  overpass(
    'nz-courses',
    `[out:json][timeout:180];(${both('nwr["leisure"="golf_course"]')});out geom;`,
    refresh,
  );

export const nzGolfFeatures = (refresh: boolean): Promise<OverpassResult> =>
  overpass('nz-golf-features', `[out:json][timeout:240];(${both('nwr["golf"]')});out geom;`, refresh);

/** What surrounds the golf: water, trees, buildings, paths. One request can cover several courses. */
export function sceneryQuery(boxes: Box[], withGolf: boolean): string {
  const per = boxes
    .map((b) => {
      const box = `(${[b.minY, b.minX, b.maxY, b.maxX].map((v) => v.toFixed(5)).join(',')})`;
      return `${withGolf ? `nwr["golf"]${box};` : ''}nwr["natural"~"^(water|wetland|wood|scrub|heath|tree|tree_row|sand)$"]${box};nwr["landuse"~"^(forest|reservoir|basin)$"]${box};way["waterway"]${box};nwr["building"]${box};way["highway"]${box};`;
    })
    .join('\n');
  return `[out:json][timeout:180];(${per});out geom;`;
}
