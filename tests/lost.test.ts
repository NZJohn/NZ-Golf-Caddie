/** Where shots are lost, held against golfers whose weak spot is known, and against ones who haven't got one. */
import { describe, expect, it } from 'vitest';
import { strokesAt } from '../src/caddie/strokes.ts';
import { chance } from '../src/round/simulate.ts';
import { partCost, playerOff, toldOf } from '../src/stats/cost.ts';
import { caddieCheck, FEWEST_HOLES, whereLost, type WhereLost } from '../src/stats/lost.ts';
import { PARTS, type HoleFact, type Part, type RoundFacts, type ShotFact } from '../src/stats/types.ts';
import { UNITS } from '../src/ui/units.ts';
import { DAY, holeFact, roundFact, shotFact } from './gameFacts.ts';
import { madePlayer, madeRounds, seasonsOf, type MadeOptions } from './madeRounds.ts';

const COURSES = ['wanaka-golf-club', 'timaru-golf-club', 'queenstown-golf-club', 'st-clair-golf-club'];
const piles = new Map<string, RoundFacts[]>();
/** Rounds by an 18 handicapper who plays one part like someone off `off`. Most people mark their first putt at best. */
function pile(part: Part | null, off = 18, count = 24, more: MadeOptions = {}): RoundFacts[] {
  const key = `${part}/${off}/${count}/${JSON.stringify(more)}`;
  if (!piles.has(key)) piles.set(key, madeRounds(madePlayer(18, { skill: part ? { [part]: off } : {} }), count, key, { courses: COURSES, marks: 'first', ...more }).map((r) => r.facts));
  return piles.get(key)!;
}
const judged = (rounds: RoundFacts[], seasons: number, size = 12, target = 18): WhereLost[] => seasonsOf(rounds, size, seasons, 'lost').map((s) => whereLost(s, target)!);
const share = (list: WhereLost[], is: (w: WhereLost) => boolean): number => list.filter(is).length / list.length;

describe('a golfer with one weak part is told so', () => {
  for (const [part, off] of PARTS.map((p) => [p, 54] as const)) {
    it(part, () => {
      const list = judged(pile(part, off), 100);
      // Named first, in nearly every season where anything is named, and never some other part alone.
      const named = list.filter((w) => w.worst.length);
      expect(named.length).toBeGreaterThan(60);
      expect(share(named, (w) => w.worst[0] === part)).toBeGreaterThan(0.93);
      expect(share(list, (w) => w.most && w.worst[0] !== part)).toBeLessThan(0.02);
      expect(share(named, (w) => w.practise[0]!.part === part)).toBeGreaterThan(0.93);
      for (const w of list) expect(w.practise.length).toBeLessThanOrEqual(3);
      // Over all of the rounds there is no doubt.
      const all = whereLost(pile(part, off), 18)!;
      expect(all.worst[0]).toBe(part);
      const lost = (p: Part) => all.parts.find((x) => x.part === p)!.lost;
      expect(lost(part)).toBeGreaterThan(1.5);
    });
  }
});

describe('a golfer with no weak part isn’t sent chasing noise', () => {
  it('nothing is named in 200 seasons, whichever length', () => {
    for (const size of [4, 12]) {
      const list = judged(pile(null, 18, 40), 200, size);
      expect(share(list, (w) => w.worst.length > 0)).toBeLessThan(0.03);
      expect(share(list, (w) => w.practise.length > 0)).toBeLessThan(0.06);
    }
  });
  it('and all of the rounds together find each part near level', () => {
    const w = whereLost(pile(null, 18, 40), 18)!;
    expect(w.worst).toEqual([]);
    for (const p of w.parts) expect(Math.abs(p.lost), p.part).toBeLessThan(p.part === 'approach' ? 2.6 : 1.4);
  });
  it('and nor is a beginner', () => {
    const rounds = madeRounds(madePlayer(54), 24, 'beginner', { courses: COURSES, marks: 'first' }).map((r) => r.facts);
    const list = judged(rounds, 60, 12, 54);
    expect(share(list, (w) => w.worst.length > 0)).toBeLessThan(0.1);
    for (const p of whereLost(rounds, 54)!.parts) expect(p.lost, p.part).toBeLessThan(1.6);
  }, 30_000);
  it('nor someone whose phone is further out than it says, which makes every short putt look long', () => {
    const out = pile(null, 18, 40).map((r) => ({ ...r, holes: r.holes.map((h) => ({ ...h, shots: h.shots.map((s) => (s.part === 'putting' ? { ...s, leftM: Math.hypot(s.leftM!, 9) } : s)) })) }));
    const w = whereLost(out, 18)!;
    const [short, putting] = [w.parts[2]!, w.parts[3]!];
    expect(short.lost).toBeGreaterThan(1.5);
    expect(putting.lost).toBeLessThan(-1.5);
    expect(w).toMatchObject({ worst: [], practise: [] });
    // The two are out by as much as each other, and the screen says that it could be so.
    expect(short.luck).toBeGreaterThan(1.5);
    expect(share(judged(out, 60), (x) => x.worst.includes('short') || x.practise.some((y) => y.part === 'short'))).toBeLessThan(0.05);
  });
  it('held against a better player, every part costs more, and the long game most of all', () => {
    const [own, better] = [18, 0].map((t) => whereLost(pile(null, 18, 40), t)!);
    for (const [i, p] of better!.parts.entries()) expect(p.lost, p.part).toBeGreaterThan(own!.parts[i]!.lost);
    const lost = Object.fromEntries(better!.parts.map((p) => [p.part, p.lost])) as Record<Part, number>;
    expect(lost.approach).toBeGreaterThan(lost.putting);
    expect(lost.driving).toBeGreaterThan(lost.short);
  });
});

