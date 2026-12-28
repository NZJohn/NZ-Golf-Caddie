/** What the last look at the smart caddie turned up, each one a wrong answer it used to give. */
import { describe, expect, it } from 'vitest';
import { chooseShot, type CaddieAnswer } from '../src/caddie/caddie.ts';
import type { LngLat } from '../src/geo/geo.ts';
import { box, golfer, madeUp, mid, question, realHole, spot, up, type Asked } from './caddieHelp.ts';

function ask(hole: ReturnType<typeof madeUp>, from: LngLat, more: Asked = {}): CaddieAnswer {
  const who = more.who ?? mid;
  return chooseShot(question(hole.course, null, hole.hole, hole.scene, from, more), hole.scene, who.bag, who.tuned)!;
}
const wind = (kmh: number, fromDeg: number) => ({ wind: { kmh, fromDeg, source: 'forecast' as const } });

describe('what is in reach is in reach in this wind', () => {
  it('into a gale, coming up short isn’t laying up', () => {
    const { best, why } = ask(madeUp(215), up(0), { lie: 'tee', ...wind(40, 0) });
    expect(best.option.clubId).toBe('driver');
    expect(best.option.finish).toBeLessThan(185);
    expect(best.layUp).toBe(false);
    expect(why).toBe('Gets you furthest up the hole');
  });
  it('with a gale behind, it goes for a green it can get to and doesn’t leave a favourite distance', () => {
    const hole = madeUp(246);
    for (const favouriteM of [null, 90]) {
      const { best, why } = ask(hole, up(0), { lie: 'tee', favouriteM, ...wind(40, 180) });
      expect(best.option.finish).toBeGreaterThan(230);
      expect(why).toBe('Best chance of the green');
    }
  });
});

describe('the reason is true', () => {
  it('never promises the best chance of a green it can’t reach', () => {
    // From a steep downhill lie at the foot of a bank, every club runs into the bank.
    const h = realHole('st-clair-golf-club', 4);
    const a = chooseShot(question(h.course, h.terrain, h.hole, h.scene, spot(h.hole, 55, -22), { lie: 'lightRough', ...wind(25, 52) }), h.scene, mid.bag, mid.tuned)!;
    expect(a.best.chances.green).toBeLessThan(0.05);
    expect(a.why).not.toMatch(/green/);
    expect(a.best.layUp).toBe(false);
  });
});

describe('how sure it is', () => {
  const sure = (more: Asked, hazards = [box('bunker', 100, 110, -40, -30)]) => {
    // Clear-cut: the 8-iron stops on the flag, with nothing in the way.
    const { course, hole, scene } = madeUp(125, hazards);
    const known = { ...scene, ground: new Float32Array(scene.surface.length), canopy: new Float32Array(scene.surface.length), known: { ...scene.known, trees: 'laser' as const } };
    const who = more.who ?? mid;
    return chooseShot(question(course, null, hole, known, up(0), more), known, who.bag, who.tuned)!.confidence;
  };
  it('isn’t high when how far they hit it, how it scatters or what the lie does is a guess', () => {
    expect(sure({})).toBe('high');
    const nobody = golfer(null as never, { '7i': 132, '8i': 121, '9i': 110, pw: 99 });
    expect(sure({ who: nobody })).not.toBe('high');
    expect(sure({ lie: 'heavyRough' })).not.toBe('high');
  });
  it('isn’t high with no hazard of any kind on the map', () => expect(sure({}, [])).not.toBe('high'));
});
