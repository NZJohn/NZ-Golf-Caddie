import { useEffect, useMemo, useState } from 'react';
import { bestAndHardest, bestOfEach, courseRecords, topRecords, TIMES_TO_JUDGE, type Best, type CourseRecords, type HoleRecord, type Nine } from '../../stats/records.ts';
import { holeHistory, isOwn } from '../../stats/summary.ts';
import { sayHistory, sayLayout, sayOver, sayTees } from '../../stats/statWords.ts';
import type { RoundFacts } from '../../stats/types.ts';
import { Estimate, Icon } from '../controls.tsx';
import { BackButton, Fact, Group, Screen, Sheet } from '../layout.tsx';
import type { Units } from '../units.ts';
import { FigureRow } from './charts.tsx';
import type { StatsProps } from './props.ts';
import './stats.css';

const day = (t: number): string => new Date(t).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' }).replaceAll(' ', '\u00a0');
const to = (id: string): string => `#play/${id}/summary`;
const named = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Records count every finished round, whatever the other pages are set to. */
export default function RecordsScreen({ all, sub, units }: StatsProps) {
  const courses = useMemo(() => courseRecords(all), [all]);
  // A course and the list are the same page to the app, which would leave this where it was scrolled to.
  useEffect(() => void window.scrollTo(0, 0), [sub]);
  const course = courses.find((c) => c.courseId === sub);
  return course ? <Course key={sub} course={course} all={all} units={units} /> : <Everywhere all={all} courses={courses} units={units} />;
}

function Everywhere({ all, courses, units }: { all: RoundFacts[]; courses: CourseRecords[]; units: Units }) {
  const top = useMemo(() => topRecords(all), [all]);
  const { round, drive, putts, birdies } = top;
  return (
    <Screen title="Records" pushed split left={<BackButton to="play/stats" />}>
      {!courses.length ? (
        <p className="lead">Your best rounds, nines and holes go here once you finish a round.</p>
      ) : (
        <>
          {round ? (
            <a className="sign first" href={to(round.round.id)}>
              <h2 className="sign-title">
                {round.strokes}, {sayOver(round.over)}
              </h2>
              <p>
                Your best 18 holes, at {round.courseName} on {day(round.round.at)}.
              </p>
            </a>
          ) : (
            <p className="lead">Your best 18 holes goes here once you score every hole from a card with a par.</p>
          )}
          {(drive || putts || birdies) && (
            <Group title="Anywhere" note={drive ? 'A drive is measured between the places you marked, so it’s about right and no better. Only holes with every shot to the green marked count.' : undefined}>
              {drive && <FigureRow href={to(drive.round.id)} label={<>Longest drive <Estimate>About</Estimate></>} hint={`Hole ${drive.hole}, ${drive.courseName}, ${day(drive.round.at)}`} big={units.say(drive.metres)} />}
              {putts && <FigureRow href={to(putts.round.id)} label="Fewest putts" hint={`18 holes, ${putts.courseName}, ${day(putts.round.at)}`} big={String(putts.putts)} />}
              {birdies && <FigureRow href={to(birdies.round.id)} label="Most birdies or better" hint={`${birdies.courseName}, ${day(birdies.round.at)}`} big={String(birdies.count)} />}
            </Group>
          )}
        </>
      )}
      <div className="far">
        {courses.length > 0 && (
          <Group title="By course">
            {courses.map((c) => {
              const best = c.tees[0]?.layouts[0]?.best;
              return <FigureRow key={c.courseId} href={`#play/stats/records/${encodeURIComponent(c.courseId)}`} label={c.courseName} hint={named(c.rounds, 'round')} big={best ? String(best.strokes) : '–'} small={best ? 'best' : null} />;
            })}
          </Group>
        )}
      </div>
    </Screen>
  );
}

const NINES: Record<Nine, string> = { front: 'Best front nine', back: 'Best back nine', nine: 'Best nine' };
const against = (b: Best): string | null => (b.par === null ? null : sayOver(b.strokes - b.par));

