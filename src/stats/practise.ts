/** Two or three things to work on, each with its reason in the player's own numbers. Pure. Nothing is offered that the numbers don't carry. */
import type { Units } from '../ui/units.ts';
import { costOf, type Hit, type Told } from './cost.ts';
import type { Practise, WhereLost } from './lost.ts';
import type { Part } from './types.ts';

const MOST = 3;
/** Fewer shots of one kind than this and nothing is said about them. */
const FEWEST = 20;
/** One kind of shot answers for a part that stands out when it brings this much of the loss, and not by luck. */
const [SHARE, LIKELY] = [0.6, 1.645];
/**
 * In a part that doesn't stand out, a kind has to do it alone, and seven are looked at. So it has to be surer than a whole part,
 * and to cost a tenth of a stroke each, and half a shot a round, to be worth anyone's practice.
 */
const SURE = 2.75;
const [LEAST_EACH, LEAST] = [0.1, 0.5];

/** A kind of shot, and what to say and do about it. */
interface Kind {
  part: Part;
  title: (u: Units) => string;
  is: (h: Hit, u: Units) => boolean;
  why: (hits: Hit[], told: Told[], u: Units) => string;
  how: (hits: Hit[], u: Units) => string;
}
const from = (h: Hit): number => h.shot.leftM ?? 0;
const LONG_PUTT = 8;
/** Round numbers in the player's own units, and what they are in metres. */
const [NEAR, FAR] = [100, 150];
/** Whether chance alone would hardly ever split `n` as unevenly as this. */
const lopsided = (of: number, n: number): boolean => n >= 12 && of / n >= 0.6 && of - n / 2 > 0.98 * Math.sqrt(n);

/** Hit at the green, and not laid up. With no target saved, that is any shot most people could get there. */
const atGreen = ({ shot }: Hit): boolean => (shot.target ? shot.target.distanceM > (shot.leftM ?? 0) - 25 : (shot.leftM ?? 0) < 180);
/** Shots sent at the green, the ones that found it, and those of the rest that are known to have stopped short. */
function greens(hits: Hit[]) {
  const at = hits.filter(atGreen);
  const missed = at.filter(({ shot }) => shot.after !== 'green' && shot.after !== 'holed');
  const measured = missed.filter(({ shot }) => shot.target);
  return { of: at.length, hit: at.length - missed.length, measured: measured.length, short: measured.filter(({ shot }) => shot.target!.longM < 0).length };
}
function onGreens(hits: Hit[]): string {
  const g = greens(hits);
  const short = lopsided(g.short, g.measured) ? ` Of ${g.measured} that missed, ${g.short} were short.` : '';
  return `You found the green with ${g.hit} of ${g.of}.${short}`;
}
const clubUp = (hits: Hit[], otherwise: string): string => {
  const g = greens(hits);
  return lopsided(g.short, g.measured) ? 'Take one more club than you think. Then pick one target on the range and count how many of ten would have found a green.' : otherwise;
};
const down = (hits: Hit[], what: string): string => `You got down in two with ${hits.filter((h) => h.toGo <= 2).length} of ${hits.length} ${what}.`;

/** What went wrong with the tee shots, if one thing did. */
function teeTrouble(hits: Hit[], told: Told[]) {
  const cost = (list: Hit[]) => list.reduce((n, h) => n + h.lost, 0);
  const lost = hits.filter((h) => h.shot.penalties > 0);
  const drives = told.filter((t) => t.hole.fairway !== null);
  const count = (side: string) => drives.filter((t) => t.hole.fairway === side).length;
  const [left, right] = [count('left'), count('right')];
  const side = lopsided(left, left + right) ? 'left' : lopsided(right, left + right) ? 'right' : null;
  return { penalties: lost.length, wild: lost.length >= 4 && cost(lost) > cost(hits) / 2, side, onSide: Math.max(left, right), sides: left + right, fairways: count('hit'), drives: drives.length };
}

