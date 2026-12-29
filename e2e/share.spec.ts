/** Sharing and saving a round: the picture of the card, tables for a spreadsheet, and the round as a file. */
import { readFileSync } from 'node:fs';
import type { Download, Page } from '@playwright/test';
import type { Scorecard } from '../src/course/mine.ts';
import type { EventBody, Player, Round, RoundEvent } from '../src/round/types.ts';
import { forecast } from './forecast.ts';
import { button, expect, heading, loadBackup, settled, test, turn, wipePhone } from './golfer.ts';
import { COURSE, putRounds, roundOf, rows } from './play-steps.ts';
import { openAt, putSeason, season, type Season } from './season.ts';
import { keep, shot } from './shots.ts';
import { check, SIZES } from './sizes.ts';

const GPU = /GPU stall due to ReadPixels/;
const DAY = new Date('2026-12-28T09:10:00+13:00').getTime();
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 4];
const INDEX = [7, 1, 15, 11, 5, 3, 17, 9, 13, 8, 16, 2, 12, 6, 4, 18, 10, 14];
const card = (over: Partial<Scorecard> = {}): Scorecard => ({
  id: 'white', courseId: COURSE, loopId: 'all', tee: 'White', colour: 'white', gender: 'men', rating: 70.4, slope: 125, updatedAt: 1,
  holes: PARS.map((par, i) => ({ number: i + 1, par, strokeIndex: INDEX[i]!, lengthM: 300 + i })), ...over,
});
const RED = card({ id: 'red', tee: 'Red', colour: 'red', gender: 'women', holes: PARS.map((par, i) => ({ number: i + 1, par: i === 1 ? 5 : par, strokeIndex: 19 - INDEX[i]!, lengthM: 260 })) });
const player = (name: string, courseHandicap: number | null, over: Partial<Player> = {}): Player => ({ id: name.toLowerCase().split(' ')[0]!, name, me: name === 'Me', gender: 'men', cardId: 'white', handicapIndex: null, courseHandicap, ...over });
const FOUR = [player('Me', 16), player('Hinemoa', 28, { gender: 'women', cardId: 'red' }), player('Bartholomew Featherstone', 9), player('Jo', null)];
const MINE = [5, 6, 3, 6, 5, 4, 4, 5, 6, 5, 4, 5, 6, 5, 6, 2, 4, 6];
const THEIRS = (d: number) => MINE.map((v, i) => Math.max(1, v + ((i * 7 + d) % 4) - 1));

const played = (id: string, over: Partial<Round> = {}): Round => roundOf(id, { cards: [card(), RED], players: FOUR.slice(0, 1), startedAt: DAY, updatedAt: DAY, finishedAt: DAY + 1000, ...over });
/** Everyone's scores, and the end of the round. */
function events(r: Round, scores: Record<string, (number | 'x')[]>, more: EventBody[] = [{ kind: 'finish' }]): RoundEvent[] {
  const bodies: EventBody[] = [
    ...Object.entries(scores).flatMap(([who, list]) => list.slice(0, r.holes.length).map((v, i): EventBody => ({ kind: 'score', hole: r.holes[i]!.key, player: who, score: { strokes: v === 'x' ? null : v, putts: who === 'me' ? 2 : null, penalties: 0, pickedUp: v === 'x' } }))),
    ...more,
  ];
  return bodies.map((b, i) => ({ ...b, id: `${r.id}-${i}`, roundId: r.id, n: i + 1, at: b.kind === 'finish' ? r.finishedAt! : DAY + i }) as RoundEvent);
}
const everyone = (r: Round) => events(r, Object.fromEntries(r.players.map((p, i) => [p.id, i ? THEIRS(i) : MINE])));

