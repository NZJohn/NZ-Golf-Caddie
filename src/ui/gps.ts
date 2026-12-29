import { useSyncExternalStore } from 'react';
import { averageSpot, freshness, isRough, positionFilter, type Fix, type Position, type Reading } from '../course/fix.ts';
import { distanceM } from '../geo/geo.ts';
import { rester } from '../round/rest.ts';
import { isInstalled, isIPhone } from './phone.ts';

export type { Fix } from '../course/fix.ts';

export interface Gps {
  /** Averaged while the player stands still. Null until there is one worth showing. */
  fix: Fix | null;
  /** Fit to show, such as when location is turned off. */
  problem: string | null;
  /** Location is turned off for this app. Only the player can change that, and `problem` says where. */
  blocked: boolean;
  /** Looking, with nothing to show yet. */
  finding: boolean;
  /** Nothing new for a while, so `fix` is where the player was. */
  old: boolean;
  still: boolean;
  /** The screen was touched while the GPS had a rest. For a second or two, `fix` is from before it. */
  catching?: boolean;
}

/** Nothing new for this long and a position is called old. */
const OLD_MS = 30_000;
/** Phones go quiet when they lie still, and iPhones sometimes after the app was in the background. Then ask again. */
const QUIET_MS = 10_000;
const FIND_MS = 20_000;
/** A phone that hasn't settled this long after a touch has to be taken at its last word. */
const CATCH_MS = 5000;
const OPTIONS: PositionOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: FIND_MS };

const OFF: Gps = { fix: null, problem: null, blocked: false, finding: false, old: false, still: true };
const NOT_YET = 'No position yet. It works best outside with a clear view of the sky. If nothing comes, check that Location is on in your phone’s settings.';

const turnedOff = (): string =>
  isIPhone()
    ? 'Location is turned off for this app. On your iPhone, open Settings, Privacy & Security, Location Services, Safari Websites and choose While Using the App. Then close this app fully and open it again.'
    : isInstalled()
      ? 'Location is turned off for this app. Hold your finger on the app’s icon, tap App info, Permissions, Location, and allow it.'
      : 'Location is turned off for this page. Tap the icon beside the web address, then Permissions, and allow Location.';

/** Why location can't work here at all, or null if it can. */
const cannot = (): string | null =>
  !isSecureContext ? 'Location only works when the web address starts with https.' : !navigator.geolocation ? 'This browser has no location service. Try Safari on an iPhone or Chrome on Android.' : null;

// ---- One GPS watch for the whole app ----

let gps: Gps = OFF;
const screens = new Set<() => void>();
const readings = new Set<(r: Reading) => void>();
const positions = new Set<(p: Position) => void>();
const failures = new Set<(problem: string) => void>();
const filter = positionFilter();
const isFresh = freshness();
let watch: number | null = null;
let timer = 0;
let heard = 0;
let began = 0;
/** Says how far they can go before every reading counts. Null while no screen lets the GPS rest. */
let resting: ((p: Position) => number) | null = null;
let rest = rester();
/** When the rest it is having is over. 0 while it is on. */
let restUntil = 0;
/** Readings to wait for after a touch. The first one after a rest isn't much to mark a shot by, unless it says that they haven't moved. */
let owed = 0;
let touchedAt = 0;

const needed = (): boolean => screens.size + readings.size > 0;
function show(next: Partial<Gps>): void {
  gps = { ...gps, ...next };
  for (const f of screens) f();
}

function take({ coords, timestamp }: GeolocationPosition): void {
  if (watch === null) return;
  heard = Date.now();
  setAllowed('yes');
  const r: Reading = { at: [coords.longitude, coords.latitude], accuracyM: coords.accuracy, time: timestamp, speed: coords.speed };
  if (!isFresh(r, heard)) return;
  for (const f of readings) f(r);
  const use = resting ? rest.use(r, heard) : 'add';
  if (use === 'rough') return;
  const p = use === 'same' ? filter.stay(r.time) : filter.add(r);
  if (p?.time !== r.time) return; // it didn't fit, so there's nothing new to show
  for (const f of positions) f({ ...p, time: heard });
  lieDown(r, p);
  // Drawing takes battery, so the place only changes by an amount someone could see.
  const was = gps.fix;
  owed = use === 'same' ? 0 : owed - 1;
  const same = was && distanceM(p.at, was.at) < 0.5 && Math.abs(p.accuracyM - was.accuracyM) < 1;
  if (same && !gps.old && !gps.problem && !gps.catching && p.still === gps.still && heard - was.time < QUIET_MS) return;
  // Stamped with the phone's own clock, so its age comes out right even when that clock is wrong.
  const fix = same ? { ...was, time: heard } : { at: p.at, accuracyM: p.accuracyM, time: heard };
  show({ fix, still: p.still, problem: null, blocked: false, finding: false, old: false, catching: !!gps.catching && owed > 0 });
}

