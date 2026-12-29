/** Phones that speak, and all the ways they don't. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseBackup } from '../src/store/backup.ts';
import { makeVoice, rankVoices, type Outcome } from '../src/ui/speaker.ts';

const LOCAL = { voiceURI: 'karen', name: 'Karen', lang: 'en-AU', localService: true, default: false };
const NET = { voiceURI: 'google-uk', name: 'Google UK English Female', lang: 'en-GB', localService: false, default: false };
const FRENCH = { voiceURI: 'amelie', name: 'Amélie', lang: 'fr-CA', localService: true, default: true };

interface Said {
  text: string;
  voice: { name: string } | null;
  lang: string;
  rate: number;
  volume: number;
  onstart?: () => void;
  onend?: () => void;
  onerror?: (e: { error: string }) => void;
  onpause?: () => void;
}
/** `does` is what happens to each sentence. */
class Phone {
  voices: (typeof LOCAL)[] = [LOCAL];
  does: (s: Said) => 'speaks' | 'silent' | 'never ends' | 'wants a tap' | 'says no' | 'no signal' = () => 'speaks';
  heard: string[] = [];
  /** Everything asked for, silent ones too. */
  asked: Said[] = [];
  /** One at a time, as on a real one, and the rest wait their turn. */
  line: Said[] = [];
  timer = 0 as unknown as ReturnType<typeof setTimeout>;
  /** The most there has been to hear at once. */
  most = 0;
  tapping = false;
  paused = false;
  get now() {
    return this.line[0] ?? null;
  }
  get speaking() {
    return this.line.length > 0;
  }
  get pending() {
    return this.line.length > 1;
  }
  getVoices = () => this.voices;
  resume = () => void (this.paused = false);
  cancel = () => {
    const were = this.line;
    this.line = [];
    clearTimeout(this.timer);
    for (const s of were) s.onerror?.({ error: 'interrupted' });
  };
  speak = (s: Said) => {
    this.asked.push(s);
    const does = this.does(s);
    if (does === 'wants a tap') return;
    if (does === 'says no') return void s.onerror?.({ error: 'not-allowed' });
    this.line.push(s);
    this.most = Math.max(this.most, this.line.filter((x) => x.volume).length);
    if (this.line.length === 1) this.next();
  };
  private next() {
    const s = this.now;
    if (!s) return;
    const does = this.does(s);
    const over = (ms: number, end: () => void) => (this.timer = setTimeout(() => (this.line.shift(), end(), this.next()), ms));
    if (does === 'silent') return;
    if (does === 'no signal' && s.voice?.name === NET.name) return void over(100, () => s.onerror?.({ error: 'network' }));
    this.timer = setTimeout(() => {
      s.onstart?.();
      if (s.volume) this.heard.push(s.text);
      if (does !== 'never ends') over(s.text.length * 70, () => s.onend?.());
    }, 50);
  }
}
let phone: Phone;
let hidden = false;
const make = (eager = false) => {
  const v = makeVoice(phone as unknown as SpeechSynthesis, (text) => ({ text, voice: null, lang: '', rate: 1, volume: 1 }) as unknown as SpeechSynthesisUtterance, () => hidden, eager);
  v.subscribe(() => undefined);
  return v;
};
const HOW = { pick: null, speed: 'normal' } as const;
/** What became of it, once this long has passed. */
async function after(p: Promise<Outcome>, ms = 60_000): Promise<Outcome | 'still going'> {
  let out: Outcome | 'still going' = 'still going';
  void p.then((o) => (out = o));
  await vi.advanceTimersByTimeAsync(ms);
  return out;
}
const tap = <T>(run: () => T): T => {
  phone.tapping = true;
  const out = run();
  phone.tapping = false;
  return out;
};

beforeEach(() => {
  vi.useFakeTimers();
  phone = new Phone();
  hidden = false;
});
afterEach(() => void vi.useRealTimers());

