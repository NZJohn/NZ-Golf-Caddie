/** Works out where a round has got to by going through everything that happened in it. Pure. */
import type { HoleScore, Round, RoundEvent, RoundState, Shot } from './types.ts';

/** What an event did, kept while going through them so that Undo can find it. */
interface Entry {
  event: RoundEvent;
  on: boolean;
  /** For an undo that worked: what it switched off. */
  took: Entry[];
}

const isAuto = (e: RoundEvent): boolean => e.kind === 'goto' && e.why === 'auto';

/** In the order they happened, each one once. */
function inOrder(round: Round, events: RoundEvent[]): Entry[] {
  const seen = new Set<string>();
  const mine = events.filter((e) => e.roundId === round.id && !seen.has(e.id) && seen.add(e.id));
  if (mine.some((e, i) => i > 0 && e.n <= mine[i - 1]!.n)) mine.sort((a, b) => a.n - b.n || a.at - b.at || (a.id < b.id ? -1 : 1));
  return mine.map((event) => ({ event, on: true, took: [] }));
}

/**
 * Switches off what was undone, going forward so each undo means what it meant when it was tapped. A second tap on the
 * same thing does nothing. A move to another hole that the app made by itself goes back with what it followed, unless
 * something has been done since: taking back the score on the 4th also goes back to the 4th.
 */
function applyUndo(entries: Entry[]): void {
  const at = new Map(entries.map((e, i) => [e.event.id, i]));
  const flip = (e: Entry, on: boolean): void => {
    if (e.on === on) return;
    e.on = on;
    for (const x of e.took) flip(x, !on);
  };
  entries.forEach((entry, now) => {
    if (entry.event.kind !== 'undo') return;
    const i = at.get(entry.event.event);
    const target = i === undefined || i >= now ? null : entries[i]!;
    if (!target?.on || (target.event.kind === 'undo' && !target.took.length)) return;
    const since = target.event.kind === 'undo' ? [] : entries.slice(i! + 1, now).filter((e) => e.on && e.event.kind !== 'undo');
    const took = [target, ...(since.every((e) => isAuto(e.event)) ? since : [])];
    for (const x of took) flip(x, false);
    entry.took = took;
  });
}

const known = (value: unknown): value is object => typeof value === 'object' && value !== null;

export function replay(round: Round, events: RoundEvent[]): RoundState {
  const entries = inOrder(round, events);
  applyUndo(entries);

  const keys = new Set(round.holes.map((h) => h.key));
  const s: RoundState = {
    round: { ...round },
    hole: round.holes[0]?.key ?? '',
    shots: [],
    penalties: [],
    scores: {},
    skipped: [],
    pins: {},
    wind: null,
    notes: {},
    paused: false,
    finished: false,
    pausedMs: 0,
    lastEvent: null,
  };
  const scores = new Map<string, Record<string, HoleScore>>();
  const skipped = new Set<string>();
  let pausedAt: number | null = null;
  const unpause = (at: number): void => {
    if (pausedAt !== null) s.pausedMs += Math.max(0, at - pausedAt);
    pausedAt = null;
  };
  const find = (id: string): number => s.shots.findIndex((x) => x.id === id);

  /** Returns false when it changed nothing, so Undo doesn't stop on it. */
  const apply = (e: RoundEvent): boolean => {
    switch (e.kind) {
      case 'shot': {
        if (!known(e.shot) || !keys.has(e.shot.hole) || find(e.shot.id) >= 0) return false;
        s.shots.push({ ...e.shot });
        skipped.delete(e.shot.hole);
        return true;
      }
      case 'shotChange': {
        const i = find(e.shot);
        if (i < 0 || !known(e.change)) return false;
        const { id: _, ...change } = e.change as Partial<Shot>;
        if (change.hole !== undefined && !keys.has(change.hole)) delete change.hole;
        s.shots[i] = { ...s.shots[i]!, ...change };
        return true;
      }
      case 'shotDelete': {
        const i = find(e.shot);
        if (i < 0) return false;
        s.shots.splice(i, 1);
        return true;
      }
      case 'penalty':
        if (!keys.has(e.hole)) return false;
        s.penalties.push({ hole: e.hole, why: e.why, strokes: e.strokes, at: e.place ?? null, event: e.id });
        return true;
      case 'provisional':
        return keys.has(e.hole);
      case 'score': {
        if (!keys.has(e.hole)) return false;
        const card = scores.get(e.player) ?? {};
        scores.set(e.player, card);
        if (known(e.score)) {
          card[e.hole] = e.score;
          skipped.delete(e.hole);
        } else delete card[e.hole];
        return true;
      }
      case 'goto':
        if (e.why === 'skip') skipped.add(s.hole);
        if (!keys.has(e.hole)) return e.why === 'skip';
        if (e.why !== 'skip') skipped.delete(e.hole);
        s.hole = e.hole;
        return true;
      case 'pin':
        if (!keys.has(e.hole)) return false;
        s.pins[e.hole] = e.pin;
        return true;
      case 'wind':
        s.wind = e.wind ?? null;
        return true;
      case 'note':
        if (!keys.has(e.hole)) return false;
        s.notes[e.hole] = e.text;
        return true;
      case 'setup':
        if (!known(e.change)) return false;
        // Only these four, so nothing can switch competition mode off.
        for (const k of ['players', 'cards', 'format', 'net'] as const) if (e.change[k] !== undefined) Object.assign(s.round, { [k]: e.change[k] });
        return true;
      case 'pause':
        if (s.paused || s.finished) return false;
        s.paused = true;
        pausedAt = e.at;
        return true;
      case 'resume':
        if (!s.paused && !s.finished) return false;
        unpause(e.at);
        s.paused = false;
        s.finished = false;
        s.round.finishedAt = null;
        return true;
      case 'finish':
        if (s.finished) return false;
        unpause(e.at);
        s.paused = false;
        s.finished = true;
        s.round.finishedAt = e.at;
        return true;
      default:
        // An undo, or something from a newer version of the app.
        return false;
    }
  };
  s.round.finishedAt = null;
  for (const { event, on } of entries) if (on && apply(event) && !isAuto(event)) s.lastEvent = event;

  for (const p of s.round.players) s.scores[p.id] = scores.get(p.id) ?? {};
  s.skipped = [...skipped];
  return s;
}