interface Drawn {
  text: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
/** Writes down every word drawn on a canvas, as wide as it really came out, and every file given to the share sheet. */
async function spy(page: Page, shares: 'yes' | 'no' | 'cancelled' | 'broken' = 'no'): Promise<void> {
  await page.addInitScript((how) => {
    const w = window as unknown as { drawn: Drawn[]; shared: { keys: string[]; name: string; type: string; size: number; head: number[] }[] };
    w.drawn = [];
    w.shared = [];
    const { fillText, fillRect } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillRect = function (...a) {
      if (this.canvas.width === 1080) w.drawn = []; // a new picture
      fillRect.apply(this, a);
    };
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y) {
      const { width } = this.measureText(text);
      const size = Number(/(\d+)px/.exec(this.font)![1]);
      const x0 = this.textAlign === 'left' ? x : this.textAlign === 'right' ? x - width : x - width / 2;
      w.drawn.push({ text, x0, x1: x0 + width, y0: y - size * 0.74, y1: y + size * 0.05 });
      fillText.call(this, text, x, y);
    };
    if (how === 'no') return;
    navigator.canShare = () => true;
    navigator.share = async (d) => {
      const file = d!.files![0]!;
      if (how === 'cancelled') throw new DOMException('no', 'AbortError');
      if (how === 'broken') throw new DOMException('no', 'NotAllowedError');
      w.shared.push({ keys: Object.keys(d!), name: file.name, type: file.type, size: file.size, head: [...new Uint8Array(await file.slice(0, 8).arrayBuffer())] });
    };
  }, shares);
}
const words = (page: Page): Promise<Drawn[]> => page.evaluate(() => (window as unknown as { drawn: Drawn[] }).drawn);
const shared = (page: Page) => page.evaluate(() => (window as unknown as { shared: { keys: string[]; name: string; type: string; size: number; head: number[] }[] }).shared);
const picture = (page: Page) => page.getByRole('dialog', { name: 'Share or save' }).getByRole('img');

