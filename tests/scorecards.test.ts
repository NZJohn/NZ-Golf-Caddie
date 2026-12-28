/**
 * Fourteen whole cards, for men and women, worked out by a separate program written from the Rules of Golf and the Rules
 * of Handicapping in exact fractions, without this app's code. 60,000 more made at random came out the same.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../src/round/replay.ts';
import { scoreRound } from '../src/round/scoring.ts';
import type { EventBody, Format, Round, RoundEvent, RoundHole } from '../src/round/types.ts';
import { card, player, round, score } from './roundHelp.ts';
import cards from './scorecards.json' with { type: 'json' };

describe.each(cards)('$what', (c) => {
  const holes = c.holes.map((key): RoundHole => {
    const [k, number] = key.split(':') as [string, string?];
    const holeId = k.replace('@2', '');
    return { key: k, holeId, lap: k === holeId ? 1 : 2, number: Number(number ?? holeId.slice(1)) };
  });
  const r: Round = round({
    format: c.format as Format,
    net: c.net,
    holes,
    cards: c.cards.map(({ id, rating, slope, pars, index }) => card({ id, tee: id, gender: id === 'red' ? 'women' : 'men', rating, slope, pars, index })),
    players: c.players.map((p) => player(p.id, p.strokes, { cardId: p.card, handicapIndex: p.handicap })),
  });
  const skips = c.skipped.flatMap((hole): EventBody[] => [{ kind: 'goto', hole, why: 'player' }, { kind: 'goto', hole: 'none', why: 'skip' }]);
  const people = c.format === 'ambrose' ? c.players.slice(0, 1) : c.players;
  const taps = people.flatMap((p) => p.scores.flatMap((v, i): EventBody[] => (v === null ? [] : [{ kind: 'score', hole: holes[i]!.key, player: p.id, score: score(v as number | 'x') }])));
  const s = replay(r, [...skips, ...taps].map((b, i) => ({ ...b, id: `e${i}`, roundId: 'r', n: i + 1, at: i }) as RoundEvent));
  const got = scoreRound(s);

  it.each(Object.entries(c.want.players))('has %s right', (id, want) => {
    const p = got.players.find((x) => x.player.id === id)!;
    expect(p.handicap).toBe(want.handicap);
    expect(holes.map((h) => p.holes[h.key]!.strokes)).toEqual(want.gets);
    expect(holes.map((h) => p.holes[h.key]!.points)).toEqual(want.points);
    const { penalties: _, ...total } = want.total;
    expect(p.total).toMatchObject(total);
  });
  it('has the game right', () => {
    const { match, skins } = c.want as { match?: { up: number; leader: string | null; left: number; won: object | null }; skins?: object };
    expect(got.match && { up: got.match.up, leader: got.match.leader?.id ?? null, left: got.match.left, won: got.match.won }).toEqual(match ?? null);
    if (skins) expect(got.skins).toMatchObject(skins);
    else expect(got.skins).toBeNull();
  });
});
