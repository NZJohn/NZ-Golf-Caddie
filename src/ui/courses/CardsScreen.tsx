import type { Course, Scorecard } from '../../course/mine.ts';
import { cardIssues, cardName, totals, unconfirmed } from '../../course/scorecard.ts';
import { useCourse } from '../../store/courses.ts';
import { Icon } from '../controls.tsx';
import { BackButton, Screen } from '../layout.tsx';
import { coursePath } from '../route.ts';
import type { Units } from '../units.ts';
import { removeCard } from './cardActions.ts';
import { CardEditor } from './CardEditor.tsx';
import { NewCard } from './NewCard.tsx';
import type { CourseProps } from './props.ts';
import { TeeDot } from './TeeDot.tsx';
import './cards.css';

/** `sub` is a scorecard's id, "new", "new~" and the id of a card to copy, or nothing for the list. */
export function CardsScreen({ courseId, sub, units, settings }: CourseProps) {
  const course = useCourse(courseId);
  if (course === undefined) return null;
  if (course === null) {
    return (
      <Screen title="Scorecards" pushed left={<BackButton to={coursePath(courseId)} />}>
        <p className="lead">This course isn’t on your phone. Download it first, then add its scorecards.</p>
      </Screen>
    );
  }
  if (sub?.split('~')[0] === 'new') return <NewCard key={sub} course={course} like={sub.split('~')[1]} settings={settings} />;
  if (sub) {
    const card = course.cards.find((c) => c.id === sub);
    if (card) return <CardEditor key={sub} course={course} card={card} />;
    return (
      <Screen title="Scorecard" pushed left={<BackButton to={coursePath(courseId, 'cards')} />}>
        <p className="lead late">That card isn’t here any more.</p>
      </Screen>
    );
  }
  return <Cards course={course} units={units} />;
}

const lengthOf = (c: Scorecard): number => totals(c).total.lengthM ?? 0;

function Cards({ course, units: u }: { course: Course; units: Units }) {
  const cards = [...course.cards].sort((a, b) => a.gender.localeCompare(b.gender) || lengthOf(b) - lengthOf(a) || a.tee.localeCompare(b.tee));
  return (
    <Screen title="Scorecards" pushed split left={<BackButton to={coursePath(course.id)} />}>
      {cards.length === 0 && <p className="lead">None for {course.pack.name} yet. Type one in off a paper card. It takes about two minutes.</p>}
      {cards.map((c) => {
        const issues = cardIssues(c, course);
        const unsure = unconfirmed(c);
        const odd = issues.filter((i) => !i.missing).length + unsure.length;
        const { par, lengthM, parDone, lengthDone } = totals(c).total;
        const name = cardName(c);
        const about = [
          par !== null && parDone && `Par ${par}${unsure.includes('par') ? ' from the map' : ''}`, lengthM !== null && lengthDone && u.say(lengthM), c.holes.length !== 18 && `${c.holes.length} holes`,
        ].filter(Boolean).join(', ');
        const blank = c.holes.every((h) => h.par === null && h.strokeIndex === null && h.lengthM === null);
        return (
          <section key={c.id} className="group card-item" aria-label={name}>
            <a className="row" href={`#${coursePath(course.id, 'cards', c.id)}`}>
              <TeeDot colour={c.colour} />
              <span className="row-text">
                <b>{name}</b>
                {(about || blank) && <small>{about || 'Not filled in yet'}</small>}
                {(c.rating !== null || c.slope !== null) && <small>{[c.rating !== null && `Rating ${c.rating.toFixed(1)}`, c.slope !== null && `slope ${c.slope}`].filter(Boolean).join(', ').replace(/^s/, 'S')}</small>}
                {(issues.some((i) => i.missing) || odd > 0) && (
                  <small className="card-odd">{[issues.some((i) => i.missing) && 'Not finished', odd > 0 && `${odd} thing${odd === 1 ? '' : 's'} to check`].filter(Boolean).join('. ')}</small>
                )}
              </span>
              <Icon name="next" />
            </a>
            <div className="card-tools">
              <a href={`#${coursePath(course.id, 'cards', `new~${c.id}`)}`} aria-label={`Copy ${name} for another tee`}>
                Copy for another tee
              </a>
              <button className="danger" aria-label={`Delete ${name}`} onClick={() => removeCard(c)}>
                Delete
              </button>
            </div>
          </section>
        );
      })}
      <div className="far card-add">
        <a className="btn" href={`#${coursePath(course.id, 'cards', 'new')}`}>
          <Icon name="plus" />
          Add a scorecard
        </a>
        {cards.length > 0 && <p className="note">One card for each set of tees, and one each for men and women. “Copy for another tee” keeps the par and stroke index, so you only type the lengths.</p>}
      </div>
    </Screen>
  );
}
