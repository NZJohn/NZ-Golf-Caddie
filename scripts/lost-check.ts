/**
 * Whether "Where you lose shots" can be trusted, on golfers made up by the practice engine. Run it after changing the strokes table,
 * the scatter or the engine. Each takes a minute or so.
 *
 * `npx tsx scripts/lost-check.ts figures 20 0 4` plays a 20 handicapper round a quarter of every other course, the first quarter, and
 * gives what each kind of shot cost and how much the courses differ. Those are `OURS` in cost.ts and `COURSE` in lost.ts.
 * `npx tsx scripts/lost-check.ts seasons 18 0 4 short 54` gives an 18 handicapper who chips like someone off 54 a home course among
 * the others, and counts what they are told in seasons of 12 rounds. Without the last two they have no weak part.
 */
import { readdirSync } from 'node:fs';
import { holeSets } from '../src/round/holes.ts';
import { costOf, playerOff, toldOf, type Kind } from '../src/stats/cost.ts';
import { whereLost } from '../src/stats/lost.ts';
import { PARTS, type RoundFacts } from '../src/stats/types.ts';
import { madeOn, madePlayer, madeRounds, seasonsOf } from '../tests/madeRounds.ts';

const [what = 'figures', off = '20', from = '0', of = '4', part, skill] = process.argv.slice(2);
const handicap = Number(off);
const seasons = what === 'seasons';
const packs = readdirSync(new URL('../data/courses/', import.meta.url)).flatMap((f) => (/^(?!index|photos).*\.json$/.test(f) ? [f.slice(0, -5)] : []));
/** With 18 holes, heights and every green. */
const full = packs.filter((id) => {
  const { course, terrain } = madeOn(id);
  const holes = holeSets(course)[0]?.holes ?? [];
  return terrain && holes.length === 18 && holes.every((h) => course.pack.holes.find((x) => x.id === h.holeId)?.green.featureId);
});
// The figures come from one half of the courses and the seasons from the other, or the check would only agree with itself.
const courses = full.filter((_, i) => i % 2 === (seasons ? 1 : 0)).filter((_, i) => !seasons || i % 4 === 0).filter((_, i) => i % Number(of) === Number(from));
const me = madePlayer(handicap, { skill: part ? { [part]: Number(skill) } : {} });
const played = courses.map((id) => madeRounds(me, seasons ? 20 : 2, `check/${id}`, { courses: [id], marks: 'first' }).map((r): RoundFacts => r.facts));
const against = playerOff(handicap);

if (seasons) {
  const list = played.flatMap((rounds, i) => seasonsOf(rounds, 12, 16, i).map((s) => whereLost(s, handicap)!));
  const say = (is: (w: (typeof list)[number]) => boolean) => list.filter(is).length;
  console.log(`${courses.length} home courses, ${list.length} seasons. Nothing named ${say((w) => !w.worst.length)}. Named first: ${PARTS.map((p) => `${p} ${say((w) => w.worst[0] === p)}`).join(', ')}`);
} else {
  const kinds = new Map<Kind, number[]>();
  for (const { hits } of toldOf(played.flat(), against)) for (const h of hits) kinds.set(h.kind, [...(kinds.get(h.kind) ?? []), h.lost + against.ours[h.kind]]);
  for (const [kind, v] of kinds) console.log(kind.padEnd(9), (v.reduce((a, x) => a + x, 0) / v.length).toFixed(3), 'a shot, and', against.ours[kind].toFixed(3), 'in cost.ts');
  for (const p of PARTS) {
    const each = played.map((rounds) => costOf(toldOf(rounds, against), (h) => h.part === p));
    const mean = each.reduce((a, c) => a + c.lost, 0) / each.length;
    const varies = (each.reduce((a, c) => a + (c.lost - mean) ** 2, 0) / (each.length - 1)) - each.reduce((a, c) => a + c.se ** 2, 0) / each.length;
    console.log(p.padEnd(9), mean.toFixed(2), 'a round, and courses differ by', Math.sqrt(Math.max(0, varies)).toFixed(2));
  }
}
