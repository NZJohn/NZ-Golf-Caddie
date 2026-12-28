/**
 * How the course looks on the map: the app's own drawn style, and the outlines that go over an
 * aerial photo. Both are always in the map, one of them faded out, so changing look is instant.
 */
import type { FeatureCollection } from 'geojson';
import type { CoursePack, FeatureKind } from '../../course/types.ts';
import { distanceM, type LngLat } from '../../geo/geo.ts';
import { numberSpots } from '../../course/measure.ts';
import type { FilterSpecification, LayerSpecification } from './maplibre.ts';

export type Theme = 'light' | 'dark' | 'outdoor';
export type Look = 'photo' | 'drawn';

interface Colours {
  /** Land outside the course. */
  off: string;
  /** Inside the course boundary, where nothing else is mapped. */
  course: string;
  rough: string;
  fairway: string;
  tee: string;
  green: string;
  bunker: string;
  water: string;
  wood: string;
  building: string;
  path: string;
  /** Edges of greens, tees and bunkers. */
  edge: string;
  waterEdge: string;
  boundary: string;
  out: string;
  outGap: string;
  line: string;
  lineEdge: string;
}
/**
 * Each kind of ground is a clear step lighter or darker than what it touches, so the map still
 * reads with no colour vision or in glare. `tests/drawn.test.ts` checks the steps.
 */
export const COLOURS: Record<Theme, Colours> = {
  light: {
    off: '#dfe2d6',
    course: '#7fa362',
    rough: '#6b8f50',
    fairway: '#b4d489',
    tee: '#d9ecb4',
    green: '#f3ffb0',
    bunker: '#fffaf0',
    water: '#2a6fb0',
    wood: '#3a6040',
    building: '#5b5e63',
    path: '#e8ddc6',
    edge: '#0f2a18',
    waterEdge: '#e2f0ff',
    boundary: '#3d5a2c',
    out: '#c4121c',
    outGap: '#ffffff',
    line: '#0b2012',
    lineEdge: '#ffffff',
  },
  dark: {
    off: '#0b0e0b',
    course: '#2d4627',
    rough: '#233820',
    fairway: '#5a8541',
    tee: '#93b964',
    green: '#c9ee84',
    bunker: '#fff3d6',
    water: '#124a85',
    wood: '#0a1a0f',
    building: '#74777c',
    path: '#8d8370',
    edge: '#050805',
    waterEdge: '#8cc4f5',
    boundary: '#7c9a6a',
    out: '#ff6b63',
    outGap: '#1a0000',
    line: '#ffffff',
    lineEdge: '#050805',
  },
  outdoor: {
    off: '#ffffff',
    course: '#7ea267',
    rough: '#6f9459',
    fairway: '#b6d595',
    tee: '#ffffff',
    green: '#ffe600',
    bunker: '#ffffff',
    water: '#003a8c',
    wood: '#3d5c37',
    building: '#3c3c3c',
    path: '#ffffff',
    edge: '#000000',
    waterEdge: '#ffffff',
    boundary: '#000000',
    out: '#a30000',
    outGap: '#ffffff',
    line: '#000000',
    lineEdge: '#ffffff',
  },
};
/** On a photo, greens, tees, bunkers and water keep one colour each. The dark edge makes them show on pale sand and dry grass. */
export const ON_PHOTO = { green: '#ffffff', tee: '#ffffff', bunker: '#ffd60a', water: '#7fd4ff', edge: 'rgba(0, 0, 0, 0.62)' } as const;

/** Drawn over the course but under the hole numbers. Give it as `before` when adding a layer. */
export const BELOW_NUMBERS = 'number-spot';
/** MapLibre draws letters on the phone itself when a style names no font files. It takes the weight from the first name. */
const FONT = ['Bold', '-apple-system', 'BlinkMacSystemFont', 'Inter Variable', 'system-ui'];

