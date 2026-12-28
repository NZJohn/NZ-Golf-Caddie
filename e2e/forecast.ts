import type { BrowserContext } from '@playwright/test';

export interface Said {
  kmh?: number;
  gust?: number;
  /** Where it comes from. */
  from?: number;
  tempC?: number;
  hPa?: number;
  rainMm?: number;
}
/**
 * Answers for Open-Meteo, which tests never really ask: the same weather for every hour from yesterday to the day after
 * tomorrow. 'down' answers nothing, as with no signal. Gives the addresses asked for, to check what was sent.
 */
export async function forecast(context: BrowserContext, watch: { expected: RegExp[] }, said: Said | 'down' = {}): Promise<{ asked: URL[]; say(next: Said | 'down'): void }> {
  watch.expected.push(/open-meteo/);
  if (said === 'down') watch.expected.push(/ERR_FAILED|ERR_INTERNET_DISCONNECTED/);
  const asked: URL[] = [];
  let now = said;
  await context.route('https://api.open-meteo.com/**', async (route) => {
    asked.push(new URL(route.request().url()));
    if (now === 'down') return route.abort();
    const { kmh = 12, gust = 20, from = 270, tempC = 16, hPa = 975, rainMm = 0 } = now;
    const first = Math.floor(Date.now() / 3_600_000) * 3600 - 24 * 3600;
    const time = Array.from({ length: 72 }, (_, i) => first + i * 3600);
    const all = (v: number) => time.map(() => v);
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        hourly_units: { time: 'unixtime', wind_speed_10m: 'km/h', wind_direction_10m: '°', wind_gusts_10m: 'km/h', temperature_2m: '°C', surface_pressure: 'hPa', relative_humidity_2m: '%', precipitation: 'mm' },
        hourly: {
          time,
          wind_speed_10m: all(kmh), wind_direction_10m: all(from), wind_gusts_10m: all(gust), temperature_2m: all(tempC),
          surface_pressure: all(hPa), relative_humidity_2m: all(60), precipitation: all(rainMm),
        },
      },
    });
  });
  return { asked, say: (next) => void (now = next) };
}
