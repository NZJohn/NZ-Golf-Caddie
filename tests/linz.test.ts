import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkLinzKey, keyAge, keyMadeAt, linzTileUrl } from '../src/course/linz.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 28);
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** A made-up key whose letters spell a date, as LINZ's seem to. */
const madeAt = (at: number): string => {
  let out = '';
  for (let i = 0; i < 10; i++, at = Math.floor(at / 32)) out = LETTERS[at % 32] + out;
  return `c${out.toLowerCase()}FAKEFAKEFAKEFAKE`;
};
const FAKE = 'c00FAKEFAKEFAKEFAKE';

describe('the date in a key', () => {
  it('is read when it is there', () => {
    expect(keyMadeAt(madeAt(NOW - 30 * DAY), NOW)).toBe(NOW - 30 * DAY);
    expect(keyMadeAt(` ${madeAt(NOW)} `, NOW)).toBe(NOW);
  });
  it('is not made up when it isn’t', () => {
    for (const k of [FAKE, madeAt(NOW + 90 * DAY), madeAt(NOW - 2000 * DAY), 'c7ZZZZZZZZZFAKEFAKEFAKEFAKE', '', 'hello']) expect(keyMadeAt(k, NOW)).toBeNull();
  });
  it('decides when to warn, before the day it was pasted in does', () => {
    const state = (made: number, added: number) => keyAge(madeAt(NOW - made * DAY), NOW - added * DAY, NOW).state;
    expect([state(5, 5), state(79, 1), state(80, 1), state(89, 1), state(90, 1)]).toEqual(['fine', 'fine', 'soon', 'soon', 'over']);
    expect(keyAge(FAKE, NOW - 81 * DAY, NOW)).toEqual({ state: 'soon', endsAt: NOW + 9 * DAY });
    expect(keyAge(FAKE, null, NOW).state).toBe('fine');
  });
});

describe('checking a key', () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (make: () => Response | Promise<Response>) => {
    const asked: [string, RequestInit][] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      asked.push([url, init]);
      return make();
    });
    return asked;
  };
  const image = () => new Response('x', { headers: { 'content-type': 'image/webp' } });

  it('asks LINZ and nobody else, for one real tile', async () => {
    const asked = answer(image);
    expect(await checkLinzKey(` ${FAKE}\n`)).toBe('ok');
    expect(asked).toHaveLength(1);
    const url = new URL(asked[0]![0]);
    expect(url.origin).toBe('https://basemaps.linz.govt.nz');
    expect(url.pathname).toBe('/v1/tiles/aerial/WebMercatorQuad/12/3972/2617.webp');
    expect(url.searchParams.get('api')).toBe(FAKE);
    expect(asked[0]![1].referrerPolicy).toBe('no-referrer');
  });
  it.each<[string, () => Response | Promise<Response>, string]>([
    ['400 saying it expired', () => new Response('{"message":"API Key Invalid: expired"}', { status: 400 }), 'expired'],
    ['400 saying it is malformed', () => new Response('{"message":"API Key Invalid: malformed"}', { status: 400 }), 'wrong'],
    ['400 with no reason', () => new Response('', { status: 400 }), 'expired'],
    ['403', () => new Response('', { status: 403 }), 'wrong'],
    ['429', () => new Response('', { status: 429 }), 'busy'],
    ['500', () => new Response('', { status: 500 }), 'busy'],
    ['a page in place of a photo', () => new Response('<html>', { headers: { 'content-type': 'text/html' } }), 'busy'],
    ['nothing', () => Promise.reject(new TypeError('Failed to fetch')), 'offline'],
  ])('%s', async (_, make, expected) => {
    answer(make);
    expect(await checkLinzKey(FAKE)).toBe(expected);
  });
  it('a new key turned down with no reason is wrong, not run out', async () => {
    answer(() => new Response('', { status: 400 }));
    expect(await checkLinzKey(madeAt(NOW - 3 * DAY), NOW)).toBe('wrong');
    expect(await checkLinzKey(madeAt(NOW - 93 * DAY), NOW)).toBe('expired');
  });
  it('sends nothing that couldn’t be a key', async () => {
    const asked = answer(image);
    for (const k of ['', 'short', 'my password is hunter2', 'https://basemaps.linz.govt.nz/?api=c01', 'x'.repeat(300)]) expect(await checkLinzKey(k)).toBe('wrong');
    expect(asked).toEqual([]);
  });
  it('puts nothing odd into the address', () => {
    expect(linzTileUrl('a&b=c/{z}')).toContain('?api=a%26b%3Dc%2F%7Bz%7D');
  });
});
