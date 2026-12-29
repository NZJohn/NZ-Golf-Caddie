import { useEffect, useState } from 'react';
import { estimateCarry, startingPartSwings, type KnownClub } from '../bag/estimate.ts';
import { CATALOGUE, MAX_CLUBS, newClub, type Bag, type CatalogueClub } from '../bag/model.ts';
import { tooFar } from '../caddie/calibrate.ts';
import { putAside } from '../store/aside.ts';
import { db, newBag, newId, saveClubs, saveSettings } from '../store/db.ts';
import { askToKeep } from '../store/keep.ts';
import { Icon, NumberInput } from './controls.tsx';
import { NumberRow } from './ClubEditor.tsx';
import { BackButton, Group, Screen } from './layout.tsx';
import { LoadBackup } from './LoadBackup.tsx';
import { isInstalled, isIPhone } from './phone.ts';
import { go } from './route.ts';
import type { Units } from './units.ts';
import { useProgress } from './welcome/progress.ts';

const NEEDED = 2;

/** Pick your clubs, type two or three distances, and the rest are estimated. */
export function QuickSetup({ bag, first, units: u }: { bag?: Bag; first?: boolean; units: Units }) {
  const progress = useProgress();
  /** Someone new, on their way through the first few screens. */
  const onWay = !!first && !!progress && !progress.over;
  const [step, setStep] = useState<'pick' | 'distances'>('pick');
  // The screen before may have been scrolled down, and the address is the same.
  useEffect(() => void window.scrollTo(0, 0), [step]);
  const [have, setHave] = useState(() => new Set(CATALOGUE.filter((c) => c.common).map((c) => c.key)));
  const [typed, setTyped] = useState<Record<string, number>>({});
  const [handicap, setHandicap] = useState<number | null>(bag?.handicap ?? null);
  const clubs = CATALOGUE.filter((c) => have.has(c.key));
  const hitters = clubs.filter((c): c is CatalogueClub & { kind: KnownClub['kind'] } => c.kind !== 'putter');
  const known: KnownClub[] = hitters.flatMap((c) => (typed[c.key] ? [{ kind: c.kind, loft: c.loft, carry: typed[c.key]! }] : []));

  const wrong = hitters.filter(
    (c) => typed[c.key] && tooFar({ ...newClub('', c, 0, '', 0), carry: { metres: typed[c.key]!, estimate: false } }, { ...newBag(''), ...bag }),
  );

  const toggle = (key: string) =>
    setHave((old) => {
      const next = new Set(old);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const finish = async () => {
    const target = { ...(bag ?? newBag('My bag')), handicap };
    // All or nothing: a bag saved without its clubs would lose what was typed.
    await db.transaction('rw', db.bags, db.clubs, db.settings, async () => {
      await db.bags.put({ ...target, updatedAt: Date.now() });
      await saveClubs(
        target.id,
        clubs.map((c, i) => {
          const club = startingPartSwings(newClub(target.id, c, i, newId(), Date.now()));
          return typed[c.key] ? { ...club, carry: { metres: typed[c.key]!, estimate: false } } : club;
        }),
      );
      await saveSettings({ activeBagId: target.id });
    });
    void askToKeep(); // ask the phone not to clear the clubs when it runs short of space
    // They may have got a course already, by looking at those first.
    const [course] = onWay ? await db.downloads.limit(1).primaryKeys() : [];
    go(!onWay ? 'bag' : course ? `welcome/ready/${encodeURIComponent(course)}` : 'welcome/course');
  };

  const picking = step === 'pick';
  return (
    <Screen
      split
      pushed={!first || !picking}
      title={picking ? (first ? 'What’s in your bag?' : 'Quick setup') : 'How far do you hit them?'}
      left={
        picking ? (
          onWay ? (
            <a className="nav-btn" href="#welcome/course">
              Skip
            </a>
          ) : first ? null : (
            <BackButton to="bag">My bag</BackButton>
          )
        ) : (
          <button className="nav-btn back" onClick={() => setStep('pick')}>
            <Icon name="back" />
            Back
          </button>
        )
      }
      right={
        picking ? (
          <button className="nav-btn strong" disabled={hitters.length < NEEDED} onClick={() => setStep('distances')}>
            Next
          </button>
        ) : (
          <button className="nav-btn strong" disabled={known.length < NEEDED || wrong.length > 0} onClick={() => void finish()}>
            Done
          </button>
        )
      }
    >
      {picking ? (
        <>
          {first && (
            <p className="lead">Tap the clubs you carry. The caddie then works out which one to hit for the distance, height and wind.</p>
          )}
          {first && !progress && isIPhone() && !isInstalled() && (
            <p className="warn">
              <b>Add this to your Home Screen first.</b> In Safari, tap Share (it may be under •••), then Add to Home Screen, and open it from there. iPhones keep
              the installed app’s clubs separate from the ones you enter here.
            </p>
          )}
          <div className="far">
            <div className="chips tall" role="group" aria-label="Clubs you carry">
              {CATALOGUE.map((c) => (
                <button key={c.key} aria-pressed={have.has(c.key)} onClick={() => toggle(c.key)}>
                  {have.has(c.key) && <Icon name="check" />}
                  {c.name}
                </button>
              ))}
            </div>
            <p className={clubs.length > MAX_CLUBS ? 'warn' : 'note'} role="status">
              {clubs.length} clubs.{clubs.length > MAX_CLUBS && ` The rules allow ${MAX_CLUBS} in a round.`}
            </p>
          </div>
          {first && (
            <Group title="Used this app before?">
              <LoadBackup />
              {putAside().length > 0 && (
                <a className="row action" href="#settings/backup">
                  Bring back what you put aside
                </a>
              )}
            </Group>
          )}
          {first && !onWay && (
            <Group>
              <a className="row action" href="#courses">
                Look at the courses first
              </a>
            </Group>
          )}
        </>
      ) : (
        <>
          <p className="lead">
            Fill in two or three, far apart, like driver, <span className="whole">7-iron</span> and pitching wedge. The rest are estimated and marked until you confirm them.
          </p>
          {wrong.length > 0 && (
            <p className="warn" role="alert">
              {wrong.map((c) => c.name).join(' and ')}: that’s further than the club can send a ball. Check the number.
            </p>
          )}
          <div className="far">
            <Group note={`Carry through the air with your usual hit, in ${u.long}.`}>
              {hitters.map((c) => {
                const guess = known.length >= NEEDED ? estimateCarry(c.kind, c.loft, known) : null;
                return (
                  <label key={c.key} className="row">
                    <span className="row-text">{c.name}</span>
                    <NumberInput
                      label={`${c.name} carry`}
                      min={20}
                      max={400}
                      value={typed[c.key] ? u.show(typed[c.key]!) : null}
                      placeholder={guess ? `~${u.show(guess)}` : ''}
                      onChange={(v) => setTyped(({ [c.key]: _, ...rest }) => (v === null ? rest : { ...rest, [c.key]: u.metres(v) }))}
                    />
                    <span className="unit">{u.short}</span>
                  </label>
                );
              })}
            </Group>
          </div>
          <Group note="Optional. Used to guess how much your shots scatter.">
            <NumberRow id="handicap" label="Handicap" unit="" decimals min={0} max={54} value={handicap} onChange={setHandicap} />
          </Group>
        </>
      )}
    </Screen>
  );
}
