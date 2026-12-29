/** Distances that the player's own shots say are wrong: a quiet row in My bag, and a sheet to take them or leave them. */
import { useRef, useState } from 'react';
import type { Bag, Club } from '../../bag/model.ts';
import { swingKey, type Learned, type Suggestion } from '../../stats/learn.ts';
import { clubWords, inBag, shotsWords, suggestionWords } from '../../stats/learnWords.ts';
import { putBack, sayNo, takeSuggestions } from '../../store/learned.ts';
import { announce } from '../announce.tsx';
import { Icon } from '../controls.tsx';
import { Group, Sheet } from '../layout.tsx';
import type { Units } from '../units.ts';
import './bag.css';

interface Props {
  bag: Bag;
  clubs: Club[];
  learned: Learned | null;
  units: Units;
}
/** The ones that still fit the bag as it is this moment. A change in the bag takes a second to be worked through. */
function standing({ clubs, learned }: Props): { club: Club; s: Suggestion }[] {
  return (learned?.suggestions ?? []).flatMap((s) => {
    const club = clubs.find((c) => c.id === s.clubId);
    const now = club && inBag(club, s.size);
    return club && now && Math.abs(now.metres - s.fromM) < 1 ? [{ club, s }] : [];
  });
}

export function SuggestionsRow(props: Props) {
  const [open, setOpen] = useState(false);
  const list = standing(props);
  if (!list.length && !open) return null;
  return (
    <>
      {list.length > 0 && (
        <Group>
          <button className="row" onClick={() => setOpen(true)}>
            <span className="tile from-shots-tile">
              <Icon name="shot" />
            </span>
            <span className="row-text">
              {list.length === 1 ? suggestionWords(list[0]!.club, list[0]!.s, props.units) : `Your shots say ${list.length} distances are out`}
              <small>{list.length === 1 ? shotsWords(list[0]!.s.shots, list[0]!.s.unsureM, props.units) : 'See them, and say yes or no'}</small>
            </span>
            <Icon name="next" />
          </button>
        </Group>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title="From your shots">
        <List {...props} start={list} />
      </Sheet>
    </>
  );
}

type Done = { words: string; undo: () => Promise<void> };
function List({ bag, units: u, start }: Props & { start: ReturnType<typeof standing> }) {
  // As they were when the sheet opened, so that one dealt with stays put and can be undone.
  const [list] = useState(start);
  const [done, setDone] = useState<Record<string, Done | undefined>>({});
  const busy = useRef(false);
  const once = async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    await work().finally(() => (busy.current = false));
  };
  const left = list.filter(({ s }) => !done[swingKey(s.clubId, s.size)]);
  const take = (some: typeof list) =>
    once(async () => {
      await takeSuggestions(bag.id, some.map((x) => x.s));
      setDone((d) => ({ ...d, ...Object.fromEntries(some.map(({ club, s }) => [swingKey(s.clubId, s.size), { words: `Changed to ${u.say(s.toM)}.`, undo: () => putBack(club, s.size) }])) }));
      announce(some.length === 1 ? `Changed to ${u.say(some[0]!.s.toM)}` : `${some.length} distances changed`);
    });
  const refuse = (s: Suggestion) =>
    once(async () => {
      await sayNo(s.clubId, s.size, Date.now());
      setDone((d) => ({ ...d, [swingKey(s.clubId, s.size)]: { words: `Kept at ${u.say(s.fromM)}. It comes up again only if new shots say the same.`, undo: () => sayNo(s.clubId, s.size, null) } }));
      announce(`Kept at ${u.say(s.fromM)}`);
    });
  return (
    <>
      <p className="note">How far these really went, worked back to a calm day and flat ground. Nothing in your bag changes unless you say so.</p>
      {list.map(({ club, s }) => {
        const key = swingKey(s.clubId, s.size);
        const was = done[key];
        const name = clubWords(club.name, s.size);
        return (
          <Group key={key}>
            <div className="row stack from-shots-offer">
              <p>
                <b>{suggestionWords(club, s, u)}</b>
                <small>{shotsWords(s.shots, s.unsureM, u)}</small>
              </p>
              {was ? (
                <div className="from-shots-done">
                  <span>{was.words}</span>
                  <button
                    className="btn small grey"
                    aria-label={`Undo, ${name}`}
                    onClick={() =>
                      void once(async () => {
                        await was.undo();
                        setDone((d) => ({ ...d, [key]: undefined }));
                        announce('Undone');
                      })
                    }
                  >
                    Undo
                  </button>
                </div>
              ) : (
                <div className="from-shots-pick">
                  <button className="btn" aria-label={`Use ${u.say(s.toM)}, ${name}`} onClick={() => void take([{ club, s }])}>
                    Use {u.show(s.toM)}
                  </button>
                  <button className="btn grey" aria-label={`Keep ${u.say(s.fromM)}, ${name}`} onClick={() => void refuse(s)}>
                    Keep {u.show(s.fromM)}
                  </button>
                </div>
              )}
            </div>
          </Group>
        );
      })}
      {left.length > 1 && (
        <button className="btn" onClick={() => void take(left)}>
          {left.length === 2 ? 'Use both' : `Use all ${left.length}`}
        </button>
      )}
    </>
  );
}
