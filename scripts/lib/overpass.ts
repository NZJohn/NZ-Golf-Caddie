import { createHash } from 'node:crypto';
import { cachedText, sleep, USER_AGENT } from './http.ts';

/** Public Overpass servers, tried in order. Override with the OVERPASS_URL environment variable. */
const SERVERS = process.env.OVERPASS_URL
  ? [process.env.OVERPASS_URL]
  : [
      'https://overpass.private.coffee/api/interpreter',
      'https://overpass-api.de/api/interpreter',
      'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter',
    ];

export interface OsmPoint {
  lat: number;
  lon: number;
}
export interface OsmMember {
  type: 'node' | 'way' | 'relation';
  ref: number;
  role: string;
  lat?: number;
  lon?: number;
  geometry?: (OsmPoint | null)[];
}
export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  tags?: Record<string, string>;
  lat?: number;
  lon?: number;
  geometry?: (OsmPoint | null)[];
  members?: OsmMember[];
}
export interface OverpassResult {
  osm3s: { timestamp_osm_base: string };
  elements: OsmElement[];
  remark?: string;
}

/** Overpass reports timeouts inside a 200 response, so a good status code is not enough. */
export function parseOverpass(text: string): OverpassResult {
  let json: OverpassResult;
  try {
    json = JSON.parse(text) as OverpassResult;
  } catch {
    throw new Error(`Overpass did not return JSON: ${text.slice(0, 200).replace(/\s+/g, ' ')}`);
  }
  if (json.remark) throw new Error(`Overpass stopped early: ${json.remark}`);
  if (!Array.isArray(json.elements)) throw new Error('Overpass response has no elements');
  return json;
}

let lastCall = 0;

async function post(query: string): Promise<string> {
  const errors: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const url of SERVERS) {
      // One request at a time with a gap between them.
      const wait = lastCall + 3000 - Date.now();
      if (wait > 0) await sleep(wait);
      const host = new URL(url).host;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'data=' + encodeURIComponent(query),
          signal: AbortSignal.timeout(300_000),
        });
        const text = await res.text();
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        parseOverpass(text);
        console.log(`  Overpass: ${host} answered, ${(text.length / 1e6).toFixed(1)} MB`);
        return text;
      } catch (e) {
        const cause = e instanceof Error && e.cause instanceof Error ? ` (${e.cause.message})` : '';
        errors.push(`${host}: ${(e as Error).message}${cause}`);
        console.warn(`  Overpass: ${errors.at(-1)}`);
      } finally {
        lastCall = Date.now();
      }
    }
    if (attempt < 2) await sleep(30_000 * (attempt + 1));
  }
  throw new Error(`Every Overpass server failed:\n  ${errors.join('\n  ')}`);
}

export async function overpass(name: string, query: string, refresh = false): Promise<OverpassResult> {
  const key = createHash('sha256').update(query).digest('hex').slice(0, 10);
  const { text, fromCache } = await cachedText(`overpass/${name}-${key}.json`, () => post(query), refresh);
  if (fromCache) console.log(`  Overpass: using cached ${name} (add --refresh to fetch again)`);
  return parseOverpass(text);
}
