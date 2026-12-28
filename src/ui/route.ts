import { useSyncExternalStore } from 'react';

/** Screens live in the address after #, so the phone's own Back button works. */
export const go = (path: string): void => {
  location.hash = path;
};
// Each screen decides where it starts. The browser guessing as well puts it in the wrong place when a screen has changed.
history.scrollRestoration = 'manual';
const here = (): string => location.hash.replace(/^#\/?/, '');
/** The addresses that led here, so that Back can tell whether the phone's own Back would show the right screen. */
const trail = [here()];
let from = '';
let replaced = false;
window.addEventListener('hashchange', () => {
  const now = here();
  from = trail.at(-1)!;
  if (replaced) trail[trail.length - 1] = now;
  else if (trail.at(-2) === now) trail.pop();
  else trail.push(now);
  replaced = false;
});
/** The screen before this one, whichever way the player was going. */
export const cameFrom = (): string => from;

/** Go somewhere without leaving this screen behind to come back to. */
export const swap = (path: string): void => {
  if (path === here()) return;
  // Not location.replace: that tells us later, and two quick taps on "next hole" would then get mixed up.
  history.replaceState(null, '', `#${path}`);
  replaced = true;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
/** `to` is the screen this one belongs to. */
export const back = (to: string): void => {
  if (trail.at(-2) === to) history.back();
  // Opened straight onto this screen, or from one beside it, such as another club when the phone was unfolded.
  else swap(to);
};
const subscribe = (f: () => void) => {
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
};
export const useRoute = (): string[] =>
  useSyncExternalStore(subscribe, () => location.hash)
    .replace(/^#\/?/, '')
    .split('/')
    .filter(Boolean)
    .map(decodeURIComponent);

/** A link to a screen of one course. Hole ids hold characters that mean something in an address. */
export const coursePath = (id: string, ...rest: string[]): string => ['courses', id, ...rest].map(encodeURIComponent).join('/');
