/**
 * Speaks a sentence at a time with one of the phone's voices. Every phone does this a little differently, and some of them go
 * quiet or never finish without saying so, so whatever happens each sentence ends, and the next one can be said.
 */
import type { VoiceSettings } from '../bag/model.ts';

/** Off until the player turns it on. Then it speaks by itself as well, until they say not to. */
export const QUIET: VoiceSettings = { on: false, itself: true, pick: null, speed: 'normal' };

export interface Voice {
  id: string;
  name: string;
  /** "British". */
  from: string;
  /** Made on the phone. The others send the words to the company behind the voice. */
  own: boolean;
}
type Raw = Pick<SpeechSynthesisVoice, 'voiceURI' | 'name' | 'lang' | 'localService' | 'default'>;

/** Nearest to home first. */
const FROM: Record<string, string> = { NZ: 'New Zealand', GB: 'British', AU: 'Australian', IE: 'Irish', ZA: 'South African', CA: 'Canadian', US: 'American', IN: 'Indian' };
const HOME = Object.keys(FROM);
/** Apple's joke voices, and its old robots. They stay on the list, at the end of it. */
const ODD = /eloquence|^(albert|bad news|bahh|bells|boing|bubbles|cellos|eddy|flo|fred|good news|grandma|grandpa|jester|junior|kathy|organ|ralph|reed|rocko|sandy|shelley|superstar|trinoids|whisper|wobble|zarvox)\b/i;
const country = (lang: string): string => /[-_]([a-z]{2})\b/i.exec(lang)?.[1]?.toUpperCase() ?? '';
export const voiceId = (v: Pick<Raw, 'voiceURI' | 'name' | 'lang'>): string => `${v.voiceURI || v.name}/${v.lang}`;
/** The English ones, best first: made on the phone, then New Zealand and British, then what the phone itself would use. */
export function rankVoices<T extends Raw>(list: readonly T[]): (Voice & { raw: T })[] {
  const place = (v: T) => {
    const at = HOME.indexOf(country(v.lang));
    const odd = ODD.test(v.name) || ODD.test(v.voiceURI);
    return [v.localService ? 0 : 1, odd ? 1 : 0, at < 0 ? HOME.length : at, /premium|enhanced|natural/i.test(v.voiceURI + v.name) ? 0 : 1, v.default ? 0 : 1];
  };
  return list
    .filter((v) => /^en\b|^en[-_]/i.test(v.lang))
    .filter((v, i, all) => all.findIndex((w) => voiceId(w) === voiceId(v)) === i)
    .map((v, i) => ({ v, by: [...place(v), i] }))
    .sort((a, b) => a.by.map((n, k) => n - b.by[k]!).find((d) => d !== 0) ?? 0)
    .map(({ v }) => ({
      raw: v, id: voiceId(v), own: v.localService, from: FROM[country(v.lang)] ?? 'English',
      // "Microsoft Hazel - English (Great Britain)" and "Daniel (English (UK))"
      name: v.name.replace(/^Microsoft /, '').replace(/ - English.*$/, '').replace(/ \(English.*$/, ''),
    }));
}

export type Outcome =
  | 'said'
  /** By the player, or by the next sentence. */
  | 'stopped'
  /** By the phone: a call, or the screen going off. */
  | 'cut'
  /** The phone wants a tap first. */
  | 'blocked'
  | 'failed'
  /** No voice of the phone's own, and none picked. */
  | 'none';
export interface VoiceNow {
  voices: Voice[];
  /** The phone has given its list, or has had long enough to. */
  known: boolean;
  speaking: boolean;
  needsTap: boolean;
}

/** A voice of the phone's own starts at once. The first time after the phone was turned on can take a second or two. */
const START_MS = 3500;
/** Then a sentence takes about 70 ms a letter. Well past that, it isn't going to end by itself. */
const limit = (words: string): number => 4000 + 140 * words.length;
/** Said straight after stopping another one, some phones lose the new one. */
const BREATH_MS = 150;
const RATE: Record<VoiceSettings['speed'], number> = { slow: 0.8, normal: 1, fast: 1.25 };
const [LOOK_MS, LOOKS] = [300, 12];

/** `hidden` is whether the app is out of sight. `eager` phones say nothing about wanting a tap, so the first one is always used. */
export function makeVoice(synth: SpeechSynthesis | undefined, utter: (words: string) => SpeechSynthesisUtterance, hidden: () => boolean, eager = false) {
  let list: ReturnType<typeof rankVoices<SpeechSynthesisVoice>> = [];
  let view: VoiceNow = { voices: [], known: !synth, speaking: false, needsTap: false };
  const listeners = new Set<() => void>();
  const show = (c: Partial<VoiceNow>) => {
    view = { ...view, ...c };
    for (const f of listeners) f();
  };

  // ---- Which voices there are ----

  let looks = 0;
  /** Many browsers give none at first, and a list a moment later. */
  const look = () => {
    const got = synth!.getVoices();
    if (got.length) list = rankVoices(got);
    if (got.length || ++looks > LOOKS) return show({ voices: list, known: true });
    setTimeout(look, LOOK_MS);
  };
  const begin = () => {
    if (!synth || looks) return;
    looks = 1;
    // Older iPhones only have the second of these.
    if (synth.addEventListener) synth.addEventListener('voiceschanged', look);
    else synth.onvoiceschanged = look;
    look();
  };
  /** One over the internet only if it was picked, and nothing at all without a voice known to be one or the other. */
  const choose = (pick: string | null) => list.find((v) => v.id === pick) ?? list.find((v) => v.own) ?? null;

  // ---- Speaking ----

  /** Held here as well, because Chrome forgets a sentence nobody holds, and then never says that it ended. */
  let now: { said: SpeechSynthesisUtterance; end: (o: Outcome) => void } | null = null;
  /** The silent one that a tap is used for. */
  let nothing: SpeechSynthesisUtterance | null = null;
  /** It has spoken since the page was opened, so it won't want a tap again. */
  let woken = false;
  let turn = 0;

  const start = (words: string, { raw }: { raw: SpeechSynthesisVoice }, speed: VoiceSettings['speed']): Promise<Outcome> =>
    new Promise((done) => {
      const said = utter(words);
      said.voice = raw;
      said.lang = raw.lang.replace('_', '-');
      said.rate = RATE[speed];
      let timer: ReturnType<typeof setTimeout>;
      const end = (o: Outcome) => {
        if (now?.said !== said) return;
        now = null;
        clearTimeout(timer);
        show({ speaking: false, ...(o === 'blocked' && { needsTap: true }) });
        done(o);
      };
      const giveUp = (o: Outcome) => {
        if (now?.said !== said) return;
        end(o);
        synth!.cancel();
      };
      said.onstart = () => {
        if (now?.said !== said) return;
        woken = true;
        clearTimeout(timer);
        timer = setTimeout(giveUp, limit(words) / RATE[speed], 'said');
        if (view.needsTap) show({ needsTap: false });
      };
      said.onend = () => end('said');
      said.onerror = ({ error }) => end(error === 'not-allowed' ? 'blocked' : error === 'interrupted' || error === 'canceled' ? 'cut' : 'failed');
      said.onpause = () => giveUp('cut'); // nothing here ever pauses it, so that was the phone
      now = { said, end };
      timer = setTimeout(() => giveUp(woken ? 'failed' : 'blocked'), START_MS);
      show({ speaking: true });
      synth!.speak(said);
    });
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const finish = (o: Outcome) => {
    turn++;
    const speaking = !!now;
    now?.end(o);
    if (synth && (speaking || synth.speaking || synth.pending)) synth.cancel();
  };
  return {
    subscribe: (f: () => void) => {
      begin();
      listeners.add(f);
      return () => void listeners.delete(f);
    },
    get: () => view,
    /** Nothing is ever said over anything else: what was being said gives way. Called in a tap, it speaks before this returns. */
    async say(words: string, { pick, speed }: Pick<VoiceSettings, 'pick' | 'speed'>): Promise<Outcome> {
      begin();
      if (hidden()) return 'cut';
      const mine = ++turn;
      while (!view.known) {
        await wait(LOOK_MS);
        if (mine !== turn) return 'stopped';
      }
      const voice = choose(pick);
      if (!synth || !voice) return 'none';
      // The silent one is over in no time, and the phone would lose this one if that was stopped for it.
      if (now || (!nothing && (synth.speaking || synth.pending))) {
        now?.end('stopped');
        synth.cancel();
        // Not before the phone has spoken once. Until then it only does so while the tap lasts.
        if (woken) await wait(BREATH_MS);
        if (mine !== turn) return 'stopped';
      }
      if (synth.paused) synth.resume();
      const out = await start(words, voice, speed);
      if (out !== 'failed') return out;
      await wait(BREATH_MS);
      if (mine !== turn || hidden()) return 'failed';
      // Most often there is no signal for a voice that needs one, and the phone's own does instead. Otherwise it is one more go.
      return start(words, choose(voice.own ? pick : null) ?? voice, speed);
    },
    stop: () => finish('stopped'),
    /** The screen has gone off, or another app is up. */
    cut: () => finish('cut'),
    /** Call it in a tap, any tap. It says nothing out loud, and after that the phone lets the app speak by itself. */
    tapped() {
      if (!synth || woken || !(eager || view.needsTap) || synth.speaking || synth.pending || hidden()) return;
      const silent = (nothing = utter(' '));
      silent.volume = 0;
      silent.onstart = () => void (woken = true);
      silent.onend = () => void ((woken = true), (nothing = null));
      silent.onerror = () => void (nothing = null);
      synth.speak(silent);
      if (view.needsTap) show({ needsTap: false });
    },
  };
}
