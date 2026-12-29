/** The phone's voice and its buzz, for the whole app. */
import { useSyncExternalStore } from 'react';
import { isIPhone } from './phone.ts';
import { makeVoice, type VoiceNow } from './speaker.ts';

export const voice = makeVoice(
  typeof speechSynthesis === 'undefined' ? undefined : speechSynthesis,
  (words) => new SpeechSynthesisUtterance(words),
  () => document.hidden,
  typeof navigator !== 'undefined' && isIPhone(),
);
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => document.hidden && voice.cut());
  window.addEventListener('pagehide', voice.cut);
  // Headphones pulled out: the rest of it isn't for everyone on the tee.
  navigator.mediaDevices?.addEventListener?.('devicechange', voice.stop);
}

export const useVoice = (): VoiceNow => useSyncExternalStore(voice.subscribe, voice.get);

/** Whether this browser can shake the phone. No iPhone can. */
export const canBuzz = (): boolean => 'vibrate' in navigator;
let buzzes = true;
/** The player's own choice, from Settings. */
export const letBuzz = (on: boolean): void => void (buzzes = on);
export const buzz = (pattern: number | number[] = 60): void => {
  if (buzzes) navigator.vibrate?.(pattern);
};
