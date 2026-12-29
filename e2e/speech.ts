/** A voice for the browser in the tests, which has none of its own, with the trouble real phones give. Keeps what it was asked to say. */
import type { Page } from '@playwright/test';

export interface Said {
  text: string;
  voice: string | null;
  /** When it was asked for, and when it was over, by the page's own clock. */
  at: number;
  over: number | null;
  /** It was let finish. */
  whole: boolean;
}
export type Does = 'speaks' | 'never ends' | 'wants a tap';
export interface FakeVoice {
  id: string;
  name: string;
  lang: string;
  /** False for one that sends the words to a company. */
  own: boolean;
}
export const KAREN: FakeVoice = { id: 'karen', name: 'Karen', lang: 'en-AU', own: true };
export const HAZEL: FakeVoice = { id: 'hazel', name: 'Microsoft Hazel - English (Great Britain)', lang: 'en-GB', own: true };
export const GOOGLE: FakeVoice = { id: 'google-uk', name: 'Google UK English Female', lang: 'en-GB', own: false };

/** Before the page opens. */
export async function giveVoice(page: Page, { voices = [KAREN, HAZEL], does = 'speaks' }: { voices?: FakeVoice[]; does?: Does } = {}): Promise<void> {
  await page.addInitScript(
    ([voices, does]) => {
      interface Words extends EventTarget {
        text: string;
        voice: { name: string } | null;
        volume: number;
        onstart?: () => void;
        onend?: () => void;
        onerror?: (e: { error: string }) => void;
      }
      const w = window as unknown as { said: Said[]; voiceDoes: Does };
      w.said = [];
      w.voiceDoes = does;
      let line: { words: Words; said: Said }[] = [];
      let timer = 0;
      let woken = false;
      // Not `navigator.userActivation`: looking at the page from a test counts as a tap there.
      let tapping = false;
      for (const e of ['touchend', 'click'])
        window.addEventListener(e, (x) => void (x.isTrusted && ((tapping = true), setTimeout(() => (tapping = false)))), true);
      const next = () => {
        const now = line[0];
        if (!now) return;
        timer = window.setTimeout(() => {
          now.words.onstart?.();
          if (w.voiceDoes === 'never ends') return;
          timer = window.setTimeout(() => {
            line.shift();
            Object.assign(now.said, { over: performance.now(), whole: true });
            now.words.onend?.();
            next();
          }, now.words.text.length * 40);
        }, 30);
      };
      const synth = {
        get speaking() {
          return line.length > 0;
        },
        get pending() {
          return line.length > 1;
        },
        paused: false,
        resume: () => undefined,
        getVoices: () => voices.map((v) => ({ voiceURI: v.id, name: v.name, lang: v.lang, localService: v.own, default: false })),
        addEventListener: () => undefined,
        cancel: () => {
          clearTimeout(timer);
          const were = line;
          line = [];
          for (const { words, said } of were) {
            said.over = performance.now();
            words.onerror?.({ error: 'interrupted' });
          }
        },
        speak: (words: Words) => {
          // As on an iPhone, which says nothing about it.
          woken ||= w.voiceDoes !== 'wants a tap' || tapping;
          if (!woken) return;
          const said: Said = { text: words.text, voice: words.voice?.name ?? null, at: performance.now(), over: null, whole: false };
          if (words.volume) w.said.push(said);
          line.push({ words, said });
          if (line.length === 1) next();
        },
      };
      Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        value: class {
          volume = 1;
          voice = null;
          constructor(readonly text: string) {}
        },
        configurable: true,
      });
    },
    [voices, does] as const,
  );
}
/** Everything it was asked to say out loud since the page was opened. */
export const said = (page: Page): Promise<Said[]> => page.evaluate(() => (window as unknown as { said: Said[] }).said);
export const words = async (page: Page): Promise<string[]> => (await said(page)).map((s) => s.text);
/** From now on. */
export const voiceDoes = (page: Page, does: Does): Promise<void> => page.evaluate((d) => void ((window as unknown as { voiceDoes: Does }).voiceDoes = d), does);
