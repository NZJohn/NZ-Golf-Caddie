import { useState } from 'react';
import type { Settings } from '../../bag/model.ts';
import { TEE_COLOURS, type Course, type Gender, type TeeColour } from '../../course/mine.ts';
import { cardName, cardShapes, mapHasIndex, mapTees, newCard, shapeOf, unconfirmed, type CardStart } from '../../course/scorecard.ts';
import { saveCard } from '../../store/courses.ts';
import { newId } from '../../store/db.ts';
import { Choice, Select, Switch } from '../controls.tsx';
import { Group, Screen } from '../layout.tsx';
import { back, coursePath, swap } from '../route.ts';
import { toast } from '../toast.tsx';
import { TeeDot } from './TeeDot.tsx';

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** The usual ones first. */
const COLOURS: TeeColour[] = [...new Set<TeeColour>(['white', 'yellow', 'red', 'blue', 'black', ...TEE_COLOURS])];

interface Draft {
  /** A colour, a name from the map, or 'other'. Empty until one is picked. */
  pick: string;
  /** What the player calls it, once they change it. */
  name: string | null;
  gender: Gender | '';
  unit: 'metres' | 'yards';
  shape: string;
  same: boolean | null;
}
/** Kept until the card is started, so a reload or a phone call doesn't undo the taps. */
const KEY = 'new-card/';
const recall = (id: string): Partial<Draft> => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY + id) ?? '{}') as Partial<Draft>;
  } catch {
    return {};
  }
};
const remember = (id: string, d: Draft | null): void => {
  try {
    if (d) sessionStorage.setItem(KEY + id, JSON.stringify(d));
    else sessionStorage.removeItem(KEY + id);
  } catch {
    // Private browsing can refuse. The choices then last only as long as the screen.
  }
};

