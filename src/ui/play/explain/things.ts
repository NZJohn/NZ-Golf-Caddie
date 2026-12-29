/**
 * Everything on the round screen that can be explained: where it is, and the words for it. Pure.
 *
 * The words are made from what the screen says at that moment, so they can't give a figure that isn't on it, and in a competition
 * there is nothing for them to give away. A new control needs a line here: `e2e/explain.spec.ts` fails on anything without one.
 */
import { CATALOGUE } from '../../../bag/model.ts';
import { MESSAGES } from './messages.ts';

export interface Said {
  name: string;
  /** One to three short sentences. */
  says: string[];
  /** Which answer in Help has more. */
  more?: string;
}
export interface Now {
  /** A competition round, where the caddie says how far and no more. */
  strict: boolean;
  practice: boolean;
  /** Someone tapped the map and is being told how far it is to there. */
  measuring: boolean;
  /** An aerial photo is up, and not the drawn course. */
  photo: boolean;
  /** Everything about the club, for what one part of it means next to the rest. */
  board: string;
}
export interface Thing {
  id: string;
  /** Where it is, as a CSS selector inside the round screen. */
  at: string;
  /** Each sentence of it is a thing of its own. */
  sentences?: boolean;
  /** Its name for screen readers says more than what is drawn. */
  label?: boolean;
  say: (text: string, now: Now) => Said;
}

/** "263 m" with its space unbroken. */
const FAR = /(\d+)\s?(m|yd)\b/;
const far = (t: string): string | null => {
  const m = FAR.exec(t);
  return m && `${m[1]}\u00a0${m[2]}`;
};
/** "7i" is a 7-iron. A club with a name of its own stays as it is. */
export const clubOf = (short: string): string => {
  const name = CATALOGUE.find((c) => c.short === short)?.name;
  return name ? lower(name) : short;
};
const lower = (s: string): string => s[0]!.toLowerCase() + s.slice(1);
const bare = (t: string): string => t.replace(/[.\s]+$/, '');
/** What this shot is measured to. */
const goal = (n: Now): string => (/to the ring/i.test(n.board) ? 'the yellow ring' : 'the flag');

/** Why it plays longer or shorter, from the words on the board. */
export function because(board: string): string {
  const t = board.toLowerCase();
  const why = [
    /\buphill \d/.test(t) && 'it’s uphill',
    /\bdownhill \d/.test(t) && 'it’s downhill',
    /into the wind/.test(t) && 'the wind is against you',
    /\bdownwind/.test(t) && 'the wind helps',
    /across from the/.test(t) && 'there’s a wind from the side',
    /from (?:light|heavy) rough/.test(t) && 'you’re in the rough',
    /out of sand/.test(t) && 'you’re in sand',
    /off bare ground/.test(t) && 'you’re on bare ground',
    /under trees/.test(t) && 'you’re under trees',
    /off an? (?:uphill|downhill|side) (?:lie|slope)/.test(t) && 'you’re on a slope',
    /heavy, cold air/.test(t) && 'cold air slows the ball',
    /warm or thin air/.test(t) && 'the ball flies further in this air',
  ].filter((x) => x !== false);
  if (!why.length) return '';
  const last = why.pop()!;
  return `because ${why.length ? `${why.join(', ')} and ${last}` : last}`;
}
/** Each part of "Uphill 6 m, into the wind and from heavy rough", at its own length. */
function reasons(t: string, n: Now): string[] {
  const s = t.toLowerCase();
  const at = goal(n);
  const climb = /(uphill|downhill) (\d+)\s?(m|yd|ft)\b/.exec(s);
  const side = /(?:wind|across) from the (left|right)/.exec(s)?.[1];
  const there = `${at[0]!.toUpperCase()}${at.slice(1)}`;
  return [
    climb && `${there} is ${climb[2]}\u00a0${climb[3]} ${climb[1] === 'uphill' ? 'higher than you, so it needs more club' : 'lower than you, so the ball goes a bit further'}.`,
    /into the wind/.test(s) && `The wind is against you${side ? `, and from the ${side}` : ''}, so the ball won’t go as far.`,
    /\bdownwind/.test(s) && `The wind is behind you${side ? `, and from the ${side}` : ''}, so the ball goes further.`,
    /across from/.test(s) && `The wind from the ${side} pushes the ball sideways, and hardly changes how far it goes.`,
    /(?:light|heavy) rough/.test(s) && 'The rough gets between the club and the ball, so it comes out differently.',
    /out of sand/.test(s) && 'The ball doesn’t go as far out of sand.',
    /bare ground/.test(s) && 'There’s no grass under the ball, so it’s harder to hit cleanly.',
    /under trees/.test(s) && 'Trees leave you less room for the shot.',
    /off an? (?:uphill|downhill|side)/.test(s) && 'You’re standing on a slope, so the ball won’t fly quite as usual.',
    /cold air/.test(s) && 'Cold air is heavier, so the ball won’t go as far.',
    /thin air/.test(s) && 'The ball goes further in warm air, or high up.',
  ].filter((x) => !!x) as string[];
}

