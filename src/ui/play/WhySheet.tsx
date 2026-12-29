/** Behind the club: where the shots finish, how the other clubs compare, and what isn't known. Never opened in a competition. */
import { useMemo } from 'react';
import type { Bag, Club, Settings } from '../../bag/model.ts';
import { STRATEGIES, type CaddieAnswer, type CaddieQuestion, type Choice as Shot } from '../../caddie/caddie.ts';
import type { Scene } from '../../caddie/scene.ts';
import { lineOf } from '../../caddie/shot.ts';
import { stanceAt } from '../../caddie/stance.ts';
import { besideWords, confidenceWords, STRATEGY_WORDS, SWING_WORDS, whereWords } from '../../caddie/words.ts';
import { saveSettings } from '../../store/db.ts';
import { useAsk } from '../../worker/client.ts';
import { Choice, Estimate } from '../controls.tsx';
import { Group } from '../layout.tsx';
import type { Units } from '../units.ts';
import { SideView } from './SideView.tsx';

interface Props {
  smart: CaddieAnswer;
  /** What it was worked out from. */
  asked: CaddieQuestion;
  scene: Scene;
  settings: Settings;
  units: Units;
  bag: Bag;
  clubs: Club[];
}
export function WhySheet({ smart, asked, scene, settings, units: u, bag, clubs }: Props) {
  const { from, target, lie, accuracyM } = asked.setup;
  const { reply: trees } = useAsk<'trees'>(scene.known.trees === 'none' ? null : { kind: 'trees', bag, clubs, question: asked });
  const stance = useMemo(() => stanceAt(scene, from, lineOf(from, target), { lie, accuracyM: accuracyM ?? null }), [scene, from, target, lie, accuracyM]);
  const { best, others } = smart;
  const strategy = settings.strategy ?? 'normal';
  return (
    <>
      <p className="lead">
        {smart.why.replace(/\.$/, '')}. {confidenceWords(smart.confidence, asked.setup)}.
      </p>
      <SideView scene={scene} from={from} choice={best} flag={asked.flag} units={u} stance={stance} advice={trees} underTrees={lie === 'trees'} leftHanded={bag.leftHanded} />
      <Group
        title={
          <>
            Where it finishes <Estimate />
          </>
        }
        note={`Out of a few hundred tries with your own scatter. The oval on the map holds about two in three of them. ${scene.known.fairways ? '' : 'The fairway isn’t mapped here. '}`.trim()}
      >
        {whereWords(best.chances, scene.known).map(([label, share, part]) => (
          <div key={label} className="row where">
            <span className="row-text">{label}</span>
            <b>{share}</b>
            <i aria-hidden style={{ '--part': part } as React.CSSProperties} />
          </div>
        ))}
      </Group>
      <Group title="Other clubs" note="Strokes are to finish the hole from here, on average. They come from a table of estimates, which you can change in Settings.">
        {[best, ...others].map((c) => (
          <Other key={`${c.option.clubId}/${c.option.size}`} c={c} best={c === best} units={u} />
        ))}
      </Group>
      {smart.missing.length > 0 && (
        <Group title="Not known here">
          {smart.missing.map((m) => (
            <p key={m} className="row prose">
              {m}.
            </p>
          ))}
        </Group>
      )}
      <Group title="How to play it" note={`${STRATEGY_WORDS[strategy].what} This stays until you change it.`}>
        <div className="row stack">
          <Choice hideLabel label="How to play it" value={strategy} options={STRATEGIES.map((s) => [s, STRATEGY_WORDS[s].name] as const)} onChange={(strategy) => void saveSettings({ strategy })} />
        </div>
      </Group>
      <p className="note">
        <a href="#settings/caddie">Strokes and lay-ups</a>
      </p>
    </>
  );
}
const Other = ({ c, best, units }: { c: Shot; best: boolean; units: Units }) => (
  <div className={best ? 'row strong other' : 'row other'}>
    <span className="row-text">
      {c.option.name}
      {c.option.size !== 'full' && `, ${SWING_WORDS[c.option.size].toLowerCase()}`}
      <small>{besideWords(c.option.past, c.risk, units)}</small>
    </span>
    <b>{c.strokes.toFixed(1)}</b>
  </div>
);