const KINDS: Record<string, Kind> = {
  tee: {
    part: 'driving',
    title: () => 'Tee shots',
    is: (h) => h.part === 'driving',
    why: (hits, told) => {
      const t = teeTrouble(hits, told);
      const side = t.side ? ` Of the ${t.sides} that missed to one side, ${t.onSide} went ${t.side}.` : '';
      if (t.wild) return `${t.penalties} of ${hits.length} tee shots cost you a penalty.${side}`;
      return `${t.drives ? `You hit ${t.fairways} of ${t.drives} fairways.` : ''}${side}`.trim();
    },
    how: () => 'On the range, pick a gap as wide as a fairway and count how many of ten finish in it. On tight holes, hit the longest club that gets you eight.',
  },
  far: {
    part: 'approach',
    title: (u) => `Shots from over ${FAR}\u00a0${u.short}`,
    is: (h, u) => h.part === 'approach' && from(h) >= u.metres(FAR),
    why: onGreens,
    how: (hits) => clubUp(hits, 'Hit ten at one target with the club you use most from there, and count how many would have finished on or near a green.'),
  },
  middle: {
    part: 'approach',
    title: (u) => `Shots from ${NEAR} to ${FAR}\u00a0${u.short}`,
    is: (h, u) => h.part === 'approach' && from(h) >= u.metres(NEAR) && from(h) < u.metres(FAR),
    why: onGreens,
    how: (hits) => clubUp(hits, 'Pick one target on the range, hit ten with the club for it, and count how many would have found a green.'),
  },
  near: {
    part: 'approach',
    title: (u) => `Shots from inside ${NEAR}\u00a0${u.short}`,
    is: (h, u) => h.part === 'approach' && from(h) < u.metres(NEAR),
    why: onGreens,
    how: (hits) => clubUp(hits, 'Learn how far a full and a three-quarter swing go with each wedge. Hit ten of each and write the middle ones down.'),
  },
  grass: {
    part: 'short',
    title: () => 'Chips and pitches',
    is: (h) => h.part === 'short' && h.shot.lie !== 'greensideBunker',
    why: (hits, _, u) => down(hits, `from the grass inside ${u.say(50)}`),
    how: () => 'Pick a spot just on the green and land ten balls on it with one club. Watch how far they run before you change clubs.',
  },
  sand: {
    part: 'short',
    title: () => 'Bunkers by the green',
    is: (h) => h.part === 'short' && h.shot.lie === 'greensideBunker',
    why: (hits) => down(hits, 'from the sand by the green'),
    how: () => 'Draw a line in the sand and practise hitting the line, without a ball at first. Getting out every time comes before getting close.',
  },
  longPutts: {
    part: 'putting',
    title: () => 'Long putts',
    is: (h) => h.part === 'putting' && from(h) >= LONG_PUTT,
    why: (hits, _, u) => `From about ${u.say(LONG_PUTT)} and more, you took three putts or more ${hits.filter((h) => h.toGo > 2).length} times in ${hits.length}.`,
    how: (_, u) => `Putt ten balls from about ${u.say(12)} and count how many stop within a long step of the hole. How hard matters more than the line.`,
  },
  putts: {
    part: 'putting',
    title: () => 'Shorter putts',
    is: (h) => h.part === 'putting' && from(h) < LONG_PUTT,
    why: (hits, _, u) => `From inside about ${u.say(LONG_PUTT)}, you took ${hits.reduce((n, h) => n + h.toGo, 0)} putts on ${hits.length} greens.`,
    how: () => 'Putt ten balls from two steps away and ten from four. Write down how many go in, and try to beat it next time.',
  },
};
/** For a part that is named while no one kind of shot in it stands out. */
const WHOLE: Record<Part, Kind> = {
  driving: KINDS.tee!,
  approach: {
    part: 'approach',
    title: () => 'Shots to the green',
    is: (h) => h.part === 'approach',
    why: onGreens,
    how: KINDS.middle!.how,
  },
  short: {
    part: 'short',
    title: () => 'Shots round the green',
    is: (h) => h.part === 'short',
    why: (hits, _, u) => down(hits, `from inside ${u.say(50)}`),
    how: KINDS.grass!.how,
  },
  putting: {
    part: 'putting',
    title: () => 'Putting',
    is: (h) => h.part === 'putting',
    why: (hits) => `You took ${hits.reduce((n, h) => n + h.toGo, 0)} putts on ${hits.length} greens, and three or more on ${hits.filter((h) => h.toGo > 2).length} of them.`,
    how: KINDS.longPutts!.how,
  },
};

