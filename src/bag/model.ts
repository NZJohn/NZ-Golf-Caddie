import type { StrokesTable, Strategy } from '../caddie/caddie.ts';
import type { SwingSize } from '../caddie/calibrate.ts';
import type { LieChanges } from '../caddie/lies.ts';
import type { ClubKind, LaunchMonitor, Trajectory } from '../flight/clubs.ts';
import type { Firmness } from '../flight/roll.ts';
import type { LearnedSpread } from '../stats/learn.ts';

export type BagKind = ClubKind | 'putter';
export type Shape = 'straight' | 'draw' | 'fade';
export type Miss = 'none' | 'left' | 'right' | 'short' | 'long';

/** A distance and whether the player has confirmed it. Estimates must look like estimates on screen. */
export interface Distance {
  metres: number;
  estimate: boolean;
}

export interface Club {
  id: string;
  bagId: string;
  order: number;
  kind: BagKind;
  name: string;
  loft: number;
  carry: Distance | null;
  /** Carry plus roll on normal fairway. Null uses an estimated roll. */
  total: number | null;
  trajectory: Trajectory;
  shape: Shape;
  miss: Miss;
  /** Driver only: willing to hit it without a tee. */
  offGround: boolean;
  fromRough: boolean;
  /** Part swings the player uses, by carry. Missing means not used. */
  threeQuarter: Distance | null;
  half: Distance | null;
  monitor: LaunchMonitor | null;
  /** When the player last put in or confirmed a distance, by swing. Shots from before that don't argue with it: it may be another club by now. */
  setAt?: Partial<Record<SwingSize, number>> | undefined;
  /** What the player's own shots say about how it scatters, for the caddie. Worked out each time the app opens, and never saved with the club. */
  scatter?: LearnedSpread | undefined;
  enabled: boolean;
  updatedAt: number;
}

/** One player's clubs. A second bag can be for wet weather or for a mate. */
export interface Bag {
  id: string;
  name: string;
  handicap: number | null;
  /** Missing means right-handed, or that nobody has said. */
  leftHanded?: boolean;
  /** The conditions the distances were measured in. */
  measuredTempC: number;
  measuredAltitudeM: number;
  updatedAt: number;
}

/** Reading out what the board says. */
export interface VoiceSettings {
  on: boolean;
  /** Speaks without a tap, once they have stopped at the ball. */
  itself: boolean;
  /** The voice picked, as `voiceId` in ../ui/speaker.ts names it. Null for the best of the phone's own. */
  pick: string | null;
  speed: 'slow' | 'normal' | 'fast';
}
export interface Settings {
  id: 'app';
  activeBagId: string | null;
  units: 'metres' | 'yards';
  theme: 'auto' | 'light' | 'dark' | 'outdoor';
  windGrowsWithHeight: boolean;
  lastBackupAt: number | null;
  courseLook: 'photo' | 'drawn';
  /** The player's own LINZ Basemaps key. It stays on this phone and is left out of backups. */
  linzKey: string | null;
  /** When it was pasted in. They run out after 90 days. */
  linzKeyAt: number | null;
  /** What LINZ last said about it. Null if it hasn't been asked. */
  linzKeyState: 'ok' | 'expired' | 'wrong' | null;
  /** What each lie does to a shot, where the player changed our estimates. */
  lies?: LieChanges;
  /** How the course is running. Normal if they haven't said. */
  firmness?: Firmness;
  /** How much risk the caddie takes. Normal if they haven't said. */
  strategy?: Strategy;
  /** Average strokes from each place, where the player changed our estimates. */
  strokes?: StrokesTable | null;
  /** What the player likes to have left after a lay-up, metres. */
  favouriteM?: number | null;
  /** The handicap that "Where you lose shots" is held against. Their own if they haven't said. */
  targetHandicap?: number | null;
  /** The names on a picture of a scorecard: what they call themselves, and whether the others' are shown. */
  onPicture?: { me: string; others: boolean };
  /** When they said no to a change that their shots suggested, by club and swing: see `swingKey` in ../stats/learn.ts. */
  noChange?: Record<string, number>;
  /** Off if they haven't said. */
  voice?: VoiceSettings;
  /** Whether the phone shakes when a shot is marked. It does if they haven't said. */
  buzz?: boolean;
  /** Whether a round does less, for the battery's sake. 'auto' if they haven't said: only while the phone says that it is low. */
  saveBattery?: 'auto' | 'on' | 'off';
}

