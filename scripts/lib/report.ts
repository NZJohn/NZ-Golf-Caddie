import type { CoursePack, FeatureKind, Hole } from '../../src/course/types.ts';
import { centroid, localFrame } from '../../src/geo/geo.ts';
import { lengthFrom, teeColours } from './holes.ts';
import { osmUrl } from './osm.ts';

const dash = (v: number | string | null | undefined): string => (v === null || v === undefined ? 'missing' : String(v));

type TeeValue = 'par' | 'strokeIndex';

/** Plain value when tagged, otherwise what the tees say: "4", or "4 / 5 women" when they differ. */
function teeText(h: Hole, key: TeeValue): string {
  const plain = h[key].value;
  if (plain !== null) return String(plain);
  const group = (test: (tee: string) => boolean) => [
    ...new Set(Object.entries(h.byTee).flatMap(([tee, v]) => (test(tee) && v[key] !== undefined ? [v[key]] : []))),
  ];
  const women = group((t) => t.startsWith('women'));
  const others = group((t) => !t.startsWith('women'));
  const say = (v: number[]) => v.sort((a, b) => a - b).join(' or ');
  if (!others.length && !women.length) return 'missing';
  if (!women.length) return say(others);
  if (!others.length) return `${say(women)} women`;
  return say(others) === say(women) ? say(others) : `${say(others)} / ${say(women)} women`;
}

/** Scorecards tagged per tee, with a check that they add up. */
function teeTable(p: CoursePack): string {
  const main = p.loops.find((l) => l.holeIds.length >= 9);
  if (!main) return '';
  const holes = main.holeIds.map((id) => p.holes.find((h) => h.id === id)!);
  const tees = [...new Set(holes.flatMap((h) => Object.keys(h.byTee)))].sort();
  if (!tees.length) return '';
  const rows = tees.map((t) => {
    const pars = holes.flatMap((h) => h.byTee[t]?.par ?? []);
    const sis = holes.flatMap((h) => h.byTee[t]?.strokeIndex ?? []);
    const par = pars.length === holes.length ? String(pars.reduce((a, b) => a + b, 0)) : pars.length ? `${pars.length} holes only` : 'missing';
    const unique = new Set(sis).size === sis.length;
    const si = !sis.length ? 'missing' : `${sis.length} of ${holes.length}${unique ? '' : ', **some numbers repeat**'}`;
    return `| ${t.replace(/:/g, ' ')} | ${par} | ${si} |`;
  });
  return `\n## Scorecards tagged per tee\n\n| Tee | Total par | Stroke indexes |\n|---|---|---|\n${rows.join('\n')}\n`;
}

/** Total length per tee colour, measured on the map from the middle of each tee. */
function teeLengths(p: CoursePack): string {
  const main = p.loops.find((l) => l.holeIds.length >= 9);
  if (!main) return '';
  const f = localFrame(p.centre);
  const holes = main.holeIds.map((id) => p.holes.find((h) => h.id === id)!);
  const found = new Map<string, Map<string, number>>();
  for (const h of holes)
    for (const id of h.teeIds) {
      const t = p.features.find((x) => x.id === id);
      if (!t || t.geometry.type === 'LineString') continue;
      const c = t.geometry.type === 'Point' ? f.toXY(t.geometry.coordinates) : centroid(t.geometry.coordinates[0]!.map(f.toXY));
      for (const colour of teeColours(t)) {
        const per = found.get(colour) ?? new Map<string, number>();
        per.set(h.id, Math.max(per.get(h.id) ?? 0, lengthFrom(c, h.line.map(f.toXY))));
        found.set(colour, per);
      }
    }
  if (!found.size) return '\nNo tee is labelled with its colour, so you will need to tell the app which is which.\n';
  const rows = [...found].map(([colour, per]) => {
    const gone = holes.filter((h) => !per.has(h.id)).map((h) => h.number);
    const total = [...per.values()].reduce((a, b) => a + b, 0);
    return `| ${colour} | ${per.size} of ${holes.length} | ${gone.length ? 'incomplete' : `${total.toFixed(0)} m`} | ${gone.join(', ') || 'none'} |`;
  });
  return `\n## Tees labelled by colour\n\nLengths are measured on the map from the middle of each tee. Compare them with the scorecard.\n\n| Tee | Holes | Measured length | Holes without this tee |\n|---|---|---|---|\n${rows.join('\n')}\n`;
}

