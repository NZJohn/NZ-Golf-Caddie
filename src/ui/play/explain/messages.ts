/** What each message on the line above the big button means. Pure. The first that fits is used. */
import type { Said } from './things.ts';

const as =
  (name: string, says: string, more?: string) =>
  (): Said => ({ name, says: [says], ...(more && { more }) });

export const MESSAGES: [RegExp, (text: string) => Said][] = [
  [/^tap hit it/i, as('What to do now', 'Hit it hits the ball for you, and then you see where it went.', 'practise')],
  [/^tap mark shot/i, as('What to do now', 'Mark shot saves where you hit from. The app works out how far each shot went from the marks.', 'mark')],
  [/^(?:about on pace|.+ (?:behind|ahead)), .+ so far/i, (t) => ({ name: 'Your pace', says: ['How long you’ve been going, against the usual time for these holes.', ...(/done about/i.test(t) ? ['The last part is about when you’d finish if you carry on like this.'] : [])] })],
  [/^you look to be on hole/i, as('Another hole', 'The GPS has you nearer another hole than the one on the screen. The app asks first, and doesn’t change it by itself.', 'hole')],
  [/no score yet/i, as('No score yet', 'You’ve left this hole, and it has no score. Put one in now, while you remember it.', 'score')],
  [/^you have a score/i, as('This hole is done', 'It has your score, so you can move on to the next one.', 'hole')],
  [/ saved: /, (t) => ({ name: 'Your shot is saved', says: ['What was saved when you marked it. If any of it is wrong, use the button beside it.', ...(/went/.test(t) ? ['It also says how far the shot before it went, from one mark to the next.'] : [])], more: 'mark' })],
  [/phone looks full/i, as('This phone looks full', 'There’s hardly any room left to save things in. Delete a few photos or videos soon.', 'backup')],
  [/first ball found/i, as('Is the first ball found?', 'You hit a provisional ball. Say what happened to the first one, so the right one counts.', 'lost')],
  [/isn’t on this phone/i, as('The course is missing', 'Without the course there’s nothing to measure to. Everything you’ve marked and scored is still here.', 'signal')],
  [/isn’t on the map/i, as('This hole isn’t on the map', 'Nobody has drawn this hole, so there are no distances for it.', 'mapped')],
  [/^finding you/i, as('Finding you', 'The GPS is working out where you are. It’s quicker out in the open.', 'gps')],
  [/^where is your ball/i, as('Where is your ball?', 'The app needs to know where your ball is to say how far is left.', 'gps')],
  [/^(?:location is off|turn on location)/i, as('Location is off', 'With it on, the distances are from where you’re standing. Without it, you can put your ball on the map by hand.', 'why-location')],
  [/from the course/i, as('You’re not at the course', 'You’re too far away for the GPS to be any use, so the distances are from somewhere on the hole.')],
  [/^no gps/i, as('No GPS', 'The app hasn’t had a position for a while, so the distances may be old.', 'gps')],
  [/^gps is rough/i, as('GPS is rough', 'It isn’t sure where you are just now, so take the distances with a pinch of salt.', 'gps')],
  [/^the tee is/i, as('The way to the tee', 'How far it is to the next tee, and which way to walk from the way you’re going now.')],
  [/sun sets/i, as('Running out of light', 'At this pace it’ll be getting dark before you finish.')],
  [/^screen may turn off/i, as('The screen may turn off', 'A phone that locks itself stops the GPS. There’s more about it under the three dots.', 'lock')],
  [/^your note/i, as('Your note', 'What you wrote about this hole. To change it, tap the three dots.')],
  [/from your last shot/i, (t) => ({ name: 'From your last shot', says: [`You’re ${/^\S+/.exec(t.replace(/\s(?=m\b|yd\b)/, '\u00a0'))![0]} from where you hit your last one. That’s how far it went, if you’re at your ball.`] })],
  [/put on the map by hand/i, as('Your ball is where you put it', 'The distances are from there, and not from where you’re standing.')],
  [/^tap (?:the green|where)/i, as('What to do now', 'Tap the map, or drag what’s on it to the right spot. Then tap the big button.')],
  [/tap |wind not right/i, as('A tip', 'Something worth knowing for someone new. Each one comes up once.')],
];
