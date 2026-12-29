/** Someone playing a whole round with the app in their hand: they only read the screen and tap it, as a person would. */
import type { Page } from '@playwright/test';
import { CATALOGUE, newClub, type Club } from '../src/bag/model.ts';
import { refreshEstimates } from '../src/bag/estimate.ts';
import type { Course } from '../src/course/mine.ts';
import { distanceM, localFrame, type LngLat } from '../src/geo/geo.ts';
import { aimAt } from '../src/round/aim.ts';
import { onGreen } from '../src/round/practice.ts';
import { chance } from '../src/round/simulate.ts';
import type { Round, RoundEvent, RoundHole } from '../src/round/types.ts';
import { expect } from './golfer.ts';
import type { Outing } from './gps/outing.ts';
import { packOf } from './on-course.ts';
import { eventsOf, rows } from './play-steps.ts';
import { shot } from './shots.ts';

/** What the golfers in these tests carry. The bag's id is the one `putCourse` saves. */
export const CLUBS: Club[] = refreshEstimates(
  CATALOGUE.filter((c) => c.common).map((c, i) => {
    const known = { driver: 200, '7i': 130, pw: 95 }[c.key];
    const part = c.kind === 'wedge' ? { metres: 0, estimate: true } : null;
    return { ...newClub('bag', c, i, `club-${c.key}`, 1), carry: known ? { metres: known, estimate: false } : null, threeQuarter: part, half: part };
  }),
);
export const courseOf = (id: string): Course => {
  const pack = packOf(id);
  return { id, pack, original: pack, teeSpots: {}, cards: [], edits: [], orphans: [] };
};
/** 9 in the morning in New Zealand, on the day nearest to now, so the made-up forecast covers it. */
export function nineInTheMorning(): number {
  const d = new Date();
  const now = d.getTime();
  const at = d.setUTCHours(20, 0, 0, 0);
  return at - now > 12 * 3_600_000 ? at - 24 * 3_600_000 : at;
}

/** Everything saved about a round, straight from the phone's storage. */
export const savedRounds = async (page: Page): Promise<{ rounds: Round[]; events: RoundEvent[] }> => ({ rounds: await rows<Round>(page, 'rounds'), events: await eventsOf(page) });

/** What really happened on a hole, to hold against what the app kept. */
export interface Played {
  key: string;
  number: number;
  /** Where each ball really lay. */
  balls: LngLat[];
  putts: number;
  penalties: number;
}