describe('which voice', () => {
  const v = (name: string, lang: string, localService = true, more = {}) => ({ voiceURI: name, name, lang, localService, default: false, ...more });
  const names = (list: ReturnType<typeof v>[]) => rankVoices(list).map((x) => x.name);
  it('is New Zealand or British first, and never one that uses the internet before one of the phone’s own', () => {
    expect(names([v('Samantha', 'en-US', true, { default: true }), v('Google UK', 'en-GB', false), v('Karen', 'en-AU'), v('Daniel', 'en-GB'), v('Aria', 'en-NZ')])).toEqual(['Aria', 'Daniel', 'Karen', 'Samantha', 'Google UK']);
  });
  it('is only ever an English one', () => {
    expect(names([v('Amélie', 'fr-CA'), v('Anna', 'de-DE'), v('Enea', 'eng-x'), v('Moira', 'en-IE'), v('English United Kingdom', 'en_GB')])).toEqual(['English United Kingdom', 'Moira']);
  });
  it('leaves an iPhone’s joke voices for last, and takes a better copy of a voice first', () => {
    expect(names([v('Bells', 'en-US'), v('Eddy (English (UK))', 'en-GB'), v('Daniel', 'en-GB'), v('Serena (Premium)', 'en-GB'), v('Samantha', 'en-US')])).toEqual(['Serena (Premium)', 'Daniel', 'Samantha', 'Eddy', 'Bells']);
  });
  it('has the names tidied, and each voice once', () => {
    const list = [v('Microsoft Hazel - English (Great Britain)', 'en-GB'), v('Microsoft Hazel - English (Great Britain)', 'en-GB')];
    expect(rankVoices(list)).toMatchObject([{ name: 'Hazel', from: 'British', own: true }]);
    expect(rankVoices([v('Voice', 'en')])).toMatchObject([{ from: 'English' }]);
  });
});

describe('speaking', () => {
  it('says it with the phone’s own voice', async () => {
    phone.voices = [FRENCH, NET, LOCAL];
    const voice = make();
    expect(await after(voice.say('Seven iron.', HOW))).toBe('said');
    expect(phone.asked).toMatchObject([{ text: 'Seven iron.', voice: { name: 'Karen' }, lang: 'en-AU', rate: 1 }]);
    expect(voice.get()).toMatchObject({ speaking: false, needsTap: false, known: true });
  });
  it('uses one that needs the internet only when it was picked', async () => {
    phone.voices = [NET];
    const voice = make();
    expect(await after(voice.say('Seven iron.', HOW))).toBe('none');
    expect(phone.asked).toEqual([]);
    expect(await after(voice.say('Seven iron.', { ...HOW, pick: 'google-uk/en-GB' }))).toBe('said');
    expect(phone.asked).toMatchObject([{ voice: { name: NET.name } }]);
  });
  it('goes to the phone’s own voice when the picked one has no signal, or has gone', async () => {
    phone.voices = [NET, LOCAL];
    phone.does = () => 'no signal';
    const voice = make();
    expect(await after(voice.say('Seven iron.', { ...HOW, pick: 'google-uk/en-GB' }))).toBe('said');
    expect(phone.asked.map((s) => s.voice?.name)).toEqual([NET.name, 'Karen']);
    await after(voice.say('Driver.', { ...HOW, pick: 'someone-else/en-GB' }));
    expect(phone.asked.at(-1)!.voice!.name).toBe('Karen');
  });
  it('says so when there is no voice at all, and waits for a list that comes late', async () => {
    phone.voices = [];
    let voice = make();
    const early = voice.say('Seven iron.', HOW);
    expect(await after(early, 500)).toBe('still going');
    phone.voices = [LOCAL];
    expect(await after(early)).toBe('said');
    phone = new Phone();
    phone.voices = [];
    voice = make();
    expect(await after(voice.say('Seven iron.', HOW))).toBe('none');
    const none = makeVoice(undefined, () => null as never, () => false);
    expect(await after(none.say('Seven iron.', HOW))).toBe('none');
    expect(none.get().known).toBe(true);
    none.stop();
    none.tapped();
  });
  it('gives up on a voice that never ends, and the next one is heard', async () => {
    phone.does = () => 'never ends';
    const voice = make();
    const words = 'Seven iron. Plays 141. Aim left edge of the green.';
    const p = voice.say(words, HOW);
    expect(await after(p, 5000)).toBe('still going');
    expect(await after(p, 10_000)).toBe('said');
    expect(voice.get().speaking).toBe(false);
    expect(phone.speaking).toBe(false);
    phone.does = () => 'speaks';
    expect(await after(voice.say('Driver.', HOW))).toBe('said');
    expect(phone.heard).toEqual([words, 'Driver.']);
  });
  it('tries once more when nothing comes, and then says that it failed', async () => {
    const voice = make();
    await after(voice.say('Driver.', HOW));
    phone.does = () => 'silent';
    expect(await after(voice.say('Seven iron.', HOW))).toBe('failed');
    expect(phone.asked).toHaveLength(3);
    expect(voice.get()).toMatchObject({ speaking: false, needsTap: false });
  });
  it('never speaks over itself: the new one stops the old one first', async () => {
    const voice = make();
    const first = voice.say('Seven iron. Plays 141.', HOW);
    await vi.advanceTimersByTimeAsync(400);
    const second = voice.say('Eight iron. Plays 135.', HOW);
    const third = voice.say('Driver.', HOW);
    expect(await after(first)).toBe('stopped');
    expect(await after(second)).toBe('stopped');
    expect(await after(third)).toBe('said');
    expect(phone.heard).toEqual(['Seven iron. Plays 141.', 'Driver.']);
    expect(phone.most).toBe(1);
  });
  it('is quiet with the phone locked, and stops when it is', async () => {
    const voice = make();
    const p = voice.say('Seven iron. Plays 141.', HOW);
    await vi.advanceTimersByTimeAsync(400);
    hidden = true;
    voice.cut();
    expect(await after(p)).toBe('cut');
    expect(phone.speaking).toBe(false);
    expect(await after(voice.say('Driver.', HOW))).toBe('cut');
    expect(phone.asked).toHaveLength(1);
  });
  it('knows a call from an ending: paused or interrupted by the phone, it was cut off', async () => {
    const voice = make();
    const a = voice.say('Seven iron. Plays 141.', HOW);
    await vi.advanceTimersByTimeAsync(400);
    phone.now!.onpause!();
    expect(await after(a)).toBe('cut');
    const b = voice.say('Seven iron. Plays 141.', HOW);
    await vi.advanceTimersByTimeAsync(400);
    phone.cancel();
    expect(await after(b)).toBe('cut');
    expect(await after(voice.say('Driver.', HOW))).toBe('said');
  });
});