/** Has the GPS rest for a few seconds, if nobody could notice. */
function lieDown(r: Reading, p: Position): void {
  if (!resting || readings.size) return;
  const ms = rest.heard(r, p, heard, resting(p));
  if (!ms || watch === null) return;
  navigator.geolocation.clearWatch(watch);
  watch = null;
  restUntil = heard + ms;
}
function getUp(): void {
  if (!restUntil) return;
  restUntil = 0;
  heard = Date.now();
  watch = begin();
}
/** Someone has the phone in their hand, so it has to be right, and right now. */
function touched(): void {
  rest.wake(Date.now());
  if (!restUntil) return;
  getUp();
  owed = 2;
  touchedAt = Date.now();
  show({ catching: true });
}

function fail(e: GeolocationPositionError): void {
  if (watch === null) return;
  if (e.code === e.PERMISSION_DENIED) {
    stop();
    setAllowed('no');
    filter.reset();
    const problem = turnedOff();
    show({ ...OFF, problem, blocked: true });
    for (const f of failures) f(problem);
    return;
  }
  setAllowed('yes'); // the time a phone gets to answer only starts once the player has
  if (!gps.fix) show({ problem: NOT_YET });
}

const begin = (): number => navigator.geolocation.watchPosition(take, fail, OPTIONS);
/** Nudges a phone that has gone quiet. Asking for one more reading doesn't work: Chrome waits for the watch to say something first. */
function again(): void {
  if (watch === null || allowed !== 'yes') return; // not while the phone's question is still up
  navigator.geolocation.clearWatch(watch);
  watch = begin();
}
function start(): void {
  if (restUntil) return getUp();
  if (watch !== null || !needed() || document.hidden) return;
  const problem = cannot();
  if (problem) {
    show({ ...OFF, problem });
    for (const f of failures) f(problem);
    return;
  }
  // Coming back after a while, where they were is no guide to where they are.
  if (gps.fix && Date.now() - gps.fix.time > 2 * 60_000) {
    filter.reset();
    gps = OFF;
  }
  if (gps.fix && Date.now() - gps.fix.time > OLD_MS) show({ old: true });
  heard = began = Date.now();
  watch = begin();
  if (!gps.fix) show({ problem: null, blocked: false, finding: true });
  timer = window.setInterval(check, 1000);
  void askAllowed();
}
function stop(): void {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null;
  restUntil = 0;
  clearInterval(timer);
  // Whatever was waiting for the next reading has to do with the last one: the phone is going back into the pocket.
  if (gps.catching) show({ catching: false });
}
function check(): void {
  const now = Date.now();
  if (allowed !== 'yes') began = now;
  if (restUntil && now >= restUntil - 500) getUp();
  if (watch !== null && now - heard >= QUIET_MS && (now - heard) % QUIET_MS < 1000) again();
  if (gps.catching && now - touchedAt > CATCH_MS) show({ catching: false });
  if (gps.fix && !gps.old && now - gps.fix.time > OLD_MS) show({ old: true });
  if (!gps.fix && !gps.problem && now - began > FIND_MS) show({ problem: NOT_YET });
}

/** The next screen often wants it too, so wait a moment before letting go. */
const letGo = (): number => window.setTimeout(() => !needed() && stop(), 1000);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return stop();
  // After a no, don't put the question again by ourselves. If they have since allowed it, carry on.
  if (gps.blocked) void askAllowed().then((a) => a === 'yes' && start());
  else start();
  rest.wake(Date.now());
});

const listen = (f: () => void) => {
  if (!screens.size) gps = gps.blocked ? OFF : gps;
  screens.add(f);
  start();
  return () => {
    screens.delete(f);
    letGo();
  };
};
const never = () => () => {};
/** The same without React: turns the GPS on until what it returns is called. */
export const watchGps = listen;
export const gpsNow = (): Gps => gps;

/**
 * Where the phone is, while `on` is true. Turning it off stops the GPS and saves battery. The first time, the phone asks the player.
 * With `practice` it is where `pretend` last put the player, and the real GPS stays off. Pass `round.practice`: a real
 * round then never reads a pretend position, even if one was left behind.
 */
export function useGps(on: boolean, practice = false): Gps {
  return useSyncExternalStore(on ? (practice ? listenPretend : listen) : never, () => (on ? (practice ? pretended : gps) : OFF));
}

/**
 * Lets the GPS rest between readings, going by how far `rule` says they can go from each position, until what this returns is called.
 * Only a screen that knows the course and where the ball should be can say when that is safe. Nothing rests while a spot is being marked.
 */
export function restGps(rule: NonNullable<typeof resting>): () => void {
  resting = rule;
  rest = rester();
  rest.wake(Date.now());
  for (const e of ['pointerdown', 'keydown'] as const) window.addEventListener(e, touched, true);
  return () => {
    if (resting !== rule) return;
    resting = null;
    for (const e of ['pointerdown', 'keydown'] as const) window.removeEventListener(e, touched, true);
    getUp();
  };
}

/**
 * Every position while a screen has the GPS on, about one a second unless it is having a rest. `useGps` leaves out the ones too close together to be worth
 * drawing, and a screen busy drawing misses some, so what adds up evidence over time listens here. Doesn't turn the GPS on.
 */
