import { describe, expect, it } from 'vitest';
import { layers } from '../src/ui/map/drawn.ts';
import { inOrder, nothing, sayDrawn, sortOf, SORTS, type Drawn } from '../src/ui/play/explain/ground.ts';
import { MESSAGES } from '../src/ui/play/explain/messages.ts';
import { because, clubOf, THINGS, type Now, type Said } from '../src/ui/play/explain/things.ts';
import { ANSWERS } from '../src/ui/welcome/answers.ts';

const now = (over: Partial<Now> = {}): Now => ({ strict: false, practice: false, measuring: false, photo: true, board: '', ...over });
const say = (id: string, text: string, n: Partial<Now> = {}): Said => THINGS.find((t) => t.id === id)!.say(text, now(n));
const all = (s: Said): string => s.says.join(' ');

describe('what is on the board', () => {
  const board = '3-wood Full swing. Aim 5\u00a0m right. 263\u00a0m, plays 249 To the ring. Short of trouble, leaves about 56\u00a0m. Downhill 1\u00a0m and downwind from the right. About 35% hit the fairway. Trees in the way. Medium confidence in the club.';
  it('says how far it is, what it plays like and why', () => {
    expect(all(say('plays', '263\u00a0m, plays 249', { board }))).toBe('263\u00a0m is how far it is to the yellow ring. It plays like 249 because it’s downhill and the wind helps. That’s the number to pick a club for.');
    expect(all(say('plays', '128\u00a0m, plays 141', { board: 'To the flag Uphill 6\u00a0m, into the wind and from heavy rough.' }))).toContain('It plays like 141 because it’s uphill, the wind is against you and you’re in the rough.');
    expect(all(say('plays', '128\u00a0m', { board: '' }))).toBe('128\u00a0m is how far it is to the flag.');
    expect(all(say('plays', '128\u00a0m, plays 128', { board: 'Level.' }))).toContain('It plays the same');
  });
  it('explains each kind of reason', () => {
    const why = (t: string, n: Partial<Now> = { board: t }) => all(say('why', t, n));
    expect(why('Downhill 1\u00a0m and downwind from the right.')).toBe('The flag is 1\u00a0m lower than you, so the ball goes a bit further. The wind is behind you, and from the right, so the ball goes further.');
    expect(why('Uphill 6\u00a0yd, across from the left and off a side slope.')).toMatch(/6\u00a0yd higher than you.*from the left pushes the ball.*standing on a slope/);
    expect(why('Short of trouble, leaves about 56\u00a0m.')).toContain('about 56\u00a0m left');
    expect(why('Out of reach, leaves about 40\u00a0m.')).toContain('about 40\u00a0m to the flag');
    for (const t of ['Into the wind.', 'From light rough.', 'Out of sand.', 'Off bare ground.', 'Under trees.', 'In heavy, cold air.', 'In warm or thin air.', 'Off an uphill lie.', 'Level.']) {
      expect(why(t), t).not.toMatch(/What the app has allowed for/);
      expect(t === 'Level.' || because(t), t).toBeTruthy();
    }
  });
  it('explains the aim, the chances and the clubs either side', () => {
    expect(all(say('land-words', 'Aim 5\u00a0m right.', { board }))).toContain('Point 5\u00a0m to the right of the yellow ring');
    expect(all(say('land-words', 'Aim straight at it.'))).toContain('straight at the flag');
    const chance = say('chance', 'About 35% hit the fairway. Trees in the way. Medium confidence in the club.');
    expect(chance.says).toEqual(['Out of 100 shots like this, about 35 would reach the fairway.', '“Trees in the way” is the trouble you’re most likely to find.', 'The last part is how sure the app is of the club, not of the shot.']);
    expect(all(say('chance', 'Under 5% hit the green. High confidence in the club.'))).toContain('fewer than 5 would finish on the green');
    expect(all(say('beside', '8i 9\u00a0m short'))).toContain('Your 8-iron would finish about 9\u00a0m short.');
    expect(all(say('beside', '7i right on it'))).toContain('Your 7-iron would finish right on it.');
    expect(all(say('wind', 'To the flag, 3\u00a0m up.'))).toBe('The distance is to the flag, and it’s 3\u00a0m higher than you.');
    expect(['D', '3w', '4h', '7i', 'PW', 'Old'].map(clubOf)).toEqual(['driver', '3-wood', '4-hybrid', '7-iron', 'pitching wedge', 'Old']);
    expect(all(say('unmapped', 'Not mapped here: water and trees.'))).toContain('Nobody has drawn the water and trees on this map');
  });
  it('explains the big button in each of its states', () => {
    const seen = ['Hit it 3-wood', 'Mark shot 2 7-iron, light rough', 'Mark shot 3 when you’re at your ball', 'Mark provisional Driver', 'Mark shot here', 'Mark putt shot 4', 'Mark putt here', 'Put ball on map for shot 2', 'Finding you… One moment', 'Finding you… Tap again to use the map', 'Take a drop', 'Play it again', 'Putt out', 'Go to hole 5', 'Finish the round', 'Carry on', 'Put it here'].map((t) => say('mark', t));
    expect(new Set(seen.map((s) => s.name)).size).toBe(seen.length - 2); // Mark shot and Finding you are there twice
    expect(all(seen[0]!)).toBe('Hits the ball. It goes where your 3-wood would send it, with your usual misses.');
    expect(all(seen[1]!)).toContain('saved with it: 7-iron, light rough');
    expect(all(seen[2]!)).not.toContain('small words');
    expect(all(seen[13]!)).toContain('takes you to hole 5');
    expect(all(say('holed', 'In the hole finish hole 1'))).toContain('asks how many putts');
  });
  it('explains the figures and where they are from', () => {
    expect(say('figure', 'Front 301 m').name).toBe('Front of the green');
    expect(all(say('figure', 'Back 323 m'))).toContain('323\u00a0m to the far edge');
    expect(all(say('from', 'From you (±3\u00a0m)'))).toContain('±3\u00a0m is how far out');
    expect(say('from', 'From the tee').name).toBe('From the tee');
    expect(all(say('next', 'Chip 56'))).toContain('about 56');
    expect(all(say('gets', 'You get 1 stroke'))).toContain('gives you 1 stroke on');
  });
});