export class Golfer {
  readonly played: Played[] = [];
  readonly page: Page;
  readonly outing: Outing;
  readonly course: Course;
  readonly holes: RoundHole[];
  /** Locks the phone and puts it in a pocket for every walk, so the app hears nothing on the way. */
  readonly pocket: boolean;
  readonly #next: () => number;
  constructor(page: Page, outing: Outing, course: Course, holes: RoundHole[], seed: string, pocket = false) {
    this.pocket = pocket;
    this.page = page;
    this.outing = outing;
    this.course = course;
    this.holes = holes;
    this.#next = chance(seed);
  }
  readonly #began = Date.now();
  /** So a slow run says where the time went. */
  #log(n: number): void {
    if (process.env.CI) console.log(`Hole ${n} after ${Math.round((Date.now() - this.#began) / 1000)} s, ${Math.round(this.outing.seconds / 60)} min on the course`);
  }
  mapHole(h: RoundHole) {
    return this.course.pack.holes.find((x) => x.id === h.holeId)!;
  }
  /** The hole the screen is on. */
  async showing(h: RoundHole): Promise<void> {
    await expect(this.page.locator('.map-screen.round')).toHaveAttribute('data-hole', h.key, { timeout: 8000 });
    await expect(this.page.getByRole('heading', { level: 1 })).toContainText(`Hole ${h.number}.`);
  }
  async middle(): Promise<number> {
    // The flag is in the middle until someone moves it, so the small board's one distance is the same one.
    const text = await this.page.locator('.brief-far b').innerText();
    return Number(/\d+/.exec(text)?.[0]); // not a number while it is a dash, as the app finds them again
  }
  /** Reads the club off the screen. It has to come by itself. */
  async club(): Promise<string> {
    const big = this.page.locator('.advice .sign-club');
    await expect(big).toHaveText(/[a-z]/i, { timeout: 5000 });
    return (await big.innerText()).trim();
  }
  get markButton() {
    return this.page.getByRole('button', { name: /^Mark (shot|putt)/ });
  }
  /** Which shot the button is for. A ball just off the green can look to the GPS as if it is on it, and then it is a putt. */
  static shot = (n: number) => new RegExp(`Mark (shot\\s*${n}\\b|putt\\s*shot ${n}\\b)`);
  async walk(to: LngLat): Promise<void> {
    if (this.pocket) await this.outing.away(Math.ceil(distanceM(this.outing.at, to) / 1.35), to);
    else await this.outing.walkTo(to);
  }
  /** Stand at the ball, look, tap. Straight out of a pocket the app may have to find them first, and marks it by itself then. */
  async mark(to: Played): Promise<void> {
    const n = to.balls.length + 1;
    await expect(this.markButton).toContainText(Golfer.shot(n));
    await this.markButton.tap();
    to.balls.push(this.outing.at);
    if (this.pocket) await this.outing.stand(8);
    await expect(this.markButton).toContainText(Golfer.shot(n + 1));
  }
  /** Where the ball goes: at the green or down the middle, and never quite straight. */
  hit(h: RoundHole): LngLat {
    const hole = this.mapHole(h);
    const from = this.outing.at;
    const { at } = aimAt(hole, from, hole.green.centre, 190);
    const f = localFrame(from);
    const [x, y] = f.toXY(at);
    const far = 0.93 + this.#next() * 0.1;
    const off = ((this.#next() - 0.5) * 12 * Math.PI) / 180;
    return f.toLngLat([(x * Math.cos(off) - y * Math.sin(off)) * far, (x * Math.sin(off) + y * Math.cos(off)) * far]);
  }
  /**
   * Tee to green, then the putts, which nobody stops to mark. `at` is called before each shot, for whatever happens on
   * the way round. Leaves the player on the green, with the ball in the hole.
   */
  async playHole(h: RoundHole, at: (shot: number, now: Played) => Promise<void> = async () => {}): Promise<Played> {
    const hole = this.mapHole(h);
    const now: Played = { key: h.key, number: h.number, balls: [], putts: 1 + Math.floor(this.#next() * 3), penalties: 0 };
    this.played.push(now);
    this.#log(h.number);
    // The course's clock runs fast and a thumb's doesn't: any sooner, and the first Mark shot is the tap on Save bouncing.
    await this.page.waitForTimeout(650);
    await this.outing.stand(12);
    await this.showing(h);
    const settle = this.pocket ? 1 : 12;
    for (let n = 1; !onGreen(this.course, hole, this.outing.at); n++) {
      if (n > 9) throw new Error(`Never got to the ${h.number}th green`);
      await at(n, now);
      // The distance on the screen is the one from here, to within what the GPS is out.
      const really = distanceM(this.outing.at, hole.green.centre);
      await expect.poll(async () => Math.abs((await this.middle()) - really), { message: `distance to the middle of the ${h.number}th, shot ${n}` }).toBeLessThan(16);
      if (really > 60) await this.club();
      await this.mark(now);
      await this.outing.stand(15);
      await this.walk(this.hit(h));
      await this.outing.stand(settle);
    }
    await this.outing.stand(20);
    await this.outing.walkTo(hole.green.centre, 0.8);
    await this.outing.stand(15 * now.putts);
    return now;
  }
  get scoreSheet() {
    return this.page.getByRole('dialog').filter({ has: this.page.locator('.scores') });
  }
  /** Scores the marks didn't get right, so the player had to tap the number. */
  readonly corrected: number[] = [];
  /** Checks what the marks came to, and puts right what isn't. */
  async checkScore(now: Played): Promise<void> {
    const mine = (what: string | RegExp) => this.scoreSheet.getByRole('group', { name: typeof what === 'string' ? `${what} for You` : what });
    const lit = (what: string | RegExp) => mine(what).locator('[aria-pressed="true"]');
    // Nobody stops to mark a putt, so nothing is filled in, and it asks. One that looked like a putt is counted, and then it asks how many more.
    const putts = /^(More putts|Putts) for You$/;
    await expect(lit(putts)).toHaveCount(0);
    await expect(this.scoreSheet.getByRole('heading', { name: /^How many (more )?putts\?$/ })).toBeVisible();
    await mine(putts).getByRole('button', { name: String(now.putts), exact: true }).tap();
    await expect(lit(putts).first()).toHaveText(String(now.putts));
    const real = this.strokes(now);
    if (Number.parseInt(await lit('Score').innerText()) !== real) {
      this.corrected.push(now.number);
      const key = mine('Score').getByRole('button', { name: new RegExp(`^${real}(\\s*par)?$`) });
      if (!(await key.isVisible())) await mine('Score').getByRole('button', { name: 'More scores for You' }).tap();
      await key.tap();
      if (!(await lit('Putts').count())) await mine('Putts').getByRole('button', { name: String(now.putts), exact: true }).tap();
    }
    await expect(lit('Score')).toHaveText(new RegExp(`^${real}`));
  }
  /** How long they stood on each tee before the score was offered. */
  readonly waited: number[] = [];
  /**
   * Off the green and over to the next tee, where the app should have the score ready by itself while they get a ball
   * and a club out. Nobody hits within half a minute of getting there.
   */
  async leaveGreen(to: LngLat): Promise<void> {
    await this.walk(to);
    const began = this.outing.seconds;
    for (let i = 0; i < 4 && !(await this.scoreSheet.isVisible()); i++) await this.outing.stand(10);
    this.waited.push(this.outing.seconds - began);
    if (!(await this.scoreSheet.isVisible())) {
      await shot(this.page, `no-score-${this.played.at(-1)!.number}`);
      console.log(`Hole ${this.played.at(-1)!.number}: the board says "${(await this.page.locator('.hole-panel').innerText()).replace(/\s+/g, ' ')}"`);
    }
    await expect(this.scoreSheet, `the score for hole ${this.played.at(-1)!.number} is offered by itself`).toBeVisible();
  }
  strokes = (p: Played): number => p.balls.length + p.putts + p.penalties;
}
