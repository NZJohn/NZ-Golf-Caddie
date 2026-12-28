import proj4 from 'proj4';
import type { LngLat, XY } from './geo.ts';

/**
 * New Zealand Transverse Mercator 2000 (EPSG:2193), the projection of all LINZ rasters.
 *
 * NZGD2000 is treated as equal to WGS84. The real difference is plate motion since the
 * year 2000, now roughly a metre. See DECISIONS.md, "Datum".
 */
const NZTM =
  '+proj=tmerc +lat_0=0 +lon_0=173 +k=0.9996 +x_0=1600000 +y_0=10000000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';
const conv = proj4('WGS84', NZTM);

export const toNZTM = (p: LngLat): XY => conv.forward([p[0], p[1]]) as XY;
export const fromNZTM = (p: XY): LngLat => conv.inverse([p[0], p[1]]) as LngLat;
