/** A round of golf: how it was set up, and everything that has happened in it since. */
import type { Gender, Scorecard } from '../course/mine.ts';
import type { LngLat } from '../geo/geo.ts';
import type { SwingSize } from '../caddie/calibrate.ts';

export const FORMATS = ['stroke', 'stableford', 'match', 'skins', 'ambrose'] as const;
export type Format = (typeof FORMATS)[number];

export const LIES = ['tee', 'fairway', 'lightRough', 'heavyRough', 'fairwayBunker', 'greensideBunker', 'bare', 'trees', 'green'] as const;
export type Lie = (typeof LIES)[number];

export interface Player {
  id: string;
  name: string;
  /** The person holding the phone. Only their shots are followed. */
  me: boolean;
  gender: Gender;
  /** Which of the round's `cards` they play from. Null when the course has none. */
  cardId: string | null;
  handicapIndex: number | null;
  /** Strokes they get over 18 holes. Unofficial. Null means they play without one. */
  courseHandicap: number | null;
}

/** One hole as it is played. A nine played twice has every hole here twice. */
export interface RoundHole {
  /** The hole's map id, with "@2" added the second time round. */
  key: string;
  holeId: string;
  lap: 1 | 2;
  /** As printed on the card, so 10 to 18 the second time round if the card says so. */
  number: number;
}

/** Kept as it was on the day, so a card changed later doesn't change a round already played. */
export interface Round {
  id: string;
  courseId: string;
  courseName: string;
  /** In the order they are played, starting from the first tee played from. */
  holes: RoundHole[];
  /** The person holding the phone comes first. */
  players: Player[];
  cards: Scorecard[];
  format: Format;
  /** Whether handicaps count. */
  net: boolean;
  bagId: string | null;
  /** Rule 4.3a. Set at the start and can't be turned off until the round is over. */
  competition: boolean;
  /** What competition mode took away, in words, written down as the round started. */
  hidden?: string[];
  /** Played from a chair with a pretend position. Kept out of every statistic. */
  practice: boolean;
  startedAt: number;
  /** Copied here from the events, so a list of rounds needn't read them all. */
  finishedAt: number | null;
  updatedAt: number;
}

export interface Wind {
  kmh: number;
  /** Where it comes from, by the compass. */
  fromDeg: number;
  source: 'forecast' | 'player';
}

export interface Shot {
  id: string;
  /** Key of the hole. */
  hole: string;
  from: LngLat;
  /** How far out the position could be. Null when it was placed on the map. */
  accuracyM: number | null;
  lie: Lie | null;
  /** On the green by the map, but so near its edge that the GPS can't tell a putt from a chip. Only the player can say. */
  edge?: boolean;
  clubId: string | null;
  /** As it was called that day, in case the club has since gone. */
  clubName: string | null;
  size: SwingSize | null;
  target: LngLat | null;
  /** What the app suggested, to compare later. Null in a competition, where it suggests nothing. */
  advised: { clubId: string; size: SwingSize; playsLikeM: number | null } | null;
  wind: Wind | null;
  tempC: number | null;
  /** Where it finished, if that was marked by itself. Otherwise it finished where the next one starts. */
  end: LngLat | null;
  /** Hit in case the first one is lost. Counts only if it is kept. */
  provisional: boolean;
  /** A ball that hasn't been used after all, such as the first when the provisional is kept. */
  dead: boolean;
  at: number;
}

export type PenaltyKind = 'lost' | 'outOfBounds' | 'water' | 'unplayable' | 'other';

export interface HoleScore {
  /** Every stroke, penalties included. Null when they picked up. */
  strokes: number | null;
  putts: number | null;
  penalties: number;
  pickedUp: boolean;
}

export type PinPlace = { where: 'front' | 'middle' | 'back' } | { where: 'placed'; at: LngLat };

/** Each tap adds one of these and changes none that are there. That is what makes a flat battery harmless. */
export type EventBody =
  /** `after` puts a forgotten shot in its place: the shot it follows, or null for the first on the hole. Left out, it is the newest. */
  | { kind: 'shot'; shot: Shot; after?: string | null }
  | { kind: 'shotChange'; shot: string; change: Partial<Omit<Shot, 'id'>> }
  | { kind: 'shotDelete'; shot: string }
  /** 'lost' and 'outOfBounds' are for stroke and distance. With a provisional down, that ball is then in play, as in the Rules.
      `shot` says which ball it was. Left out, it is the last one hit there.
      Once saved, the place is in `place`, because every event keeps its time in `at`. */
  | { kind: 'penalty'; hole: string; why: PenaltyKind; strokes: number; at: LngLat | null; place?: LngLat | null; shot?: string }
  /** The provisional ball is in play now ('keep', which brings its penalty stroke), or the first was found ('leave'). */
  | { kind: 'provisional'; hole: string; use: 'keep' | 'leave' }
  /** Null takes a score back off. */
  | { kind: 'score'; hole: string; player: string; score: HoleScore | null }
  /** 'skip' also says the hole won't be played. */
  | { kind: 'goto'; hole: string; why: 'auto' | 'player' | 'skip' }
  | { kind: 'pin'; hole: string; pin: PinPlace }
  | { kind: 'wind'; wind: Wind | null }
  | { kind: 'note'; hole: string; text: string }
  | { kind: 'setup'; change: Partial<Pick<Round, 'players' | 'cards' | 'format' | 'net'>> }
  | { kind: 'pause' }
  | { kind: 'resume' }
  | { kind: 'finish' }
  /** How full the battery is, 0 to 100. `charging` is left out when only the player says. */
  | { kind: 'battery'; percent: number; by: 'phone' | 'player'; charging?: boolean }
  /** Takes back one earlier event. Undoing an undo brings it back. */
  | { kind: 'undo'; event: string };
export type RoundEvent = EventBody & {
  id: string;
  roundId: string;
  /** 1, 2, 3… in the order they happened. The clock can jump, so it isn't used for this. */
  n: number;
  at: number;
};

export interface BatteryLevel {
  at: number;
  percent: number;
  by: 'phone' | 'player';
  charging: boolean;
}

/** Everything the events add up to. */
export interface RoundState {
  /** Setup with later changes. */
  round: Round;
  /** Key of the hole being played. */
  hole: string;
  /** In order. Deleted ones are gone, dead ones are here. A provisional that was kept is no longer marked as one. */
  shots: Shot[];
  /** `event` is what to undo to take it off. `after` is the shot it followed. */
  penalties: { hole: string; why: PenaltyKind; strokes: number; at: LngLat | null; event: string; after?: string | null }[];
  /** Player's id, then hole's key. */
  scores: Record<string, Record<string, HoleScore>>;
  skipped: string[];
  pins: Record<string, PinPlace>;
  /** Set by the player, and used instead of the forecast. */
  wind: Wind | null;
  notes: Record<string, string>;
  paused: boolean;
  finished: boolean;
  /** Milliseconds spent paused. */
  pausedMs: number;
  /** Which hole was being played from when, for the pace of play. Starts with the start of the round. */
  moves?: { hole: string; at: number }[];
  /** `to` is null while still paused. */
  pauses?: { from: number; to: number | null }[];
  /** How full the battery was, as the round went on. */
  battery?: BatteryLevel[];
  /** What Undo would take back now. */
  lastEvent: RoundEvent | null;
}