const LIES: Record<string, string> = {
  Tee: 'the flat, mown area where the hole starts',
  Fairway: 'the short, mown grass on the way to the green',
  'Light rough': 'longer grass, where you can still see most of the ball',
  'Heavy rough': 'long grass, where the ball sits down in it',
  Bunker: 'sand',
  'Bare ground': 'dirt or hard ground with no grass',
  'Under trees': 'under trees, or in among them',
  Green: 'the very short grass round the flag',
};
const SHORT: Record<string, Said> = {
  Chip: { name: 'Chip', says: ['A low, short shot. The ball lands early and runs most of the way, like a long putt with a lofted club.'] },
  Pitch: { name: 'Pitch', says: ['A higher, softer shot. The ball flies most of the way and doesn’t run far.'] },
  'Bump and run': { name: 'Bump and run', says: ['Keep it low, land it short and let it run up to the flag.'] },
  'Bunker shot': { name: 'Bunker shot', says: ['Hit the sand just behind the ball, and the sand throws the ball out.'] },
  Putt: { name: 'Putt', says: ['Use your putter here. The app doesn’t read greens, so the line is up to you.'] },
};
const TOP: Thing[] = [
  { id: 'back', at: '.map-top > .back', say: () => ({ name: 'Back', says: ['Goes to the Play screen. Your round is saved, and you can open it again from there.'] }) },
  {
    id: 'practice', at: '.practice-bar p',
    say: (t) => ({
      name: 'Practice',
      says: ['This is a practice round, so nothing in it counts.', /penalty/.test(t) ? 'The words say where your ball went, and that it cost you a stroke.' : 'The words say where your ball is, or what it did last.'],
      more: 'practise',
    }),
  },
  {
    id: 'practice-button', at: '.practice-bar .btn',
    say: (t) =>
      /stop/i.test(t)
        ? { name: 'Stop', says: ['Stops the walk down the hole and takes you back to your ball.'] }
        : /ball/i.test(t)
          ? { name: 'To my ball', says: ['Takes you back to where your ball is.'] }
          : { name: 'Show hole', says: ['Walks you down the hole on the map, from the tee to the flag, so you can look at it before you hit.'] },
  },
  {
    id: 'plan', at: '.plan-open', label: true,
    say: (t) => ({
      name: 'Plan for the hole',
      says: [
        /, then |^[^.]*, [^.]*(?:wood|iron|hybrid|wedge|chip)/i.test(t.split('. ')[0]!) ? 'The first line is the clubs to play the hole with, in order. Under it is what to look out for.' : 'What to look out for on this hole.',
        'Tap it when you’re playing to see it shot by shot.',
      ],
    }),
  },
  { id: 'first-steps', at: '.first-steps li', say: (t) => ({ name: 'How a hole goes', says: [`${bare(t)}.`, 'These steps are only here once. The line above the big button always says what to do next.'], more: 'mark' }) },
  { id: 'first-steps-done', at: '.first-steps .btn', say: () => ({ name: 'Got it', says: ['Puts these steps away for good.'] }) },
  { id: 'plan-hide', at: '.plan-hide', say: () => ({ name: 'Hide the plan', says: ['Puts the plan away, so you can see more of the map.'] }) },
  {
    id: 'search', at: '.search-clock b',
    say: (t) => ({ name: 'Time to look for your ball', says: [/up/.test(t) ? 'The Rules give you 3 minutes to look, and they’re up. The ball is lost.' : `The Rules give you 3 minutes to look. There’s ${t} left.`], more: 'lost' }),
  },
  {
    id: 'search-button', at: '.search-clock .nav-btn',
    say: (t) =>
      /found/i.test(t)
        ? { name: 'Found', says: ['Stops the clock. Carry on with the ball you found.'] }
        : { name: 'Lost', says: ['Stops the clock. If you hit a provisional ball you carry on with that one, and if not you’re asked about the penalty.'], more: 'lost' },
  },
];

const TOOLS: Thing[] = [
  {
    id: 'tool', at: '.map-tools .tool, .map-menu .tool',
    say: (t, n) =>
      /flag/i.test(t)
        ? { name: 'Flag', says: ['Tells the app where the flag is on the green today: front, middle, back, or a spot you pick.', n.strict ? 'The distance to the flag goes by it.' : 'The distance and the club go by it.'], more: 'flag' }
        : /menu/i.test(t)
          ? { name: 'Menu', says: ['Everything else: a ball that went in from a long way off, your shots on this hole, the scorecard, a lost ball or a penalty, a note, a break, and finishing the round.'] }
        : /more/i.test(t)
          ? { name: 'More', says: [n.strict ? 'Brings back the whole board.' : 'Brings back the whole board, with the reasons for the club and what your ball is lying on.'], more: 'map' }
          : /bigger/i.test(t)
            ? { name: 'Bigger map', says: [`Gives the map most of the screen. ${n.strict ? 'How' : 'The club, how'} far it is and the big button stay under it.`], more: 'map' }
            : { name: 'Centre', says: ['Brings the map back to what’s left of this hole, if you’ve moved it.'] },
  },
];

