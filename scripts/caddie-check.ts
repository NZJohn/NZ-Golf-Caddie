/**
 * Asks the smart caddie about real shots and writes what it says into docs/caddie-check.md, beside what a sensible golfer
 * would do. Run it after changing how shots are judged, and read what changed: `npx tsx scripts/caddie-check.ts`
 */
import { writeFileSync } from 'node:fs';
import { chooseShot, type Choice } from '../src/caddie/caddie.ts';
import { guessLie, LIE_NAMES } from '../src/caddie/lies.ts';
import type { Course } from '../src/course/mine.ts';
import { bearing, distanceM, localFrame } from '../src/geo/geo.ts';
import type { Lie } from '../src/round/types.ts';
import { golfer, low, mid, question, realHole, spot, type Golfer } from '../tests/caddieHelp.ts';

const high = golfer(32, { driver: 160, '5w': 140, '5h': 128, '6i': 115, '7i': 108, '8i': 100, '9i': 90, pw: 80, sw: 58 });
const slicer = golfer(24, { driver: 190, '3w': 170, '5h': 150, '6i': 135, '7i': 126, '8i': 115, '9i': 104, pw: 93, sw: 66 }, { shape: 'fade', miss: 'right' });
const WHO = new Map<Golfer, string>([[low, '6 handicap'], [mid, '18 handicap'], [high, '32 handicap'], [slicer, '24, slices']]);

/** Course, hole, metres along it and to the right, wind in km/h and where it comes from by the compass, and what a sensible golfer would say. */
type Row = [who: Golfer, course: string, hole: number, m: number, right: number, kmh: number, from: number, think: string, lie?: Lie];
const ROWS: Row[] = [
  [mid, 'wanaka-golf-club', 1, 0, 0, 8, 300, 'Yes. Long hole, room for a driver.'],
  [mid, 'wanaka-golf-club', 13, 0, 0, 20, 320, 'Yes. Between clubs, and the side wind needs a big aim off.'],
  [mid, 'wanaka-golf-club', 16, 235, 10, 8, 300, 'Yes. Out of reach either way, and short of the trees that pinch in.'],
  [high, 'wanaka-golf-club', 15, 0, 0, 8, 300, 'Yes.'],
  [low, 'clearwater-golf-club', 2, 0, 0, 25, 60, 'Yes. Downwind it still stops short of the creek.'],
  [mid, 'clearwater-golf-club', 11, 0, 0, 25, 45, 'Yes. Enough club to clear the water, held into the wind.'],
  [low, 'clearwater-golf-club', 14, 240, 0, 8, 300, 'Yes. Either club would do, and this one stays out of the back.'],
  [mid, 'clearwater-golf-club', 18, 230, -5, 15, 200, 'Yes. One more club than the distance says, with water short.'],
  [mid, 'queenstown-golf-club', 11, 0, 0, 8, 300, 'Yes.'],
  [low, 'queenstown-golf-club', 17, 0, 0, 8, 300, 'Yes. Two clubs less for the drop.'],
  [mid, 'queenstown-golf-club', 8, 190, -22, 8, 300, 'Yes. Right behind a tree: pitch it out to the fairway.'],
  [low, 'jacks-point-golf-course', 7, 0, 0, 30, 300, 'Yes. The drop and the wind about cancel out.'],
  [mid, 'jacks-point-golf-course', 14, 250, 0, 20, 300, 'Yes. As far up as it goes, held away from the bunker.'],
  [high, 'jacks-point-golf-course', 4, 150, 20, 8, 300, 'Yes.'],
  [mid, 'akaroa-golf-club', 5, 0, 0, 8, 300, 'Yes. The bush covers the straight line, so it goes round by the fairway.'],
  [mid, 'akaroa-golf-club', 6, 170, 0, 8, 300, 'Yes. Slope and drop make it a club either way.'],
  [high, 'akaroa-golf-club', 13, 0, 0, 8, 300, 'Yes.'],
  [low, 'the-hills', 4, 0, 0, 8, 300, 'Yes. Over the water in front, left of the bunkers.'],
  [mid, 'the-hills', 10, 0, 0, 20, 10, 'Yes.'],
  [mid, 'the-hills', 17, 300, 0, 8, 300, 'Yes, though some would lay up. The bunkers short are in play with every club.'],
  [mid, 'millbrook-coronet-18-course', 13, 0, 0, 8, 300, 'Yes. Short par 4 with a wide fairway.'],
  [slicer, 'millbrook-coronet-18-course', 16, 0, 0, 8, 300, 'Yes. Aimed left for the usual miss.'],
  [low, 'millbrook-coronet-18-course', 18, 280, 0, 8, 300, 'Yes. The green is over water and out of reach from the rough.'],
  [mid, 'arrowtown-golf-club', 6, 0, 0, 8, 300, 'Yes. Trees both sides whatever is hit.'],
  [mid, 'arrowtown-golf-club', 11, 180, 25, 8, 300, 'Yes. Back to its own fairway over the low end of the trees.'],
  [high, 'arrowtown-golf-club', 15, 0, 0, 8, 300, 'Yes.'],
  [mid, 'pegasus-golf-and-sports-club', 2, 0, 0, 25, 45, 'Yes.'],
  [slicer, 'pegasus-golf-and-sports-club', 9, 0, 0, 25, 45, 'Yes. Well left, for the slice.'],
  [low, 'pegasus-golf-and-sports-club', 18, 330, 0, 8, 300, 'Yes. Just about reaches.'],
  [mid, 'ashburton-golf-club', 4, 0, 0, 35, 45, 'Yes.'],
  [mid, 'ashburton-golf-club', 7, 215, 0, 8, 300, 'Mostly. Many would take a shorter iron out of sand. It says it isn’t sure.', 'fairwayBunker'],
  [slicer, 'alexandra-golf-club', 12, 0, 0, 8, 300, 'Yes. Long par 3 for this player.'],
  [mid, 'alexandra-golf-club', 9, 190, 30, 8, 300, 'Yes. Out to the left of the trees, not through them.', 'trees'],
  [mid, 'russley-golf-club', 5, 290, 0, 8, 300, 'Yes. Short of the water, then a wedge.'],
  [low, 'russley-golf-club', 17, 0, 0, 30, 225, 'Yes.'],
  [mid, 'st-clair-golf-club', 7, 0, 0, 40, 225, 'Yes.'],
  [high, 'st-clair-golf-club', 8, 0, 0, 8, 300, 'Yes.'],
  [mid, 'otago-golf-club', 2, 0, 0, 8, 300, 'Yes. The driver reaches where the trees close in.'],
  [low, 'balclutha-golf-club', 5, 230, 0, 8, 300, 'Yes. The aim allows for the side slope.'],
  [mid, 'kaikoura-golf-club', 13, 0, 0, 20, 30, 'Yes.'],
  [mid, 'cromwell-golf-club', 4, 100, 0, 8, 300, 'Yes. It says the hills aren’t counted.'],
  [high, 'timaru-golf-club', 5, 150, 0, 8, 300, 'Mostly. An iron is about as good from deep grass.', 'heavyRough'],
];

