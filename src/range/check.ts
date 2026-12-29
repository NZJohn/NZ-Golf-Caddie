/** Strict checks on range sessions that come from a file, like those in ../course/check.ts. */
import type { SwingSize } from '../caddie/calibrate.ts';
import { isNumber, isObject, isText, list, MAX_ID, MAX_NAME, orNull } from '../course/check.ts';
import type { RangeSession, RangeShot, Side } from './types.ts';

const SIZES: Record<SwingSize, true> = { full: true, threeQuarter: true, half: true };
const SIDES: Record<Side, true> = { left: true, straight: true, right: true };
const oneOf = (v: unknown, all: object): boolean => typeof v === 'string' && Object.hasOwn(all, v);

/** Wide limits: turning away something this app did save would make the whole backup unreadable. */
export const isRangeShot = (v: unknown): v is RangeShot =>
  isObject(v) && isText(v.id, MAX_ID) && isNumber(v.at) && isText(v.clubId, MAX_ID) && isText(v.clubName, MAX_NAME, 0) && oneOf(v.size, SIZES) &&
  isNumber(v.carryM, 0, 1000) && orNull(v.rightM, (n) => isNumber(n, -1000, 1000)) && (v.side === undefined || oneOf(v.side, SIDES)) && typeof v.mishit === 'boolean';

export const isRangeSession = (v: unknown): v is RangeSession =>
  isObject(v) && isText(v.id, MAX_ID) && isText(v.bagId, MAX_ID) && isNumber(v.startedAt) && orNull(v.finishedAt, isNumber) && isNumber(v.ballShare, 0, 0.9) &&
  orNull(v.tempC, (n) => isNumber(n, -60, 70)) && orNull(v.altitudeM, (n) => isNumber(n, -500, 9000)) &&
  orNull(v.wind, (w) => isObject(w) && isNumber(w.helpKmh, -500, 500) && isNumber(w.acrossKmh, -500, 500)) &&
  isText(v.note, 100_000, 0) && list(v.shots, 0, 20_000, isRangeShot) && new Set((v.shots as RangeShot[]).map((s) => s.id)).size === (v.shots as []).length &&
  isNumber(v.updatedAt) && (v.detailsAt === undefined || isNumber(v.detailsAt)) && (v.removed === undefined || list(v.removed, 0, 50_000, (x) => isText(x, MAX_ID)));