/** Eighteen holes of 350 m, each: tee, a second from 150, a chip from 20, and two putts from 3 m. */
const four: Partial<ShotFact>[] = [
  { lie: 'tee', after: 'fairway', leftM: 350, nextM: 150, part: 'driving' },
  { lie: 'fairway', after: 'lightRough', leftM: 150, nextM: 20, part: 'approach' },
  { lie: 'lightRough', after: 'green', leftM: 20, nextM: 3, part: 'short' },
  { lie: 'green', after: null, leftM: 3, nextM: null, part: 'putting', clubName: 'Putter' },
];
const hole = (i: number, more: Partial<HoleFact> = {}, shots = four): HoleFact =>
  holeFact(i, 5, { putts: 2, toGreen: true, whole: false, flag: 'placed', shots: shots.map((s, k) => shotFact({ id: `${i}/${k}`, unsureM: 1, ...s })), ...more });
const round = (n: number, more: (i: number) => Partial<HoleFact> = () => ({})): RoundFacts => roundFact(n, Array.from({ length: 18 }, (_, i) => hole(i, more(i))));

describe('what each shot cost', () => {
  it('adds up to the score against the table, however the shots are cut', () => {
    const against = playerOff(18);
    const [told] = toldOf([round(1)], against);
    expect(told!.hits.map((h) => h.part)).toEqual(['driving', 'approach', 'short', 'putting']);
    const table = strokesAt(against.strokes, 'tee', 350);
    const taken = against.ours.drive + against.ours.approach + against.ours.short + against.ours.putts;
    expect(told!.hits.reduce((a, h) => a + h.lost, 0)).toBeCloseTo(5 - table - taken);
    // The tee shot, by hand: a stroke, and what is left from 150 m of fairway.
    expect(told!.hits[0]!.lost).toBeCloseTo(1 + strokesAt(against.strokes, 'fairway', 150) - table - against.ours.drive);
  });
  it('puts a penalty on the shot that went for it', () => {
    const wet = [{ ...four[0], penalties: 1, after: 'water' as const, nextM: 150 }, ...four.slice(1)];
    const [a, b] = [four, wet].map((shots) => toldOf([roundFact(1, [hole(0, { strokes: shots === wet ? 6 : 5 }, shots)])], playerOff(18))[0]!);
    expect(b!.hits[0]!.lost - a!.hits[0]!.lost).toBeCloseTo(1);
    expect(b!.hits[1]!.lost).toBeCloseTo(a!.hits[1]!.lost);
  });
  it('leaves out a hole that isn’t the whole story', () => {
    const none = (more: Partial<HoleFact>, shots = four) => expect(toldOf([roundFact(1, [hole(0, more, shots)])], playerOff(18))).toEqual([]);
    none({ toGreen: false });
    none({ strokes: null, pickedUp: true });
    none({ shots: [] });
    // Putts on the card, and no place to say where the first was from.
    none({}, four.slice(0, 3));
    none({}, [{ ...four[0], leftM: null }, ...four.slice(1)]);
    // The card says one thing and the marks another.
    none({ strokes: 4 });
  });
  it('counts a chip that went in', () => {
    const [told] = toldOf([roundFact(1, [hole(0, { strokes: 3, putts: 0, whole: true }, [four[0]!, four[1]!, { ...four[2], after: 'holed', nextM: 0 }])])], playerOff(18));
    expect(told!.hits).toHaveLength(3);
    expect(told!.hits[2]!.lost).toBeLessThan(-0.5);
  });
  it('is no surer of holes that all came from few rounds', () => {
    const rounds = [0, 1, 0, 1, 0, 1, 0, 1].map((bad, n) => round(n, () => ({ strokes: 5 + bad, putts: 2 + bad })));
    const { se } = partCost(toldOf(rounds, playerOff(18)), 'putting');
    const apart = rounds.map((r, n) => roundFact(n, r.holes.map((h, i) => ({ ...h, strokes: 5 + ((i + n) % 2), putts: 2 + ((i + n) % 2) }))));
    expect(se).toBeGreaterThan(2 * partCost(toldOf(apart, playerOff(18)), 'putting').se);
  });
});

