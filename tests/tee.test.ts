import { describe, expect, it } from 'vitest';
import { teeFacts, teeWords } from '../src/caddie/tee.ts';
import type { Course } from '../src/course/mine.ts';
import type { CourseFeature, CoursePack, FeatureKind, Hole } from '../src/course/types.ts';
import { localFrame, type LngLat, type XY } from '../src/geo/geo.ts';
import { UNITS } from '../src/ui/units.ts';

const TEE: LngLat = [169.14, -44.69];
const f = localFrame(TEE);
/** Points are metres north of the tee, the way the hole goes, and to the right. */
const at = ([up, right]: XY): LngLat => f.toLngLat([right, up]);
const box = (a: number, b: number, left: number, right: number): XY[] => [[a, left], [b, left], [b, right], [a, right], [a, left]];
let n = 0;
const area = (kind: FeatureKind, ring: XY[]): CourseFeature => ({ id: `f${n++}`, kind, geometry: { type: 'Polygon', coordinates: [ring.map(at)] } });
function look(features: CourseFeature[], reachM = 220, target = 215, length = 380) {
  const green = area('green', box(length - 12, length + 12, -12, 12));
  const all = [...features, green];
  const hole = { line: [TEE, at([length, 0])], green: { centre: at([length, 0]), featureId: green.id }, fairwayIds: features.filter((x) => x.kind === 'fairway').map((x) => x.id) } as unknown as Hole;
  const facts = teeFacts({ pack: { features: all } as CoursePack } as Course, hole, TEE, at([target, 0]), reachM);
  return { facts, words: teeWords(facts, reachM, UNITS.metres).map((r) => r.join(' ')) };
}

describe('off the tee', () => {
  it('says what to carry, what starts too far off to carry, and what is beside the line', () => {
    const pond = area('water', box(120, 160, -40, 40));
    const lake = area('water', box(210, 300, -40, 40));
    expect(look([pond]).words).toEqual(['Carry the water 160\u00a0m']);
    expect(look([lake]).words).toEqual(['Water across, starts at 210\u00a0m']);
    expect(look([area('bunker', box(190, 205, 6, 16))]).words).toEqual(['Bunker right 190 to 206\u00a0m']);
    expect(look([area('bunker', box(150, 160, -5, 5)), area('bunker', box(163, 170, -5, 5))]).words).toEqual(['Carry the bunkers 170\u00a0m']);
  });
  it('leaves out what is flown over on the way, too wide, or a club too far', () => {
    expect(look([area('bunker', box(40, 50, 6, 12)), area('bunker', box(200, 210, 22, 28)), area('water', box(290, 300, -40, 40))]).words).toEqual([]);
    // Behind the green of a short hole isn't for the tee shot, but just past it is.
    expect(look([area('bunker', box(160, 166, -6, 6)), area('bunker', box(195, 205, -6, 6))], 220, 150, 150).words).toEqual(['Carry the bunker 166\u00a0m']);
  });
  it('knows where the fairway runs out, and into what', () => {
    expect(look([area('fairway', box(129.5, 230.5, -15, 15))]).words).toEqual(['Fairway runs out 230\u00a0m']);
    expect(look([area('fairway', box(129.5, 230.5, -15, 15)), area('water', box(238, 260, -40, 40))]).words).toEqual(['Water across, starts at 238\u00a0m', 'Fairway runs out, then water 230\u00a0m']);
    expect(look([area('fairway', box(129.5, 230.5, -15, 15))]).facts.fairway).toMatchObject({ fromM: 130, toM: 230, goesOn: false, then: null });
  });
  it('a creek or a path across it isn’t the end, and nor is the green', () => {
    expect(look([area('fairway', box(130, 190, -15, 15)), area('fairway', box(200, 280, -15, 15))]).facts.fairway).toMatchObject({ fromM: 130, goesOn: true });
    expect(look([area('fairway', box(130, 210, -15, 15))], 220, 200, 240).words).toEqual([]);
  });
  it('a corner of the fairway in front of the tee isn’t the fairway', () => {
    expect(look([area('fairway', box(20, 40, -5, 5)), area('fairway', box(139.5, 225.5, -15, 15))]).facts.fairway).toMatchObject({ fromM: 140, toM: 225 });
  });
  it('with no fairway drawn it says so, and never that there are no bunkers', () => {
    const { facts, words } = look([]);
    expect(facts).toMatchObject({ hazards: [], fairway: null, fairwayMapped: false, bunkersMapped: false, waterMapped: false });
    expect(words).toEqual([]);
  });
});
