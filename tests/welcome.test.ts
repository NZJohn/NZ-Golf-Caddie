import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANSWERS, findAnswers } from '../src/ui/welcome/answers.ts';
import { hintFor } from '../src/ui/welcome/hints.ts';
import { browserOf, INSTALL_STEPS, isElsewhere, type Browser } from '../src/ui/welcome/install.ts';

describe('which steps put it on the home screen', () => {
  const iOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  const droid = 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko)';
  it.each<[string, string, boolean, Browser]>([
    ['Safari on an iPhone', `${iOS} Version/18.5 Mobile/15E148 Safari/604.1`, true, 'safari'],
    ['Safari on an iPad, which says it is a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15', true, 'safari'],
    ['Chrome on an iPhone', `${iOS} CriOS/138.0.7204.53 Mobile/15E148 Safari/604.1`, true, 'iphone-elsewhere'],
    ['Firefox on an iPhone', `${iOS} FxiOS/140.0 Mobile/15E148 Safari/605.1.15`, true, 'iphone-elsewhere'],
    ['Messenger on an iPhone', `${iOS} Mobile/15E148 [FBAN/MessengerForiOS;FBAV/500.0]`, true, 'iphone-elsewhere'],
    ['Google’s app on an iPhone', `${iOS} GSA/380.0 Mobile/15E148 Safari/604.1`, true, 'iphone-elsewhere'],
    ['Chrome on Android', `${droid} Chrome/138.0.0.0 Mobile Safari/537.36`, false, 'chrome'],
    ['Samsung Internet', `${droid} SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`, false, 'samsung'],
    ['Edge on Android', `${droid} Chrome/138.0.0.0 Mobile Safari/537.36 EdgA/138.0.0.0`, false, 'android'],
    ['Firefox on Android', 'Mozilla/5.0 (Android 14; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0', false, 'android'],
    ['Facebook on Android', `${droid.replace(')', '; wv)')} Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/520.0]`, false, 'android-elsewhere'],
    ['Chrome on Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36', false, 'computer'],
  ])('%s', (_, agent, iPhone, browser) => expect(browserOf(agent, iPhone)).toBe(browser));
  it('sends people to the right browser only from the wrong one', () => {
    for (const [b, steps] of Object.entries(INSTALL_STEPS) as [Browser, string[]][]) {
      expect(steps.length, b).toBeGreaterThan(2);
      if (isElsewhere(b)) expect(steps[0], b).toContain('{address}');
      for (const s of steps) expect(s.split('*').length % 2, `every star in "${s}" has its pair`).toBe(1);
    }
  });
});

describe('help', () => {
  const all = ANSWERS.flatMap(([, list]) => list);
  it.each([
    ['mark', 'mark'], ['marking shots', 'mark'], ['move the flag', 'flag'], ['pin', 'flag'], ['competition', 'competition'], ['offline', 'signal'], ['no signal', 'signal'],
    ['gps', 'gps'], ['backup', 'backup'], ['new phone', 'backup'], ['estimate', 'estimate'], ['what leaves', 'leaves'], ['privacy', 'leaves'], ['lost ball', 'lost'], ['wrong hole', 'hole'],
    ['battery', 'battery'], ['install', 'install'], ['left handed', 'left'], ['how do i undo', 'undo'], ['wānaka', ''], ['the', 'flag'],
    ['bigger map', 'map'], ['full screen', 'map'], ['?', 'explain'], ['question mark', 'explain'], ['what does this mean', 'explain'], ['voice', 'voice'], ['metres', 'units'], ['north island', 'missing'], ['finish', 'finish'], ['map is dim', 'battery'], ['vibrate', 'voice'],
  ])('“%s”', (text, id) => expect(findAnswers(text)[0]?.id ?? '').toBe(id));
  it('says nothing for nothing', () => expect(findAnswers(' … ')).toEqual([]));
  it('each answer has its own name, and says something', () => {
    expect(new Set(all.map((a) => a.id)).size).toBe(all.length);
    for (const a of all) {
      expect(a.says.length > 0 || a.id === 'install', a.id).toBe(true);
      for (const s of a.says) expect(s.split('*').length % 2, s).toBe(1);
    }
  });
  it('every button and setting it names is on a screen, by that name', () => {
    const screens = globSync('src/ui/**/*.{ts,tsx}').filter((f) => !/answers|install|hints/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n');
    // How to turn the location on is in the phone's own settings, and the dots are an icon.
    const names = all.filter((a) => a.id !== 'location').flatMap((a) => a.says.flatMap((s) => s.split('*').filter((_, i) => i % 2))).filter((n) => n !== '•••');
    expect([...new Set(names)].filter((n) => !screens.includes(n))).toEqual([]);
  });
});

describe('hints', () => {
  const p = (hints: Record<string, string> = {}) => ({ over: true, hints });
  it('are for nobody who had the app before', () => expect(hintFor(null, 'r/2')).toBeNull());
  it('come one to a hole, and stay with it until put away', () => {
    expect(hintFor(p(), 'r/2')).toBe('explain');
    expect(hintFor(p({ explain: 'r/2' }), 'r/2')).toBe('explain');
    expect(hintFor(p({ explain: 'r/2' }), 'r/3')).toBe('measure');
    expect(hintFor(p({ explain: 'r/2 done' }), 'r/2')).toBeNull();
    expect(hintFor(p({ explain: 'r/2 done' }), 'r/3')).toBe('measure');
  });
  it('leave out what isn’t there, and come to an end', () => {
    expect(hintFor(p({ explain: 'r/1', measure: 'r/2' }), 'r/3', ['why', 'change'])).toBe('more');
    expect(hintFor(p({ explain: 'x', measure: 'a', why: 'b', change: 'c', more: 'd' }), 'r/9')).toBeNull();
    // It was about something that has gone from the screen.
    expect(hintFor(p({ explain: 'x', measure: 'a', why: 'r/4' }), 'r/4', ['why', 'change', 'more'])).toBeNull();
  });
});