/** The way a shape curves, in a right-hander's words: a draw from right to left. A left-hander's goes the other way. */
export const curveOf = (shape: Shape, leftHanded = false): Shape => (!leftHanded || shape === 'straight' ? shape : shape === 'draw' ? 'fade' : 'draw');

export const DEFAULT_SETTINGS: Settings = {
  id: 'app',
  activeBagId: null,
  units: 'metres',
  theme: 'auto',
  windGrowsWithHeight: false,
  lastBackupAt: null,
  courseLook: 'photo',
  linzKey: null,
  linzKeyAt: null,
  linzKeyState: null,
};

export const MAX_CLUBS = 14;

export interface CatalogueClub {
  key: string;
  kind: BagKind;
  name: string;
  short: string;
  loft: number;
  /** In the starting set most people carry. */
  common?: true;
}

export const CATALOGUE: CatalogueClub[] = [
  { key: 'driver', kind: 'driver', name: 'Driver', short: 'D', loft: 10.5, common: true },
  { key: '3w', kind: 'wood', name: '3-wood', short: '3w', loft: 15, common: true },
  { key: '5w', kind: 'wood', name: '5-wood', short: '5w', loft: 18 },
  { key: '7w', kind: 'wood', name: '7-wood', short: '7w', loft: 21 },
  { key: '3h', kind: 'hybrid', name: '3-hybrid', short: '3h', loft: 20 },
  { key: '4h', kind: 'hybrid', name: '4-hybrid', short: '4h', loft: 23, common: true },
  { key: '5h', kind: 'hybrid', name: '5-hybrid', short: '5h', loft: 26 },
  { key: '3i', kind: 'iron', name: '3-iron', short: '3i', loft: 21 },
  { key: '4i', kind: 'iron', name: '4-iron', short: '4i', loft: 24 },
  { key: '5i', kind: 'iron', name: '5-iron', short: '5i', loft: 27, common: true },
  { key: '6i', kind: 'iron', name: '6-iron', short: '6i', loft: 30.5, common: true },
  { key: '7i', kind: 'iron', name: '7-iron', short: '7i', loft: 34, common: true },
  { key: '8i', kind: 'iron', name: '8-iron', short: '8i', loft: 38, common: true },
  { key: '9i', kind: 'iron', name: '9-iron', short: '9i', loft: 42, common: true },
  { key: 'pw', kind: 'wedge', name: 'Pitching wedge', short: 'PW', loft: 46, common: true },
  { key: 'gw', kind: 'wedge', name: 'Gap wedge', short: 'GW', loft: 50, common: true },
  { key: 'sw', kind: 'wedge', name: 'Sand wedge', short: 'SW', loft: 55, common: true },
  { key: 'lw', kind: 'wedge', name: 'Lob wedge', short: 'LW', loft: 60 },
  { key: 'putter', kind: 'putter', name: 'Putter', short: 'P', loft: 4, common: true },
];

/** Label for charts, where there is no room for a full name. */
export function shortName(club: Pick<Club, 'name'>): string {
  const known = CATALOGUE.find((c) => c.name === club.name);
  if (known) return known.short;
  return club.name.length <= 4 ? club.name : club.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 3);
}

/** Clubs where a part swing makes sense to offer. */
export const usesPartSwings = (c: Pick<Club, 'kind' | 'loft'>): boolean => c.kind === 'wedge' || (c.kind === 'iron' && c.loft >= 37);

export function newClub(bagId: string, from: CatalogueClub, order: number, id: string, now: number): Club {
  return {
    id,
    bagId,
    order,
    kind: from.kind,
    name: from.name,
    loft: from.loft,
    carry: null,
    total: null,
    trajectory: 'normal',
    shape: 'straight',
    miss: 'none',
    offGround: from.kind !== 'driver',
    fromRough: from.kind !== 'driver' && from.kind !== 'wood',
    threeQuarter: null,
    half: null,
    monitor: null,
    enabled: true,
    updatedAt: now,
  };
}