let visit = 0;
async function openSheet(page: Page, id: string): Promise<void> {
  await page.goto(`./?${++visit}#play/${id}/summary`);
  await expect(heading(page, 'Round finished')).toBeVisible();
  await button(page, 'Share or save').tap();
  await expect(picture(page)).toBeVisible();
  await settled(page);
}
async function saving(page: Page, name: string | RegExp): Promise<Download> {
  const coming = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name }).tap();
  return coming;
}
/** What a PNG says about itself. */
const sizeOf = (png: Buffer) => ({ png: png.subarray(1, 4).toString('latin1'), width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

test.beforeEach(async ({ watch, context }) => {
  watch.expected.push(GPU);
  await forecast(context, watch);
});

const nine = played('nine').holes.slice(0, 9);
const KINDS: Record<string, Round> = {
  stroke: played('stroke', { format: 'stroke' }),
  stableford: played('stableford', { format: 'stableford', players: FOUR, competition: true }),
  match: played('match', { format: 'match', players: [FOUR[0]!, player('Ben', 21)], courseName: 'Millbrook - Remarkables 18 Course' }),
  skins: played('skins', { format: 'skins', net: false, holes: nine, players: FOUR.slice(0, 3), courseName: 'Castle Hill Golf Course (9-hole rustic)', practice: true }),
  ambrose: played('ambrose', { format: 'ambrose', players: [player('Me', 6.4), ...FOUR.slice(1)] }),
  bare: played('bare', { format: 'stroke', net: false, cards: [], players: FOUR.slice(0, 2).map((p) => ({ ...p, cardId: null })) }),
};
for (const [kind, r] of Object.entries(KINDS)) {
  test(`the picture of the card can be read and has everything on it: ${kind}`, async ({ page }, info) => {
    await spy(page);
    await putRounds(page, [r], everyone(r));
    await openSheet(page, r.id);
    const drawn = await words(page);
    // Real letters, in the phone's own font: none over another, none off the edge.
    const faults: string[] = drawn.filter((b) => b.x0 < 40 || b.x1 > 1040).map((b) => `off the edge: ${b.text}`);
    drawn.forEach((a, i) => drawn.slice(i + 1).forEach((b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1 && faults.push(`${a.text} over ${b.text}`)));
    expect(faults).toEqual([]);
    const text = drawn.map((d) => d.text).join(' ');
    expect(text).toContain('Mon, 28 Dec 2026');
    expect(text.includes('Played in competition mode')).toBe(r.competition);
    expect(text.includes('Practice round, not played on the course')).toBe(r.practice);
    expect(text).not.toMatch(/\bYou\b|…/);

    const file = readFileSync(await (await saving(page, 'Save the picture')).path());
    const size = sizeOf(file);
    expect(size).toMatchObject({ png: 'PNG', width: 1080 });
    expect(file.length).toBeLessThan(700_000);
    if (info.project.name !== 'pixel') return;
    // The picture itself, at its own size, for a person to look at. A photo of a screen this tall comes out magnified.
    const jpeg = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [img.width, img.height];
      canvas.getContext('2d')!.drawImage(img, 0, 0);
      return canvas.toDataURL('image/jpeg', 0.6).split(',')[1]!;
    }, `data:image/png;base64,${file.toString('base64')}`);
    keep(Buffer.from(jpeg, 'base64'), `picture-${kind}`);
  });
}

test('the phone’s own share sheet gets the picture and nothing else', async ({ page }, info) => {
  await spy(page, 'yes');
  const r = KINDS.stroke!;
  await putRounds(page, [r], everyone(r));
  await openSheet(page, r.id);
  expect(await shared(page)).toEqual([]);
  await button(page, 'Share the picture').tap();
  await expect.poll(async () => (await shared(page)).length).toBe(1);
  expect((await shared(page))[0]).toMatchObject({ keys: ['files'], name: `golf-card-2026-12-28-${COURSE}.png`, type: 'image/png', head: [137, 80, 78, 71, 13, 10, 26, 10] });
  // An installed iPhone app can't save a file, but its share sheet can.
  const iPhone = info.project.name === 'iphone-size';
  await expect(button(page, 'Save the picture')).toHaveCount(iPhone ? 0 : 1);
  await expect(page.getByText('To keep it with your photos, pick Save Image.')).toHaveCount(iPhone ? 1 : 0);
  const none = page.getByRole('dialog').getByRole('button', { name: /^Shots, for a spreadsheet/ });
  await expect(none).toContainText('No shots were marked');
  await expect(none).toBeDisabled();
  await shot(page, `share-sheet-${info.project.name}`);
});

for (const how of ['cancelled', 'broken'] as const)
  test(`the share sheet, ${how}`, async ({ page }) => {
    await spy(page, how);
    const r = KINDS.stroke!;
    await putRounds(page, [r], everyone(r));
    await openSheet(page, r.id);
    await button(page, 'Share the picture').tap();
    if (how === 'broken') await expect(page.getByRole('alert')).toHaveText('The phone couldn’t share the file. Try again.');
    else await page.waitForTimeout(400);
    await expect(page.getByRole('alert')).toHaveCount(how === 'broken' ? 1 : 0);
    await expect(button(page, 'Share the picture')).toBeEnabled();
  });

test('names: the others’ come off, yours goes on, and it is remembered', async ({ page }) => {
  await spy(page);
  const r = KINDS.stableford!;
  await putRounds(page, [r], everyone(r));
  await openSheet(page, r.id);
  const text = async () => (await words(page)).map((d) => d.text).join(' ');
  expect(await text()).toContain('Bartholomew');
  await expect(picture(page)).toHaveAttribute('alt', /^Scorecard, .*Played in competition mode\. Hinemoa won by 7 points\. Me: 36 points/);
  await turn(page, 'Other players’ names', false);
  await page.getByRole('textbox', { name: 'Your name' }).fill('Rangi');
  await expect(picture(page)).toHaveAttribute('alt', /Player 2 won by 7 points\. Rangi: 36 points, .*Player 4: 15 points/);
  await expect(button(page, 'Save the picture')).toBeEnabled();
  expect(await text()).toContain('Rangi');
  expect(await text()).not.toMatch(/Hinemoa|Bartholomew|Jo\b/);
  await openSheet(page, r.id);
  await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveValue('Rangi');
  expect(await text()).not.toMatch(/Hinemoa|Bartholomew|Jo\b/);
  // The round itself keeps every name.
  expect((await rows<Round>(page, 'rounds'))[0]!.players.map((p) => p.name)).toEqual(FOUR.map((p) => p.name));
});

test('the round as a file loads on another phone', async ({ page }) => {
  await spy(page);
  const r = KINDS.stableford!;
  await putRounds(page, [r, played('other', { startedAt: DAY - 1e9 })], [...everyone(r), ...everyone(played('other'))]);
  const before = [(await rows<RoundEvent>(page, 'roundEvents')).filter((e) => e.roundId === r.id), (await rows<Round>(page, 'rounds')).filter((x) => x.id === r.id)];
  await openSheet(page, r.id);
  const file = await saving(page, /^The round, for this app/);
  expect(file.suggestedFilename()).toBe(`golf-round-2026-12-28-${COURSE}.json`);
  const path = await file.path();
  await expect(page.getByRole('dialog').getByRole('button', { name: /^The round, for this app/ })).toContainText('It is in your downloads');
  await wipePhone(page);
  await loadBackup(page, path);
  await expect.poll(async () => (await rows(page, 'rounds')).length).toBe(1);
  expect([await rows(page, 'roundEvents'), await rows(page, 'rounds')]).toEqual(before);
});

/** Reads a table as a spreadsheet does, and gives each row by its headings. */
async function table(d: Download): Promise<Record<string, string>[]> {
  const file = readFileSync(await d.path());
  expect([...file.subarray(0, 3)], 'the mark for UTF-8').toEqual([0xef, 0xbb, 0xbf]);
  const lines = file.subarray(3).toString('utf8').split('\r\n');
  expect(lines.pop()).toBe('');
  const [headings, ...body] = lines.map((l) => [...l.matchAll(/(?<=^|,)(?:"((?:[^"]|"")*)"|([^",]*))(?=,|$)/g)].map((m) => m[1]?.replaceAll('""', '"') ?? m[2]!));
  for (const r of body) expect(r).toHaveLength(headings!.length);
  return body.map((r) => Object.fromEntries(headings!.map((h, i) => [h, r[i]!])));
}
/** Three rounds that count, one of them an Ambrose and one a competition, and one from a chair. */
function four(): Season {
  const s = season(4, 'share', { marks: 'none' });
  const change = (i: number, over: Partial<Round>) => Object.assign(s.rounds[i]!, over);
  change(0, { practice: true });
  change(1, { format: 'ambrose', players: [s.rounds[1]!.players[0]!, player('Hinemoa', 20, { cardId: null })] });
  change(2, { competition: true });
  // Nothing is advised in a competition, and a file that says so is put right as it loads.
  for (const e of s.events) if (e.kind === 'shot' && e.roundId === s.rounds[2]!.id) e.shot.advised = null;
  change(3, { courseName: 'Wānaka, the “hills”', cards: s.rounds[3]!.cards.map((c) => ({ ...c, tee: '=1+1, "Blue"' })) });
  return s;
}
const hits = (s: Season, id: string) => s.events.flatMap((e) => (e.kind === 'shot' && e.roundId === id ? [e.shot] : []));
const strokes = (s: Season, id: string) => {
  const by = new Map(s.events.flatMap((e) => (e.kind === 'score' && e.roundId === id ? [[e.hole, String(e.score!.strokes)]] : [])));
  return s.rounds.find((r) => r.id === id)!.holes.map((h) => by.get(h.key)!);
};
const kept = (t: string) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' });

