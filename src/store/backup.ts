import { DEFAULT_SETTINGS, type Bag, type Club, type Settings } from '../bag/model.ts';

export const BACKUP_APP = 'nz-golf-caddie';
export const BACKUP_VERSION = 1;

export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  bags: Bag[];
  clubs: Club[];
  settings: Settings;
}

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown, min = -Infinity, max = Infinity): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const oneOf = <T>(v: unknown, list: readonly T[]): v is T => list.includes(v as T);
const isDistance = (v: unknown): boolean => v === null || (isObject(v) && isNumber(v.metres, 0, 500) && typeof v.estimate === 'boolean');

const isBag = (v: unknown): v is Bag =>
  isObject(v) && isText(v.id) && isText(v.name) && (v.handicap === null || isNumber(v.handicap, -20, 60)) &&
  isNumber(v.measuredTempC, -40, 60) && isNumber(v.measuredAltitudeM, -500, 5000) && isNumber(v.updatedAt);

const isMonitor = (v: unknown): boolean =>
  v === null ||
  (isObject(v) &&
    ([['ballSpeedMph', 250], ['launchDeg', 90], ['spinRpm', 20000]] as const).every(([k, max]) => v[k] === null || v[k] === undefined || isNumber(v[k], 0, max)));

const isClub = (v: unknown): v is Club =>
  isObject(v) && isText(v.id) && isText(v.bagId) && isText(v.name) && isNumber(v.order) && isNumber(v.loft, 0, 90) &&
  oneOf(v.kind, ['driver', 'wood', 'hybrid', 'iron', 'wedge', 'putter']) &&
  oneOf(v.trajectory, ['low', 'normal', 'high']) && oneOf(v.shape, ['straight', 'draw', 'fade']) &&
  oneOf(v.miss, ['none', 'left', 'right', 'short', 'long']) &&
  isDistance(v.carry) && isDistance(v.threeQuarter) && isDistance(v.half) && (v.total === null || isNumber(v.total, 0, 600)) &&
  typeof v.offGround === 'boolean' && typeof v.fromRough === 'boolean' && typeof v.enabled === 'boolean' &&
  isMonitor(v.monitor) && isNumber(v.updatedAt);

/** Settings are only comforts, so an odd value falls back to the usual one and doesn't stop the clubs loading. */
function readSettings(v: unknown): Settings {
  const s = isObject(v) ? v : {};
  return {
    id: 'app',
    activeBagId: isText(s.activeBagId) ? s.activeBagId : null,
    units: oneOf(s.units, ['metres', 'yards'] as const) ? s.units : DEFAULT_SETTINGS.units,
    theme: oneOf(s.theme, ['auto', 'light', 'dark', 'outdoor'] as const) ? s.theme : DEFAULT_SETTINGS.theme,
    windGrowsWithHeight: s.windGrowsWithHeight === true,
    lastBackupAt: isNumber(s.lastBackupAt) ? s.lastBackupAt : null,
    courseLook: oneOf(s.courseLook, ['photo', 'drawn'] as const) ? s.courseLook : DEFAULT_SETTINGS.courseLook,
    linzKey: null,
  };
}

/** Reads a backup file, or throws a message fit to show the player. Nothing is saved until all of it checks out. */
export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file isn’t a backup from this app.');
  }
  if (!isObject(data) || data.app !== BACKUP_APP) throw new Error('That file isn’t a backup from this app.');
  if (!isNumber(data.version, 1)) throw new Error('That backup is damaged, so nothing was imported.');
  if (data.version > BACKUP_VERSION) {
    throw new Error('That backup is from a newer version of the app. Update the app, then try again.');
  }
  const { bags, clubs } = data;
  if (!Array.isArray(bags) || !Array.isArray(clubs) || !bags.every(isBag) || !clubs.every(isClub)) {
    throw new Error('That backup is damaged, so nothing was imported.');
  }
  const ids = new Set(bags.map((b) => b.id));
  if (!clubs.every((c) => ids.has(c.bagId))) throw new Error('That backup is damaged, so nothing was imported.');
  return { ...(data as unknown as Backup), settings: readSettings(data.settings) };
}

/** Records to write: anything new, and anything newer than what is already here. */
export function newerOnly<T extends { id: string; updatedAt: number }>(here: T[], incoming: T[]): T[] {
  const have = new Map(here.map((r) => [r.id, r.updatedAt]));
  return incoming.filter((r) => (have.get(r.id) ?? -Infinity) < r.updatedAt);
}

/** The newer record wins, except that a guess never replaces a distance the player confirmed. */
export function mergeClub(a: Club, b: Club): Club {
  const [old, latest] = b.updatedAt > a.updatedAt ? [a, b] : [b, a];
  const keep = (k: 'carry' | 'threeQuarter' | 'half'): Club['carry'] =>
    latest[k]?.estimate && old[k] && !old[k].estimate ? old[k] : latest[k];
  return { ...latest, carry: keep('carry'), threeQuarter: keep('threeQuarter'), half: keep('half') };
}
