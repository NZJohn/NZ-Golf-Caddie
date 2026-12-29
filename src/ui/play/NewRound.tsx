import { useEffect, useMemo, useRef, useState } from 'react';
import type { Course } from '../../course/mine.ts';
import { sayHandicap } from '../../round/handicap.ts';
import { FORMAT_NAMES, formatNeeds, known, makeRound, NO_CARD, sayHole, type Known } from '../../round/setup.ts';
import { FORMATS, type Round } from '../../round/types.ts';
import { provider, sayBytes, useCourse, useDownload } from '../../store/courses.ts';
import { newId } from '../../store/db.ts';
import { askToKeep } from '../../store/keep.ts';
import { record, startRound, useRounds } from '../../store/rounds.ts';
import { Choice, Icon, NumberInput, Select, Switch } from '../controls.tsx';
import { Alert, BackButton, Group, Screen, Sheet } from '../layout.tsx';
import { coursePath, swap } from '../route.ts';
import { toast } from '../toast.tsx';
import { Checks } from './Checks.tsx';
import { freshDraft, recall, remember, settle, toPlayer, type Draft, type DraftPlayer } from './draft.ts';
import { PickCourse } from './PickCourse.tsx';
import { PlayerSheet, Regulars, TeeSelect } from './PlayerSheet.tsx';
import type { PlayProps } from './props.ts';
import './start.css';

type Props = PlayProps & { courseId?: string | undefined; practice?: boolean };

export function NewRound({ courseId, practice = false, ...area }: Props) {
  const rounds = useRounds();
  if (!rounds) return null;
  const root = practice ? 'play/practice' : 'play/new';
  // The lock holds until that round is over, so there is nothing to choose here.
  const strict = rounds.find((r) => r.competition && r.finishedAt === null);
  if (strict) {
    return (
      <Screen title={practice ? 'Practice' : 'New round'} pushed split left={<BackButton to="play">Play</BackButton>}>
        <p className="lead">You have a competition round going at {strict.courseName}. Finish it before starting anything else.</p>
        <a className="btn" href={`#play/${strict.id}`}>
          Back to your round
        </a>
      </Screen>
    );
  }
  if (!courseId) {
    return (
      <Screen title={practice ? 'Practise where?' : 'Which course?'} pushed split left={<BackButton to="play">Play</BackButton>}>
        <PickCourse rounds={rounds} href={(id) => `#${root}/${encodeURIComponent(id)}`} />
      </Screen>
    );
  }
  return <ForCourse key={`${root}/${courseId}`} {...area} rounds={rounds} courseId={courseId} practice={practice} root={root} />;
}

type ForCourseProps = PlayProps & { rounds: Round[]; courseId: string; practice: boolean; root: string };

