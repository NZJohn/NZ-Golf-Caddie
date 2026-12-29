import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import type { Bag } from '../../bag/model.ts';
import { bagClubs, db } from '../../store/db.ts';
import { useRange, useRanges } from '../../store/ranges.ts';
import { BackButton, Screen } from '../layout.tsx';
import type { Units } from '../units.ts';
import { HittingScreen } from './HittingScreen.tsx';
import { ResultsScreen } from './ResultsScreen.tsx';
import { SessionsScreen } from './SessionsScreen.tsx';
import './range.css';

/** `#bag/range` is the list, and `#bag/range/<session>` one of them: the keys while it is going, and what it came to afterwards. */
export default function RangeArea({ id, bag, bags, units }: { id: string | undefined; bag: Bag; bags: Bag[]; units: Units }) {
  return id ? <One key={id} id={id} units={units} /> : <All bag={bag} bags={bags} />;
}

function All({ bag, bags }: { bag: Bag; bags: Bag[] }) {
  const sessions = useRanges();
  return sessions ? <SessionsScreen sessions={sessions} bag={bag} bags={bags} /> : null;
}

function One({ id, units }: { id: string; units: Units }) {
  const s = useRange(id);
  // The bag it was hit with, which may not be the one in use now.
  const with_ = useLiveQuery(async () => (s ? { bag: (await db.bags.get(s.bagId)) ?? null, clubs: await bagClubs(s.bagId) } : undefined), [s?.bagId]);
  const going = s?.finishedAt === null;
  // Finish and Hit some more change the screen but not the address, so what App does for a new address is done here.
  useEffect(() => {
    void window.scrollTo(0, 0);
    if (document.activeElement === document.body) document.querySelector('h1')?.focus({ preventScroll: true });
  }, [going]);
  if (s === null) {
    return (
      <Screen title="Range" left={<BackButton to="bag/range">Range</BackButton>}>
        <p className="lead">That session isn’t on this phone any more.</p>
      </Screen>
    );
  }
  if (!s || !with_) return null;
  const props = { s, bag: with_.bag, clubs: with_.clubs, units };
  return going ? <HittingScreen {...props} /> : <ResultsScreen {...props} />;
}
