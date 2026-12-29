/** Reading the club out: whether, when, and in which voice. And the shake when a shot is marked. */
import { useState } from 'react';
import type { Settings, VoiceSettings } from '../../bag/model.ts';
import { useCompetition } from '../../store/competition.ts';
import { saveSettings } from '../../store/db.ts';
import { Choice, Icon, Switch } from '../controls.tsx';
import { Group } from '../layout.tsx';
import { clubSaid, farWords } from '../play/spoken.ts';
import { isIPhone } from '../phone.ts';
import { QUIET, type Outcome, type Voice } from '../speaker.ts';
import type { Units } from '../units.ts';
import { canBuzz, useVoice, voice } from '../voice.ts';
import { SubPage } from './SubPage.tsx';

/** More than this and the list hides the rest of the page. An iPhone has about thirty. */
const FEW = 4;
const TROUBLE: Partial<Record<Outcome, string>> = {
  failed: 'The voice didn’t start. Try another one.',
  blocked: 'The voice didn’t start. Try once more.',
  none: 'This phone has no English voice of its own.',
};

export function VoicePage({ settings, units }: { settings: Settings; units: Units }) {
  const now = settings.voice ?? QUIET;
  const competition = useCompetition();
  const { voices, known, speaking } = useVoice();
  const [all, setAll] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const own = voices.filter((v) => v.own);
  const others = voices.filter((v) => !v.own);
  const picked = voices.find((v) => v.id === now.pick);
  const example = competition
    ? `${farWords(141, units)} to the flag.`
    : clubSaid({ best: { name: '7-iron', size: 'full', drift: 9 }, distanceM: 135, playsLikeM: units.metres(141), leavesM: null, guessed: false, notSure: false, sides: [-9, 9], atFlag: true }, units);
  /** Always straight from a tap, so the phone lets it, and that also counts as the tap it wants before it speaks by itself. */
  const hear = (how: VoiceSettings) => {
    setTrouble(null);
    void voice.say(example, how).then((o) => setTrouble(TROUBLE[o] ?? null));
  };
  const set = (change: Partial<VoiceSettings>, say = true) => {
    const next = { ...now, ...change };
    void saveSettings({ voice: next });
    if (say) hear(next);
  };
  const row = (v: Voice | null) => {
    const on = v ? v === picked : !picked;
    return (
      <button key={v?.id ?? 'best'} className="row pick" aria-pressed={on} onClick={() => set({ pick: v?.id ?? null })}>
        <span className="row-text">
          {v?.name ?? 'Best on this phone'}
          <small>{v?.from ?? (own[0] ? `${own[0].name}, ${own[0].from}` : 'None yet')}</small>
        </span>
        {on && <Icon name="check" />}
      </button>
    );
  };
  const shown = own.filter((v, i) => all || i < FEW || v === picked);
  return (
    <SubPage title="Voice and vibration">
      <Group note={competition ? 'In a competition it says how far it is and nothing else.' : 'It says the club, what the shot plays like and where to aim. In a competition it only says how far.'}>
        <Switch
          label="Voice"
          hint="A “Say it” button on the hole you’re playing"
          value={now.on}
          onChange={(on) => {
            if (!on) voice.stop();
            set({ on }, on);
          }}
        />
        {now.on && (
          <>
            <Switch label="Speak without a tap" hint="Once you’ve stopped at your ball. Never while you walk, on the green or with the screen off" value={now.itself} onChange={(itself) => set({ itself }, false)} />
            <button className="row action" onClick={() => (speaking ? voice.stop() : hear(now))}>
              {speaking ? 'Stop' : 'Try it'}
            </button>
          </>
        )}
      </Group>
      {now.on && (
        <>
          {(trouble ?? (known && !own.length && !picked)) && (
            <p className="warn" role="alert">
              {trouble ?? TROUBLE.none} {!own.length && (isIPhone() ? 'You can add one in your iPhone’s settings, under Accessibility.' : 'You can add one in your phone’s settings, under text-to-speech.')}
            </p>
          )}
          <p className="note">
            Can’t hear it? Turn the volume up, and check that the phone isn’t on silent. With headphones on, you’ll hear it there. After the app is opened, some phones want one tap before it can speak.
          </p>
          <Group>
            <div className="row stack">
              <Choice label="Speed" value={now.speed} options={[['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']]} onChange={(speed) => set({ speed })} />
            </div>
          </Group>
          <Group title="Which voice" note="These are on this phone. They work with no signal, and nothing leaves the phone.">
            {row(null)}
            {shown.map(row)}
            {shown.length < own.length && (
              <button className="row action" onClick={() => setAll(true)}>
                Show all {own.length}
              </button>
            )}
          </Group>
          {others.length > 0 && (
            <Group title="Voices that use the internet" note="Your browser sends the words to the company that makes the voice. They’re only used if you pick one here. With no signal, the phone’s own voice speaks instead.">
              {others.filter((v, i) => all || i < FEW || v === picked).map(row)}
            </Group>
          )}
        </>
      )}
      {canBuzz() ? (
        <Group>
          <Switch
            label="Vibrate"
            hint="When a shot is marked, or the time to look for a ball is up"
            value={settings.buzz !== false}
            onChange={(on) => {
              void saveSettings({ buzz: on });
              if (on) navigator.vibrate(60);
            }}
          />
        </Group>
      ) : (
        <p className="note">{isIPhone() ? 'iPhones don’t let web apps vibrate' : 'This browser can’t make the phone vibrate'}, so a marked shot only shows on the screen.</p>
      )}
    </SubPage>
  );
}