const MAP: Thing[] = [
  {
    id: 'credit', at: '.map-credit',
    say: (t) => ({ name: 'Who made the map', says: ['The outlines come from OpenStreetMap, a map of the world drawn by volunteers.', ...(/photo/i.test(t) ? ['The photo was taken from a plane for LINZ, the government’s land information people.'] : [])] }),
  },
  {
    id: 'me', at: '.me', label: true,
    say: (t, n) =>
      /were/.test(t)
        ? { name: 'Where you were', says: ['The last place the GPS had you. It hasn’t had a newer one for a while.'], more: 'gps' }
        : { name: 'You', says: n.practice ? ['The blue dot is where you’re standing in this practice round.'] : ['The blue dot is where the GPS has you.', 'The pale circle round it is how far out that could be.'], ...(!n.practice && { more: 'gps' }) },
  },
  {
    id: 'ball', at: '.ball-pin:not(.loose)',
    say: (_, n) =>
      n.measuring
        ? { name: 'The spot you tapped', says: ['The board says how far it is to here, and from here to the flag.'], more: 'aim' }
        : { name: 'Your ball', says: ['Where you put your ball on the map by hand. The distances are from here.'] },
  },
  { id: 'placing', at: '.ball-pin.loose', say: () => ({ name: 'What you’re putting on the map', says: ['Drag it to the right spot, or tap the map there. Then tap the big button.'] }) },
  { id: 'practice-ball', at: '.practice-ball', say: () => ({ name: 'Your ball', says: ['Where your ball is. You’re standing somewhere else.'] }) },
  {
    id: 'aim', at: '.aim-pin:not(.bare)',
    say: (_, n) => ({
      name: 'The yellow ring',
      says: n.strict
        ? ['The spot this shot is measured to. It’s on the way, because the flag is a long way off or round a corner.', 'Drag it to measure to somewhere else.']
        : ['Where this shot is meant to go. The club and the first distance under it are for here.', 'To send it somewhere else, drag the ring, or tap the map and then Aim here.'],
      more: 'aim',
    }),
  },
  { id: 'flag', at: '.flag-pin', say: () => ({ name: 'The flag', says: ['Where the app has the flag. It’s the middle of the green until you tell it, so tap Flag beside the map if you can see it’s somewhere else.'], more: 'flag' }) },
  {
    id: 'shot', at: '.shot-dot',
    say: (t) => ({ name: `Shot ${t}`, says: [`Where you hit shot ${t} from. The white line goes to where it finished.`] }),
  },
  {
    id: 'next', at: '.map-label.plan-next',
    say: (t) => {
      const [, club, n] = /^(.*?)\s?(\d+)$/.exec(t) ?? [];
      if (!club || FAR.test(t)) return { name: 'What’s left after this shot', says: [`From the yellow ring it’s about ${t} to the flag.`] };
      return {
        name: 'A shot after this one',
        says: [club === 'Chip' ? `If this shot finishes at the ring, you’d have a chip or a pitch of about ${n} left.` : `The plan has you hitting your ${clubOf(club)} from there, about ${n}.`, 'It changes when you see where your ball really is.'],
      };
    },
  },
  { id: 'later', at: '.plan-dot', say: () => ({ name: 'Where a later shot starts', says: ['The plan has you hitting your next shot from about here.'] }) },
  { id: 'land', at: '.land-spot', say: () => ({ name: 'The small ring', says: ['Land the ball here and let it run to the flag. It’s an estimate, so look at the ground as well.'], more: 'estimate' }) },
];

const HOLE: Thing[] = [
  {
    id: 'grab', at: '.grab',
    say: (t, n) =>
      /more/i.test(t)
        ? { name: 'More', says: [n.strict ? 'Opens the whole board, with the front and back of the green.' : 'Opens the whole board: the front and back of the green, other clubs, the wind, and why it’s this club.', 'Tap it, or drag it up.'], more: 'map' }
        : { name: 'Bigger map', says: ['Makes the board small again, so the map gets most of the screen. Tap it, or drag it down.'], more: 'map' },
  },
  { id: 'more-below', at: '.more-below', say: () => ({ name: 'More of the board', says: ['There’s more than fits here. Drag the board up to read the rest.'] }) },
  { id: 'hole', at: '.hole-sign', say: (t) => ({ name: 'The hole you’re on', says: [`You’re on hole ${t}. Tap it to go to another hole.`], more: 'hole' }) },
  {
    id: 'par', at: '.hole-board h1',
    say: (t) => {
      const par = /par (\d.*)/i.exec(t)?.[1];
      return par
        ? { name: 'Par', says: [`How many strokes a good golfer should take on this hole, putts and all. Here it’s ${par}.`] }
        : { name: 'Par not known', says: ['Nobody has put this hole’s par on the map. Add the course’s scorecard and it shows here.'], more: 'mapped' };
    },
  },
  {
    id: 'gets', at: '.hole-facts > .gets',
    say: (t) => {
      const n = /\d+/.exec(t)?.[0] ?? '1';
      const strokes = `${n} ${n === '1' ? 'stroke' : 'strokes'}`;
      return /give/i.test(t)
        ? { name: 'Strokes you give', says: [`You’re better than scratch, so ${strokes} is added to your net score on this hole.`], more: 'handicap' }
        : { name: 'Strokes you get', says: [`Your handicap gives you ${strokes} on this hole. That comes off to make your net score.`], more: 'handicap' };
    },
  },
  {
    id: 'facts', at: '.hole-facts > span:not(.gets)',
    say: (t) =>
      /index/i.test(t)
        ? { name: 'Stroke index', says: ['How hard this hole is next to the others: 1 is the hardest and 18 the easiest. It decides where you get your handicap strokes.'], more: 'handicap' }
        : { name: 'Length of the hole', says: [`It’s ${/^about/i.test(t) ? 'about ' : ''}${far(t) ?? t} from the tee to the middle of the green, going the way the hole is played.`, ...(/^about/i.test(t) ? ['The app has no scorecard for it, so it was measured off the map. The sign on the tee can say something else.'] : [])], ...(/^about/i.test(t) && { more: 'estimate' }) },
  },
];

