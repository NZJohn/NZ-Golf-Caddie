import type { CourseFeature, CoursePack } from '../../src/course/types.ts';
import type { LngLat, XY } from '../../src/geo/geo.ts';
import { toNZTM } from '../../src/geo/nztm.ts';
import type { Grid } from './lidar.ts';
import { greyPng } from './png.ts';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Average down to about 2 m so the page stays small. */
function shrink(g: Grid): Grid {
  if (g.res >= 2) return g;
  const width = Math.floor(g.width / 2);
  const height = Math.floor(g.height / 2);
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = 2 * y * g.width + 2 * x;
      data[y * width + x] = (g.data[i]! + g.data[i + 1]! + g.data[i + g.width]! + g.data[i + g.width + 1]!) / 4;
    }
  return { ...g, res: g.res * 2, width, height, data };
}

function hillshade(g: Grid): string {
  const px = new Uint8Array(g.width * g.height);
  const at = (x: number, y: number) => g.data[Math.min(g.height - 1, Math.max(0, y)) * g.width + Math.min(g.width - 1, Math.max(0, x))]!;
  for (let y = 0; y < g.height; y++)
    for (let x = 0; x < g.width; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) / (2 * g.res);
      const dy = (at(x, y + 1) - at(x, y - 1)) / (2 * g.res);
      // Light from the north-west, slopes exaggerated so gentle ground still shows.
      const nx = -dx * 2.5;
      const ny = -dy * 2.5;
      const v = (-nx * 0.5 - ny * 0.5 + 0.707) / Math.hypot(nx, ny, 1);
      px[y * g.width + x] = Number.isNaN(v) ? 255 : Math.max(60, Math.min(255, 90 + v * 190));
    }
  return `data:image/png;base64,${greyPng(px, g.width, g.height).toString('base64')}`;
}

/** Self-contained page: hillshade from the pack's terrain with everything mapped drawn on top. */
export function previewHtml(p: CoursePack, ground: Grid | null): string {
  const all = p.boundary.flatMap((poly) => poly[0]!).map(toNZTM);
  const minE = ground?.e ?? Math.min(...all.map((q) => q[0])) - 50;
  const maxN = ground?.n ?? Math.max(...all.map((q) => q[1])) + 50;
  const w = ground ? ground.width * ground.res : Math.max(...all.map((q) => q[0])) + 50 - minE;
  const h = ground ? ground.height * ground.res : maxN - Math.min(...all.map((q) => q[1])) + 50;
  const pt = (q: LngLat): XY => {
    const [e, n] = toNZTM(q);
    return [Math.round((e - minE) * 10) / 10, Math.round((maxN - n) * 10) / 10];
  };
  const d = (line: LngLat[], close: boolean) => `M${line.map((q) => pt(q).join(' ')).join('L')}${close ? 'Z' : ''}`;
  const draw = (f: CourseFeature): string => {
    const label = `<title>${esc(`${f.kind.replace(/_/g, ' ')}${f.name ? ` ${f.name}` : ''} ${f.id}`)}</title>`;
    if (f.geometry.type === 'Point') {
      const [x, y] = pt(f.geometry.coordinates);
      return `<circle class="${f.kind}" cx="${x}" cy="${y}" r="3">${label}</circle>`;
    }
    if (f.geometry.type === 'LineString') return `<path class="line ${f.kind}" d="${d(f.geometry.coordinates, false)}">${label}</path>`;
    return `<path class="${f.kind}" fill-rule="evenodd" d="${f.geometry.coordinates.map((r) => d(r, true)).join('')}">${label}</path>`;
  };
  const order = ['wood', 'scrub', 'rough', 'other', 'driving_range', 'water', 'fairway', 'tee', 'green', 'water_hazard', 'lateral_water_hazard', 'bunker', 'building', 'stream', 'cart_track', 'path', 'tree_row', 'tree', 'pin'];
  const shapes = [...p.features].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)).map(draw).join('\n');
  // A line played as two holes is drawn once and labelled with both numbers.
  const lines = new Map<string, { x: CoursePack['holes'][number]; numbers: string[] }>();
  for (const x of p.holes) {
    const key = x.id.split('#')[0]!;
    const seen = lines.get(key);
    if (seen) seen.numbers.push(String(x.number));
    else lines.set(key, { x, numbers: [x.number === null ? '?' : String(x.number)] });
  }
  const holes = [...lines.values()]
    .map(({ x, numbers }) => {
      const label = numbers.join('/');
      const half = 13 + Math.max(0, label.length - 2) * 4;
      const [sx, sy] = pt(x.line[0]!);
      const dots = [x.green.front, x.green.back].flatMap((q) => (q ? [pt(q)] : [])).map(([cx, cy]) => `<circle class="edge" cx="${cx}" cy="${cy}" r="2"/>`);
      return `<path class="hole" d="${d(x.line, false)}"/>${dots.join('')}<rect class="tag" x="${sx - half}" y="${sy - 13}" width="${half * 2}" height="26" rx="13"/><text x="${sx}" y="${sy + 5}">${label}</text>`;
    })
    .join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.name)} course data check</title>