test('the tables for one round have its scores and shots, and what was put right since', async ({ page }) => {
  await spy(page);
  const s = four();
  const r = s.rounds[3]!;
  const date = kept(new Date(r.startedAt).toISOString());
  await putSeason(page, s);
  await openAt(page, `play/${r.id}/summary`);
  await button(page, 'Share or save').tap();
  const file = await saving(page, /^Holes, for a spreadsheet/);
  expect(file.suggestedFilename()).toBe(`golf-holes-${date}-wanaka-golf-club.csv`);
  const holes = await table(file);
  expect(holes.map((h) => h.Score)).toEqual(strokes(s, r.id));
  expect(holes.map((h) => h.Par)).toEqual(r.cards[0]!.holes.map((h) => String(h.par)));
  expect(new Set(holes.map((h) => h.Date))).toEqual(new Set([date]));
  expect(holes[0]).toMatchObject({ Course: r.courseName, Tees: `'=1+1, "Blue"`, Competition: 'No', Hole: '1' });

  const shots = await saving(page, /^Shots, for a spreadsheet/);
  expect(shots.suggestedFilename()).toBe(`golf-shots-${date}-wanaka-golf-club.csv`);
  const hit = await table(shots);
  expect(hit.map((h) => h.Club)).toEqual(hits(s, r.id).map((h) => h.clubName ?? ''));
  expect(hit.filter((h) => Number(h['Length (m)']) > 100).length).toBeGreaterThan(10);

  await button(page, 'Done').tap();
  await page.getByRole('button', { name: /^Hole 1\. / }).tap();
  const now = holes[0]!.Score === '4' ? '5' : '4';
  await page.getByRole('group', { name: 'Score for You' }).getByRole('button', { name: new RegExp(`^${now}( par)?$`) }).tap();
  await button(page, 'Done').tap();
  await expect(page.getByRole('button', { name: new RegExp(`^Hole 1\\. .*You ${now}\\b`) })).toBeVisible();
  await button(page, 'Share or save').tap();
  expect((await table(await saving(page, /^Holes, for a spreadsheet/)))[0]!.Score).toBe(now);
});