const FROM: [RegExp, Said][] = [
  [/on the green/i, { name: 'You’re on the green', says: ['The GPS has you on the green, so these are to its edges and its middle from where you stand.'] }],
  [/^From where you were/, { name: 'From where you were', says: ['There’s been no GPS for a while, so these are from the last place it had you.'], more: 'gps' }],
  [/^From your ball/, { name: 'From your ball on the map', says: ['These are from where you put your ball on the map, not from the GPS.'] }],
  [/^From the tee/, { name: 'From the tee', says: ['You aren’t on the course, or the GPS is off, so these are from the tee.'] }],
  [/^From your last shot/, { name: 'From your last shot', says: ['The app doesn’t know where your ball is now, so these are from where you hit the last one.'] }],
];
const EDGES: Record<string, string> = { Front: 'to the near edge of the green', Middle: 'to the middle of the green', Back: 'to the far edge of the green' };
const READING: Thing[] = [
  { id: 'since', at: '.reading h2 .aside', say: (t) => ({ name: 'From your last shot', says: [`You’re ${far(t) ?? 'this far'} from where you hit your last one. That’s how far it went, if you’re at your ball.`] }) },
  {
    id: 'from', at: '.reading h2',
    say: (t, n) => {
      const out = /±\s?\d+\s?\w+/.exec(t)?.[0];
      const known = FROM.find(([is]) => is.test(t))?.[1];
      if (known) return known;
      return { name: 'From you', says: [n.practice ? 'The distances under it are from where you’re standing in this practice round.' : 'The distances under it are from where you’re standing.', ...(out ? [`${out} is how far out the ${n.practice ? 'GPS would usually' : 'GPS could'} be.`] : [])], more: 'gps' };
    },
  },
  {
    id: 'figure', at: '.reading dl > div',
    say: (t, n) => {
      const label = /^[^\d–]*/.exec(t)![0].trim();
      const d = far(t);
      const plain = n.strict ? [] : ['It’s in a straight line, and hills and wind aren’t counted.'];
      if (/^to there/i.test(label)) return { name: 'To there', says: [`It’s ${d ?? 'this far'} to the spot you tapped on the map.`, ...plain], more: 'aim' };
      if (/^on to/i.test(label)) return { name: 'On to the flag', says: [`From the spot you tapped, it’s ${d ?? 'this far'} on to the flag.`], more: 'aim' };
      if (!d) return { name: label, says: ['There’s no distance yet. The app is still finding you.'], more: 'gps' };
      if (/of the green/i.test(label)) return { name: label, says: [`It’s ${d} to the middle of the green. Nobody has drawn the edges of this one, so there’s no front or back.`], more: 'mapped' };
      return { name: `${label} of the green`, says: [`It’s ${d} ${EDGES[label] ?? 'to the green'}.`, ...plain] };
    },
  },
];