const WATER: FeatureKind[] = ['water', 'water_hazard', 'lateral_water_hazard'];
const kinds = (...k: FeatureKind[]): FilterSpecification => ['match', ['get', 'kind'], k, true, false];
const area: FilterSpecification = ['==', ['geometry-type'], 'Polygon'];
const all = (...f: FilterSpecification[]): FilterSpecification => ['all', ...f] as FilterSpecification;
/** Thin when the whole course is in view, thicker close up. */
const width = (at15: number, at18: number, more = 0) => ['interpolate', ['linear'], ['zoom'], 14, at15 * 0.8 + more, 15, at15 + more, 18, at18 + more, 20, at18 * 1.5 + more] as never;
/** A width on the ground in metres, whatever the zoom. Good for about 41 to 47 degrees south. */
const metres = (m: number, least = 0) => {
  const px = (z: number) => (m * 512 * 2 ** z) / (40075016.7 * Math.cos((44 * Math.PI) / 180));
  return ['interpolate', ['exponential', 2], ['zoom'], 12, Math.max(least, px(12)), 22, px(22)] as never;
};

/** Smaller when a whole course is squeezed onto a small phone, so the numbers don't pile up. */
const bySpace = (least: number, most: number) => ['interpolate', ['linear'], ['zoom'], 13.6, least, 14.8, most] as never;

interface Options {
  look: Look;
  theme: Theme;
  /** The hole that fills the screen, or null when the whole course does. */
  hole: string | null;
  /** Only its green is in view, so the way there is left out. */
  close?: boolean;
}

