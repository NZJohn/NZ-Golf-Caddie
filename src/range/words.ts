/** What a range session says on the screen. Pure. */
import { CATALOGUE } from '../bag/model.ts';
import type { SwingSize } from '../caddie/calibrate.ts';
import { windWords } from '../caddie/wind.ts';
import type { Units } from '../ui/units.ts';
import { FOR_BAG, FOR_MIDDLE, type ClubNumbers, type Offer } from './numbers.ts';
import { sideOf } from './session.ts';
import type { RangeSession, RangeShot } from './types.ts';

export const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;
/** "Sand wedge, half swing" */
export const swingName = (x: { clubName: string; size: SwingSize }): string => x.clubName + { full: '', threeQuarter: ', ¾ swing', half: ', half swing' }[x.size];
/** The same in a sentence. A name of the player's own keeps its capital. */
export const swingInText = (x: { clubName: string; size: SwingSize }): string =>
  swingName(CATALOGUE.some((c) => c.name === x.clubName) ? { ...x, clubName: x.clubName.toLowerCase() } : x);

/** "127 m, 4 m left" */
export function ballWords(b: RangeShot, u: Units): string {
  const side = sideOf(b);
  const off = b.rightM ? `${u.say(Math.abs(b.rightM))} ` : '';
  const how = side === null ? '' : `, ${off}${side}`;
  if (b.mishit) return b.carryM > 0 ? `Mishit, ${u.say(b.carryM)}` : 'Mishit';
  return u.say(b.carryM) + how;
}

/** "3 left, 6 straight, 2 right". Empty when no side was given. */
export function sidesWords({ sides: { left, straight, right } }: ClubNumbers): string {
  return left + straight + right === 0 ? '' : `${left} left, ${straight} straight, ${right} right`;
}

/** The one line under the club while they hit. */
export function soFar(n: ClubNumbers | null, u: Units): string {
  if (!n) return 'No balls yet with this one.';
  if (n.middleM === null) {
    const most = n.good > 1 ? `, ${range(n, u)}` : '';
    return n.good ? `${count(n.good, 'good ball')}${most}. ${sayMore(n)}` : `${count(n.mishits, 'mishit')} so far.`;
  }
  return `Middle ${u.say(n.middleM)} from ${n.good} good balls.${n.scatterM === null ? '' : ` Two in three within ${u.say(n.scatterM)}.`}`;
}
const sayMore = (n: ClubNumbers): string => `${FOR_MIDDLE - n.good} more to show the middle one.`;
const range = (n: ClubNumbers, u: Units): string => (u.show(n.shortestM!) === u.show(n.longestM!) ? `both ${u.say(n.shortestM!)}` : `${u.show(n.shortestM!)} to ${u.say(n.longestM!)}`);

/** All of it, for beside the drawing and for a screen reader. */
export function clubStory(n: ClubNumbers, u: Units): string {
  const out: string[] = [];
  if (n.good === 0) out.push('No good balls yet.');
  else if (n.middleM === null) out.push(n.good === 1 ? `1 good ball, ${u.say(n.longestM!)}. ${sayMore(n)}` : `${n.good} good balls, ${u.show(n.shortestM!)} to ${u.say(n.longestM!)}. ${sayMore(n)}`);
  else {
    out.push(`The middle one of ${n.good} good balls landed at ${u.say(n.middleM)}.`);
    out.push(n.scatterM === null ? `${count(FOR_BAG - n.good, 'more ball')} to see how they scatter.` : `About two in three landed within ${u.say(n.scatterM)} of that.`);
  }
  const sides = sidesWords(n);
  if (sides) out.push(`${sides}.`);
  if (n.mishits) out.push(`${count(n.mishits, 'mishit')} left out.`);
  return out.join(' ');
}

const per = (share: number): string => `${Math.round(share * 100)}%`;
/** How the balls and the day are allowed for, in a row. */
export function allowedWords(s: Pick<RangeSession, 'ballShare' | 'tempC' | 'altitudeM' | 'wind'>, u: Units): string {
  const out = [s.ballShare > 0 ? `${per(s.ballShare)} short` : 'Own balls'];
  if (s.wind) out.push(windWords(...windFrom(s.wind)));
  if (s.tempC !== null) out.push(`${s.tempC}°`);
  if (s.altitudeM !== null) out.push(`${u.say(s.altitudeM)} up`);
  return out.join(', ');
}
/** Speed, and where from as the wind ring has it. */
export function windFrom(w: { helpKmh: number; acrossKmh: number }): [kmh: number, fromDeg: number] {
  const deg = (Math.atan2(-w.acrossKmh, -w.helpKmh) * 180) / Math.PI;
  return [Math.round(Math.hypot(w.helpKmh, w.acrossKmh)), (Math.round(deg) + 360) % 360];
}

/** What a club's balls mean for the bag, in one line. */
export function offerWords(o: Offer, u: Units): string {
  const { say, toM, bag, numbers: n } = o;
  if (say === 'gone') return 'It isn’t in your bag any more.';
  if (say === 'odd') return 'It can’t have gone that far in that wind. Check the wind.';
  if (say === 'more') return `${count(FOR_BAG - n.good, 'more good ball')} to set a distance.`;
  if (say === 'same') return u.show(toM!) === u.show(bag!.metres) ? 'Your bag says the same.' : `Your bag says ${u.show(bag!.metres)}. Too close to tell apart.`;
  return bag === null ? 'Your bag has no distance for it.' : bag.sure ? `Your bag says ${u.show(bag.metres)}.` : `Your bag has ${u.show(bag.metres)}, an estimate.`;
}

export interface Headline {
  title: string;
  text: string;
  /** The one to put in the bag from here. */
  offer: Offer | null;
}
/** The one thing worth saying first: the club that is furthest from what the bag says. */
export function headline(s: RangeSession, offers: Offer[], u: Units): Headline {
  const use = offers.filter((o) => o.say === 'use');
  const off = (o: Offer) => Math.abs(o.toM! - o.bag!.metres) / o.bag!.metres;
  const wrong = use.filter((o) => o.bag?.sure).sort((a, b) => off(b) - off(a))[0];
  const name = (o: Offer) => swingInText(o.numbers);
  const from = (o: Offer) => `From ${o.numbers.good} good balls, give or take ${u.say(o.unsureM!)}.`;
  if (wrong) return { title: `Your ${name(wrong)} carries ${u.show(wrong.toM!)}, not\u00a0${u.show(wrong.bag!.metres)}`, text: from(wrong), offer: wrong };
  const guess = [...use].sort((a, b) => a.unsureM! / a.toM! - b.unsureM! / b.toM!)[0];
  if (guess) return { title: `Your ${name(guess)} carries about ${u.say(guess.toM!)}`, text: `${from(guess)} Your bag ${guess.bag ? 'only had an estimate' : 'had no distance'}.`, offer: guess };
  const same = offers.filter((o) => o.say === 'same');
  if (same.length) return { title: 'Your bag is about right', text: `${same.map((o) => swingName(o.numbers)).join(', ')}: these balls can’t tell ${same.length === 1 ? 'it' : 'them'} from what you have.`, offer: null };
  const nearest = offers.filter((o) => o.say === 'more').sort((a, b) => b.numbers.good - a.numbers.good)[0];
  const balls = count(s.shots.length, 'ball');
  const clubs = count(offers.length, 'club');
  return { title: `${balls}, ${clubs}`, text: nearest ? `${count(FOR_BAG - nearest.numbers.good, 'more good ball')} with your ${name(nearest)} would be enough to set its distance.` : '', offer: null };
}