/** What stands in place of the club when there isn't one to hit. */
const BIG: [RegExp, Said][] = [
  [/^paused$/i, { name: 'Paused', says: ['You’re having a break, so the GPS and the clock are off. Tap Carry on when you’re ready.'], more: 'battery' }],
  [/^in the hole$/i, { name: 'In the hole', says: ['You’ve finished this hole, and your score is beside it. To change it, tap Score.'], more: 'score' }],
  [/^picked up$/i, { name: 'Picked up', says: ['You stopped before the ball was in, so there’s no score for this hole. To change that, tap Score.'], more: 'score' }],
  [/^skipped$/i, { name: 'Skipped', says: ['You didn’t play this hole. To give it a score after all, tap Score.'] }],
  [/^hole \d+$/i, { name: 'No distances', says: ['This hole isn’t on the map, so there’s nothing to measure to. You can still mark shots and keep score.'], more: 'mapped' }],
  [/^your ball$/i, { name: 'Your ball', says: ['You’re showing the app where your ball is. The figure beside it is how far that is from the flag.'] }],
  [/^the flag$/i, { name: 'The flag', says: ['You’re showing the app where the flag is today. The figure beside it is how far that is.'], more: 'flag' }],
  [/^that shot$/i, { name: 'That shot', says: ['You’re showing the app where a shot was hit from.'], more: 'mark' }],
  [/^putt$/i, { name: 'Putt', says: ['Your ball is on the green, so use your putter. The app doesn’t read greens, so the line is up to you.'] }],
  [/^(?:chip or pitch|bunker shot)$/i, { name: 'A short shot', says: ['It’s closer than any swing in My bag goes, so there’s no club to give. Play it by feel.'] }],
  [/^no club$/i, { name: 'No club to give', says: ['None of the clubs in My bag suits this one. The words under it say why.'] }],
  [/^…$/, { name: 'One moment', says: ['The app is working out which club to hit.'] }],
];
const CLUB: Thing[] = [
  {
    id: 'brief-far', at: '.brief-far',
    say: (t) => {
      if (/^score/i.test(t)) return { name: 'Your score', says: [`You took ${/\d+/.exec(t)?.[0] ?? 'this many'} on this hole, putts and penalties too.`], more: 'score' };
      const ring = /ring/i.test(t);
      return {
        name: 'How far',
        says: [`It’s ${/under/i.test(t) ? 'under ' : ''}${far(t) ?? 'this far'} to ${ring ? 'the yellow ring on the map' : 'the flag'}, in a straight line.`, ...(ring ? [] : ['The app takes the flag to be in the middle of the green until you tell it, with Flag beside the map.'])],
        more: ring ? 'aim' : 'flag',
      };
    },
  },
  { id: 'brief-plays', at: '.brief-plays', say: (t) => ({ name: 'Plays like', says: [`Hit it as if it were ${far(t) ?? 'this far'}. Hills and wind make up the difference, and the club allows for it.`, 'Open More to see why.'], more: 'plays' }) },
  {
    id: 'club', at: '.sign-club',
    say: (t, n) => {
      const known = BIG.find(([is]) => is.test(t))?.[1];
      if (known) return known;
      if (/finding you/i.test(t)) return { name: 'Finding you', says: ['The app is waiting for the GPS to say where you are. Stand still in the open for a few seconds.'], more: 'gps' };
      if (FAR.test(t)) return { name: 'How far', says: [`It’s ${far(t)} to ${goal(n)}.`, ...(n.strict ? ['In a competition the app says how far, and the club is up to you.'] : [])], ...(n.strict && { more: 'competition' }) };
      return { name: 'The club to hit', says: [`${/^(?:driver|putter)$/i.test(t) ? `Your ${lower(t)}` : `Your ${/^[A-Z]{2}|^\d/.test(t) ? t : lower(t)}`} should take you the fewest strokes from here, going by the distances in My bag.`, 'If you’d rather hit something else, open More and tap Club, wind.'], more: 'why' };
    },
  },
  {
    id: 'land-words', at: '.sign-swing b',
    say: (t, n) => {
      if (/^land it/i.test(t)) return { name: 'Where to land it', says: [`${bare(t)}, and let it run from there to the flag. The app works it out from how much the ground slopes.`, 'On the map it’s the small yellow ring.'], more: 'estimate' };
      const [, d, side] = /aim (\d+\s?\w+) (left|right)/i.exec(t) ?? [];
      if (d) return { name: 'Where to aim', says: [`Point ${d.replace(/\s/, '\u00a0')} to the ${side} of ${goal(n)}. The ball should drift back to it in the air.`, 'The white oval on the map is where it’s likely to finish.'] };
      return { name: 'Where to aim', says: [`Point straight at ${goal(n)}. Nothing should push the ball off line by much.`] };
    },
  },
  { id: 'not-sure', at: '.sign-swing .not-sure', say: () => ({ name: 'Not sure', says: ['The app isn’t sure of this club. One of the others could be just as good, so go with what you like.'], more: 'why' }) },
  { id: 'est', at: '.sign-swing > .est', say: () => ({ name: 'Estimate', says: ['Part of this is our guess, such as a distance you haven’t confirmed, or what rough and sand do to the ball.'], more: 'estimate' }) },
  {
    id: 'swing', at: '.sign-swing', sentences: true,
    say: (t, n) => {
      const s = bare(t);
      if (/^full swing/i.test(s)) return { name: 'Full swing', says: ['Hit it with your normal, full swing.'] };
      if (/^¾/.test(s)) return { name: '¾ swing', says: ['Swing about three quarters of the way back. The ball goes less far than with a full one.'] };
      if (/^half/i.test(s)) return { name: 'Half swing', says: ['Swing only about halfway back. The ball goes a lot less far than with a full one.'] };
      const known = UNDER.find(([is]) => is.test(s))?.[1];
      if (known) return known;
      if (/^to the/i.test(s)) return { name: 'What it’s measured to', says: [/ring/.test(s) ? 'The distance is to the yellow ring on the map, and not the flag.' : 'The distance is to the flag, or the middle of the green if you haven’t said where the flag is.'], more: /ring/.test(s) ? 'aim' : 'flag' };
      if (/^laser/i.test(s)) return LASER;
      const short = Object.entries(SHORT).find(([k]) => s.startsWith(k))?.[1];
      if (/shorter than any swing/.test(s)) return { name: 'A short shot', says: ['It’s closer than any swing in My bag goes, so there’s no club to give. Play it by feel.'] };
      if (short) return short;
      return { name: 'No club to give', says: [`${s}.`, `The board shows how far it is to ${goal(n)}.`] };
    },
  },
  {
    id: 'plays', at: '.sign-plays > b',
    say: (t, n) => {
      const plays = /plays (\d+)/.exec(t)?.[1];
      const laser = /laser distance/i.test(n.board);
      const why = because(n.board);
      const is = `${far(t) ?? 'This'} is how far it is to ${goal(n)}${laser ? ', from your laser' : ''}.`;
      if (!plays) return { name: 'How far', says: [is] };
      const same = plays === /\d+/.exec(t)![0];
      return { name: 'How far, and how it plays', says: [is, same ? 'It plays the same, so hit it as you would on a calm, flat day.' : `It plays like ${plays}${why ? ` ${why}` : ''}. That’s the number to pick a club for.`], more: 'plays' };
    },
  },
  { id: 'why', at: '.sign-plays > span', sentences: true, say: whyWords },
  {
    id: 'wind', at: '.advice-why',
    say: (t) =>
      /forecast/i.test(t)
        ? { name: 'The wind', says: [/^no/i.test(t) ? 'The app has no forecast, because there was no signal to get one.' : 'The forecast for the area, and how old it is. It isn’t a reading at the course, so check it against the trees and the flag.'], more: 'wind' }
        : highWords(t),
  },
  {
    id: 'unmapped', at: '.advice-unmapped',
    say: (t) => ({ name: 'Not mapped here', says: [`Nobody has drawn the ${/: (.+?)\.?$/.exec(t)?.[1] ?? 'whole hole'} on this map, so the app can’t steer you away. There may still be some there, so look before you hit.`], more: 'mapped' }),
  },
  { id: 'missing', at: '.advice-missing:not(.advice-unmapped)', say: missingWords },
  {
    id: 'other-short', at: '.short-other',
    say: () => ({ name: 'Another way to play it', says: ['This shot should cost you about the same. Tap it to see where to land it.'] }),
  },
  {
    id: 'chance', at: '.advice-chance:not(.short-other)',
    say: (t) => {
      if (/^checking/i.test(t)) return { name: 'Checking the hazards', says: ['The app is trying your clubs a few hundred times each, with your usual misses. The club can change when it’s done.'], more: 'why' };
      const [, how, n, what] = /(about|under|over) (\d+)% hit the (green|fairway)/i.exec(t) ?? [];
      const risk = t.split(/\.\s*/).find((s) => /in play|in the way/i.test(s));
      const sure = /(high|medium|low) confidence/i.exec(t)?.[1];
      return {
        name: 'How the shot is likely to go',
        says: [
          n && `Out of 100 shots like this, ${{ about: 'about', under: 'fewer than', over: 'more than' }[how!.toLowerCase()]} ${n} would ${what === 'green' ? 'finish on the green' : 'reach the fairway'}.`,
          risk && `“${risk}” is the trouble you’re most likely to find.`,
          sure || !n ? 'The last part is how sure the app is of the club, not of the shot.' : null,
        ].filter((x) => !!x) as string[],
        more: 'why',
      };
    },
  },
  { id: 'past', at: '.advice-past', say: () => ({ name: 'Another way past the trees', says: ['Trees are in the way, so here’s something else you could do about them. Look at the gap before you choose.'] }) },
  {
    id: 'beside', at: '.advice-near li',
    say: (t) => {
      const [, club, how = ''] = /^(\S+)\s+(.*)$/.exec(t) ?? [];
      return { name: 'Where each club would finish', says: [`Your ${clubOf(club ?? '')} would finish ${/^right on it/.test(how) ? how : `about ${how}`}.`, 'It’s there in case you’d rather hit one more club, or one less.'] };
    },
  },
  {
    id: 'lie', at: '.lie-now',
    say: (t) => {
      const is = Object.entries(LIES).find(([k]) => new RegExp(k, 'i').test(t));
      return { name: 'What your ball is on', says: [is ? `The map says it’s ${lower(t.replace(/\s*Change$/, ''))}: ${is[1]}.` : 'The app can’t tell from the map.', 'If that’s wrong, tap it and pick another. The club changes to suit, and it’s saved with the shot.'] };
    },
  },
  { id: 'side', at: '.short-side', say: () => ({ name: 'The shot from the side', says: ['The solid line is the ball in the air, and the dots are it running along the ground.', 'The small ring is where to land it, and the thick line under it is the green.'] }) },
  {
    id: 'say-it', at: '.say-it',
    say: (t, n) => (/stop/i.test(t) ? { name: 'Stop', says: ['Stops the voice.'] } : { name: 'Say it', says: [n.strict ? 'Reads the distance out loud.' : 'Reads the club and the distance out loud, so you needn’t look.'], more: 'voice' }),
  },
  {
    id: 'change', at: '.advice-top .round-btn:not(.say-it)',
    say: (_, n) =>
      n.strict
        ? { name: 'Club and laser distance', says: ['Say which club you’re hitting, so it’s saved with the shot, or type in a distance from a laser.'] }
        : { name: 'Change this shot', says: ['Change the club, the wind, what your ball is lying on or how firm the ground is, or type in a distance from a laser.', 'It also shows how the app got to its numbers.'], more: 'wind' },
  },
  { id: 'short-far', at: '.short-run > b', say: (t) => ({ name: 'How far', says: [`It’s ${far(t) ?? t} from your ball to the flag.`] }) },
  {
    id: 'short-run', at: '.short-run', sentences: true,
    say: (t) => {
      const [, air, run] = /about (\d+).{0,3} in the air and (\d+)/.exec(t) ?? [];
      if (air) return { name: 'In the air, then along the ground', says: [`The ball should fly about ${air} and then run about ${run}.`, 'How far it runs is an estimate, because it depends on how firm the green is today.'], more: 'estimate' };
      if (/^finishes/i.test(t)) return { name: 'Where it finishes', says: ['It won’t stop right by the flag. This is about how far away it should finish.'], more: 'estimate' };
      return { name: 'Why this shot', says: ['What decided it: the slope, the wind, the ground between you and the green, and what your ball is lying on.'] };
    },
  },
];

