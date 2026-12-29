import { db } from '../store/db.ts';

export const isInstalled = (): boolean =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** iPads call themselves Macs, but Macs have no touch screen. */
export const isIPhone = (): boolean => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>;
}
let waiting: InstallPrompt | null = null;
const listeners = new Set<() => void>();
export const installPrompt = {
  get: () => waiting,
  subscribe: (f: () => void) => {
    listeners.add(f);
    return () => listeners.delete(f);
  },
  show: async () => {
    const p = waiting;
    waiting = null;
    for (const f of listeners) f();
    await p?.prompt();
  },
};
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  waiting = e as InstallPrompt;
  for (const f of listeners) f();
});

export type Check = { ok: boolean; text: string };

/** One GPS reading, to prove location works on this phone before it matters. */
export const checkGps = (): Promise<Check> =>
  new Promise((resolve) => {
    if (!isSecureContext) return resolve({ ok: false, text: 'Location needs an https address.' });
    if (!('geolocation' in navigator)) return resolve({ ok: false, text: 'This browser has no location service.' });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ ok: true, text: `Working, accurate to about ${Math.round(p.coords.accuracy)}\u00a0m here.` }),
      (e) =>
        resolve({
          ok: false,
          text:
            e.code === e.PERMISSION_DENIED
              ? 'Location is turned off for this app. Allow it in your phone’s settings.'
              : e.code === e.TIMEOUT
                ? 'No position yet. Try again outside.'
                : 'The phone couldn’t find its position. Try again outside.',
        }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });

export async function checkWakeLock(): Promise<Check> {
  if (!('wakeLock' in navigator)) return { ok: false, text: 'This browser can’t keep the screen on. Turn off auto-lock while you play.' };
  // Before iOS 18.4 an app on the Home Screen can ask, but nothing happens. Dialogs gained requestClose in the same release.
  if (isIPhone() && isInstalled() && !('requestClose' in HTMLDialogElement.prototype)) {
    return { ok: false, text: 'This needs iOS 18.4 or later. Until then, set Auto-Lock to Never while you play.' };
  }
  try {
    await (await navigator.wakeLock.request('screen')).release();
    return { ok: true, text: 'The app can keep the screen on during a round.' };
  } catch {
    return { ok: false, text: 'The phone refused. Low power mode often causes this.' };
  }
}

/** Ask the browser not to clear the player's clubs and courses when it runs short of space. */
export async function checkStorage(): Promise<Check> {
  const kept = (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.());
  return kept
    ? { ok: true, text: 'The phone will keep your clubs and courses.' }
    : { ok: false, text: isInstalled() ? 'The phone won’t promise to keep your clubs and courses. Save a backup now and then.' : 'Install the app so the phone keeps your clubs and courses.' };
}

export async function checkOffline(): Promise<Check> {
  const ready = !!(await navigator.serviceWorker?.getRegistration())?.active;
  const courses = await db.downloads.count();
  const here = courses ? `${courses === 1 ? '1 course is' : `${courses} courses are`} on this phone.` : 'Maps need a course downloaded first.';
  return ready ? { ok: true, text: `Ready to use with no signal. ${here}` } : { ok: false, text: 'Not saved for offline yet. Reload once with a signal.' };
}
