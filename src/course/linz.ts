/** LINZ Basemaps, with the player's own key. Optional: every course comes with its own photo. */

/** Where the key goes and nowhere else. */
export const LINZ_HOST = 'basemaps.linz.govt.nz';

/** The address of any aerial photo tile, with {z}, {x} and {y} left for the map to fill in. */
export const linzTileUrl = (key: string): string =>
  `https://${LINZ_HOST}/v1/tiles/aerial/WebMercatorQuad/{z}/{x}/{y}.webp?api=${encodeURIComponent(key.trim())}`;