/** "To the flag, 3 m up." */
function highWords(t: string): Said {
  const [, n, way] = /(\d+\s?\w+) (up|down)\b/.exec(t) ?? [];
  const to = /ring/i.test(t) ? 'the yellow ring' : /laser/i.test(t) ? 'what you measured with the laser' : 'the flag';
  return n ? { name: 'How far, and how high', says: [`The distance is to ${to}, and it’s ${n.replace(/\s/, '\u00a0')} ${way === 'up' ? 'higher' : 'lower'} than you.`] } : { name: 'What it’s measured to', says: [`The distance is to ${to}.`] };
}
const LASER: Said = { name: 'Laser distance', says: ['You typed this distance in from a laser, so the app uses it in place of its own.'] };

function whyWords(t: string, n: Now): Said {
  const left = far(t);
  if (/^to the ring/i.test(t)) return { name: 'To the ring', says: ['The club and the distance are for the yellow ring on the map, and not the flag.'], more: 'aim' };
  if (/^laser/i.test(t)) return LASER;
  if (/^out of reach/i.test(t)) return { name: 'Out of reach', says: [`No club in your bag gets there from here. This one leaves you about ${left} to the flag.`] };
  if (/^short of trouble/i.test(t)) return { name: 'Short of trouble', says: [`This club stops short of trouble on purpose, such as sand or water. You’d have about ${left} left to the flag.`] };
  if (/^leaves/i.test(t)) return { name: 'What’s left', says: [`After this shot you’d have about ${left} left to the flag.`] };
  if (/^level/i.test(t)) return { name: 'Level', says: [`You and ${goal(n)} are at about the same height, and there’s nothing else to allow for.`], more: 'plays' };
  const all = reasons(t, n);
  return { name: 'Why it plays longer or shorter', says: all.length ? all.slice(0, 3) : ['What the app has allowed for in this shot.'], more: /wind/i.test(t) && all.length === 1 ? 'wind' : 'plays' };
}

