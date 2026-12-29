/** Works out where a round has got to by going through everything that happened in it. Pure. */
import type { HoleScore, PenaltyKind, Round, RoundEvent, RoundState, Shot } from './types.ts';

/** An event, and what became of it. */
interface Entry {
  event: RoundEvent;
  on: boolean;
  /** For an undo that worked: what it switched off. */
  took: Entry[];
}

const isAuto = (e: RoundEvent): boolean => e.kind === 'goto' && e.why === 'auto';
/** These have their own button. Undo after lunch should take back the last shot, not start lunch again. And nobody tapped anything for the battery. */
const isBreak = (e: RoundEvent): boolean => e.kind === 'pause' || e.kind === 'resume' || e.kind === 'battery';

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
    const again = target?.event.kind === 'undo';
    if (!target?.on || (again && !target.took.length)) return;
    const since = again ? [] : entries.slice(i! + 1, now).filter((e) => e.on && e.event.kind !== 'undo' && !isBreak(e.event));
    entry.took = since.every((e) => isAuto(e.event)) ? [target, ...since] : [target];
    for (const x of entry.took) flip(x, false);
  });
}

const real = (value: unknown): value is object => typeof value === 'object' && value !== null;
const isGone = (why: PenaltyKind): boolean => why === 'lost' || why === 'outOfBounds';

export function replay(round: Round, events: RoundEvent[]): RoundState {
  const entries = inOrder(round, events);
  applyUndo(entries);

  const keys = new Set(round.holes.map((h) => h.key));
  const hole = round.holes[0]?.key ?? '';
  const moves = [{ hole, at: round.startedAt }];
  const pauses: { from: number; to: number | null }[] = [];
  const s: RoundState = {
    round: { ...round, finishedAt: null },
    hole, shots: [], penalties: [], scores: {}, skipped: [], pins: {}, wind: null, notes: {},
    paused: false, finished: false, pausedMs: 0, moves, pauses, lastEvent: null,
  };
  const scores = new Map<string, Record<string, HoleScore>>();
  const skipped = new Set<string>();

  const find = (id: string): number => s.shots.findIndex((x) => x.id === id);
  const change = (id: string, to: Partial<Shot>): void => void (s.shots[find(id)] = { ...s.shots[find(id)]!, ...to });
  const waiting = (key: string): Shot[] => s.shots.filter((x) => x.hole === key && x.provisional && !x.dead);
  /** The ball in play before any provisional. */
  const first = (key: string): Shot | undefined => {
    const on = s.shots.filter((x) => x.hole === key);
    const spare = on.findIndex((x) => x.provisional && !x.dead);
    return on.slice(0, spare < 0 ? undefined : spare).findLast((x) => !x.provisional && !x.dead) ?? on.findLast((x) => !x.provisional && !x.dead);
  };
  const unpause = (at: number): void => {
    const p = pauses.at(-1);
    if (s.paused && p) s.pausedMs += (p.to = Math.max(p.from, at)) - p.from;
    s.paused = false;
  };

  /** False when it changed nothing, so Undo doesn't stop on it. */
  const apply = (e: RoundEvent): boolean => {
    if ('hole' in e && e.kind !== 'goto' && !keys.has(e.hole)) return false;
    switch (e.kind) {
      case 'shot': {
        if (!real(e.shot) || !keys.has(e.shot.hole) || find(e.shot.id) >= 0) return false;
        const i = e.after ? find(e.after) + 1 : e.after === null ? s.shots.findIndex((x) => x.hole === e.shot.hole) + 1 : 0;
        s.shots.splice(!i ? s.shots.length : e.after === null ? i - 1 : i, 0, { ...e.shot });
        skipped.delete(e.shot.hole);
        return true;
      }
      case 'shotChange': {
        if (find(e.shot) < 0 || !real(e.change)) return false;
        const { id: _, ...to } = e.change as Partial<Shot>;
        if (to.hole !== undefined && !keys.has(to.hole)) delete to.hole;
        change(e.shot, to);
        return true;
      }
      case 'shotDelete':
        return find(e.shot) >= 0 && s.shots.splice(find(e.shot), 1).length > 0;
      case 'penalty': {
        const ball = s.shots.find((x) => x.id === e.shot && x.hole === e.hole) ?? first(e.hole);
        s.penalties.push({ hole: e.hole, why: e.why, strokes: e.strokes, at: e.place ?? null, event: e.id, after: ball?.id ?? null });
        if (isGone(e.why)) {
          if (ball) change(ball.id, { dead: true });
          for (const x of waiting(e.hole)) change(x.id, { provisional: false });
        }
        return true;
      }
      case 'provisional': {
        const spare = waiting(e.hole);
        if (!spare.length) return false;
        if (e.use === 'keep') {
          const ball = first(e.hole);
          if (ball) change(ball.id, { dead: true });
          for (const x of spare) change(x.id, { provisional: false });
          s.penalties.push({ hole: e.hole, why: 'lost', strokes: 1, at: null, event: e.id, after: ball?.id ?? null });
        } else for (const x of spare) change(x.id, { dead: true });
        return true;
      }
      case 'score': {
        const card = scores.get(e.player) ?? {};
        scores.set(e.player, card);
        if (real(e.score)) {
          card[e.hole] = e.score;
          skipped.delete(e.hole);
          return true;
        }
        return card[e.hole] !== undefined && delete card[e.hole];
      }
      case 'goto':
        if (e.why === 'skip') skipped.add(s.hole);
        if (!keys.has(e.hole)) return e.why === 'skip';
        if (e.why !== 'skip') skipped.delete(e.hole);
        if (e.hole !== s.hole) moves.push({ hole: e.hole, at: e.at });
        s.hole = e.hole;
        return true;
      case 'pin':
        s.pins[e.hole] = e.pin;
        return true;
      case 'wind':
        s.wind = e.wind ?? null;
        return true;
      case 'note':
        s.notes[e.hole] = e.text;
        return true;
      case 'setup':
        if (!real(e.change)) return false;
        // Only these four, so nothing can switch competition mode off.
        for (const k of ['players', 'cards', 'format', 'net'] as const) if (e.change[k] !== undefined) Object.assign(s.round, { [k]: e.change[k] });
        return true;
      case 'pause':
        if (s.paused || s.finished) return false;
        s.paused = true;
        pauses.push({ from: e.at, to: null });
        return true;
      case 'resume':
      case 'finish':
        if (e.kind === 'finish' ? s.finished : !s.paused && !s.finished) return false;
        unpause(e.at);
        s.finished = e.kind === 'finish';
        s.round.finishedAt = s.finished ? e.at : null;
        return true;
      case 'battery':
        (s.battery ??= []).push({ at: e.at, percent: e.percent, by: e.by, charging: e.charging === true });
        return false;
      default:
        // An undo, or something from a newer version of the app.
        return false;
    }
  };
  for (const { event, on } of entries) if (on && apply(event) && !isAuto(event) && !isBreak(event)) s.lastEvent = event;

  for (const p of s.round.players) s.scores[p.id] = scores.get(p.id) ?? {};
  s.skipped = [...skipped];
  return s;
}
