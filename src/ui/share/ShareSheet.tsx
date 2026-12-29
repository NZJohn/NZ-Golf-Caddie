/**
 * Everything that can leave the phone after a round, in one place: a picture of the card, tables for a spreadsheet, and the
 * round as a file. Nothing goes anywhere by itself. The phone's own share sheet asks who gets it, or it is saved here.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Settings } from '../../bag/model.ts';
import { stamp } from '../../round/competition.ts';
import { plural } from '../../round/scoreWords.ts';
import type { Round, RoundEvent, RoundState } from '../../round/types.ts';
import { holesCsv, shotsCsv } from '../../stats/csv.ts';
import type { RoundFacts } from '../../stats/types.ts';
import { useCompetition, useCompetitionKnown } from '../../store/competition.ts';
import { db, saveSettings } from '../../store/db.ts';
import { isOf } from '../../store/makeFacts.ts';
import { useFacts } from '../../store/stats.ts';
import { Icon, Switch } from '../controls.tsx';
import { Group, Sheet } from '../layout.tsx';
import { canShare, download, give, roundsFile, share, sharesToSave, useReady } from '../saveFile.ts';
import { fileName } from './fileName.ts';
import { inWords, ownName, pictureOf, type Names } from './card.ts';
import { makePicture } from './paint.ts';
import './share.css';

/** For the summary of a finished round. */
export function ShareRound({ state, events, settings }: { state: RoundState; events: RoundEvent[]; settings: Settings }) {
  const [open, setOpen] = useState(false);
  const strict = useCompetition();
  const known = useCompetitionKnown();
  // An older round, looked at in the middle of a competition.
  if (strict) return known ? <p className="note">You can share this round once you’ve finished your competition round.</p> : null;
  return (
    <>
      <ShareButton onClick={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title="Share or save">
        <CardPicture state={state} events={events} settings={settings} />
        <RoundFiles state={state} />
      </Sheet>
    </>
  );
}
/** For "Your game": every round at once. */
export function ShareAll() {
  const [open, setOpen] = useState(false);
  // Its own look at them, because the screen leaves out Ambrose rounds.
  const { rounds = [], working = 1 } = useFacts() ?? {};
  return (
    <>
      <Group>
        <button className="row action" onClick={() => setOpen(true)}>
          Share or save every round
        </button>
      </Group>
      <Sheet open={open} onClose={() => setOpen(false)} title="Share or save">
        <Files
          rounds={rounds}
          name={(what) => fileName(`golf-${what}`, 'csv')}
          wait={working ? `Working out ${plural(working, 'more round')}` : rounds.length ? null : 'No finished rounds yet'}
          app={{ label: 'Every round, for this app', hint: 'Loads like a backup, on this phone or another. Everyone’s names are in it.', round: undefined }}
          note={`The tables have ${plural(rounds.length, 'finished round')} in them. Practice rounds are left out.`}
        />
      </Sheet>
    </>
  );
}
const ShareButton = ({ onClick }: { onClick: () => void }) => (
  <button className="btn grey" onClick={onClick}>
    <Icon name="share" />
    Share or save
  </button>
);

const PNG = ['image/png', 'golf-card.png'] as const;
/** The picture, made before anyone asks for it: a phone opens its share sheet only straight after a tap. */
function CardPicture({ state, events, settings }: { state: RoundState; events: RoundEvent[]; settings: Settings }) {
  const { round } = state;
  const others = round.players.length > 1;
  const [names, setNames] = useState<Names>(() => settings.onPicture ?? { me: ownName(state), others: true });
  const picture = useMemo(() => pictureOf(state, stamp(round, events), names), [state, round, events, names]);
  const [made, setMade] = useState<{ file: File; url: string; of: typeof picture } | null>(null);
  const [said, setSaid] = useState<{ problem?: string; done?: string }>({});
  const first = useRef(true);
  useEffect(() => {
    let gone = false;
    // The first one at once, and later ones when they stop typing.
    const timer = setTimeout(
      () => {
        makePicture(picture, fileName('golf-card', 'png', round)).then(
          (file) => !gone && setMade({ file, url: URL.createObjectURL(file), of: picture }),
          (e: Error) => !gone && setSaid({ problem: e.message }),
        );
      },
      first.current ? 0 : 200,
    );
    first.current = false;
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [picture, round]);
  useEffect(() => () => void (made && URL.revokeObjectURL(made.url)), [made]);
  const change = (c: Partial<Names>) => {
    const now = { ...names, ...c };
    setNames(now);
    setSaid({});
    void saveSettings({ onPicture: now }).catch(() => undefined);
  };
  // Never one with names on it that they have just taken off.
  const file = made?.of === picture ? made.file : null;
  const run = async (how: (f: File) => boolean | Promise<boolean>, done: string) => {
    if (!file) return;
    setSaid({});
    try {
      if (await how(file)) setSaid({ done });
    } catch (e) {
      setSaid({ problem: (e as Error).message });
    }
  };
  const sheet = canShare(...PNG);
  return (
    <>
      <div className="card-picture">{made ? <img src={made.url} alt={inWords(picture)} /> : <span className="note">{said.problem ? '' : 'Drawing the card…'}</span>}</div>
      <Group>
        <label className="row">
          <span className="row-text">Your name</span>
          <input className="text" value={names.me} placeholder="Me" maxLength={24} autoComplete="off" autoCapitalize="words" enterKeyHint="done" onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} onChange={(e) => change({ me: e.target.value })} />
        </label>
        {others && <Switch label="Other players’ names" hint={names.others ? undefined : 'They are “Player 2” and so on'} value={names.others} onChange={(v) => change({ others: v })} />}
      </Group>
      <div className="finish">
        {sheet && (
          <button className="btn" disabled={!file} onClick={() => void run(share, '')}>
            <Icon name="share" />
            Share the picture
          </button>
        )}
        {!sharesToSave(...PNG) && (
          <button className={sheet ? 'btn grey' : 'btn'} disabled={!file} onClick={() => void run(download, 'The picture is in your downloads.')}>
            <Icon name="download" />
            Save the picture
          </button>
        )}
        {said.problem && (
          <p className="warn" role="alert">
            {said.problem}
          </p>
        )}
        <p className="note" role="status">
          {said.done || (sheet && sharesToSave(...PNG) ? 'To keep it with your photos, pick Save Image.' : '')}
        </p>
      </div>
    </>
  );
}

/** Tables and the round itself. */
function RoundFiles({ state }: { state: RoundState }) {
  const { round } = state;
  const facts = useFacts();
  // Not the ones from before a score was put right.
  const mine = facts?.rounds.filter((r) => r.id === round.id && isOf(r, round)) ?? [];
  const wait = mine.length ? null : !facts || facts.working ? 'Working it out' : 'This round couldn’t be worked out';
  return (
    <Files
      rounds={round.practice ? null : mine}
      name={(what) => fileName(`golf-${what}`, 'csv', round)}
      wait={wait}
      app={{ label: 'The round, for this app', hint: `Loads like a backup, on this phone or another.${round.players.length > 1 ? ' Everyone’s names are in it.' : ''}`, round }}
      note={round.practice ? 'Practice rounds don’t go in tables.' : mine[0]?.missing.join(' ')}
    />
  );
}

interface FilesProps {
  /** Null when there are no tables to offer. */
  rounds: RoundFacts[] | null;
  name: (what: 'holes' | 'shots') => string;
  /** Why the tables can't be had yet. */
  wait: string | null;
  /** `round` is undefined for all of them. */
  app: { label: string; hint: string; round: Round | undefined };
  note?: string | undefined;
}
function Files({ rounds, name, wait, app, note }: FilesProps) {
  const [said, setSaid] = useState<{ id: string; text: string; bad?: boolean } | null>(null);
  // Read before the tap, not after: an iPhone opens its share sheet only straight after one.
  const clubs = useLiveQuery(() => db.clubs.toArray(), []);
  const forApp = useReady(() => roundsFile(app.round), app.round?.id ?? 'all');
  const none = !!rounds?.every((r) => r.holes.every((h) => !h.shots.length));
  const csv = (text: string, file: string) => give(new File([text], file, { type: 'text/csv' }));
  const row = (id: string, label: string, hint: string, save: () => Promise<boolean>, off = false) => {
    const now = said?.id === id ? said : null;
    const tap = async () => {
      setSaid(null);
      try {
        if (await save()) setSaid({ id, text: sharesToSave('text/csv', 'x.csv') ? 'Done' : 'It is in your downloads' });
      } catch (e) {
        setSaid({ id, text: (e as Error).message, bad: true });
      }
    };
    return (
      <button className="row action file-row" disabled={off} onClick={() => void tap()}>
        <span className="row-text">
          {label}
          <small>{now ? now.text : hint}</small>
        </span>
        <Icon name={now && !now.bad ? 'check' : now ? 'warn' : 'download'} />
      </button>
    );
  };
  return (
    <Group title="Files" note={note || undefined}>
      {rounds && row('holes', 'Holes, for a spreadsheet', wait ?? 'Scores, putts, fairways and greens. One row to a hole', () => csv(holesCsv(rounds), name('holes')), !!wait)}
      {rounds && row('shots', 'Shots, for a spreadsheet', wait ?? (none ? 'No shots were marked' : 'Clubs, distances, lies and wind. One row to a shot'), () => csv(shotsCsv(rounds, clubs), name('shots')), !!wait || none || !clubs)}
      {row('app', app.label, app.hint, async () => give(await forApp()))}
      <p className="sr" role="status">
        {said?.text}
      </p>
    </Group>
  );
}