describe('how much there is to go by', () => {
  it('says nothing before 54 holes, and how many more it takes', () => {
    const w = whereLost([round(1), round(2)], 18)!;
    expect(w).toMatchObject({ holesUsed: 36, holesPlayed: 36, holesNeeded: FEWEST_HOLES - 36, worst: [], practise: [], self: null });
    expect(w.parts.every((p) => !p.stands && p.changed === null)).toBe(true);
    expect(whereLost([], 18)).toBeNull();
    expect(whereLost([roundFact(1, [holeFact(0, null)])], 18)).toBeNull();
  });
  it('counts holes that only lack a first putt', () => {
    const w = whereLost([round(1, (i) => (i < 5 ? { shots: hole(i).shots.slice(0, 3) } : {}))], 18)!;
    expect(w).toMatchObject({ holesUsed: 13, holesPlayed: 18, noPutt: 5 });
  });
  it('says nothing for someone who never marks a chip, whose holes that count are the ones that went well', () => {
    const all = pile(null, 18, 40);
    const noChips = all.map((r) => ({ ...r, holes: r.holes.map((h) => (h.shots.some((s) => s.part === 'short') ? { ...h, whole: false, toGreen: false, shots: h.shots.filter((s) => s.part !== 'short') } : h)) }));
    const w = whereLost(noChips, 18)!;
    expect(w.holesUsed).toBeGreaterThan(3 * FEWEST_HOLES);
    // What it would have said: shots to the green far better than they are.
    expect(w.parts[1]!.lost).toBeLessThan(whereLost(all, 18)!.parts[1]!.lost - 3);
    expect(w).toMatchObject({ worst: [], practise: [], self: null });
    expect(w.unlike).toBeGreaterThan(3);
    // Now and then a hole with one forgotten changes nothing.
    expect(whereLost(all, 18)!.unlike).toBe(0);
    for (const s of seasonsOf(all, 12, 60, 'unlike')) expect(whereLost(s, 18)!.unlike).toBe(0);
  });
  it('leaves an Ambrose out', () => {
    expect(whereLost([{ ...round(1), format: 'ambrose' }], 18)).toBeNull();
  });
  it('asks for more where every round is on one course', () => {
    const rounds = pile(null, 18, 40);
    const spread = whereLost(rounds, 18)!;
    const home = whereLost(rounds.map((r) => ({ ...r, courseId: 'home' })), 18)!;
    expect(home.needsToBe.most).toBeGreaterThan(spread.needsToBe.most + 1);
    expect(home.needsToBe.least).toBeGreaterThan(spread.needsToBe.least);
    expect(home.parts.map((p) => p.lost)).toEqual(spread.parts.map((p) => p.lost));
  });
});

describe('against their own rounds before', () => {
  const dated = (rounds: RoundFacts[], from: number): RoundFacts[] => rounds.map((r, i) => ({ ...r, id: `${from}/${r.id}`, startedAt: (from + i) * DAY }));
  it('finds a part that has slipped, says it, and gives it as something to practise', () => {
    const w = whereLost([...dated(pile(null, 18, 40), 0), ...dated(pile('putting', 54), 100).slice(0, 12)], 36)!;
    const putting = w.parts.find((p) => p.part === 'putting')!;
    expect(w.self).toEqual({ lately: 11, before: 41 });
    expect(putting.againstSelf).toBeGreaterThan(1);
    expect(putting.changed).toBe('worse');
    expect(w.practise.some((p) => p.part === 'putting' && p.why.startsWith('It has slipped.'))).toBe(true);
    const better = whereLost([...dated(pile('putting', 54), 0), ...dated(pile(null, 18, 40), 100).slice(0, 24)], 18)!;
    expect(better.parts.find((p) => p.part === 'putting')!.changed).toBe('better');
  });
  it('doesn’t take ups and downs for a change', () => {
    const list = judged(pile(null, 18, 40), 100, 16);
    expect(share(list, (w) => w.self !== null)).toBe(1);
    expect(share(list, (w) => w.parts.some((p) => p.changed))).toBeLessThan(0.08);
  });
  it('doesn’t take a new course for a change', () => {
    const at = (id: string) => pile(null, 18, 40).filter((r) => r.courseId === id);
    const w = whereLost([...dated(at('wanaka-golf-club'), 0), ...dated(at('queenstown-golf-club'), 100)], 18)!;
    expect(w.parts.map((p) => p.changed)).toEqual([null, null, null, null]);
  });
});