const name = (c: Course) => c.pack.name.replace(/ (Golf|- Coronet|Coronet).*$/, '');
const swing = ({ option: o }: Choice) => `${o.name}${o.size === 'full' ? '' : o.size === 'half' ? ', half' : ', three-quarter'}`;
const lines = ROWS.map(([who, id, number, m, right, kmh, fromDeg, think, given], i) => {
  const h = realHole(id, number);
  const from = spot(h.hole, m, right);
  const lie = given ?? guessLie(h.course, h.hole.id, from, h.terrain, m === 0).lie;
  const q = question(h.course, h.terrain, h.hole, h.scene, from, { who, lie, wind: { kmh, fromDeg, source: 'forecast' }, accuracyM: 4, pressureHpa: null });
  const a = chooseShot(q, h.scene, who.bag, who.tuned);
  if (!a) throw new Error(`No answer for ${id} ${number}`);
  const { best } = a;
  const flagM = distanceM(from, q.flag);
  const f = localFrame(from);
  const to = bearing([0, 0], f.toXY(q.flag));
  const turn = ((fromDeg - to + 540) % 360) - 180;
  const blows = Math.abs(turn) < 45 ? 'into' : Math.abs(turn) > 135 ? 'behind' : turn > 0 ? 'from the right' : 'from the left';
  const [e, n] = f.toXY(best.aim);
  const off = Math.round(Math.hypot(e, n) * Math.sin(((bearing([0, 0], [e, n]) - to) * Math.PI) / 180));
  const shares = Object.entries(best.chances).filter(([, v]) => v >= 0.05).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${Math.round(v * 20) * 5}`);
  const says = [`**${swing(best)}**, ${Math.round(best.option.finish)} m`, Math.abs(off) < 2 ? 'at the flag' : `${Math.abs(off)} m ${off > 0 ? 'right' : 'left'} of the flag’s line`].join(', ');
  return `| ${i + 1} | ${name(h.course)} ${number} | ${WHO.get(who)} | ${LIE_NAMES[lie]}, ${Math.round(flagM)} m, wind ${kmh} ${blows} | ${says} | ${shares.join(', ')} | ${a.why}.${best.risk ? ` ${best.risk}.` : ''} Confidence ${a.confidence}. | ${think} |`;
});

writeFileSync(
  new URL('../docs/caddie-check.md', import.meta.url),
  `# What the smart caddie says on ${ROWS.length} real shots

Made by \`npx tsx scripts/caddie-check.ts\`, on ${new Set(ROWS.map((r) => r[1])).size} courses with four made-up players. Read by eye against a drawing of each hole, and not tried on a course. "Where they finish" is in percent, to the nearest 5, and leaves out anything under 5. The aim has the wind and any side slope in it. Wind is in km/h.

| | Hole | Player | Shot | The caddie says | Where they finish | Why, and the risk | Would a sensible golfer agree? |
|---|---|---|---|---|---|---|---|
${lines.join('\n')}
`,
);
console.log(`${lines.length} shots written to docs/caddie-check.md`);
