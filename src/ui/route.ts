import { useSyncExternalStore } from 'react';

/** Screens live in the address after #, so the phone's own Back button works. */
export const go = (path: string): void => {
  location.hash = path;
};
let moved = false;
window.addEventListener('hashchange', (e) => {
  // Side by side, moving between clubs or settings isn't going deeper. If the phone is then folded,
  // Back should go to the list and not to whatever was open before. The same goes for coming here
  // from another club or setting, such as with the phone's own Back.
  if (!replaced) moved = !matchMedia('(min-width: 700px)').matches && !/#(bag|settings|courses)\//.test(e.oldURL);
  replaced = false;
});
let replaced = false;
/** Go somewhere without leaving this screen behind to come back to. */
export const swap = (path: string): void => {
  replaced = true;
  location.replace(`#${path}`);
};
export const back = (fallback: string): void => {
  // Opened straight onto this screen: there is nothing in the app to go back to.
  // Side by side, the list is still on screen, so close this half rather than retrace steps.
  if (matchMedia('(min-width: 700px)').matches) swap(fallback);
  else if (moved) history.back();
  else go(fallback);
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