export function courseReport(p: CoursePack, unassigned: string[]): string {
  const n = (k: FeatureKind) => p.features.filter((f) => f.kind === k).length;
  const holes = p.holes;
  const without = (label: string, pred: (h: Hole) => boolean) => {
    const bad = holes.filter(pred);
    if (!bad.length) return null;
    const which = bad.length === holes.length ? `all ${holes.length} holes` : `hole ${bad.map((h) => h.number ?? '?').join(', ')}`;
    return `- **${label}**: ${which}`;
  };
  const numbers = holes.flatMap((h) => (h.number === null ? [] : [h.number]));
  const top = Math.max(0, ...numbers);
  // Holes numbered 19 and up are a third nine only if there are nine of them, otherwise spares.
  const target = top >= 27 ? 27 : top > 9 ? 18 : 9;
  const gaps = Array.from({ length: target }, (_, i) => i + 1).filter((k) => !numbers.includes(k));
  const loopPar = p.loops
    .filter((l) => l.holeIds.length >= 9)
    .map((l) => {
      const pars = l.holeIds.map((id) => holes.find((h) => h.id === id)!.par.value);
      return pars.includes(null) ? `${l.name}: no single par tagged${p.holes.some((h) => Object.keys(h.byTee).length) ? ', see the per-tee table' : ''}` : `${l.name}: ${pars.reduce<number>((s, v) => s + v!, 0)}`;
    });
  const missing = [
    !holes.length
      ? '- **Every hole**: only the course outline is mapped'
      : gaps.length
        ? `- **Hole ${gaps.join(', ')}**: ${numbers.length < holes.length ? 'no line has this number, though some lines have no number at all' : 'not mapped'}`
        : null,
    without('Par', (h) => h.issues.includes('no-par')),
    without('Stroke index', (h) => h.issues.includes('no-stroke-index')),
    without('Green outline', (h) => h.green.featureId === null),
    without('Tee outline', (h) => h.teeIds.length === 0),
    without('Fairway outline (expected on par 4s and 5s)', (h) => h.fairwayIds.length === 0 && !teeText(h, 'par').startsWith('3')),
    holes.some((h) => h.number === null) ? `- **Hole number**: ${holes.filter((h) => h.number === null).length} drawn holes have none` : null,
    '- **Official tee lengths, course rating and slope**: not in OpenStreetMap. These come from you through the scorecard screen in Phase 2',
    n('out_of_bounds') ? null : '- **Out of bounds**: not mapped. The course boundary is not a safe stand-in, so none is assumed',
    n('bunker') ? null : '- **Bunkers**: none mapped. The app must not read that as "no bunkers"',
    n('water') + n('water_hazard') + n('lateral_water_hazard') + n('stream') ? null : '- **Water**: none mapped',
  ].filter((x) => x !== null);
  const t = p.terrain;
  return `# ${p.name}

OpenStreetMap data as of ${p.osmTimestamp}. ${p.osmIds.map((id) => `[${id}](${osmUrl(id)})`).join(', ')}. Open \`${p.id}.html\` to see it on a map.

## Holes

Length is measured along the mapped line, so it depends on which tee the mapper started from. It is not a scorecard length. Climb is green height minus tee height from LiDAR.

| Hole | Par | Stroke index | Length (m) | Climb (m) | Green depth (m) | Tees | Bunkers | Water | Notes |
|---|---|---|---|---|---|---|---|---|---|
${holes
  .map((h) => {
    const climb = h.teeElevationM !== null && h.greenElevationM !== null ? h.greenElevationM - h.teeElevationM : null;
    const notes = h.issues.filter((i) => !['no-par', 'no-stroke-index'].includes(i)).join(', ').replace(/-/g, ' ');
    return `| ${dash(h.number)}${h.name ? ` ${h.name}` : ''} | ${teeText(h, 'par')} | ${teeText(h, 'strokeIndex')} | ${h.lineLengthM.toFixed(0)} | ${climb === null ? 'missing' : (climb > 0 ? '+' : '') + climb.toFixed(1)} | ${h.green.depthM === null ? 'missing' : h.green.depthM.toFixed(0)} | ${h.teeIds.length} | ${h.bunkerIds.length} | ${h.waterIds.length} | ${notes} |`;
  })
  .join('\n')}

Total par. ${loopPar.join('. ') || 'Unknown'}. Loops found: ${p.loops.map((l) => l.name).join(', ') || 'none'}.
${teeTable(p)}${teeLengths(p)}
## Missing

${missing.join('\n')}

## Mapped features

${(
  [
    ['Greens', 'green'],
    ['Tees', 'tee'],
    ['Fairways', 'fairway'],
    ['Bunkers', 'bunker'],
    ['Rough areas', 'rough'],
    ['Pins', 'pin'],
    ['Water hazards', 'water_hazard'],
    ['Lateral water hazards', 'lateral_water_hazard'],
    ['Other water', 'water'],
    ['Streams and drains', 'stream'],
    ['Woods', 'wood'],
    ['Tree rows', 'tree_row'],
    ['Single trees', 'tree'],
    ['Buildings', 'building'],
    ['Paths and roads', 'path'],
    ['Tracks', 'cart_track'],
  ] as [string, FeatureKind][]
)
  .filter(([, k]) => n(k))
  .map(([label, k]) => `${label}: ${n(k)}`)
  .join(' · ')}

${unassigned.length ? `${unassigned.length} greens, tees, fairways or bunkers are not close enough to any hole line to be linked: ${unassigned.slice(0, 30).map((id) => `[${id.slice(4)}](${osmUrl(id)})`).join(', ')}${unassigned.length > 30 ? '…' : ''}` : 'Every green, tee, fairway and bunker was linked to a hole.'}

## Ambiguous links to check

${p.ambiguous.length ? p.ambiguous.map((a) => `- ${a.kind} [${a.featureId.slice(4)}](${osmUrl(a.featureId)}): ${a.note}. Linked to hole ${holes.find((h) => h.id === a.assignedTo)?.number ?? '?'}${a.kind === 'green' ? '' : `, could be hole ${a.alternatives.map((id) => holes.find((h) => h.id === id)?.number ?? '?').join(' or ')}`}`).join('\n') : 'None.'}

## Terrain

${
  t
    ? `Ground: ${t.ground.source === 'lidar-1m' ? '1 m LiDAR' : '**8 m contour model (coarse, not measured by LiDAR, treat slopes and heights as rough)**'}, ${(t.ground.coverage * 100).toFixed(0)}% of the course. ${t.ground.surveys.join('; ')}.
Tree and building heights: ${t.canopy ? `${(t.canopy.coverage * 100).toFixed(0)}% of the course. ${t.canopy.surveys.join('; ')}. Trees have grown, or been felled, since then` : 'not available'}.
Grid ${t.width} × ${t.height} at ${t.resolutionM} m, ${(t.bytes / 1024).toFixed(0)} KB compressed.`
    : 'No elevation data. Plays-like distances will be switched off here.'
}
`;
}
