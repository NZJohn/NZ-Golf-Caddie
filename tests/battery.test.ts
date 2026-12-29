import { afterEach, describe, expect, it, vi } from 'vitest';
import { batteryUse } from '../src/round/battery.ts';
import { isRoundEvent } from '../src/round/check.ts';
import { replay } from '../src/round/replay.ts';
import type { BatteryLevel } from '../src/round/types.ts';
import { BACKUP_VERSION } from '../src/store/backup.ts';
import { aRound, aShot, diary, MINUTE, START } from './round.ts';

const level = (min: number, percent: number, more: Partial<BatteryLevel> = {}): BatteryLevel => ({ at: START + min * MINUTE, percent, by: 'phone', charging: false, ...more });

describe('what a round took out of the battery', () => {
  it('goes from the first level to the last', () => {
    expect(batteryUse([level(0, 90), level(60, 80), level(250, 52)])).toEqual({ used: 38, ms: 250 * MINUTE, chargedMs: 0, typed: false });
  });
  it('says nothing without two of them, or with the phone on charge all the way', () => {
    expect(batteryUse()).toBeNull();
    expect(batteryUse([level(0, 90)])).toBeNull();
    expect(batteryUse([level(0, 90, { charging: true }), level(60, 100, { charging: true })])).toBeNull();
  });
  it('leaves out the time on a power bank, instead of guessing at it', () => {
    const on = [level(0, 60), level(100, 40), level(101, 40, { charging: true }), level(131, 70), level(191, 60)];
    expect(batteryUse(on)).toEqual({ used: 30, ms: 161 * MINUTE, chargedMs: 30 * MINUTE, typed: false });
    // Plugged in and out again while the phone was in the pocket.
    expect(batteryUse([level(0, 50, { by: 'player' }), level(200, 80, { by: 'player' })])).toBeNull();
  });
});

describe('levels kept with a round', () => {
  it('are in the round, and Undo goes past them', () => {
    const { events, add } = diary();
    add({ kind: 'shot', shot: aShot('a') });
    const score = add({ kind: 'score', hole: 'h1', player: 'me', score: { strokes: 4, putts: 2, penalties: 0, pickedUp: false } });
    add({ kind: 'battery', percent: 80, by: 'phone', charging: false });
    add({ kind: 'goto', hole: 'h2', why: 'auto' });
    const s = replay(aRound(), events);
    expect(s.battery).toMatchObject([{ percent: 80, by: 'phone', charging: false }]);
    expect(s.lastEvent?.id).toBe(score);
    // Taking the score back still takes back the move it led to.
    add({ kind: 'undo', event: score });
    expect(replay(aRound(), events).hole).toBe('h1');
  });
  it('are only taken from a backup when they are levels', () => {
    const e = { id: 'x', roundId: 'r1', n: 1, at: START, kind: 'battery', percent: 80, by: 'player' };
    expect(isRoundEvent(e)).toBe(true);
    // An older app doesn't know them, and has to say that it needs an update, not that the file is damaged.
    expect(BACKUP_VERSION).toBeGreaterThanOrEqual(5);
    for (const bad of [{ percent: 101 }, { percent: '80' }, { by: 'someone' }, { charging: 'yes' }]) expect(isRoundEvent({ ...e, ...bad })).toBe(false);
  });
});

describe('the GPS having a rest', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const phone = async () => {
    vi.useFakeTimers({ now: START });
    vi.resetModules();
    const ears = new Map<string, () => void>();
    const hears = { addEventListener: (k: string, f: () => void) => void ears.set(k, f), removeEventListener: (k: string) => void ears.delete(k) };
    const watches = new Map<number, PositionCallback>();
    let id = 0;
    const doc = { ...hears, hidden: false };
    vi.stubGlobal('window', { ...hears, setInterval, clearInterval, setTimeout, clearTimeout });
    vi.stubGlobal('document', doc);
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('navigator', {
      userAgent: '', permissions: { query: async () => ({ state: 'granted', addEventListener: () => undefined }) },
      geolocation: { watchPosition: (ok: PositionCallback) => (watches.set(++id, ok), id), clearWatch: (n: number) => watches.delete(n) },
    });
    const gps = await import('../src/ui/gps.ts');
    let m = 0;
    /** Walks on for so many seconds, with a reading each second that the GPS is on. */
    const walk = (seconds: number, speed = 1.4) => {
      for (let i = 0; i < seconds; i++) {
        vi.advanceTimersByTime(1000);
        m += speed;
        for (const ok of [...watches.values()]) ok({ timestamp: Date.now(), coords: { latitude: -44.69 + m / 111_132, longitude: 169.14, accuracy: 4, speed: null } } as GeolocationPosition);
      }
    };
    const stops = [gps.watchGps(() => undefined)];
    await vi.advanceTimersByTimeAsync(0);
    return { gps, watches, walk, stops, ears, doc, on: () => watches.size > 0 };
  };
  /** Until it rests. */
  const rests = (p: { walk: (s: number) => void; on: () => boolean }): boolean => {
    for (let i = 0; i < 40 && p.on(); i++) p.walk(1);
    return !p.on();
  };

  it('never happens unless a screen says that there is room for it', async () => {
    const p = await phone();
    expect(rests(p)).toBe(false);
    p.gps.restGps(() => 0);
    expect(rests(p)).toBe(false);
  });
  it('ends by itself within seconds, and at once when the screen is touched or a spot is marked', async () => {
    const p = await phone();
    const stop = p.gps.restGps(() => 200);
    expect(rests(p)).toBe(true);
    p.walk(7);
    expect(p.gps.gpsNow().old).toBe(false);
    expect(rests(p)).toBe(true);
    p.ears.get('pointerdown')!();
    expect(p.on()).toBe(true);
    expect(p.gps.gpsNow().catching).toBe(true);
    p.walk(2);
    expect(p.gps.gpsNow().catching).toBe(false);
    p.walk(8);
    expect(p.on()).toBe(true); // still in their hand
    expect(rests(p)).toBe(true);
    void p.gps.markHere().catch(() => undefined);
    expect(p.on()).toBe(true);
    p.walk(6);
    expect(p.on()).toBe(true);
    stop();
  });
  it('ends when the screen that let it goes away', async () => {
    const p = await phone();
    const stop = p.gps.restGps(() => 200);
    expect(rests(p)).toBe(true);
    stop();
    expect(p.on()).toBe(true);
    expect(rests(p)).toBe(false);
  });
  it('leaves the GPS off in the background, and on when the app is back', async () => {
    const p = await phone();
    p.gps.restGps(() => 200);
    expect(rests(p)).toBe(true);
    p.doc.hidden = true;
    p.ears.get('visibilitychange')!();
    p.walk(20);
    expect(p.on()).toBe(false);
    p.doc.hidden = false;
    p.ears.get('visibilitychange')!();
    expect(p.on()).toBe(true);
    p.walk(5);
    expect(p.on()).toBe(true);
  });
  it('is over 5 seconds after a touch as far as marking goes, even when the phone stays silent', async () => {
    const p = await phone();
    p.gps.restGps(() => 200);
    expect(rests(p)).toBe(true);
    p.ears.get('pointerdown')!();
    vi.advanceTimersByTime(7000);
    expect(p.gps.gpsNow().catching).toBe(false);
  });
});
