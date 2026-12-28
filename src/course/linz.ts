/** LINZ Basemaps, with the player's own key. Optional: every course comes with its own photo. */

/** The only place the key is ever sent. */
export const LINZ_HOST = 'basemaps.linz.govt.nz';

/** The address of any aerial photo tile, with {z}, {x} and {y} left for the map to fill in. */
export const linzTileUrl = (key: string): string =>
  `https://${LINZ_HOST}/v1/tiles/aerial/WebMercatorQuad/{z}/{x}/{y}.webp?api=${encodeURIComponent(key.trim())}`;

const DAY = 86_400_000;
/** LINZ's standard keys stop after this long. */
export const KEY_DAYS = 90;
/** From here on the app says that the key will need replacing. */
const WARN_DAYS = 80;

const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/**
 * When LINZ made a key. Its first ten letters after the "c" look to be a time, in the common "ULID"
 * way of writing one. That isn't in LINZ's guide, so it is believed only when it gives a date in
 * the last few months, which a chance run of letters won't.
 */
export function keyMadeAt(key: string, now: number): number | null {
  const m = /^c([0-9A-HJKMNP-TV-Z]{26})$/i.exec(key.trim());
  if (!m) return null;
  let at = 0;
  for (const c of m[1]!.slice(0, 10).toUpperCase()) at = at * 32 + LETTERS.indexOf(c);
  return at <= now + DAY && at > now - 400 * DAY ? at : null;
}

export interface KeyAge {
  state: 'fine' | 'soon' | 'over';
  /** When it stops, by the calendar. Only LINZ knows for sure. */
  endsAt: number;
}
/** `addedAt` is when it was pasted in, for a key that doesn't show its own date. */
export function keyAge(key: string, addedAt: number | null, now: number): KeyAge {
  const from = keyMadeAt(key, now) ?? addedAt ?? now;
  const days = (now - from) / DAY;
  return { state: days >= KEY_DAYS ? 'over' : days >= WARN_DAYS ? 'soon' : 'fine', endsAt: from + KEY_DAYS * DAY };
}

export type KeyCheck = 'ok' | 'expired' | 'wrong' | 'offline' | 'busy';

/** Wānaka from high up, where LINZ has photos of everything. */
const TEST_TILE = '12/3972/2617';

/**
 * Asks LINZ for one real photo tile. LINZ answers 400 to a key that has run out. What it says to a
 * key that never existed isn't written down anywhere, and it may even send the photo, so 'ok' means
 * "photos are coming", which is what matters.
 */
export async function checkLinzKey(key: string, now = Date.now()): Promise<KeyCheck> {
  // Something else copied by mistake isn't sent anywhere.
  if (!/^[a-z0-9]{12,64}$/i.test(key.trim())) return 'wrong';
  const [z, x, y] = TEST_TILE.split('/') as [string, string, string];
  let res: Response;
  try {
    res = await fetch(linzTileUrl(key).replace('{z}', z).replace('{x}', x).replace('{y}', y), {
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return 'offline';
  }
  if (res.ok) return res.headers.get('content-type')?.startsWith('image/') ? 'ok' : 'busy';
  if (res.status === 401 || res.status === 403) return 'wrong';
  if (res.status !== 400) return 'busy';
  const says = await res.text().catch(() => '');
  if (/expired/i.test(says)) return 'expired';
  if (/malformed|missing|invalid/i.test(says)) return 'wrong';
  // No reason given. A key young enough to work can't have run out.
  const made = keyMadeAt(key, now);
  return made !== null && now - made < KEY_DAYS * DAY ? 'wrong' : 'expired';
}