test('Your game has every round: tables without practice, and a file for this app with all of it', async ({ page }) => {
  await spy(page);
  const s = four();
  await putSeason(page, s);
  await openAt(page, 'play/stats');
  await button(page, 'Share or save every round').tap();
  const sheet = page.getByRole('dialog', { name: 'Share or save' });
  await expect(sheet).toContainText('The tables have 3 finished rounds in them. Practice rounds are left out.');
  await settled(page);
  await shot(page, `share-all-${test.info().project.name}`);
  const today = kept(new Date().toISOString());
  const file = await saving(page, /^Holes, for a spreadsheet/);
  expect(file.suggestedFilename()).toBe(`golf-holes-${today}.csv`);
  const holes = await table(file);
  expect(holes.map((h) => h.Score)).toEqual(s.rounds.slice(1).flatMap((r) => strokes(s, r.id)));
  expect([0, 18, 36].map((i) => [holes[i]!.Format, holes[i]!.Competition])).toEqual([['Ambrose', 'No'], ['Stroke play', 'Yes'], ['Stroke play', 'No']]);
  const hit = await table(await saving(page, /^Shots, for a spreadsheet/));
  expect(hit).toHaveLength(s.rounds.slice(1).flatMap((r) => hits(s, r.id)).length);

  const all = await saving(page, /^Every round, for this app/);
  expect(all.suggestedFilename()).toBe(`golf-rounds-${today}.json`);
  const path = await all.path();
  const before = [await rows(page, 'rounds'), await rows(page, 'roundEvents')];
  await wipePhone(page);
  await loadBackup(page, path);
  await expect.poll(async () => (await rows(page, 'rounds')).length).toBe(4);
  expect([await rows(page, 'rounds'), await rows(page, 'roundEvents')]).toEqual(before);
});