<style>
body{margin:0;font:16px/1.45 system-ui,sans-serif;background:#f3f1ea;color:#1c2420}
header{padding:16px 16px 8px;max-width:70ch}h1{font-size:22px;margin:0 0 4px}p{margin:4px 0}
.key span{display:inline-block;margin-right:12px;white-space:nowrap}.key i{display:inline-block;width:14px;height:14px;margin-right:5px;vertical-align:-2px;border:1px solid #0005}
svg{display:block;width:100%;height:auto;max-height:92vh}
.boundary{fill:none;stroke:#1c2420;stroke-width:2;stroke-dasharray:8 6}
path,circle{stroke:none}.line{fill:none;stroke-width:2.5}
.wood{fill:#2f6b3e66}.scrub{fill:#7d8f4a55}.rough{fill:#a9b56b55}.other,.driving_range{fill:#b9a77b44}
.water,.water_hazard,.lateral_water_hazard{fill:#2f7fc4cc}.stream{stroke:#2f7fc4}
.fairway{fill:#8cc56bb0}.green{fill:#1f9d4ce0;stroke:#fff;stroke-width:1}.tee{fill:#d9662bdd}
.bunker{fill:#f7e3a1;stroke:#8a6d1c;stroke-width:1}.building{fill:#6b6460}
.path{stroke:#8a827a}.cart_track{stroke:#b08d57}.tree_row{stroke:#2f6b3e;stroke-width:5}.tree{fill:#2f6b3e}.pin{fill:#c21f2e}
circle.line,.line.path,.line.cart_track,.line.stream,.line.tree_row{fill:none}
.hole{fill:none;stroke:#111;stroke-width:2.5}.edge{fill:#fff;stroke:#111}.tag{fill:#111}
text{fill:#fff;font:700 15px system-ui,sans-serif;text-anchor:middle}
</style></head><body>
<header><h1>${esc(p.name)}</h1>
<p>${p.holes.length} holes on ${lines.size} lines. Black lines run tee to green, with the number at the tee. A question mark means the map gives no number. White dots mark the worked-out front and back of each green. Compare it with what you know of the course and note anything wrong.</p>
<p class="key"><span><i style="background:#1f9d4c"></i>Green</span><span><i style="background:#d9662b"></i>Tee</span><span><i style="background:#8cc56b"></i>Fairway</span><span><i style="background:#f7e3a1"></i>Bunker</span><span><i style="background:#2f7fc4"></i>Water</span><span><i style="background:#2f6b3e"></i>Trees</span></p></header>
<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Map of ${esc(p.name)}">
${ground ? `<image href="${hillshade(shrink(ground))}" width="${w}" height="${h}" preserveAspectRatio="none"/>` : ''}
${shapes}
${p.boundary.map((poly) => `<path class="boundary" d="${poly.map((r) => d(r, true)).join('')}"/>`).join('')}
${holes}
</svg>
<header><p>${p.attribution.map(esc).join('. ')}.</p></header>
</body></html>
`;
}