function missingWords(t: string): Said {
  const s = t.toLowerCase();
  const says = [
    /no laser heights/.test(s) && 'There’s no good height map of this course, so allow for hills yourself.',
    /no forecast, so wind/.test(s) && 'There’s no forecast, so allow for the wind yourself, or set it with the button beside the club.',
    /temperature/.test(s) && 'The app doesn’t know how warm it is. That changes a shot only a little.',
    /from a forecast/.test(s) && 'The forecast is getting old. It gets a new one when there’s signal.',
    /wind you set/.test(s) && 'You typed the wind in, so the app uses that and not the forecast.',
  ].filter((x) => x !== false);
  return { name: /wind you set/.test(s) && says.length === 1 ? 'The wind you set' : 'What isn’t counted', says: says.length ? says : ['Something the app doesn’t know about this shot, so allow for it yourself.'], more: /wind|forecast/.test(s) ? 'wind' : 'mapped' };
}

/** Under the big words, where those aren't a club. */
const UNDER: [RegExp, Said][] = [
  [/^the gps is off/i, { name: 'Paused', says: ['Nothing is measured or timed until you carry on. It saves the battery as well.'], more: 'battery' }],
  [/^no distances/i, { name: 'No distances', says: ['This hole isn’t on the map, so there’s nothing to measure to.'], more: 'mapped' }],
  [/^hold still/i, { name: 'Hold still', says: ['The GPS finds you sooner if you stand still in the open.'], more: 'gps' }],
  [/^to there/i, { name: 'To there', says: ['How far it is to the spot you tapped on the map, in a straight line.'], more: 'aim' }],
  [/^then \d/i, { name: 'On to the flag', says: ['How far is left to the flag from the spot you tapped.'], more: 'aim' }],
];
const STRIP: Thing[] = [
  { id: 'to-do', at: '.to-do', say: (t) => MESSAGES.find(([is]) => is.test(t))?.[1](t) ?? { name: 'What to do now', says: ['This line always says what to do next. The big button under it does it.'], more: 'mark' } },
  { id: 'strip', at: '.strip-note', say: (t) => /^(?:no laser heights|no forecast|the temperature|no temperature)/i.test(t) ? missingWords(t) : MESSAGES.find(([is]) => is.test(t))?.[1](t) ?? { name: 'A message', says: ['Something about what’s going on now. It goes away by itself.'] } },
  { id: 'strip-button', at: '.round-strip .btn', say: (t) => STRIP_BUTTONS.find(([is]) => is.test(t))?.[1] ?? { name: t, says: ['Does what the words beside it are about.'] } },
];
const STRIP_BUTTONS: [RegExp, Said][] = [
  [/^aim here/i, { name: 'Aim here', says: ['Makes the spot you tapped the place this shot is going to.'], more: 'aim' }],
  [/^my ball is here/i, { name: 'My ball is here', says: ['Puts your ball at the spot you tapped, and measures from there and not from the GPS.'] }],
  [/^stand there/i, { name: 'Stand there', says: ['Moves you to the spot you tapped. Your ball stays where it is.'] }],
  [/^clear/i, { name: 'Clear', says: ['Takes the spot you tapped off the map and brings the club back.'] }],
  [/^score/i, { name: 'Score', says: ['Opens the score for this hole.'] }],
  [/^go to/i, { name: 'Go to the hole', says: ['Moves the app on to that hole.'], more: 'hole' }],
  [/^no$/i, { name: 'No', says: ['Stays on this hole, and stops asking for a while.'], more: 'hole' }],
  [/^change/i, { name: 'Change', says: ['Fixes the shot you just marked, if the club or the lie is wrong.'], more: 'mark' }],
  [/^add club/i, { name: 'Add club', says: ['Says which club you hit, so the app can learn how far it goes.'], more: 'learn' }],
  [/^found/i, { name: 'Found', says: ['You found your first ball, so the provisional one doesn’t count.'], more: 'lost' }],
  [/^lost/i, { name: 'Lost', says: ['Your first ball is lost, so you carry on with the provisional one. The penalty stroke is counted.'], more: 'lost' }],
  [/^get it/i, { name: 'Get it', says: ['Opens the course, so you can put it on this phone again.'], more: 'signal' }],
  [/^(?:turn on|try again|use gps)/i, { name: 'Use the GPS', says: ['Finds you with the GPS, and measures from where you’re standing.'], more: 'why-location' }],
  [/^put it on the map/i, { name: 'Put it on the map', says: ['Lets you tap where your ball is, if the GPS can’t find you.'] }],
  [/^got it/i, { name: 'Got it', says: ['Puts this tip away for good.'] }],
];

