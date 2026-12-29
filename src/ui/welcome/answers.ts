/** Plain answers to what someone is likely to ask, on the course or at home. Pure. */

export interface Answer {
  id: string;
  question: string;
  /** One paragraph each. Words between stars are names on the screen. */
  says: string[];
  /** Other words people might look for it with. */
  also: string;
}

export const ANSWERS: [title: string, answers: Answer[]][] = [
  [
    'Playing a hole',
    [
      {
        id: 'mark',
        question: 'How do I mark a shot?',
        says: [
          'Stand at your ball and tap *Mark shot* before you hit it. That counts the shot and saves the place. How far it went is measured when you mark the next one.',
          'Hit a different club? Tap *Change* straight after. Forgot one? Tap *Menu*, *Shots on this hole*, then *Add a shot I forgot*.',
        ],
        also: 'marking save ball club wrong forgotten missed distance length',
      },
      {
        id: 'holed',
        question: 'The ball is in the hole. What now?',
        says: [
          'Tap *In the hole*. It’s beside *Mark putt* once your ball is on the green. The app adds up the shots you marked and says what it counted. If it can’t tell how many putts you had, it asks.',
          'Then *Save, next hole*. You needn’t mark putts at all. Did a long one go straight in? Tap *Menu*, *It went in*.',
        ],
        also: 'finish hole in holed out putt putts sunk done next score gimme chip in',
      },
      {
        id: 'flag',
        question: 'How do I move the flag?',
        says: ['Tap *Flag* beside the map. Pick front, middle or back, or tap *Put it on the map* and put it where you see it.'],
        also: 'pin hole position moving green',
      },
      {
        id: 'aim',
        question: 'How do I aim somewhere else?',
        says: ['Tap the spot on the map, then *Aim here*. The same tap shows how far it is to there, and from there to the flag.'],
        also: 'target line lay up measure distance bunker map',
      },
      {
        id: 'map',
        question: 'Can I make the map bigger?',
        says: [
          'It starts big. If the green panel is over most of it, tap *Bigger map* on the panel, or drag the panel down.',
          'Tap *More*, or drag the panel up, for the front and back of the green, the wind and other clubs. The app remembers which you like.',
        ],
        also: 'larger big full screen small panel board size zoom hide shrink normal',
      },
      {
        id: 'explain',
        question: 'What does this number or button mean?',
        says: ['On the hole you’re playing, tap *?*, then tap whatever you want to know about, on the panel or the map. Nothing you tap changes your round until you tap *Done*.'],
        also: 'question mark explain explained meaning symbol icon sign screen what mean',
      },
      {
        id: 'undo',
        question: 'I tapped the wrong thing',
        says: ['Tap *Undo*. It takes back the last thing you did, and you can tap it again for the one before. *Put back* brings it back.'],
        also: 'mistake accident delete remove redo',
      },
      {
        id: 'hole',
        question: 'It’s on the wrong hole',
        says: ['Tap the big hole number and pick the right one. The app only changes hole by itself once the hole has your score. When it isn’t sure, it asks.'],
        also: 'change next skip number',
      },
      {
        id: 'lost',
        question: 'I lost my ball, or need a drop',
        says: ['Tap *Menu*. *Look for a ball* starts the 3 minutes, *Hit a provisional ball* is for playing another one first, and *Penalty or drop* adds the stroke.', 'Then mark your next shot from where you drop.'],
        also: 'penalty provisional water out of bounds unplayable lost search',
      },
      {
        id: 'score',
        question: 'How do I fix a score?',
        says: ['Tap *Score* for the hole you’re on. For any other hole, tap *Menu*, *Scorecard*, then the hole. After the round, open it from the Play list.'],
        also: 'change card putts edit wrong strokes',
      },
      {
        id: 'finish',
        question: 'How do I finish, or stop early?',
        says: ['Tap *Menu*, *Finish the round*. Holes with no score are listed there, and you can leave them empty. To get rid of a round, open it from the Play list and tap *Delete this round*.'],
        also: 'end stop early quit give up nine holes delete remove last summary',
      },
      {
        id: 'lock',
        question: 'Can I put my phone away between shots?',
        says: ['Yes. The app keeps the screen on if your phone lets it, because a locked phone gets no GPS. If you do lock it, unlock it at your ball and give it a few seconds to find you.'],
        also: 'screen off sleep pocket dark locked awake',
      },
      {
        id: 'battery',
        question: 'Will my battery last?',
        says: [
          'GPS and a bright screen use a lot. Start with a full battery, and bring a power bank for 18 holes. *Menu*, *Pause the round* turns the GPS off while you stop for a break.',
          '*Save battery*, in *Settings*, dims the map until you touch it and rests the GPS between shots. On *Auto* it starts by itself when the battery gets low, if your browser says how full it is.',
        ],
        also: 'power flat charge low bank save dim map dark percent',
      },
    ],
  ],
  [
    'GPS and signal',
    [
      {
        id: 'gps',
        question: 'The GPS is poor, or in the wrong place',
        says: [
          'The figure after *From you*, such as ±5 m, is how far out it could be. Trees, banks and buildings make it worse. Stand still in the open for a few seconds.',
          'Still wrong? Tap *Menu*, then *Put my ball on the map*. You can play a whole round that way.',
        ],
        also: 'location accuracy jumping wrong position rough bad poor finding',
      },
      {
        id: 'location',
        question: 'Location is turned off',
        says: [
          '*iPhone:* open the phone’s Settings, Privacy & Security, Location Services, Safari Websites, and choose While Using the App. Close this app fully and open it again.',
          '*Android:* hold your finger on the app’s icon, tap App info, Permissions, Location, and allow it. In a browser, tap the sign to the left of the address instead, then Permissions.',
        ],
        also: 'gps permission allow denied blocked not working',
      },
      {
        id: 'why-location',
        question: 'Why does it want my location?',
        says: ['To measure from where you stand, and to find the courses near you. It only asks after you tap something that needs it. Your position stays on your phone.', 'If you say no, you can still put your ball on the map by hand.'],
        also: 'gps permission private ask tracking',
      },
      {
        id: 'signal',
        question: 'Does it work with no signal?',
        says: [
          'Yes, once the course is on your phone. Do that at home: *Courses*, your course, *Download*. To check, look in *Settings*, *Phone check*.',
          'Only the wind forecast needs a signal. Without one, type the wind in with *Club, wind* under *More*.',
        ],
        also: 'offline reception internet data download mobile no signal coverage',
      },
    ],
  ],
  [
    'What it tells you',
    [
      {
        id: 'plays',
        question: 'What does “plays” mean?',
        says: ['How far the shot feels, once the climb, the wind, the air and your lie are counted. Hit the club you’d hit that far on a calm, flat day.'],
        also: 'plays like distance adjusted height elevation wind slope',
      },
      {
        id: 'estimate',
        question: 'What is an estimate?',
        says: [
          'Our guess, and not something anyone measured. Distances you haven’t typed in, how far a ball rolls, part swings, how much your shots scatter and what a poor lie does all start as guesses, and say so.',
          'Type in or confirm a distance under *My bag* and its mark goes.',
        ],
        also: 'guess estimated approximate about confirm accurate orange',
      },
      {
        id: 'why',
        question: 'Why did it pick that club?',
        says: ['It tries each club a few hundred times with your usual misses, and picks the one that should take you the fewest strokes. Tap the line under the club that says how many hit the green or the fairway to see why.', 'To take more risk or less, go to *Settings*, *Caddie*.'],
        also: 'choose choice advice wrong safe aggressive strategy percent chance',
      },
      {
        id: 'mapped',
        question: 'What does “not mapped” mean?',
        says: ['Nobody has drawn it on the map yet. It doesn’t mean there’s nothing there, so look before you hit.', 'To add it, open the course and tap *Fix the map*.'],
        also: 'bunkers water trees missing map wrong fix edit par stroke index',
      },
      {
        id: 'units',
        question: 'Can I have yards?',
        says: ['Yes. In *Settings*, change *Distances in*. Everything you’ve put in changes over with it.'],
        also: 'metres meters units feet imperial metric',
      },
      {
        id: 'wind',
        question: 'Where does the wind come from?',
        says: ['A forecast for the area, not a reading at the course, and trees and hills can shelter a hole. If it feels different, change it with *Club, wind* under *More*.'],
        also: 'weather forecast gust rain temperature change',
      },
      {
        id: 'learn',
        question: 'Does it learn how far I hit?',
        says: ['Yes, from the shots you mark. Once a club has enough good ones, *My bag* asks if you want its distance changed. Nothing changes until you say yes. *My bag*, *Range* does the same at a driving range.'],
        also: 'distances own shots change bag range practice learning',
      },
      {
        id: 'left',
        question: 'I play left-handed',
        says: ['Turn on *I play left-handed* in *Settings*, *Player and bag*. A draw then goes left to right, and side slopes are said your way round. “Left” and “right” are always as you look at the target.'],
        also: 'lefty left-handed hand draw fade shape',
      },
    ],
  ],
  [
    'Rules',
    [
      {
        id: 'competition',
        question: 'What is competition mode?',
        says: [
          'The Rules of Golf allow distances, but not help with height, the club or the line. Turn on *Competition round* when you start, and the app hides everything the Rules don’t allow until you finish. It can’t be turned off part way.',
          'Check the local rules first. A committee can ban distance devices completely.',
        ],
        also: 'rules tournament legal allowed club day hidden locked rangefinder',
      },
      {
        id: 'handicap',
        question: 'Is my handicap official?',
        says: ['No. The app works out your strokes from the index you type in, to keep the score. It doesn’t send anything to Golf New Zealand or your club.'],
        also: 'index strokes slope rating official golf new zealand',
      },
    ],
  ],
  [
    'Your phone',
    [
      {
        id: 'backup',
        question: 'How do I keep my rounds safe?',
        says: [
          'Your clubs and rounds are only on this phone. After a round, go to *Settings*, *Backup*, *Save a backup*, and keep the file somewhere else, such as in an email to yourself.',
          'On a new phone, open the app and tap *Load a backup*. Nothing you already have is lost.',
          'Had to start clean? What you had is put aside under *Settings*, *Backup*, and you can bring it back.',
        ],
        also: 'back up restore lost gone new phone copy move transfer save export start clean aside',
      },
      {
        id: 'leaves',
        question: 'What leaves my phone?',
        says: [
          'Nothing you put in, unless you share it or save a file. There’s no sign-in and no tracking.',
          'The app and its courses come from its website. For the wind, it asks Open-Meteo about the course’s place, to about a kilometre, and never about yours. If you add your own LINZ key, LINZ sends the photos for the part of the map you look at. As with any website, those three can see your phone’s internet address.',
          'The voice is one that’s on your phone. If you pick one that uses the internet, its maker is sent the words it says.',
        ],
        also: 'privacy private data send tracking account leave internet share password sign login',
      },
      {
        id: 'install',
        question: 'How do I put it on my home screen?',
        says: [],
        also: 'install add app icon iphone android safari chrome',
      },
      {
        id: 'update',
        question: 'What is “A new version is ready”?',
        says: ['The app has been improved. Save a backup, then tap *Update*. Your clubs and rounds stay. Between rounds is best, and it waits until you’re ready.'],
        also: 'upgrade version new update',
      },
      {
        id: 'sun',
        question: 'I can’t read it in the sun',
        says: ['Turn your phone’s brightness right up. Then go to *Settings*, *Screen* and pick *Bright sun*.'],
        also: 'bright dark theme colours glare screen see outdoor',
      },
      {
        id: 'missing',
        question: 'My course isn’t in the list',
        says: ['Only South Island courses are in the app so far. Try the town, or part of the club’s name.'],
        also: 'add course find search north island missing club not there',
      },
      {
        id: 'voice',
        question: 'Can it talk to me?',
        says: ['Yes. Turn on *Voice* in *Settings*, *Voice and vibration*, and a *Say it* button shows on the hole you’re playing. *Speak without a tap* has it speak by itself once you’ve stopped at your ball.'],
        also: 'voice speak speech say aloud sound vibrate vibration buzz headphones hear quiet',
      },
      {
        id: 'practise',
        question: 'Can I try it at home?',
        says: ['Yes. Tap *Play*, then *Practise from a chair*. Tap *Hit it* and the ball goes where your clubs would send it. Nothing counts in your real rounds.'],
        also: 'practice simulator sofa test pretend learn',
      },
      {
        id: 'mate',
        question: 'Can a mate use my phone?',
        says: ['Give them a bag of their own: *Settings*, *Player and bag*, *Add another bag*. To keep their score in your round, tap *Add a player* before you start.'],
        also: 'friend second player lend bag two people',
      },
    ],
  ],
];