/** Every layer of the map in drawing order, apart from the photos, which go under them all. */
export function layers({ look, theme, hole, close }: Options): LayerSpecification[] {
  const c = COLOURS[theme];
  const drawn = look === 'drawn' ? 1 : 0;
  const photo = look === 'photo' ? 1 : 0;
  const active: FilterSpecification = ['==', ['get', 'hole'], hole ?? ''];
  const others: FilterSpecification = ['!=', ['get', 'hole'], hole ?? ''];
  const source = 'course';
  const fill = (id: string, filter: FilterSpecification, colour: string): LayerSpecification => ({
    id,
    type: 'fill',
    source,
    filter: all(area, filter),
    paint: { 'fill-color': colour, 'fill-opacity': drawn },
  });
  const line = (id: string, filter: FilterSpecification, colour: string, w: never, opacity: number, dash?: number[]): LayerSpecification => ({
    id,
    type: 'line',
    source,
    filter,
    layout: { 'line-join': 'round', ...(!dash && { 'line-cap': 'round' }) },
    paint: { 'line-color': colour, 'line-width': w, 'line-opacity': opacity, ...(dash && { 'line-dasharray': dash }) },
  });
  const pattern = (id: string, filter: FilterSpecification, image: string): LayerSpecification => ({
    id,
    type: 'fill',
    source,
    filter: all(area, filter),
    minzoom: 15.5,
    paint: { 'fill-pattern': image, 'fill-opacity': drawn },
  });
  const water = kinds(...WATER);
  const uncut: FilterSpecification = all(water, ['!', ['has', 'cut']]);
  const shore: FilterSpecification = ['any', uncut, ['==', ['get', 'kind'], 'shore']] as FilterSpecification;
  return [
    { id: 'ground', type: 'background', paint: { 'background-color': c.off, 'background-opacity': drawn } },
    fill('course', ['==', ['get', 'kind'], 'boundary'], c.course),
    fill('rough', kinds('rough', 'scrub'), c.rough),
    fill('wood', kinds('wood'), c.wood),
    pattern('wood-pattern', kinds('wood'), `wood-${theme}`),
    fill('fairway', kinds('fairway', 'driving_range'), c.fairway),
    line('fairway-edge', all(area, kinds('fairway', 'driving_range')), c.edge, width(0.4, 0.8), drawn * 0.45),
    fill('water', water, c.water),
    line('water-edge', ['any', all(area, uncut), ['==', ['get', 'kind'], 'shore']] as FilterSpecification, c.waterEdge, width(0.6, 1.8), drawn),
    line('stream', all(['==', ['geometry-type'], 'LineString'], kinds('stream', 'water', 'water_hazard', 'lateral_water_hazard')), c.water, width(1.6, 4), drawn),
    line('path', kinds('path', 'cart_track'), c.path, width(0.6, 2.6), drawn * 0.9),
    fill('building', kinds('building', 'clubhouse'), c.building),
    fill('tee', kinds('tee'), c.tee),
    line('tee-edge', all(area, kinds('tee')), c.edge, width(0.6, 1.6), drawn),
    fill('green', kinds('green'), c.green),
    line('green-edge', all(area, kinds('green')), c.edge, width(1.1, 3), drawn),
    fill('bunker', kinds('bunker'), c.bunker),
    pattern('bunker-pattern', kinds('bunker'), `sand-${theme}`),
    line('bunker-edge', all(area, kinds('bunker')), c.edge, width(0.6, 1.6), drawn),
    line('tree-row', kinds('tree_row'), c.wood, metres(6, 1), drawn),
    {
      id: 'tree',
      type: 'circle',
      source,
      filter: all(['==', ['geometry-type'], 'Point'], kinds('tree', 'wood')),
      paint: {
        'circle-color': c.wood,
        'circle-radius': metres(3, 0.8),
        'circle-opacity': drawn,
        'circle-stroke-color': c.course,
        'circle-stroke-width': width(0, 0.8),
        'circle-stroke-opacity': drawn,
      },
    },
    line('boundary', ['==', ['get', 'kind'], 'boundary'], c.boundary, width(0.8, 1.4), drawn * 0.8, [4, 3]),

    // Over the photo
    line('photo-water-under', shore, ON_PHOTO.edge, width(1.4, 2.2, 2), photo),
    line('photo-water', shore, ON_PHOTO.water, width(1.2, 2.2), photo),
    line('photo-stream', kinds('stream'), ON_PHOTO.water, width(1, 2), photo * 0.85, [2, 1.5]),
    line('photo-tee-under', all(area, kinds('tee')), ON_PHOTO.edge, width(0.8, 1.6, 1.6), photo),
    line('photo-tee', all(area, kinds('tee')), ON_PHOTO.tee, width(0.8, 1.6), photo, [2.5, 1.5]),
    line('photo-bunker-under', all(area, kinds('bunker')), ON_PHOTO.edge, width(1, 2, 1.8), photo),
    line('photo-bunker', all(area, kinds('bunker')), ON_PHOTO.bunker, width(1, 2), photo),
    line('photo-green-under', all(area, kinds('green')), ON_PHOTO.edge, width(1.3, 2.6, 2.2), photo),
    line('photo-green', all(area, kinds('green')), ON_PHOTO.green, width(1.3, 2.6), photo),

    line('out-under', kinds('out_of_bounds'), c.outGap, width(2, 4), 1),
    line('out', kinds('out_of_bounds'), c.out, width(2, 4), 1, [2, 1.2]),

    line('holes-under', all(['==', ['get', 'kind'], 'hole'], others), photo ? ON_PHOTO.edge : c.lineEdge, width(2.4, 3), hole ? 0 : 0.8),
    line('holes', all(['==', ['get', 'kind'], 'hole'], others), photo ? '#ffffff' : c.line, width(1, 1.4), hole ? 0.4 : 0.9),
    line('hole-under', all(['==', ['get', 'kind'], 'hole'], active), photo ? ON_PHOTO.edge : c.lineEdge, width(3.4, 4.6), close ? 0 : 0.8),
    line('hole', all(['==', ['get', 'kind'], 'hole'], active), photo ? '#ffffff' : c.line, width(1.6, 2.2), close ? 0 : 1, [3, 2]),
    {
      id: 'green-centre',
      type: 'circle',
      source,
      filter: all(['==', ['get', 'kind'], 'centre'], active),
      paint: { 'circle-radius': 5, 'circle-color': '#d3121c', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 },
    },
    {
      id: BELOW_NUMBERS,
      type: 'circle',
      source,
      filter: all(['==', ['get', 'kind'], 'number'], others),
      paint: {
        'circle-radius': hole ? 10 : bySpace(8.5, 13),
        'circle-color': theme === 'outdoor' ? '#000000' : '#0f4a2c',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.5,
        'circle-opacity': hole ? 0.75 : 1,
      },
    },
    {
      id: 'number',
      type: 'symbol',
      source,
      filter: all(['==', ['get', 'kind'], 'number'], others),
      layout: {
        'text-field': ['get', 'label'],
        'text-font': FONT,
        'text-size': hole ? 12 : bySpace(11, 15),
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-rotation-alignment': 'viewport',
      },
      paint: { 'text-color': '#ffd60a' },
    },
  ];
}