const DO: Thing[] = [
  {
    id: 'undo', at: '.round-do .side-btn:first-child', label: true,
    say: (t) => {
      if (/cancel/i.test(t)) return { name: 'Cancel', says: ['Puts nothing on the map and goes back to the hole.'] };
      const last = /^undo (.+)/i.exec(t)?.[1];
      return { name: 'Undo', says: last ? [`Takes back the last thing you did: ${last}.`, 'Tap it again for the one before.'] : ['Takes back the last thing you did. There’s nothing to take back yet.'], more: 'undo' };
    },
  },
  { id: 'score', at: '.round-do .side-btn:last-child', say: () => ({ name: 'Score', says: ['Opens the score for this hole. Put in your strokes and putts when you’re done here.'], more: 'score' }) },
  { id: 'mark', at: '.round-do .mark:not(.holed)', say: (t, n) => markWords(t, n) },
  { id: 'holed', at: '.round-do .holed', say: () => ({ name: 'In the hole', says: ['Tap it when your ball drops. It counts up the shots you marked, asks how many putts if it doesn’t know, and takes you to the next hole.'], more: 'holed' }) },
  { id: 'map-broken', at: '.map-area .map-broken', say: () => ({ name: 'The map stopped', says: ['Only the map is lost. Distances, marking and scoring still work, and you can try the map again.'] }) },
];
function markWords(t: string, n: Now): Said {
  const [, main = t, small = ''] = /^(mark shot \d+|hit it|mark provisional|mark putt(?! here)|finding you…|put ball on map)\s*(.*)$/i.exec(t) ?? [];
  const n1 = /\d+/.exec(main)?.[0];
  const what = /^(?:when|before|shot \d|for shot)/i.test(small) ? '' : bare(small);
  const saved = n1 && what ? `The small words are what gets saved with it: ${lower(what)}.` : '';
  const club = what.split(/,\s*/)[0];
  if (/^hit it/i.test(main)) return { name: 'Hit it', says: [`Hits the ball. It goes where your ${club ? lower(club) : 'club'} would send it, with your usual misses.`, ...(saved ? [saved] : [])], more: 'practise' };
  if (/^mark provisional/i.test(main)) return { name: 'Mark provisional', says: ['Tap it at the ball you’re about to hit in case the first one is lost.', ...(saved ? [saved] : [])], more: 'lost' };
  if (/^put ball on map/i.test(main)) return { name: 'Put ball on map', says: ['There’s no GPS to say where your ball went, so you show the app on the map. Then it knows how far is left.'] };
  if (/^mark putt here/i.test(main)) return { name: 'Mark putt here', says: ['Counts a putt from where you put the dot on the map.'], more: 'mark' };
  if (/^mark putt/i.test(main)) return { name: 'Mark putt', says: ['Counts a putt. Tap it before you hit each one, or don’t mark putts at all: In the hole asks how many there were.'], more: 'holed' };
  if (/^mark shot here/i.test(main)) return { name: 'Mark shot here', says: ['Saves the shot from where you put the dot on the map.'], more: 'mark' };
  if (/^mark shot/i.test(main)) return { name: 'Mark shot', says: ['Tap it at your ball, just before you hit. It counts the shot, and saves where you are and the club.', ...(saved ? [saved] : [])], more: 'mark' };
  if (/^finding you/i.test(main)) return { name: 'Finding you', says: ['The app is waiting for the GPS before it saves the shot.', ...(/map/i.test(small) ? ['Tap it again to put your ball on the map by hand.'] : [])], more: 'gps' };
  if (/^take a drop/i.test(main)) return { name: 'Take a drop', says: ['Your ball went into the water. This adds 1 penalty stroke and puts another ball down beside it.'] };
  if (/^play it again/i.test(main)) return { name: 'Play it again', says: ['Your ball went off the course. This adds 1 penalty stroke, and you hit again from the same place.'] };
  if (/^putt out/i.test(main)) return { name: 'Putt out', says: ['Putts the ball into the hole for you, with about as many putts as you’d take, and fills in the score.'] };
  if (/^go to hole/i.test(main)) return { name: 'On to the next hole', says: [`You’re done here. This takes you to ${lower(bare(t)).replace(/^go to /, '')}.`] };
  if (/^finish/i.test(main)) return { name: 'Finish', says: ['That was the last hole. This ends the round and shows your card.'] };
  if (/^carry on/i.test(main)) return { name: 'Carry on', says: ['Ends your break. The GPS and the clock start again.'] };
  if (/^put it here/i.test(main)) return { name: 'Put it here', says: ['Leaves it where it is on the map now.'] };
  return { name: bare(main), says: [n.practice ? 'The next thing to do in this practice round.' : 'The next thing to do.'] };
}

/** In the order they are read out. Where two are in the same place, the smaller one is what was tapped. */
export const THINGS: Thing[] = [...TOP, ...TOOLS, ...MAP, ...HOLE, ...READING, ...CLUB, ...STRIP, ...DO];