function Course({ course: c, all, units }: { course: CourseRecords; all: RoundFacts[]; units: Units }) {
  const [hole, setHole] = useState<HoleRecord | null>(null);
  const first = c.tees[0]?.layouts[0];
  const judged = bestAndHardest(c.holes);
  const each = bestOfEach(c.holes);
  return (
    <Screen title={c.courseName} pushed split left={<BackButton to="play/stats/records" />}>
      {first?.best ? (
        <a className="sign first" href={to(first.best.round.id)}>
          <h2 className="sign-title">{[first.best.strokes, against(first.best)].filter((x) => x !== null).join(', ')}</h2>
          <p>
            Your best here over {sayLayout(first.layout).toLowerCase()}, {sayTees(c.tees[0]!).toLowerCase()}, on {day(first.best.round.at)}. {named(c.rounds, 'round')} in all.
          </p>
        </a>
      ) : (
        <p className="lead">{named(c.rounds, 'round')} here, and none with a score on every hole yet. That’s what a best round needs.</p>
      )}
      {c.tees.map((t) => (
        <Group key={t.key} title={sayTees(t)}>
          {t.layouts.map((l, i) =>
            l.best ? (
              <FigureRow
                key={i}
                href={to(l.best.round.id)}
                label={sayLayout(l.layout)}
                hint={[`Played ${named(l.times, 'time')}`, l.scored > 1 && `average ${l.average!.toFixed(1)}`].filter(Boolean).join(', ')}
                big={String(l.best.strokes)}
                small={against(l.best)}
              />
            ) : (
              <Fact key={i} label={sayLayout(l.layout)} value={`Played ${named(l.times, 'time')}, no full score`} />
            ),
          )}
          {t.nines.map((n) => (
            <FigureRow key={n.nine} href={to(n.round.id)} label={NINES[n.nine]} hint={day(n.round.at)} big={String(n.strokes)} small={against(n)} />
          ))}
        </Group>
      ))}
      <Group title="On this course" note={judged ? undefined : `After ${TIMES_TO_JUDGE} times round, this names your best hole and your hardest.`}>
        {judged && <Judged label="Your best hole" hole={judged.best} />}
        {judged && <Judged label="Your hardest" hole={judged.hardest} />}
        <Fact label="Birdies or better" value={String(c.birdies)} />
        {c.drive && <FigureRow href={to(c.drive.round.id)} label={<>Longest drive <Estimate>About</Estimate></>} hint={`Hole ${c.drive.hole}, ${day(c.drive.round.at)}`} big={units.say(c.drive.metres)} />}
        {each !== null && c.rounds > 1 && <Fact label="Best score on every hole, added up" value={String(each)} />}
      </Group>
      <div className="far">
        {c.holes.length > 0 && <Holes holes={c.holes} onHole={setHole} />}
      </div>
      <Sheet open={!!hole} onClose={() => setHole(null)} title={hole ? `Hole ${hole.number}` : 'Hole'}>
        {hole && <Past hole={hole} courseId={c.courseId} all={all} />}
      </Sheet>
    </Screen>
  );
}

/** Nobody can be 0.1 over par on a hole, so it says that this is an average. */
const Judged = ({ label, hole }: { label: string; hole: HoleRecord }) => (
  <div className="row fact">
    <span className="row-text">
      {label}
      <small>{sayOver(hole.over!)} on average</small>
    </span>
    <b>Hole {hole.number}</b>
  </div>
);

/** Every hole, with a bar for how far over par it usually goes. */
function Holes({ holes, onHole }: { holes: HoleRecord[]; onHole: (h: HoleRecord) => void }) {
  const most = Math.max(1, ...holes.map((h) => h.over ?? 0));
  return (
    <section className="section">
      <h2>Every hole</h2>
      <div className="group">
        <div className="hole-line head" aria-hidden>
          <span>Hole</span>
          <span>Over par, on average</span>
          <span>Average</span>
          <span>Best</span>
        </div>
        {holes.map((h) => (
          <button
            key={h.holeId}
            className="hole-line"
            onClick={() => onHole(h)}
            aria-label={`Hole ${h.number}${h.par === null ? '' : `, par ${h.par}`}. Average ${h.average.toFixed(1)}, best ${h.best}, played ${named(h.times, 'time')}`}
          >
            <span>
              <b>{h.number}</b>
              <small>{h.par === null ? 'No par' : `Par ${h.par}`}</small>
            </span>
            <span className="over-bar">
              <i style={{ width: `${Math.max(0, ((h.over ?? 0) / most) * 100)}%` }} />
            </span>
            <b>{h.average.toFixed(1)}</b>
            <b>{h.best}</b>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Each time a hole was played, the latest first. */
function Past({ hole, courseId, all }: { hole: HoleRecord; courseId: string; all: RoundFacts[] }) {
  const history = holeHistory(all, courseId, hole.holeId);
  const times = all.filter((r) => isOwn(r) && r.courseId === courseId).flatMap((r) => r.holes.filter((h) => h.holeId === hole.holeId && (h.strokes !== null || h.pickedUp)).map((h) => ({ r, h })));
  return (
    <>
      {history && <p className="lead">{sayHistory(history)}</p>}
      <Group title="Each time">
        {times.map(({ r, h }) => (
          <a key={`${r.id} ${h.key}`} className="row past" href={to(r.id)}>
            <span className="row-text">
              {day(r.startedAt)}
              <small>{[r.tees.name && `${r.tees.name} tees`, h.par !== null && `par ${h.par}`, h.putts !== null && named(h.putts, 'putt')].filter(Boolean).join(', ')}</small>
            </span>
            <span className="row-value">
              <b>{h.strokes ?? 'Up'}</b>
              {h.strokes === null && <small>Picked up</small>}
            </span>
            <Icon name="next" />
          </a>
        ))}
      </Group>
    </>
  );
}
