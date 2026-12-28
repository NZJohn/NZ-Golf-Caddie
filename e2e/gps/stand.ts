import type { BrowserContext } from '@playwright/test';

/**
 * Puts the phone on a spot and keeps it there, with a new reading every second like a real one.
 * Setting it once isn't enough: Chromium keeps the time it was set, and after ten seconds the app
 * takes it for an old reading. Call what this returns to stop.
 */
export async function standAt(context: BrowserContext, [longitude, latitude]: [lng: number, lat: number], accuracy = 5): Promise<() => Promise<void>> {
  const put = () => context.setGeolocation({ latitude, longitude, accuracy }).catch(() => {}); // the test may just have ended
  await context.grantPermissions(['geolocation']);
  await put();
  let last: Promise<void> = Promise.resolve();
  const timer = setInterval(() => void (last = put()), 1000);
  context.once('close', () => clearInterval(timer));
  return async () => {
    clearInterval(timer);
    await last;
  };
}
