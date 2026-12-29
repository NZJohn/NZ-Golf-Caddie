import { useState } from 'react';
import type { Bag, Club } from '../../bag/model.ts';
import { numbersOf, offerFor, withDistance, type ClubNumbers, type Offer } from '../../range/numbers.ts';
import type { RangeSession } from '../../range/types.ts';
import { allowedWords, headline, offerWords, swingName } from '../../range/words.ts';
import { bagClubs, saveClubs } from '../../store/db.ts';
import { changeRange, deleteSession, undeleteSession } from '../../store/ranges.ts';
import { Estimate, Icon } from '../controls.tsx';
import { Alert, BackButton, Group, Screen } from '../layout.tsx';
import { swap } from '../route.ts';
import { toast } from '../toast.tsx';
import type { Units } from '../units.ts';
import { BallsSheet, DaySheet, RangeGaps, RangeNote } from './parts.tsx';
import { day } from './SessionsScreen.tsx';

/** Puts these in the bag, each as the club is at that moment. Gives back what they were. */
async function use(bag: Bag, offers: Offer[]): Promise<Club[]> {
  const were: Club[] = [];
  let clubs = await bagClubs(bag.id);
  // Longest first, and a club's full swing before its part ones, which are guessed from it.
  for (const o of [...offers].sort((a, b) => Number(b.numbers.size === 'full') - Number(a.numbers.size === 'full'))) {
    const club = clubs.find((c) => c.id === o.numbers.clubId);
    if (!club || o.toM === null) continue;
    const next = withDistance(club, o.numbers.size, o.toM);
    // A tap that bounced finds it done. Undo has to go back to before the first one.
    if (JSON.stringify(next) === JSON.stringify(club)) continue;
    if (!were.some((c) => c.id === club.id)) were.push(club);
    clubs = clubs.map((c) => (c === club ? next : c));
  }
  await saveClubs(bag.id, clubs.filter((c) => were.some((w) => w.id === c.id)));
  return were;
}
/** Only the distances go back. Anything else changed about the club since stays. */
async function putBack(bag: Bag, were: Club[]): Promise<void> {
  const clubs = await bagClubs(bag.id);
  await saveClubs(bag.id, were.flatMap((w) => clubs.filter((c) => c.id === w.id).map((c) => ({ ...c, carry: w.carry, total: w.total, threeQuarter: w.threeQuarter, half: w.half, monitor: w.monitor, setAt: w.setAt }))));
}

export function ResultsScreen({ s, bag, clubs, units: u }: { s: RangeSession; bag: Bag | null; clubs: Club[]; units: Units }) {
  const [show, setShow] = useState<ClubNumbers | 'all' | null>(null);
  const [dayOpen, setDay] = useState(false);
  const [asking, setAsking] = useState(false);
  const all = numbersOf(s.shots);
  const offers = all.map((n) => offerFor(n, s, clubs, bag));
  const say = headline(s, offers, u);
  const useful = offers.filter((o) => o.say === 'use');
  const failed = () => toast('That didn’t save. Try again.');
  const take = async (which: Offer[]) => {
    if (!bag) return;
    const were = await use(bag, which);
    if (!were.length) return;
    const text = which.length === 1 ? `${swingName(which[0]!.numbers)} is now ${u.say(which[0]!.toM!)} in your bag.` : `${which.length} distances changed in your bag.`;
    toast(text, { label: 'Undo', run: () => void putBack(bag, were).catch(failed) });
  };
  const remove = async () => {
    setAsking(false);
    const gone = await deleteSession(s.id);
    swap('bag/range');
    if (gone) toast('Session deleted.', { label: 'Undo', run: () => void undeleteSession(gone).catch(failed) });
  };
  return (
    <Screen title={day(s.startedAt)} pushed split left={<BackButton to="bag/range">Range</BackButton>}>
      <section className="sign range-say">
        <h2 className="sign-title">{say.title}</h2>
        {say.text && <p>{say.text}</p>}
        {say.offer && (
          <button className="btn on-sign" onClick={() => void take([say.offer!]).catch(failed)}>
            Use {u.say(say.offer.toM!)} in My bag
          </button>
        )}
      </section>
      {offers.length > 0 && (
        <Group
          title="Use these distances in My bag?"
          className="range-offers"
          note={
            <>
              Carry, from the middle of your good balls. {s.ballShare > 0 ? `Range balls are counted as ${Math.round(s.ballShare * 100)}% short, which is an estimate.` : 'Counted as your own balls.'} Your bag stays as it is unless you tap Use.
            </>
          }
        >
          {offers.map((o) => (
            <div key={`${o.numbers.clubId} ${o.numbers.size}`} className="row">
              <span className="row-text">
                {swingName(o.numbers)}
                <small>{offerWords(o, u)}</small>
              </span>
              {o.toM !== null && (
                <span className="club-carry">
                  {u.show(o.toM)}
                  <small>{u.short}</small>
                </span>
              )}
              {o.say === 'use' && (
                <button className="btn small" aria-label={`Use ${u.say(o.toM!)} for ${swingName(o.numbers)}`} onClick={() => void take([o]).catch(failed)}>
                  Use
                </button>
              )}
              {o.say === 'same' && (
                <span className="badge ok">
                  <Icon name="check" />
                </span>
              )}
            </div>
          ))}
          {useful.length > 1 && (
            <button className="row action" onClick={() => void take(useful).catch(failed)}>
              {useful.length === 2 ? 'Use both' : `Use all ${useful.length}`}
            </button>
          )}
        </Group>
      )}
      <div className="far">
        {all.length > 0 && <RangeGaps all={all} units={u} onPick={setShow} />}
        <Group title="This session">
          <button className="row" onClick={() => setDay(true)}>
            <span className="row-text">Balls and weather {s.ballShare > 0 && <Estimate />}</span>
            <span className="row-value">{allowedWords(s, u)}</span>
            <Icon name="next" />
          </button>
          {s.shots.length > 0 && (
            <button className="row" onClick={() => setShow('all')}>
              <span className="row-text">Every ball</span>
              <span className="row-value">{s.shots.length}</span>
              <Icon name="next" />
            </button>
          )}
          <div className="row stack">
            <RangeNote s={s} />
          </div>
        </Group>
        <Group>
          <button className="row action" onClick={() => void changeRange(s.id, { set: { finishedAt: null } }).catch(failed)}>
            Hit some more
          </button>
          <button className="row action danger" onClick={() => setAsking(true)}>
            Delete this session
          </button>
        </Group>
      </div>
      <BallsSheet s={s} all={all} show={show} clubs={clubs} units={u} onClose={() => setShow(null)} />
      <DaySheet open={dayOpen} onClose={() => setDay(false)} s={s} bag={bag} units={u} />
      <Alert open={asking} onClose={() => setAsking(false)} title="Delete this session?" text="Its balls go too. Distances you’ve already put in your bag stay." action="Delete" onAction={() => void remove().catch(failed)} />
    </Screen>
  );
}