describe('the small board', () => {
  it('explains the one distance, the lie and what stands in place of a club', () => {
    expect(all(say('brief-far', 'To the flag 135 m'))).toContain('It’s 135\u00a0m to the flag');
    expect(all(say('brief-far', 'To the flag Under 1 m'))).toContain('under 1\u00a0m to the flag');
    expect(all(say('brief-far', 'To the ring 180 m'))).toContain('the yellow ring');
    expect(all(say('brief-far', 'Score 5'))).toContain('You took 5');
    expect(all(say('lie', 'On the fairway Change'))).toContain('The map says it’s on the fairway: the short, mown grass');
    expect(all(say('lie', 'What’s it on? Choose'))).toContain('can’t tell');
    for (const big of ['Paused', 'In the hole', 'Picked up', 'Skipped', 'Hole 3', 'Your ball', 'The flag', 'That shot', 'Putt', 'Chip or pitch', 'Bunker shot', 'No club']) expect(say('club', big).name, big).not.toBe('The club to hit');
  });
});

describe('the messages above the button', () => {
  it.each([
    ['Tap Hit it, and see where the ball goes.', 'What to do now'], ['Ball on the tee? Tap Mark shot, then hit.', 'What to do now'], ['At your ball? Tap Mark shot, then hit.', 'What to do now'], ['Hit it, then walk to your ball.', 'What to do now'], ['Putt until it drops, then tap In the hole.', 'What to do now'], ['You look to be on hole 5.', 'Another hole'],
    ['Hole 4 has no score yet.', 'No score yet'], ['Hole 4 is done. Now walk to the 5th tee.', 'This hole is done'], ['You skipped hole 4. Now walk to the 5th tee.', 'You skipped this hole'], ['Shot 2 saved: 7-iron from the fairway. The one before went 180\u00a0m.', 'Your shot is saved'],
    ['This phone looks full. Your round is safe so far, but free some space soon.', 'This phone looks full'], ['Is the first ball found?', 'Is the first ball found?'], ['This course isn’t on this phone any more, so there are no distances.', 'The course is missing'],
    ['Hole 4 isn’t on the map. You can still mark shots and keep score.', 'This hole isn’t on the map'], ['Finding you…', 'Finding you'], ['Hit it. Then show the app where your ball is.', 'What to do now'], ['Turn on location for distances from where you stand.', 'Location is off'],
    ['Location is off for this app, so put your ball on the map by hand.', 'Location is off'], ['You’re 12\u00a0km from the course. Distances are from the tee.', 'You’re not at the course'], ['No GPS for a while. Distances are from where you were.', 'No GPS'],
    ['GPS is rough here: up to 30\u00a0m out.', 'GPS is rough'], ['Walk to the tee. It’s 40\u00a0m, to your left.', 'The way to the tee'], ['At this pace you finish about 6:10 pm. The sun sets at 5:20 pm.', 'Running out of light'], ['Screen may turn off: set auto-lock to never.', 'The screen may turn off'],
    ['Your note: aim at the pine', 'Your note'], ['150\u00a0m from your last shot.', 'From your last shot'], ['Your ball was put on the map by hand.', 'Your ball is where you put it'], ['Tap the green where the flag is, or drag the flag there.', 'What to do now'],
    ['Tap where your ball is, or drag the dot there.', 'What to do now'], ['About on pace, 1 h 10 min so far. Done about 4:35 pm.', 'Your pace'], ['Tap any spot on the map to see how far it is.', 'A tip'], ['New here? Tap ? and then anything, to see what it means.', 'A tip'], ['Wind not right? Open More, and tap Club, wind.', 'A tip'], ['Lost ball, penalty or a break? Tap Menu.', 'A tip'],
  ])('“%s”', (text, name) => expect(say('strip', text).name).toBe(name));
  it('each has words of its own', () => expect(MESSAGES.length).toBeGreaterThan(20));
});

