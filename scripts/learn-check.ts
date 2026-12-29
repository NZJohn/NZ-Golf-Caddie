/**
 * Whether learning from shots can be trusted. Whole seasons are played on real courses by made-up golfers whose real distances are
 * known, and what is learned is looked at after every other round, as a player would see it. A few seasons take a minute, so it is
 * run in parts: `npx tsx scripts/learn-check.ts right 0 10` for bags that are right, `wrong` for ones with three clubs out.
 */
import { learn, swingKey } from '../src/stats/learn.ts';
import { swung } from '../src/stats/level.ts';
import type { RoundFacts } from '../src/stats/types.ts';
import { madePlayer, madeRounds } from '../tests/madeRounds.ts';

const [which = 'right', first = '0', count = '5', size = '20'] = process.argv.slice(2);
const COURSES = ['wanaka-golf-club', 'queenstown-golf-club', 'otago-golf-club', 'chisholm-park-golf'];
const HANDICAPS = [8, 14, 18, 24, 32];
/** The 7-iron is the brief's own: 127, not 135. */
const OUT: Record<string, number> = which === 'wrong' ? { '7i': 127 / 135, driver: 0.92, '9i': 1.08 } : {};

for (let season = Number(first); season < Number(first) + Number(count); season++) {
  const handicap = HANDICAPS[season % HANDICAPS.length]!;
  const bag = madePlayer(handicap);
  const carry = (id: string) => bag.clubs.find((c) => c.id === id)!.carry!.metres;
  const me = madePlayer(handicap, { really: Object.fromEntries(Object.entries(OUT).map(([id, share]) => [id, { carryM: carry(id) * share }])) });
  // Now and then a shot isn't marked, and hardly anyone marks putts. Facts are taken as they come, because whole rounds are big.
  const facts: RoundFacts[] = madeRounds(me, Number(size), `season-${which}-${season}`, { courses: COURSES, forgets: 0.04, marks: 'none' }).map((r) => r.facts);
  const said = new Set<string>();
  const words: string[] = [];
  let leans = 0;
  for (let n = 2; n <= facts.length; n += 2) {
    const l = learn(me.bag, me.clubs, facts.slice(0, n), []);
    for (const s of l.suggestions) {
      const key = swingKey(s.clubId, s.size);
      if (said.has(key)) continue;
      said.add(key);
      const real = swung(me.clubs.find((c) => c.id === s.clubId)!, s.size, me.bag, 0)!.carryM * (OUT[s.clubId] ?? 1);
      words.push(`${OUT[s.clubId] ? 'FOUND' : 'FALSE'} ${s.clubId} ${s.size} bag ${s.fromM.toFixed(0)} said ${s.toM.toFixed(1)} really ${real.toFixed(1)} from ${s.shots} shots in ${n} rounds`);
    }
    if (n === facts.length) {
      leans = l.records.filter((r) => r.lie === null && r.miss).length;
      // How near the clubs with plenty of shots came, suggested or not.
      for (const r of l.records) if (r.lie === null && r.shots >= 30) words.push(`KNOWN ${r.clubId} ${(r.carryM - carry(r.clubId) * (r.size === 'full' ? 1 : NaN) * (OUT[r.clubId] ?? 1)).toFixed(1)} from ${r.shots}`);
    }
  }
  console.log(`season ${season}, handicap ${handicap}: usual misses said ${leans}\n${words.map((w) => `  ${w}`).join('\n')}`);
}