/** Everything the layers draw. */
export function shapes(pack: CoursePack): FeatureCollection {
  const out: FeatureCollection = { type: 'FeatureCollection', features: [] };
  const add = (properties: Record<string, unknown>, geometry: unknown) => out.features.push({ type: 'Feature', properties, geometry: geometry as never });
  for (const p of pack.boundary) add({ kind: 'boundary' }, { type: 'Polygon', coordinates: p });
  for (const f of pack.features) {
    const banks = f.geometry.type === 'Polygon' && WATER.includes(f.kind) ? banksOf(f.geometry.coordinates) : null;
    add({ kind: f.kind, id: f.id, ...(banks && { cut: true }) }, f.geometry);
    if (banks) add({ kind: 'shore' }, { type: 'MultiLineString', coordinates: banks });
  }
  const spots = numberSpots(pack.holes);
  for (const h of pack.holes) {
    add({ kind: 'hole', hole: h.id }, { type: 'LineString', coordinates: h.line });
    add({ kind: 'centre', hole: h.id }, { type: 'Point', coordinates: h.green.centre });
    const at = spots.get(h.id);
    if (at) add({ kind: 'number', hole: h.id, label: h.number === null ? '?' : String(h.number) }, { type: 'Point', coordinates: at });
  }
  return out;
}

/**
 * A lake is cut off square where the course's map ends, and that cut is no shore. Gives the real banks of water with
 * such a cut, or null when it has none. Nothing real runs dead along a line of longitude or latitude for 15 m.
 */
function banksOf(rings: LngLat[][]): LngLat[][] | null {
  const banks: LngLat[][] = [];
  let cuts = 0;
  for (const ring of rings) {
    let bank: LngLat[] = [];
    ring.forEach((p, i) => {
      const last = ring[i - 1];
      if (last && (last[0] === p[0] || last[1] === p[1]) && distanceM(last, p) > 15) {
        cuts++;
        if (bank.length > 1) banks.push(bank);
        bank = [];
      }
      bank.push(p);
    });
    if (bank.length > 1) banks.push(bank);
  }
  return cuts ? banks : null;
}

/** Small repeating marks, so sand and trees can be told apart without colour. */
export function patterns(theme: Theme): { id: string; image: ImageData }[] {
  const size = 24;
  const make = (id: string, draw: (g: CanvasRenderingContext2D) => void) => {
    const g = Object.assign(document.createElement('canvas'), { width: size, height: size }).getContext('2d')!;
    draw(g);
    return { id: `${id}-${theme}`, image: g.getImageData(0, 0, size, size) };
  };
  const dots = (colour: string, r: number, at: [number, number][]) => (g: CanvasRenderingContext2D) => {
    g.fillStyle = colour;
    for (const [x, y] of at) {
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fill();
    }
  };
  return [
    make('sand', dots(theme === 'outdoor' ? '#000000' : '#8a6a2f', 1.7, [[4, 5], [16, 3], [10, 12], [21, 15], [4, 19], [15, 21]])),
    make('wood', dots(theme === 'dark' ? '#28442d' : theme === 'outdoor' ? '#1c3318' : '#26452c', 4, [[6, 6], [18, 18]])),
  ];
}