describe('the map', () => {
  it('has words for everything it draws', () => {
    for (const look of ['photo', 'drawn'] as const) {
      for (const l of layers({ look, theme: 'light', hole: 'h1' })) {
        if (l.type === 'background') continue;
        // Every kind the layer's filter asks for.
        const kinds = JSON.stringify(('filter' in l && l.filter) || '').match(/"(?:tee|green|fairway|bunker|rough|scrub|water|water_hazard|lateral_water_hazard|stream|wood|tree_row|tree|building|clubhouse|path|cart_track|driving_range|out_of_bounds|boundary|hole|centre|number|shore)"/g) ?? [];
        for (const kind of new Set(kinds.map((k) => k.slice(1, -1)))) {
          const d = sortOf(l.id, { kind, hole: 'h1', label: '4' }, 'h1');
          expect(d, `${l.id} ${kind}`).not.toBeNull();
          expect(sayDrawn(d!, now({ photo: look === 'photo' })).says.length, `${l.id} ${kind}`).toBeGreaterThan(0);
        }
      }
    }
    for (const id of ['me-0', 'aim-1', 'plan-1', 'trail-0', 'finishes-0']) expect(sortOf(id, { on: false }, null), id).not.toBeNull();
    expect(Object.values(SORTS).filter((s) => s === null)).toHaveLength(2);
  });
  it('gives what is on top first, and each thing once', () => {
    const d = (sort: Drawn['sort']): Drawn => ({ sort });
    expect(inOrder([d('fairway'), d('finishes'), d('bunker'), d('bunker'), d('line')]).map((x) => x.sort)).toEqual(['line', 'bunker', 'finishes', 'fairway']);
    expect(inOrder([{ sort: 'number', hole: '4' }, { sort: 'number', hole: '11' }])).toHaveLength(2);
  });
  it('says kindly when there is nothing', () => {
    expect(all(nothing(now()))).toMatch(/^What you see here is the photo\. Nobody has drawn/);
    expect(all(nothing(now({ photo: false })))).toMatch(/^Nobody has drawn/);
  });
});

describe('all of it', () => {
  it('points only to answers that are in Help', () => {
    const ids = new Set(ANSWERS.flatMap(([, list]) => list.map((a) => a.id)));
    const texts = ['x', 'Par 4', 'Par not known', 'Index 3', '318 m', 'From the tee', 'On to the flag 120 m', 'Finding you…', 'laser distance', 'No forecast.', 'Lost', 'Found', '¾ swing', 'wind you set'];
    for (const t of THINGS) for (const text of texts) for (const strict of [true, false]) {
      const s = t.say(text, now({ strict }));
      expect(s.name, `${t.id} “${text}”`).toBeTruthy();
      expect(s.says.length, `${t.id} “${text}”`).toBeGreaterThan(0);
      expect(s.says.length, `${t.id} “${text}”`).toBeLessThan(4);
      expect(`${s.name} ${all(s)}`, t.id).not.toMatch(/undefined|null|NaN/);
      if (s.more) expect(ids, `${t.id} → ${s.more}`).toContain(s.more);
    }
  });
});