/** The course has to be on the phone first. Picking it is asking for it, so it comes without another tap. */
function ForCourse(props: ForCourseProps) {
  const { courseId, root } = props;
  const about = provider.list().find((c) => c.id === courseId);
  const course = useCourse(courseId);
  const d = useDownload(courseId);
  const began = useRef(false);
  const [stopped, setStopped] = useState(false);
  useEffect(() => {
    if (began.current || !about || d.saved === undefined || d.saved) return;
    began.current = true;
    if (navigator.onLine) d.start();
  }, [d.saved, about]);

  if (course) return <SetUp {...props} course={course} />;
  if (course === undefined || d.saved === undefined || (d.saved && !course)) return null;
  const left = <BackButton to={root}>Course</BackButton>;
  if (!about) {
    return (
      <Screen title="Course" pushed split left={left}>
        <p className="lead">That course isn’t in this version of the app.</p>
      </Screen>
    );
  }
  const percent = Math.round(d.part * 100);
  return (
    <Screen title={about.name} pushed split left={left}>
      {d.state === 'downloading' ? (
        <div className="group getting">
          <p>
            <b>{d.waiting ? 'Waiting its turn' : 'Getting the course'}</b>
            <span>{d.waiting ? 'Another course is on its way' : `${percent}%`}</span>
          </p>
          <div className="progress" role="progressbar" aria-label={`Downloading ${about.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <i style={{ width: `${percent}%` }} />
          </div>
          <p className="soft">{sayBytes(about.bytes + (about.photo?.bytes ?? 0))}. After this it works with no signal.</p>
          <button
            className="btn grey"
            onClick={() => {
              setStopped(true);
              d.cancel();
            }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <>
          <p className={d.state === 'failed' || !stopped ? 'warn' : 'lead'} role={d.state === 'failed' ? 'alert' : undefined}>
            {d.state === 'failed' ? d.error : stopped ? 'This course isn’t on your phone yet.' : 'This course isn’t on your phone, and there’s no signal to get it. Try again where there is one.'}
          </p>
          <button className="btn" onClick={d.start}>
            <Icon name="download" />
            Download, {sayBytes(about.bytes + (about.photo?.bytes ?? 0))}
          </button>
        </>
      )}
    </Screen>
  );
}

function SetUp({ course, rounds, bag, clubs, settings, units, practice, root }: ForCourseProps & { course: Course }) {
  const place = `${root}/${course.id}`;
  const people = useMemo(() => known(rounds.filter((r) => !r.practice), course.id), [rounds, course.id]);
  const [d, setDraft] = useState<Draft>(() => recall(place) ?? freshDraft(course, rounds, bag));
  const [editing, setEditing] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [toCheck, setToCheck] = useState(0);
  const busy = useRef(false);
  const set = (change: Partial<Draft>) => {
    const next = { ...d, ...change };
    setDraft(next);
    remember(place, next);
  };
  const setPlayer = (id: string, change: Partial<DraftPlayer>) => set({ players: d.players.map((p) => (p.id === id ? { ...p, ...change } : p)) });

  const s = settle(course, d, people);
  const me = s.seats[0]!;
  const team = d.format === 'ambrose';
  const unfinished = rounds.filter((r) => r.finishedAt === null);
  // One round at a time, or the app wouldn't know which to open on. Practising leaves a real round alone.
  const going = unfinished.filter((r) => r.practice || !practice);
  const spare = people.filter((k) => !k.me && !d.players.some((p) => p.name.trim().toLowerCase() === k.name.trim().toLowerCase()));
  const open = s.seats.find((x) => x.player.id === editing);
  const adding = editing === 'new';

  const add = (k?: Known) => {
    const id = newId();
    const player: DraftPlayer = { id, name: k?.name ?? `Player ${d.players.length + 1}`, me: false, tee: null, index: k?.handicapIndex ?? null, strokes: k && k.handicapIndex === null ? k.courseHandicap : null };
    set({ players: [...d.players, player] });
    setEditing(k ? null : id);
  };

  const start = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      for (const r of going) await record(r.id, { kind: 'finish' });
      const plan = { course, run: s.run, start: s.start, format: d.format, net: d.net, players: s.seats.map(toPlayer), bagId: bag?.id ?? null, competition: d.competition, practice };
      const id = await startRound(makeRound(plan, newId(), Date.now()));
      remember(place, null);
      void askToKeep();
      swap(`play/${id}`);
    } catch (e) {
      busy.current = false;
      toast(e instanceof Error && /competition/i.test(e.message) ? e.message : 'The round didn’t save, so it hasn’t started. The phone may be out of room.');
    }
  };

  const shorts = new Set(s.list.map((r) => r.short));
  const needs = formatNeeds(d.format, d.players.length);
  const noCard = me.tee.id === NO_CARD;
  const cards = `#${coursePath(course.id, 'cards', 'new')}`;
  return (
    <>
      <Screen title={course.pack.name} pushed split left={<BackButton to={root}>Course</BackButton>}>
        <Group note={practice ? 'Nothing here counts in your real rounds.' : undefined}>
          <div className="row">
            <span className="row-text">
              Tees
              {me.tee.from === 'map' && <small>From the map</small>}
            </span>
            <TeeSelect label="Tees" tees={s.tees} tee={me.tee} onChange={(id) => setPlayer(me.player.id, { tee: id })} />
          </div>
          {s.list.length > 1 &&
            (s.list.length < 4 && shorts.size === s.list.length ? (
              <div className="row stack">
                <Choice label="Holes" value={s.run.id} options={s.list.map((r) => [r.id, r.short] as const)} onChange={(run) => set({ run, start: null })} />
              </div>
            ) : (
              <div className="row">
                <span className="row-text">Holes</span>
                <Select label="Holes" value={s.run.id} options={s.list.map((r) => [r.id, r.name] as const)} onChange={(run) => set({ run, start: null })} />
              </div>
            ))}
          <div className="row">
            <span className="row-text">Start on</span>
            <Select label="Start on" value={s.start} options={s.run.holes.map((h) => [h.key, sayHole(h)] as const)} onChange={(start) => set({ start })} />
          </div>
        </Group>
        {noCard && (
          <p className="warn">
            There’s no par or stroke index for these holes, so only strokes are counted. <a href={cards}>Type in the card</a>
          </p>
        )}
        {!practice && (
          <Group title="Game" note={needs ?? undefined}>
            <div className="row">
              <span className="row-text">Format</span>
              <Select label="Format" value={d.format} options={FORMATS.map((f) => [f, FORMAT_NAMES[f]] as const)} onChange={(format) => set({ format })} />
            </div>
            <Switch label="Count handicaps" hint={handicaps(s.seats, d, team)} value={d.net} onChange={(net) => set({ net })} />
            {team && d.net && (
              <label className="row" htmlFor="team-handicap">
              <span className="row-text">
                Team handicap<small>For this round, as the club works it out</small>
              </span>
              <NumberInput id="team-handicap" label="Team handicap" decimals min={0} max={72} value={me.player.strokes} onChange={(strokes) => setPlayer(me.player.id, { strokes })} />
            </label>
            )}
          </Group>
        )}
        {!practice && (
          <Group title={team ? 'Team' : 'Players'}>
            {s.seats.map((x) => (
              <button key={x.player.id} className="row" onClick={() => setEditing(x.player.id)}>
                <span className="row-text">
                  {x.player.name.trim() || 'No name'}
                  <small>{[x.tee.label, d.net && !team && (x.strokes === null ? 'no handicap' : `${x.rough ? 'about ' : ''}${sayHandicap(x.strokes)} ${x.strokes === 1 ? 'stroke' : 'strokes'}`)].filter(Boolean).join(' · ')}</small>
                </span>
                <span className="row-value">Change</span>
                <Icon name="next" />
              </button>
            ))}
            {d.players.length < 4 && (
              <button className="row action" onClick={() => (spare.length ? setEditing('new') : add())}>
                Add a player
              </button>
            )}
          </Group>
        )}
        <div className="far">
          {!practice && (
            <Group className="comp" note={d.competition ? undefined : 'Turns off everything the Rules of Golf don’t allow.'}>
              <Switch label="Competition round" value={d.competition} onChange={(competition) => set({ competition })} />
              {d.competition && (
                <p className="row prose">
                  You’ll see distances, the wind forecast and the score. Climbs, plays-like distances and club advice stay hidden until the round is finished, and this can’t be switched off part way.
                  <b>Check the local rules first. A committee can ban distance devices completely.</b>
                </p>
              )}
            </Group>
          )}
          <Checks course={course} run={s.run} bag={bag} clubs={clubs} settings={settings} units={units} practice={practice} competition={d.competition} rounds={rounds} onProblems={setToCheck} />
        </div>
        <Sheet open={!!open || adding} onClose={() => setEditing(null)} title={adding ? 'Add a player' : open?.player.me ? 'You' : 'Player'}>
          {open && (
            <PlayerSheet
              key={open.player.id}
              seat={open}
              tees={s.tees}
              team={team}
              onChange={(c) => setPlayer(open.player.id, c)}
              {...(!open.player.me && {
                onRemove: () => {
                  const { players } = d;
                  set({ players: players.filter((p) => p.id !== open.player.id) });
                  setEditing(null);
                  toast(`${open.player.name.trim() || 'Player'} is out.`, { label: 'Undo', run: () => set({ players }) });
                },
              })}
            />
          )}
          {adding && (
            <>
              <Regulars people={spare} onPick={add} />
              <button className="btn grey" onClick={() => add()}>
                Someone new
              </button>
            </>
          )}
        </Sheet>
        <Alert
          open={asking}
          onClose={() => setAsking(false)}
          title={going.length > 1 ? 'Finish the other rounds?' : 'Finish the other round?'}
          text={`${going[0]?.courseName ?? 'A round'} isn’t finished. It goes with your past rounds, where you can open it again.`}
          action="Finish it"
          onAction={() => {
            setAsking(false);
            void start();
          }}
        />
      </Screen>
      <div className="start-bar">
        <button
          className="btn"
          aria-label={practice ? 'Start practising' : 'Start round'}
          aria-describedby={toCheck > 0 && !practice ? 'to-check' : undefined}
          disabled={practice && s.run.unmapped.length === s.run.holes.length}
          onClick={() => (going.length ? setAsking(true) : void start())}
        >
          <span>
            {practice ? 'Start practising' : 'Start round'}
            {toCheck > 0 && !practice && <small id="to-check">{toCheck === 1 ? '1 thing to check first' : `${toCheck} things to check first`}</small>}
          </span>
        </button>
      </div>
    </>
  );
}

function handicaps(seats: { strokes: number | null; player: DraftPlayer }[], d: Draft, team: boolean): string {
  if (!d.net) return 'Scores are gross';
  if (team) return 'Unofficial';
  const without = seats.filter((x) => x.strokes === null).map((x) => x.player.name.trim() || 'one player');
  return without.length ? `No handicap yet for ${without.join(', ')}` : 'Unofficial';
}