/** Which tees, who for and what it's printed in. Everything else is typed on the card itself. */
export function NewCard({ course, like: likeId, settings }: { course: Course; like: string | undefined; settings: Settings }) {
  const place = `${course.id}/${likeId ?? ''}`;
  const copied = course.cards.find((c) => c.id === likeId);
  const newest = [...course.cards].sort((a, b) => b.updatedAt - a.updatedAt);
  const last = copied ?? newest[0];
  const shapes = cardShapes(course);
  const now = copied && shapeOf(copied, shapes);
  // A card for holes the map no longer shows as a round can still be copied.
  if (copied && !now) shapes.unshift({ id: copied.id, loopId: copied.loopId, name: `${copied.holes.length} holes`, short: String(copied.holes.length), numbers: copied.holes.map((h) => h.number) });
  const [d, setDraft] = useState<Draft>(() => ({
    pick: '',
    name: null,
    gender: last?.gender ?? '',
    unit: last?.unit ?? settings.units,
    shape: (last && shapeOf(last, shapes)?.id) ?? shapes[0]!.id,
    same: null,
    ...recall(place),
  }));
  const [asked, setAsked] = useState(false);
  const set = (change: Partial<Draft>) => {
    const next = { ...d, ...change };
    setDraft(next);
    remember(place, next);
  };

  const named = mapTees(course);
  const others = COLOURS.filter((c) => !named.some((t) => t.colour === c));
  const tees = [...named.map((t) => ({ id: t.tee.toLowerCase(), name: t.tee, colour: t.colour })), ...others.map((c) => ({ id: c as string, name: capital(c), colour: c as TeeColour | null }))];
  const picked = tees.find((t) => t.id === d.pick);
  const tee = (d.name ?? picked?.name ?? '').trim();
  const shape = shapes.find((s) => s.id === d.shape) ?? shapes[0]!;

  const fits = newest.filter((c) => shapeOf(c, shapes)?.id === shape.id);
  const like = copied && fits.includes(copied) ? copied : (fits.find((c) => c.gender === d.gender) ?? fits[0]);
  const start = (): CardStart => ({ id: newId(), shape, tee, colour: picked?.colour ?? null, gender: d.gender || 'men', unit: d.unit, now: Date.now() });
  const ready = tee !== '' && d.gender !== '';
  // This tee's own stroke index from the map beats another tee's, and women's aren't often the same as men's.
  const same = !!like && (d.same ?? (like.gender === d.gender && (!!copied || !(ready && mapHasIndex(course, start())))));
  const draft = ready ? newCard(course, { ...start(), like: same ? like : null }) : null;
  const known = draft && !same ? unconfirmed(draft).map((f) => (f === 'par' ? 'par' : 'stroke index')) : [];
  const already = ready ? course.cards.find((c) => c.tee.toLowerCase() === tee.toLowerCase() && c.gender === d.gender && fits.includes(c)) : undefined;

  const go = async () => {
    if (!draft) return setAsked(true);
    try {
      await saveCard(draft);
    } catch {
      return toast('That didn’t save. The phone may be out of room.');
    }
    remember(place, null);
    swap(coursePath(course.id, 'cards', draft.id));
  };

  return (
    <Screen
      title={copied ? 'Copy a card' : 'New scorecard'}
      pushed
      split
      left={
        <button
          className="nav-btn"
          onClick={() => {
            remember(place, null);
            back(coursePath(course.id, 'cards'));
          }}
        >
          Cancel
        </button>
      }
    >
      <section className="section">
        <h2 id="tees">{copied ? `${cardName(copied)}, for which tees?` : 'Which tees?'}</h2>
        <div className="tees" role="group" aria-labelledby="tees">
          {tees.map((t) => (
            <button key={t.id} aria-pressed={d.pick === t.id} onClick={() => set({ pick: t.id, name: null })}>
              <TeeDot colour={t.colour} />
              {t.name}
            </button>
          ))}
          <button aria-pressed={d.pick === 'other'} onClick={() => set({ pick: 'other', name: '' })}>
            Other
          </button>
        </div>
      </section>
      {d.pick !== '' && (
        <Group>
          <label className="row tee-name">
            <span className="row-text">
              Name<small>On the card</small>
            </span>
            <input
              className="text"
              value={d.name ?? picked?.name ?? ''}
              maxLength={24}
              autoComplete="off"
              enterKeyHint="done"
              placeholder="Such as Forward"
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onChange={(e) => set({ name: e.target.value })}
            />
          </label>
        </Group>
      )}
      <div className="far">
        <Group className="for-whom">
          <div className="row stack">
            <Choice<Gender | ''> label="For" value={d.gender} options={[['men', 'Men'], ['women', 'Women']]} onChange={(gender) => set({ gender })} />
          </div>
          <div className="row stack">
            <Choice label="Lengths on the card are in" value={d.unit} options={[['metres', 'Metres'], ['yards', 'Yards']]} onChange={(unit) => set({ unit })} />
          </div>
          {shapes.length > 1 && shapes.length < 4 && new Set(shapes.map((s) => s.short)).size === shapes.length && (
            <div className="row stack">
              <Choice label="Holes on the card" value={shape.id} options={shapes.map((s) => [s.id, s.short] as const)} onChange={(id) => set({ shape: id })} />
            </div>
          )}
          {(shapes.length > 3 || (shapes.length > 1 && new Set(shapes.map((s) => s.short)).size < shapes.length)) && (
            <div className="row">
              <span className="row-text">Holes</span>
              <Select label="Holes" value={shape.id} options={shapes.map((s) => [s.id, s.name] as const)} onChange={(id) => set({ shape: id })} />
            </div>
          )}
          {like && <Switch label="Same par and stroke index" hint={`As ${cardName(like)}`} value={same} onChange={(v) => set({ same: v })} />}
        </Group>
        {known.length > 0 && <p className="note">The map has {known.join(' and ')} for some holes. It goes in for you to check against the card.</p>}
        {already && (
          <p className="warn">
            You already have {cardName(already)}. <a href={`#${coursePath(course.id, 'cards', already.id)}`}>Open that one</a>
          </p>
        )}
        {asked && !ready && (
          <p className="warn" role="alert">
            {tee === '' ? (d.pick === 'other' ? 'Type a name for the tees first.' : 'Pick the tees first.') : 'Choose men or women first.'}
          </p>
        )}
        <button className="btn card-start" onClick={() => void go()}>
          Start typing
        </button>
      </div>
    </Screen>
  );
}
