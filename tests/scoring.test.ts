import { describe, expect, it } from 'vitest';
import { cardOrder, handicapHere, halves, matchOf, playerHole, scoreHole, scorePlayer, scoreRound, scorers, sideName, skinsOf, strokesOn } from '../src/round/scoring.ts';
import { cardNotes, headline } from '../src/round/scoreWords.ts';
import type { Round } from '../src/round/types.ts';
import { dice } from './round.ts';
import { card, holes, INDEX, PARS, played, player, round, twice } from './roundHelp.ts';

// Worked by hand. Out 44, in 44, so 88 on a par of 71.
const EIGHTY_EIGHT = [5, 6, 3, 6, 5, 4, 4, 5, 6, 5, 4, 5, 6, 5, 6, 3, 4, 6];
const one = (r = round(), scores = EIGHTY_EIGHT as (number | 'x' | null)[], more = {}) => {
  const s = played({ ...r, ...more }, { Ana: scores });
  return scorePlayer(s, s.round.players[0]!);
};

describe('stroke play and Stableford', () => {
  it('adds up a whole round, gross and net', () => {
    // 16 strokes: one everywhere but the 7th (index 17) and the 16th (index 18).
    const p = one(round({ players: [player('Ana', 16)] }));
    expect(p.out).toMatchObject({ gross: 44, toPar: 8, net: 36, points: 18, par: 36, whole: true });
    expect(p.in).toMatchObject({ gross: 44, toPar: 9, net: 36, points: 17, par: 35 });
    expect(p.total).toMatchObject({ gross: 88, toPar: 17, net: 72, netToPar: 1, points: 35, played: 18, pickedUp: 0 });
    expect(p.holes['h7']).toMatchObject({ par: 3, strokeIndex: 17, strokes: 0, gross: 4, net: 4, points: 1, toPar: 1 });
    expect(p.holes['h3']).toMatchObject({ strokes: 1, gross: 3, net: 2, points: 3 });
  });
  it('gives points from gross scores when handicaps don’t count', () => {
    const p = one(round({ players: [player('Ana', 16)], net: false }));
    // Two for a par, one for a bogey: holes 3, 6, 16 and 17 are pars, 2, 15 and 18 are doubles or worse.
    expect(p.total.points).toBe(4 * 2 + 11);
    expect(p.total).toMatchObject({ net: null, netToPar: null });
    expect(p.handicap).toBeNull();
  });
  it('gives strokes back for a plus handicap', () => {
    const p = one(round({ players: [player('Ana', -2)] }));
    expect(p.total).toMatchObject({ gross: 88, net: 90 });
    expect(p.holes['h16']).toMatchObject({ strokes: -1, gross: 3, net: 4, points: 1 });
  });
  it('never goes under no points, and a hole in one with two strokes is six', () => {
    const p = one(round({ players: [player('Ana', 36)] }), [10, null, 1]);
    expect(p.holes['h1']!.points).toBe(0);
    expect(p.holes['h3']!.points).toBe(6);
  });
  it('counts a hole picked up as no points and no total', () => {
    const p = one(round({ players: [player('Ana', 16)] }), EIGHTY_EIGHT.map((v, i) => (i === 1 ? 'x' : v)));
    expect(p.holes['h2']).toMatchObject({ pickedUp: true, gross: null, points: 0, toPar: null });
    // 88 less the 6, against a par of 71 less the 4.
    expect(p.total).toMatchObject({ whole: false, pickedUp: 1, played: 18, gross: 82, toPar: 15, points: 34 });
    expect(p.in).toMatchObject({ whole: true, gross: 44 });
  });
  it('adds up what there is of an unfinished round, with a hole skipped', () => {
    const s = played(round({ players: [player('Ana', 16)] }), { Ana: [5, null, 3] }, [{ kind: 'goto', hole: 'h2', why: 'player' }, { kind: 'goto', hole: 'h3', why: 'skip' }]);
    expect(s.skipped).toEqual(['h2']);
    const p = scorePlayer(s, s.round.players[0]!);
    expect(p.total).toMatchObject({ played: 2, gross: 8, par: 71, toPar: 1, net: 6, netToPar: -1, points: 5, whole: false });
    expect(p.in).toMatchObject({ played: 0, gross: null, net: null, points: null, toPar: null });
    expect(scoreRound(s).left.map((h) => h.number)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
  });
  it('counts putts only where they were noted', () => {
    const r = round();
    const s = played(r, { Ana: [4, 4] }, [
      { kind: 'score', hole: 'h3', player: 'Ana', score: { strokes: 4, putts: 2, penalties: 1, pickedUp: false } },
      { kind: 'score', hole: 'h4', player: 'Ana', score: { strokes: 5, putts: 0, penalties: 0, pickedUp: false } },
    ]);
    expect(scorePlayer(s, r.players[0]!).total).toMatchObject({ putts: 2, puttsOn: 2, penalties: 1, played: 4 });
  });
});

describe('what isn’t known', () => {
  const noPar = card({ pars: PARS.map((p, i) => (i === 3 ? null : p)) });
  const noIndex = card({ index: INDEX.map((v, i) => (i === 1 ? null : v)) });
  it('has no points and nothing against par once a hole without a par is played', () => {
    const p = one(round({ cards: [noPar], players: [player('Ana', 16)] }));
    expect(p.holes['h4']).toMatchObject({ par: null, points: null, toPar: null, gross: 6, net: 5 });
    expect(p.total).toMatchObject({ gross: 88, net: 72, points: null, toPar: null, par: null });
    expect(p.in).toMatchObject({ points: 17, toPar: 9 });
  });
  it('still gives a net total for the whole round when a stroke index is missing', () => {
    const p = one(round({ cards: [noIndex], players: [player('Ana', 16)] }));
    expect(p.holes['h2']).toMatchObject({ strokes: null, net: null, points: null });
    expect(p.out!.net).toBeNull();
    expect(p.total).toMatchObject({ net: 72, netToPar: 1, points: null });
    const s = played(round({ cards: [noIndex], players: [player('Ana', 16)] }), {});
    expect(strokesOn(s, 'Ana', s.round.holes[1]!)).toBe(0);
    expect(strokesOn(s, 'Ana', s.round.holes[0]!)).toBe(1);
  });
  it('plays without a card at all', () => {
    const p = one(round({ cards: [], players: [player('Ana', 16, { cardId: null })] }));
    expect(p.holes['h1']).toMatchObject({ par: null, strokeIndex: null, lengthM: null, gross: 5, points: null });
    expect(p.total).toMatchObject({ gross: 88, net: 72, points: null, toPar: null });
  });
  it('counts someone without a handicap as playing without strokes', () => {
    const p = one(round());
    expect(p.handicap).toBeNull();
    expect(p.total).toMatchObject({ gross: 88, net: 88 });
  });
});

describe('different cards and loops', () => {
  it('uses each player’s own par and stroke index', () => {
    const red = card({ id: 'red', tee: 'Red', gender: 'women', pars: PARS.map((p, i) => (i === 1 ? 5 : p)), index: INDEX.map((v) => 19 - v) });
    const r = round({ cards: [card(), red], players: [player('Ana', 1, { gender: 'women', cardId: 'red' }), player('Ben', 1)] });
    const s = played(r, { Ana: [4, 6], Ben: [4, 6] });
    const [, second] = r.holes;
    expect(playerHole(s, 'Ana', second!)).toEqual({ par: 5, strokeIndex: 18, lengthM: 301 });
    expect(scoreHole(s, 'Ana', second!)).toMatchObject({ strokes: 0, points: 1, toPar: 1 });
    expect(scoreHole(s, 'Ben', second!)).toMatchObject({ strokes: 1, points: 1, toPar: 2 });
  });
  it('gives the difference in par to whoever has the higher one, except for points', () => {
    // Rules of Handicapping 6.2b. Red is par 73 and white par 71, so a 90 off 17 from the red ones beats an 88 off 16 by one: 71 to 72.
    const red = card({ id: 'red', tee: 'Red', gender: 'women', pars: PARS.map((p, i) => (i < 2 ? 5 : p)) });
    const mixed = (format: 'stroke' | 'match' | 'skins' | 'stableford', more = {}) => round({ format, cards: [card(), red], players: [player('Ana', 17, { gender: 'women', cardId: 'red' }), player('Ben', 16)], ...more });
    const s = played(mixed('stroke'), { Ana: EIGHTY_EIGHT.map((v, i) => (i < 2 ? v + 1 : v)), Ben: EIGHTY_EIGHT });
    const [ana, ben] = scoreRound(s).players;
    expect(ana!.total).toMatchObject({ gross: 90, net: 71 });
    expect(ben!.total).toMatchObject({ gross: 88, net: 72 });
    expect(headline(s, scoreRound(s))).toBe('Ana won by 1 stroke');
    expect(cardNotes(s, scoreRound(s))).toEqual(['Par is 2 higher from Ana’s tees, so Ana gets 2 extra strokes.']);
    const get = (r: Round) => ['Ana', 'Ben'].map((id) => handicapHere(r, id));
    expect(get(mixed('match'))).toEqual([3, 0]);
    expect(get(mixed('skins'))).toEqual([19, 16]);
    expect(get(mixed('stableford'))).toEqual([17, 16]);
    expect(get(mixed('stroke', { net: false }))).toEqual([null, null]);
    expect(get(mixed('stroke', { holes: holes(9) })), '9.5 and 8').toEqual([10, 8]);
    // Playing alone there is nobody to be fair to.
    expect(handicapHere(round({ cards: [red], players: [player('Ana', 17, { cardId: 'red' })] }), 'Ana')).toBe(17);
  });
  it('halves the index for nine holes, and not the rounded handicap', () => {
    // 11.2 x 125 / 113 - 0.6 = 11.789, so 12 over 18 and 6 by halving it. By the rules: 5.6 x 125 / 113 - 0.3 = 5.895, 6.
    // 12.0: 12.674 is 13, and half of that is 6.5, or 7. By the rules 6.637 - 0.3 = 6.337, so 6.
    const nine = (index: number, eighteen: number) => handicapHere(round({ holes: holes(9), players: [player('Ana', eighteen, { handicapIndex: index })] }), 'Ana');
    expect(nine(11.2, 12)).toBe(6);
    expect(nine(12, 13)).toBe(6);
    expect(nine(12, 15)).toBe(8); // typed in by hand, so half of that: 7.5
    // With no slope and rating the index stands in: 12.6 is 13 over 18, and over nine 6.3 is 6, not half of 13.
    const rough = (index: number, eighteen: number) => handicapHere(round({ holes: holes(9), cards: [card({ slope: null, rating: null })], players: [player('Ana', eighteen, { handicapIndex: index })] }), 'Ana');
    expect(rough(12.6, 13)).toBe(6);
    expect(rough(12.6, 15)).toBe(8);
    expect(rough(13, 13)).toBe(7);
  });
  it('gives strokes in order over the back nine', () => {
    const r = round({ holes: holes(9, 10), players: [player('Ana', 6)] });
    const s = played(r, {});
    // Index 8, 16, 2, 12, 6, 4, 18, 10, 14. Three strokes go to 2, 4 and 6.
    expect(r.holes.map((h) => strokesOn(s, 'Ana', h))).toEqual([0, 0, 1, 0, 1, 1, 0, 0, 0]);
    expect(scorePlayer(s, r.players[0]!)).toMatchObject({ out: null, in: null, handicap: 3 });
  });
  it('reads a nine played twice from a card of 18 or of nine', () => {
    const small = card({ pars: PARS.slice(0, 9), index: [3, 1, 9, 5, 2, 4, 8, 6, 7] });
    const eighteen = played(round({ holes: twice(10), players: [player('Ana', 10)] }), {});
    expect(playerHole(eighteen, 'Ana', eighteen.round.holes[9]!)).toMatchObject({ par: 4, strokeIndex: 8, lengthM: 309 });
    for (const again of [1, 10] as const) {
      const s = played(round({ holes: twice(again), cards: [small], players: [player('Ana', 10)] }), { Ana: EIGHTY_EIGHT });
      expect(playerHole(s, 'Ana', s.round.holes[10]!)).toMatchObject({ par: 4, strokeIndex: 1 });
      // Ten strokes are five each time round: index 1 to 5.
      expect(s.round.holes.map((h) => strokesOn(s, 'Ana', h))).toEqual([1, 1, 0, 1, 1, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 0, 0, 0]);
      expect(scorePlayer(s, s.round.players[0]!)).toMatchObject({ out: { gross: 44 }, in: { gross: 44 }, total: { gross: 88, net: 78, par: 72 } });
    }
  });
  it('keeps out and in as printed after a shotgun start', () => {
    const all = holes();
    const r = round({ holes: [...all.slice(7), ...all.slice(0, 7)], players: [player('Ana', 16)] });
    // Played from the 8th, so the scores go in from there.
    const s = played(r, { Ana: [...EIGHTY_EIGHT.slice(7), ...EIGHTY_EIGHT.slice(0, 7)] });
    expect(cardOrder(r.holes).map((h) => h.number)).toEqual(all.map((h) => h.number));
    expect(halves(r.holes)[1]!.map((h) => h.number)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(scorePlayer(s, r.players[0]!)).toMatchObject({ out: { gross: 44, points: 18 }, in: { gross: 44, points: 17 } });
  });
});

describe('match play', () => {
  // Ben gets five more than Ana: on index 1 to 5, which are holes 2, 12, 6, 15 and 5.
  const r = round({ format: 'match', players: [player('Ana', 12), player('Ben', 17)] });
  const ANA = [4, 4, 3, 5, 5, 4, 3, 4, 5, 4, 3, 5, 5, 4, 4, 3, 4, 4];
  const BEN = [4, 5, 4, 5, 5, 5, 4, 5, 5, 5, 3, 5, 6, 4, 5, 3, 3, 4];
  const after = (n: number) => matchOf(played(r, { Ana: ANA.slice(0, n), Ben: BEN.slice(0, n) }))!;
  it('gives the difference in handicaps to the higher one', () => {
    const s = played(r, {});
    expect([handicapHere(r, 'Ana'), handicapHere(r, 'Ben')]).toEqual([0, 5]);
    expect(r.holes.filter((h) => strokesOn(s, 'Ben', h)).map((h) => h.number)).toEqual([2, 5, 6, 12, 15]);
    // Someone better than scratch: the other gets the whole gap.
    expect(handicapHere({ ...r, players: [player('Ana', -2), player('Ben', 3)] }, 'Ben')).toBe(5);
  });
  it('keeps the state of the match hole by hole', () => {
    expect(after(0)).toMatchObject({ up: 0, leader: null, left: 18, won: null, dormie: false });
    expect(after(3)).toMatchObject({ up: 1, leader: { id: 'Ana' }, left: 15 });
    expect(after(5)).toMatchObject({ up: 0, leader: null, left: 13 }); // Ben's 5 is a net 4
    expect(after(14)).toMatchObject({ up: 3, leader: { id: 'Ana' }, left: 4, won: null, dormie: false });
    expect(after(15)).toMatchObject({ up: 3, left: 3, won: null, dormie: true });
    expect(after(16)).toMatchObject({ up: 3, left: 2, won: { by: 3, left: 2 }, dormie: false });
  });
  it('stops counting once it is won', () => {
    const m = after(18); // Ben wins the 17th, too late
    expect(m).toMatchObject({ up: 3, won: { by: 3, left: 2 } });
    expect(m.holes['h17']).toBeUndefined();
    expect(m.holes).toMatchObject({ h1: null, h3: 'Ana', h5: 'Ben' });
  });
  it('gives a hole to the other player when one picks up', () => {
    const s = played(r, { Ana: ['x', 'x', 4], Ben: [null, 'x', 'x'] });
    expect(matchOf(s)).toMatchObject({ up: 0, left: 15, holes: { h1: 'Ben', h2: null, h3: 'Ana' } });
  });
  it('is one up on the last, or all square', () => {
    const level = round({ format: 'match', net: false, players: [player('Ana'), player('Ben')] });
    const fours = Array.from({ length: 18 }, () => 4);
    expect(matchOf(played(level, { Ana: fours, Ben: fours }))).toMatchObject({ up: 0, left: 0, won: null, leader: null, dormie: false });
    expect(matchOf(played(level, { Ana: fours, Ben: fours.map((v, i) => (i === 17 ? 5 : v)) }))).toMatchObject({ won: { by: 1, left: 0 }, leader: { id: 'Ana' } });
  });
  it('waits for a hole with only one score, and leaves out a skipped one', () => {
    const s = played(r, { Ana: [4, null, 3], Ben: [null, null, 4] }, [{ kind: 'goto', hole: 'h2', why: 'player' }, { kind: 'goto', hole: 'h3', why: 'skip' }]);
    expect(matchOf(s)).toMatchObject({ up: 1, left: 16, holes: { h3: 'Ana' } });
  });
  it('can’t say who won a hole when a missing stroke index decides it', () => {
    const gap = { ...r, cards: [card({ index: INDEX.map((v, i) => (i === 0 ? null : v)) })] };
    expect(matchOf(played(gap, { Ana: [4], Ben: [5] }))).toMatchObject({ up: 0, left: 18, holes: {} });
    expect(matchOf(played(gap, { Ana: ['x'], Ben: [5] }))).toMatchObject({ up: 1, leader: { id: 'Ben' } });
  });
  it('needs two players', () => {
    const three = round({ format: 'match', players: [player('Ana', 5), player('Ben', 9), player('Cam', 20)] });
    expect(matchOf(played(three, {}))).toBeNull();
    expect(handicapHere(three, 'Ana')).toBe(5);
  });
});

describe('skins', () => {
  const three = [player('Ana'), player('Ben'), player('Cam')];
  it('carries a tie over to the next hole', () => {
    const r = round({ format: 'skins', net: false, players: three });
    const s = played(r, { Ana: [4, 5, 'x', 'x', 4, 3], Ben: [4, 4, 'x', 7, 4, 4], Cam: [5, 6, 'x', 'x', 4, null] });
    expect(skinsOf(s)).toEqual({
      won: { Ana: 0, Ben: 4, Cam: 0 },
      carried: 1,
      holes: {
        h1: { winner: null, worth: 1 },
        h2: { winner: 'Ben', worth: 2 },
        h3: { winner: null, worth: 1 },
        h4: { winner: 'Ben', worth: 2 },
        h5: { winner: null, worth: 1 },
      },
    });
  });
  it('plays off net scores, each with their own strokes', () => {
    // On the 2nd (index 1) Ben gets one, so his 5 is a 4.
    const r = round({ format: 'skins', players: [player('Ana', 0), player('Ben', 1)] });
    expect(skinsOf(played(r, { Ana: [4, 5], Ben: [4, 5] }))).toMatchObject({ won: { Ana: 0, Ben: 2 }, carried: 0 });
  });
});

describe('Ambrose', () => {
  it('has one score for the team and takes a typed handicap off the total', () => {
    const r = round({ format: 'ambrose', players: [player('Ana', 7.25), player('Ben', 20), player('Cam')] });
    const s = played(r, { Ana: EIGHTY_EIGHT.map((v) => v - 1) });
    const { players, left } = scoreRound(s);
    expect(scorers(r).map((p) => p.id)).toEqual(['Ana']);
    expect(sideName(r, r.players[0]!)).toBe('Ana, Ben and Cam');
    expect(players).toHaveLength(1);
    expect(players[0]!.total).toMatchObject({ gross: 70, net: 62.75, netToPar: -8.25, toPar: -1 });
    expect(left).toEqual([]);
    expect(strokesOn(s, 'Ana', r.holes[1]!)).toBe(0);
    expect(scorePlayer(played(r, { Ana: [4] }), r.players[0]!).total).toMatchObject({ gross: 4, net: null });
    // The same over nine: it was typed for the round being played.
    expect(handicapHere({ ...r, holes: holes(9) }, 'Ana')).toBe(7.25);
  });
});

describe('any round at all', () => {
  it('adds up, whatever was entered', () => {
    const roll = dice(7);
    const pick = <T,>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
    for (let i = 0; i < 400; i++) {
      const gaps = roll() < 0.3;
      const cards = [card({ pars: PARS.map((p) => (gaps && roll() < 0.1 ? null : p)), index: INDEX.map((v) => (gaps && roll() < 0.1 ? null : v)) })];
      const layout = pick([holes(), holes(9), holes(9, 10), twice(1), twice(10), holes(17)]);
      const start = Math.floor(roll() * layout.length);
      const people = ['Ana', 'Ben', 'Cam', 'Dee'].slice(0, 1 + Math.floor(roll() * 4)).map((n) => player(n, roll() < 0.2 ? null : Math.floor(roll() * 60) - 5, { cardId: roll() < 0.1 ? null : 'white' }));
      const r = round({ holes: [...layout.slice(start), ...layout.slice(0, start)], cards, players: people, format: pick(['stroke', 'stableford', 'match', 'skins', 'ambrose'] as const), net: roll() < 0.7 });
      const s = played(r, Object.fromEntries(people.map((p) => [p.id, r.holes.map(() => (roll() < 0.15 ? null : roll() < 0.1 ? 'x' : 1 + Math.floor(roll() * 9)))])));
      const { players, match, skins } = scoreRound(s);
      for (const p of players) {
        const { total, out } = p;
        if (out && p.in) {
          expect(out.played + p.in.played).toBe(total.played);
          expect((out.gross ?? 0) + (p.in.gross ?? 0)).toBe(total.gross ?? 0);
          if (out.points !== null && p.in.points !== null) expect(out.points + p.in.points).toBe(total.points);
        }
        if (total.whole && r.net && r.holes.length !== 17) expect(total.net).toBe(total.gross! - (p.handicap ?? 0));
        for (const x of Object.values(p.holes)) if (x.points !== null) expect(x.points).toBeGreaterThanOrEqual(0);
      }
      if (match) {
        const wins = (id: string) => Object.values(match.holes).filter((w) => w === id).length;
        expect(Math.abs(wins('Ana') - wins('Ben'))).toBe(match.up);
        expect(match.leader?.id ?? null).toBe(match.up ? (wins('Ana') > wins('Ben') ? 'Ana' : 'Ben') : null);
        if (match.won) expect(match.won.by).toBeGreaterThan(match.won.left);
        else expect(match.up).toBeLessThanOrEqual(match.left);
      }
      if (skins) expect(Object.values(skins.won).reduce((a, b) => a + b, skins.carried)).toBe(Object.keys(skins.holes).length);
    }
  });
});
