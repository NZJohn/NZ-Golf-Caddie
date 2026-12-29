import { useEffect, useRef, useState } from 'react';
import { announce } from '../announce.tsx';
import { Icon } from '../controls.tsx';
import '../courses/list.css';
import { BackButton, Group, Screen } from '../layout.tsx';
import { cameFrom } from '../route.ts';
import { ANSWERS, findAnswers, type Answer } from './answers.ts';
import { InstallSteps, rich } from './Steps.tsx';
import './welcome.css';

/** Kept while the app is open, so that trying what an answer says and coming back finds it as it was. */
let typed = '';

export default function Help({ id }: { id?: string | undefined }) {
  const [text, setText] = useState(id ? '' : typed);
  typed = text;
  // From the middle of a round, Back is back to the round.
  const [round] = useState(() => /^play\/(?!new|practice|stats)[^/]+$/.exec(cameFrom())?.[0]);
  const found = text.trim() ? findAnswers(text) : null;
  const count = found?.length ?? null;
  useEffect(() => {
    if (count !== null) announce(count === 1 ? '1 answer' : count ? `${count} answers` : 'No answers found');
  }, [text, count]);
  const list = (answers: Answer[]) => answers.map((a) => <One key={a.id} answer={a} open={a.id === id || answers.length === 1} />);
  return (
    <Screen pushed title="Help" left={<BackButton to={round ?? 'settings'}>{round ? 'Your round' : 'Settings'}</BackButton>}>
      <div className="find">
        <label>
          <Icon name="search" />
          <input
            type="search"
            aria-label="Search help"
            placeholder="A word or two, such as flag"
            autoComplete="off"
            enterKeyHint="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </label>
        {text && (
          <button aria-label="Clear the search" onClick={() => setText('')}>
            <Icon name="close" />
          </button>
        )}
      </div>
      {!found ? (
        ANSWERS.map(([title, answers]) => (
          <Group key={title} title={title}>
            {list(answers)}
          </Group>
        ))
      ) : found.length ? (
        <Group title={found.length === 1 ? '1 answer' : `${found.length} answers`}>{list(found)}</Group>
      ) : (
        <p className="lead">Nothing on “{text.trim()}”. Try one plain word, such as score, wind or backup.</p>
      )}
    </Screen>
  );
}

function One({ answer: { id, question, says }, open }: { answer: Answer; open: boolean }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!open) return;
    ref.current!.open = true;
    if (location.hash.endsWith(`/${id}`)) ref.current!.scrollIntoView({ block: 'center' });
  }, [open]);
  return (
    <details ref={ref} className="ask">
      <summary className="row">
        <span className="row-text">{question}</span>
        <Icon name="next" />
      </summary>
      {id === 'install' ? (
        <InstallSteps />
      ) : (
        <div className="says">
          {says.map((p) => (
            <p key={p}>{rich(p)}</p>
          ))}
        </div>
      )}
    </details>
  );
}
