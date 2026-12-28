/** Stands in for the smart caddie's worker, for what a real one can't be made to do in a test: be slow, go quiet, fall over, or change its mind. */
import type { Page } from '@playwright/test';

export interface Says {
  /** 'real' lets the question through. 'nothing' has no answer to give, 'quiet' never answers, and 'falls over' breaks the worker. */
  does: 'answer' | 'real' | 'nothing' | 'quiet' | 'falls over';
  club: string;
  name: string;
  afterMs: number;
  /** Metres right of the target it aims. */
  aimM: number;
  /** Metres past the target it finishes. */
  pastM: number;
  /** How much longer than usual the plain club takes, and the smart one and the plan when they are real. */
  plainMs: number;
  smartMs: number;
  planMs: number;
}
export const USUAL_WORD: Says = { does: 'answer', club: '6i', name: '6-iron', afterMs: 300, aimM: -6, pastM: -2, plainMs: 0, smartMs: 0, planMs: 0 };

/** From before the page opens. What it says can be changed later with `say`. Everything asked is kept in `window.askedSmart`. */
export async function smartSays(page: Page, says: Partial<Says>): Promise<void> {
  await page.addInitScript((first) => {
    const w = window as unknown as { smartSays: Says; askedSmart: string[]; saidBefore: [told: string | null, said: string | null][] };
    w.smartSays = first;
    w.askedSmart = [];
    w.saidBefore = [];
    let said: string | null = null;
    const Real = Worker;
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        const post = this.postMessage.bind(this);
        const reply = (id: number, reply: ReturnType<typeof answer> | null, ms: number) =>
          setTimeout(() => {
            if (reply) said = reply.best.option.clubId;
            this.dispatchEvent(new MessageEvent('message', { data: { id, reply } }));
          }, ms);
        this.postMessage = ((m: { id: number; ask?: { kind: string; question?: Question } }) => {
          const kind = m.ask?.kind ?? '';
          if (kind === 'shot' && w.smartSays.plainMs) return void setTimeout(post, w.smartSays.plainMs, m);
          if (!['scene', 'caddie', 'plan', 'trees'].includes(kind)) return post(m);
          w.askedSmart.push(kind);
          const s = w.smartSays;
          if (kind === 'caddie') w.saidBefore.push([m.ask!.question!.was?.clubId ?? null, said]);
          const late = s.does === 'real' && { caddie: s.smartMs, plan: s.planMs }[kind];
          if (late) return void setTimeout(post, late, m);
          if (s.does === 'real' || (['scene', 'trees'].includes(kind) && s.does !== 'quiet' && s.does !== 'falls over')) return post(m);
          if (s.does === 'falls over') return void setTimeout(() => this.dispatchEvent(new ErrorEvent('error', { message: 'made to fall over' })), s.afterMs);
          if (s.does === 'nothing' || (s.does === 'answer' && kind === 'plan')) return reply(m.id, null, s.afterMs);
          if (s.does === 'answer') reply(m.id, answer(m.ask!.question!, s), s.afterMs);
        }) as Worker['postMessage'];
      }
    };
    interface Question { was?: { clubId: string }; distanceM: number; flag: [number, number]; setup: { from: [number, number]; target: [number, number] } }
    function answer(q: Question, s: Says) {
      const { from, target } = q.setup;
      const perLat = 111_200;
      const perLng = perLat * Math.cos((from[1] * Math.PI) / 180);
      const [x, y] = [(target[0] - from[0]) * perLng, (target[1] - from[1]) * perLat];
      const d = Math.hypot(x, y);
      const at = (along: number, right: number) => [from[0] + ((x * along + y * right) / d) / perLng, from[1] + ((y * along - x * right) / d) / perLat];
      const one = (clubId: string, name: string, past: number, risk: string | null, strokes: number) => ({
        option: { clubId, name, size: 'full', carry: d + past - 5, finish: d + past, past, drift: 0, apex: 25, landingDeg: 42, estimate: false, path: [[0, 0], [d / 2, 25], [d + past - 5, 0]] },
        aimDeg: (Math.atan2(s.aimM, d) * 180) / Math.PI, aim: at(d, s.aimM),
        lands: { at: at(d + past, s.aimM), alongM: 12, acrossM: 9, bearing: (Math.atan2(x, y) * 180) / Math.PI },
        chances: { green: 0.58, fairway: 0.12, rough: 0.14, bunker: 0.16, water: 0, trees: 0, out: 0, tee: 0, path: 0, building: 0 },
        strokes, trees: { verdict: 'clear', at: null }, layUp: false, risk,
      });
      return {
        best: one(s.club, s.name, s.pastM, 'Front bunker in play', 3.1),
        others: [one('7i', '7-iron', -12, 'Front bunker in play', 3.3), one('5i', '5-iron', 9, null, 3.2)].filter((c) => c.option.clubId !== s.club),
        confidence: 'medium', why: 'Leaves the most room at the front bunker.', missing: [],
      };
    }
  }, { ...USUAL_WORD, ...says });
}
export const say = (page: Page, says: Partial<Says>): Promise<void> => page.evaluate((more) => void Object.assign((window as unknown as { smartSays: Says }).smartSays, more), says);
export const askedSmart = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { askedSmart: string[] }).askedSmart);
/** For each question: the club it says was advised a moment ago, and the one that really was. */
export const saidBefore = (page: Page): Promise<[string | null, string | null][]> => page.evaluate(() => (window as unknown as { saidBefore: [string | null, string | null][] }).saidBefore);
