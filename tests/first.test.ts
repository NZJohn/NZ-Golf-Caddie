import { describe, expect, it } from 'vitest';
import { sayFirst } from '../src/stats/first.ts';
import { UNITS } from '../src/ui/units.ts';
import { eighteen, roundFact } from './gameFacts.ts';
import { madePlayer, madeRounds } from './madeRounds.ts';

const say = (rounds: Parameters<typeof sayFirst>[0], target = 18) => sayFirst(rounds, target, UNITS.metres);

describe('the first thing said', () => {
  it('is where shots go, once that is clear', () => {
    const facts = madeRounds(madePlayer(18, { skill: { short: 54 } }), 14, 'first').map((m) => m.facts).reverse();
    expect(say(facts)).toMatchObject({ lost: true, title: expect.stringMatching(/^You lose .*round the green/) });
  });
  it('is the average when nothing stands out, or too little was marked', () => {
    expect(say([1, 2, 3].map((n) => roundFact(n, eighteen([1]))))).toEqual({ lost: false, title: '18 over par on average', text: 'For 18 holes. 7 more rounds and this can say whether it’s changing.' });
  });
  it('makes nothing of one round', () => {
    expect(say([roundFact(1, eighteen([1]))])).toMatchObject({ lost: false, title: 'One round so far', text: expect.stringMatching(/^89 at Tarn Links\. It takes about five rounds/) });
    expect(say([roundFact(1, eighteen([1]).map((h, i) => (i ? h : { ...h, strokes: null })))]).text).toMatch(/^It takes about five/);
  });
  it('says why there is no average without a par', () => {
    const none = [1, 2].map((n) => roundFact(n, eighteen([1], () => ({ par: null }))));
    expect(say(none)).toMatchObject({ lost: false, title: '2 rounds', text: expect.stringContaining('no par') });
  });
  it('doesn’t blame the card when it has a par and there are too few scores', () => {
    const some = (n: number, holes: number) => roundFact(n, eighteen([1]).map((h, i) => (i < holes ? h : { ...h, strokes: null })));
    expect(say([some(1, 3), some(2, 2)])).toEqual({ lost: false, title: '5 over par on 5 holes', text: 'It takes 9 holes with a score before there is an average to give.' });
    const none = say([some(1, 0), some(2, 0)]);
    expect(none.title).toBe('2 rounds');
    expect(none.text).not.toContain('no par');
    expect(none.text).toContain('score');
  });
});