export function onPosition(f: (p: Position) => void): () => void {
  positions.add(f);
  return () => void positions.delete(f);
}

// ---- Practising from a chair ----

let pretended: Gps = OFF;
const chairs = new Set<() => void>();
const listenPretend = (f: () => void) => {
  chairs.add(f);
  return () => void chairs.delete(f);
};
/** Puts the player somewhere in a practice round, `still` or on the way. Null takes them off the course. It isn't saved, so a reload clears it. */
export function pretend(fix: Fix | null, still = true): void {
  pretended = fix ? { ...OFF, fix, still } : OFF;
  for (const f of chairs) f();
}

// ---- Standing on a spot to mark it ----

export const MARK_MS = 9000;
export interface MarkOptions {
  /** `part` runs from 0 to 1. `soFar` has the accuracy to show meanwhile. */
  onProgress?: (part: number, soFar: Fix | null) => void;
  /** Aborting rejects with an AbortError. */
  signal?: AbortSignal;
}

/**
 * Stand still for about nine seconds and average the readings into one spot, for marking a tee or
 * a green. Check `roughWarning` on the result. Rejects with words fit to show.
 */
export function markHere({ onProgress, signal }: MarkOptions = {}): Promise<Fix> {
  return new Promise((resolve, reject) => {
    const got: Reading[] = [];
    let from = 0;
    let started = Date.now();
    /** Also after the app was in the background, when they may have walked on. */
    const startOver = () => {
      got.length = 0;
      from = 0;
      started = Date.now();
    };
    const finish = (done: () => void) => {
      readings.delete(onReading);
      failures.delete(onFailure);
      document.removeEventListener('visibilitychange', startOver);
      clearInterval(tick);
      signal?.removeEventListener('abort', onAbort);
      letGo();
      done();
    };
    const onAbort = () => finish(() => reject(new DOMException('Stopped', 'AbortError')));
    const onFailure = (problem: string) => finish(() => reject(new Error(problem)));
    const onReading = (r: Reading) => {
      if (got.at(-1)?.time === r.time) return;
      from ||= Date.now();
      got.push(r);
    };
    const tick = window.setInterval(() => {
      const now = Date.now();
      const spot = averageSpot(got);
      if (!from) {
        onProgress?.(0, null);
        if (document.hidden || allowed !== 'yes') started = now;
        else if (now - started > FIND_MS) onFailure(NOT_YET);
        else if ((now - started) % 5000 < 250) again(); // a phone lying still may have nothing new to say
        return;
      }
      const part = Math.min(1, (now - from) / MARK_MS);
      onProgress?.(part, spot?.fix ?? null);
      if (part < 1) return;
      if (!spot || spot.moved) onFailure('You were moving. Stand still on the spot and try again.');
      else finish(() => resolve({ ...spot.fix, time: now }));
    }, 250);
    if (signal?.aborted) return onAbort();
    signal?.addEventListener('abort', onAbort);
    readings.add(onReading);
    failures.add(onFailure);
    document.addEventListener('visibilitychange', startOver);
    const running = watch !== null;
    start();
    if (running) again();
  });
}

/** What to say beside a position too rough to mark with, or null when it's good. */
export const roughWarning = (f: Fix): string | null =>
  isRough(f) ? `This could be ${Math.round(f.accuracyM)}\u00a0m out. Wait for a better signal, or place it on the photo.` : null;

// ---- Permission, without asking for it ----

/** `ask` means the phone will put the question to the player, so wait until they tap something. */
export type Allowed = 'checking' | 'yes' | 'ask' | 'no';
let allowed: Allowed = 'checking';
const waiting = new Set<() => void>();
function setAllowed(next: Allowed): Allowed {
  if (next !== allowed) {
    allowed = next;
    for (const f of waiting) f();
  }
  return next;
}
const read = ({ state }: PermissionStatus): Allowed =>
  // An iPhone can say "prompt" even while it is letting this app have readings.
  state === 'prompt' && allowed === 'yes' ? 'yes' : setAllowed(state === 'granted' ? 'yes' : state === 'denied' ? 'no' : 'ask');
let status: PermissionStatus | null = null;
async function askAllowed(): Promise<Allowed> {
  if (cannot()) return setAllowed('no');
  try {
    const now = await navigator.permissions.query({ name: 'geolocation' });
    // Kept, because a status nobody holds on to stops sending its news.
    if (!status) (status = now).addEventListener('change', () => read(status!));
    return read(now);
  } catch {
    return allowed === 'checking' ? setAllowed('ask') : allowed; // an older iPhone can't say without asking
  }
}
// Outside the hook, so that a new answer doesn't lead to asking all over again.
const hearAllowed = (f: () => void) => {
  waiting.add(f);
  void askAllowed();
  const back = () => void (document.hidden || askAllowed()); // they may have been to the phone's settings
  document.addEventListener('visibilitychange', back);
  return () => {
    waiting.delete(f);
    document.removeEventListener('visibilitychange', back);
  };
};
/** Whether location is allowed. Never puts the question to the player. */
export const useLocationAllowed = (): Allowed => useSyncExternalStore(hearAllowed, () => allowed);