describe('things to practise', () => {
  it('gives the reason in their own numbers, and says which side', () => {
    const rounds = Array.from({ length: 8 }, (_, n) => round(n, (i) => ({
      strokes: i % 2 ? 7 : 6, fairway: i % 3 === 0 ? 'hit' : i % 3 === 1 ? 'right' : i % 6 === 2 ? 'left' : 'right',
      shots: hole(i, {}, [{ ...four[0], penalties: i % 2 ? 2 : 1, after: 'water' }, ...four.slice(1)]).shots,
    })));
    const [first] = whereLost(rounds, 18)!.practise;
    expect(first).toMatchObject({ part: 'driving', title: 'Tee shots' });
    expect(first!.why).toContain('144 of 144 tee shots cost you a penalty. Of the 96 that missed to one side, 72 went right.');
  });
  it('reads in the player’s units', () => {
    const rounds = pile('approach', 54);
    const said = (units: (typeof UNITS)['metres' | 'yards']) => whereLost(rounds, 0, units)!.practise.map((p) => `${p.title} ${p.why} ${p.how}`).join(' ');
    expect(said(UNITS.yards)).not.toMatch(/\d m\b/);
    expect(said(UNITS.metres)).not.toMatch(/\d yd\b/);
  });
});

describe('the caddie’s club or theirs', () => {
  /** Every shot but putts gets a club that was advised, taken or not by `took`, and costs `extra` putts more when it wasn't. */
  const advised = (rounds: RoundFacts[], took: () => boolean): RoundFacts[] =>
    rounds.map((r) => ({ ...r, holes: r.holes.map((h) => ({ ...h, shots: h.shots.map((s) => (s.part === 'putting' || !s.clubId ? s : { ...s, size: null, advised: { clubId: took() ? s.clubId : 'other', size: 'full' as const } })) })) }));
  it('says nothing much between them when it makes no difference', () => {
    let [close, seasons] = [0, 0];
    for (const [n, s] of seasonsOf(pile(null, 18, 40), 8, 60, 'close').entries()) {
      const next = chance(`took/${n}`);
      const c = caddieCheck(advised(s, () => next() < 0.7), 18)!;
      seasons++;
      if (c.says === 'close') close++;
      expect(c.followed).toBeGreaterThan(c.own);
    }
    expect(close / seasons).toBeGreaterThan(0.9);
  });
  it('finds the better of the two, whichever it is', () => {
    const next = chance('clear');
    const good = (r: RoundFacts[]) => new Set(toldOf(r, playerOff(18)).flatMap((t) => t.hits.filter((h) => h.lost < 0).map((h) => h.shot.id)));
    const rounds = pile(null, 18, 40).slice(0, 10);
    const well = good(rounds);
    const mark = (ifWell: number, ifNot: number) => rounds.map((r) => ({ ...r, holes: r.holes.map((h) => ({ ...h, shots: h.shots.map((s) => (s.part === 'putting' ? s : { ...s, size: null, advised: { clubId: next() < (well.has(s.id) ? ifWell : ifNot) ? s.clubId! : 'other', size: 'full' as const } })) })) }));
    expect(caddieCheck(mark(0.8, 0.5), 18)).toMatchObject({ says: 'caddie', needed: 0 });
    expect(caddieCheck(mark(0.5, 0.8), 18)).toMatchObject({ says: 'own', needed: 0 });
  });
  it('waits for thirty of each, and takes another size of swing as another choice', () => {
    const one = (clubId: string | null, size: ShotFact['size']) => caddieCheck([roundFact(1, [hole(0, {}, [{ ...four[0], clubId, size, advised: { clubId: 'd', size: 'full' } }, ...four.slice(1)])])], 18);
    expect(one('d', 'full')).toMatchObject({ parts: [{ part: 'driving', followed: { shots: 1 }, own: { shots: 0 } }], followed: 1, own: 0, says: 'few', needed: 30, saves: null });
    expect(one('d', null)).toMatchObject({ followed: 1, own: 0 });
    expect(one('d', 'half')).toMatchObject({ followed: 0, own: 1 });
    expect(one('3w', 'full')).toMatchObject({ own: 1 });
    expect(one(null, null)).toBeNull();
    expect(caddieCheck([round(1)], 18)).toBeNull();
  });
  it('counts how many did at least as well as usual', () => {
    const c = caddieCheck(advised(pile(null, 18, 40), () => true), 18)!;
    const hits = toldOf(pile(null, 18, 40), playerOff(18)).flatMap((t) => t.hits).filter((h) => h.part !== 'putting' && h.shot.clubId);
    expect(c.followed).toBe(hits.length);
    expect(c.parts.map((p) => p.part)).toEqual(['driving', 'approach', 'short']);
    for (const p of c.parts) {
      const these = hits.filter((h) => h.part === p.part);
      expect(p.followed).toMatchObject({ shots: these.length, well: these.filter((h) => h.lost <= 0).length });
    }
  });
});