test('an iPhone gets each file through its own share sheet', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone-size', 'Only an iPhone does this.');
  await spy(page, 'yes');
  const s = four();
  await putSeason(page, s);
  await openAt(page, `play/${s.rounds[3]!.id}/summary`);
  await button(page, 'Share or save').tap();
  for (const [i, what] of (['Holes, for a spreadsheet', 'Shots, for a spreadsheet', 'The round, for this app'] as const).entries()) {
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${what}`) }).tap();
    await expect.poll(async () => (await shared(page)).length).toBe(i + 1);
    await expect(page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${what}`) })).toContainText('Done');
    await page.waitForTimeout(600);
  }
  expect((await shared(page)).map((f) => [f.name.replace(/\d{4}-\d\d-\d\d/, 'day'), f.type, f.keys.join()])).toEqual([
    ['golf-holes-day-wanaka-golf-club.csv', 'text/csv', 'files'],
    ['golf-shots-day-wanaka-golf-club.csv', 'text/csv', 'files'],
    ['golf-round-day-wanaka-golf-club.json', 'application/json', 'files'],
  ]);
});

test('with no signal, the picture is still made', async ({ page, context }) => {
  await spy(page);
  const r = KINDS.stableford!;
  await putRounds(page, [r], everyone(r));
  await page.goto(`./?x#play/${r.id}/summary`);
  await expect(button(page, 'Share or save')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // now everything comes from the phone, as it does from the second time the app is opened
  await expect(button(page, 'Share or save')).toBeVisible();
  await context.setOffline(true);
  await button(page, 'Share or save').tap();
  await expect(picture(page)).toBeVisible();
  expect(sizeOf(readFileSync(await (await saving(page, 'Save the picture')).path())).width).toBe(1080);
});

test('a round that isn’t finished can’t be shared, and none can while a competition is on', async ({ page }) => {
  const r = KINDS.stroke!;
  const now = roundOf('now', { competition: true });
  await putRounds(page, [r, played('going', { finishedAt: null })], [...everyone(r), ...events(played('going'), { me: MINE }, [])]);
  await page.goto('./?a#play/going/summary');
  await expect(button(page, 'Finish the round')).toBeVisible();
  await expect(button(page, 'Share or save')).toHaveCount(0);
  await putRounds(page, [r, now], everyone(r));
  await page.goto(`./?b#play/${r.id}/summary`);
  await expect(page.getByText('You can share this round once you’ve finished your competition round.')).toBeVisible();
  await expect(button(page, 'Share or save')).toHaveCount(0);
  await page.goto('./?c#play/now/summary');
  await expect(heading(page, 'Finish the round?')).toBeVisible();
  await expect(button(page, 'Share or save')).toHaveCount(0);
});

test.describe('every size', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const [width, height] of [...SIZES, [412, 839]] as const)
    test(`${width}x${height}: nothing is cut off, too small or covered`, async ({ page }, info) => {
      test.skip(info.project.name !== 'pixel', 'The size is set here, so once is enough.');
      test.setTimeout(60_000);
      await page.setViewportSize({ width, height });
      await spy(page, height === 844 || height === 568 ? 'yes' : 'no');
      const theme = height === 568 || height === 678 ? 'outdoor' : height === 844 || height === 902 ? 'dark' : 'light';
      const r = KINDS.stableford!;
      await putRounds(page, [r], everyone(r), { settings: [{ id: 'app', activeBagId: 'bag', theme }] });
      await openSheet(page, r.id);
      await turn(page, 'Other players’ names', false);
      await expect(button(page, 'Save the picture')).toBeEnabled();
      await check(page, 'the sheet');
      if ([568, 844, 620, 393].includes(height)) {
        await page.getByRole('dialog').evaluate((d) => d.scrollTo(0, 0));
        await shot(page, `sheet-${width}x${height}-${theme}`);
      }
      if ([568, 844].includes(height)) {
        await page.getByRole('dialog').evaluate((d) => d.scrollTo(0, 9999));
        await shot(page, `sheet-end-${width}x${height}-${theme}`);
      }
      await page.keyboard.press('Escape');
      await check(page, 'the summary');
      if (![568, 844, 620].includes(height)) return;
      await page.goto('./#play/stats');
      await button(page, 'Share or save every round').tap();
      await expect(page.getByRole('dialog').getByRole('button', { name: /^Holes, for a spreadsheet/ })).toBeEnabled();
      await check(page, 'the sheet for every round');
    });
});
