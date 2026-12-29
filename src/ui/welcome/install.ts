/** How to put the app on the home screen, which depends on the phone and on the browser this page is open in. Pure. */

/** `elsewhere` is a browser inside another app, such as Messenger, or one on an iPhone that isn't Safari. */
export type Browser = 'safari' | 'iphone-elsewhere' | 'chrome' | 'samsung' | 'android' | 'android-elsewhere' | 'computer';

const INSIDE_AN_APP = /; wv\)|FBA[NV]|Instagram|\bLine\/|Snapchat|MicroMessenger/;
const NOT_SAFARI = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo|Brave|YaBrowser/;

/** `iPhone` covers iPads, which call themselves Macs. */
export function browserOf(agent: string, iPhone: boolean): Browser {
  if (iPhone) return /Version\/[\d.]+.*Safari\//.test(agent) && !INSIDE_AN_APP.test(agent) && !NOT_SAFARI.test(agent) ? 'safari' : 'iphone-elsewhere';
  if (!/Android/.test(agent)) return 'computer';
  if (INSIDE_AN_APP.test(agent)) return 'android-elsewhere';
  if (/SamsungBrowser/.test(agent)) return 'samsung';
  return /Chrome\//.test(agent) && !/EdgA|OPR\/|DuckDuckGo|YaBrowser/.test(agent) ? 'chrome' : 'android';
}

/** Words between stars are the ones on the button to tap. `{address}` is where the app lives. */
export const INSTALL_STEPS: Record<Browser, string[]> = {
  safari: ['Tap *Share*, the box with an arrow. It may be under *•••*.', 'Tap *Add to Home Screen*. You may have to scroll down.', 'Tap *Add*. If you see *Open as Web App*, leave it on.', 'Open the app from its new icon.'],
  'iphone-elsewhere': ['Open *Safari* and go to {address}', 'Tap *Share*, the box with an arrow. It may be under *•••*.', 'Tap *Add to Home Screen*, then *Add*.', 'Open the app from its new icon.'],
  // Brave says that it is Chrome, and has its menu at the bottom. Chrome's goes there too for anyone who moved the address bar.
  chrome: ['Tap *⋮* at the top or bottom right.', 'Tap *Add to Home screen* or *Install app*.', 'Tap *Install*, then open the app from its new icon.'],
  samsung: ['Tap *☰* at the bottom right.', 'Tap *Add page to*, then *Home screen*.', 'Open the app from its new icon.'],
  android: ['Open your browser’s menu.', 'Look for *Install* or *Add to Home screen*, and tap it.', 'Open the app from its new icon. If you can’t find it, open {address} in *Chrome*.'],
  'android-elsewhere': ['Open *Chrome* and go to {address}', 'Tap *⋮* at the top or bottom right.', 'Tap *Add to Home screen* or *Install app*.', 'Tap *Install*, then open the app from its new icon.'],
  computer: ['On your phone, open {address}', 'Use *Safari* on an iPhone, or *Chrome* on Android.', 'The first screen there shows how to add it.'],
};
/** These can't do it where they are, so the address is worth copying. */
export const isElsewhere = (b: Browser): boolean => b.endsWith('elsewhere') || b === 'computer';