/** "a 14 handicapper", "an 18 handicapper", "a scratch player" */
export const sayPlayer = (handicap: number): string => {
  const h = Math.round(handicap);
  return h === 0 ? 'a scratch player' : h < 0 ? `a +${-h} handicapper` : `${h === 8 || h === 11 || h === 18 ? 'an' : 'a'} ${h} handicapper`;
};
/** To the nearest half, because it isn't known any better: "half a shot", "1 shot", "2.5 shots". */
export function sayShots(n: number): string {
  const half = Math.round(Math.abs(n) * 2) / 2;
  return half === 0 ? 'next to nothing' : half === 0.5 ? 'half a shot' : `${half} ${half === 1 ? 'shot' : 'shots'}`;
}

/** `courseOut` is how much the courses alone could move a part, for 18 holes, and `blurred` how much of it could be the phone's error. */
export function practise(w: Omit<WhereLost, 'practise'>, told: Told[], courseOut: (part: Part) => number, blurred: (part: Part) => number, u: Units): Practise[] {
  const wanted = Object.values(KINDS).filter(({ part }) => w.worst.includes(part) || w.parts.some((p) => p.part === part && p.lost > 0));
  // Each shot is of one kind at most, so one look at each is enough.
  const cost = wanted.map(() => new Float64Array(told.length));
  const shots = wanted.map(() => 0);
  told.forEach((t, i) => {
    for (const h of t.hits) {
      const k = wanted.findIndex((kind) => kind.part === h.part && kind.is(h, u));
      if (k < 0) continue;
      cost[k]![i]! += h.lost;
      shots[k]!++;
    }
  });
  const kinds = wanted.map((kind, k) => ({ kind, ...costOf(told, (_, i) => cost[k]![i]!, shots[k]!) })).filter((k) => k.shots >= FEWEST);
  /** The parts named first on the screen come first here too. */
  const rank = (part: Part) => (w.worst.includes(part) ? w.worst.indexOf(part) : w.worst.length);
  const list = w.parts.flatMap((p) => {
    const here = kinds.filter((k) => k.kind.part === p.part);
    if (p.stands || w.worst.includes(p.part)) {
      const does = here.filter((k) => k.lost > SHARE * p.lost && k.lost > LIKELY * k.se).sort((a, b) => b.lost - a.lost)[0];
      return [does ?? { kind: WHOLE[p.part], lost: p.lost }];
    }
    const out = (shots: number) => courseOut(p.part) * Math.sqrt(shots / p.shots);
    return p.lost > 0 ? here.filter((k) => k.lost - blurred(p.part) > Math.max(LEAST, (LEAST_EACH * 18 * k.shots) / told.length, SURE * Math.hypot(k.se, out(k.shots)))) : [];
  }).sort((a, b) => rank(a.kind.part) - rank(b.kind.part) || b.lost - a.lost);
  const out = list.slice(0, MOST).map(({ kind, lost }): Practise => {
    const hits = told.flatMap((t) => t.hits).filter((h) => kind.is(h, u));
    const cost = `That costs about ${sayShots(lost)} a round more than it costs ${sayPlayer(w.target)}.`;
    return { part: kind.part, title: kind.title(u), why: [kind.why(hits, told, u), cost].filter(Boolean).join(' '), how: kind.how(hits, u) };
  });
  // Something that has slipped is worth a look even where it is still no worse than the target's.
  for (const p of [...w.parts].sort((a, b) => (b.againstSelf ?? 0) - (a.againstSelf ?? 0))) {
    if (out.length >= MOST || p.changed !== 'worse' || out.some((x) => x.part === p.part)) continue;
    const kind = WHOLE[p.part];
    out.push({ part: p.part, title: kind.title(u), why: `It has slipped. Over your last ${w.self!.lately} rounds it cost about ${sayShots(p.againstSelf!)} a round more than in the ${w.self!.before} before.`, how: kind.how([], u) });
  }
  return out;
}