const bare = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f’']/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
/** Small words are in every answer, so they only count when there is nothing else to go by. */
const SMALL = new Set(['a', 'an', 'the', 'i', 'it', 'its', 'is', 'my', 'me', 'do', 'does', 'did', 'to', 'of', 'on', 'in', 'how', 'can', 'what', 'and', 'or', 'for', 'at', 'when', 'with', 'be', 'are', 'im']);

/** The answers that hold every word typed, each of them perhaps only begun. Those with them in the question come first. */
export function findAnswers(text: string): Answer[] {
  const all = bare(text.trim() === '?' ? 'question mark' : text);
  const words = all.filter((w) => !SMALL.has(w));
  const wanted = words.length ? words : all;
  if (!wanted.length) return [];
  const score = (a: Answer): number => {
    const places = [bare(a.question), bare(a.also), bare(a.says.join(' '))];
    const found = wanted.map((w) => places.findIndex((p) => p.some((x) => x.startsWith(w) || (x.length > 3 && w.startsWith(x)))));
    return found.includes(-1) ? Infinity : found.reduce((s, p) => s + p, 0);
  };
  return ANSWERS.flatMap(([, list]) => list)
    .map((a) => ({ a, at: score(a) }))
    .filter((x) => x.at < Infinity)
    .sort((x, y) => x.at - y.at)
    .map((x) => x.a);
}