describe('a phone that wants a tap first', () => {
  for (const [what, does] of [['says nothing about it', 'wants a tap'], ['says no', 'says no']] as const) {
    it(`${what}: any tap wakes it, and then it speaks by itself`, async () => {
      let woken = false;
      phone.does = () => ((woken ||= phone.tapping), woken ? 'speaks' : does);
      const voice = make();
      expect(await after(voice.say('Seven iron.', HOW))).toBe('blocked');
      expect(voice.get().needsTap).toBe(true);
      tap(voice.tapped);
      expect(voice.get().needsTap).toBe(false);
      await vi.advanceTimersByTimeAsync(500);
      expect(await after(voice.say('Seven iron.', HOW))).toBe('said');
      expect(phone.heard).toEqual(['Seven iron.']);
      // It is awake, so later taps do nothing.
      const asked = phone.asked.length;
      tap(voice.tapped);
      expect(phone.asked).toHaveLength(asked);
    });
    it(`${what}: a tap on the button itself is enough, and speaks while the tap lasts`, async () => {
      let woken = false;
      phone.does = () => ((woken ||= phone.tapping), woken ? 'speaks' : does);
      const voice = make(true);
      const p = tap(() => (voice.tapped(), voice.say('Seven iron.', HOW)));
      expect(phone.asked.map((s) => s.text)).toEqual([' ', 'Seven iron.']);
      expect(await after(p)).toBe('said');
      expect(phone.heard).toEqual(['Seven iron.']);
    });
  }
  it('uses up no tap on a phone that never asked for one', () => {
    const voice = make();
    tap(voice.tapped);
    expect(phone.asked).toEqual([]);
  });
});

describe('in a backup', () => {
  const read = (settings: object) => parseBackup(JSON.stringify({ app: 'nz-golf-caddie', version: 1, exportedAt: 1, bags: [], clubs: [], settings })).settings;
  it('is whether it speaks and how fast, and not which voice', () => {
    expect(read({ voice: { on: true, itself: false, pick: 'google-uk/en-GB', speed: 'slow' }, buzz: false })).toMatchObject({ voice: { on: true, itself: false, pick: null, speed: 'slow' }, buzz: false });
    expect(read({ voice: { on: 'yes', speed: 9 }, buzz: 3 })).toMatchObject({ voice: { on: false, itself: true, pick: null, speed: 'normal' } });
    expect(read({})).not.toHaveProperty('voice');
    expect(read({ buzz: 3 })).not.toHaveProperty('buzz');
  });
});
