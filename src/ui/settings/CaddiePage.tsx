/** How the smart caddie decides: how much risk to take, what to leave on a lay-up, and the strokes it reckons with. */
import { useState } from 'react';
import type { Bag, Settings } from '../../bag/model.ts';
import { STRATEGIES, type StrokesTable } from '../../caddie/caddie.ts';
import { usualStrokes } from '../../caddie/strokes.ts';
import { STRATEGY_WORDS } from '../../caddie/words.ts';
import { saveSettings } from '../../store/db.ts';
import { announce } from '../announce.tsx';
import { Estimate, Icon, NumberInput, Select } from '../controls.tsx';
import { Group } from '../layout.tsx';
import type { Units } from '../units.ts';
import { SubPage } from './SubPage.tsx';

type Place = keyof StrokesTable;
const PLACES: [Place, string][] = [['tee', 'Tee'], ['fairway', 'Fairway'], ['rough', 'Rough'], ['sand', 'Sand'], ['recovery', 'Trees'], ['green', 'Green']];

export function CaddiePage({ settings, bag, units }: { settings: Settings; bag: Bag | null; units: Units }) {
  const strategy = settings.strategy ?? 'normal';
  const [place, setPlace] = useState<Place>('fairway');
  const table = settings.strokes ?? usualStrokes(bag?.handicap ?? null);
  const row = table[place];
  const wrong = row.findIndex(([, strokes], i) => i > 0 && strokes < row[i - 1]![1]);
  const set = (at: number, strokes: number) =>
    void saveSettings({ strokes: { ...table, [place]: row.map((x, i): [number, number] => (i === at ? [x[0], strokes] : x)) } });
  return (
    <SubPage title="Caddie">
      <Group title="How to play it">
        {STRATEGIES.map((s) => (
          <button key={s} className="row pick" aria-pressed={s === strategy} onClick={() => void saveSettings({ strategy: s })}>
            <span className="row-text">
              {STRATEGY_WORDS[s].name}
              <small>{STRATEGY_WORDS[s].what}</small>
            </span>
            {s === strategy && <Icon name="check" />}
          </button>
        ))}
      </Group>
      <Group title="Lay-ups" note="When the green is out of reach, the caddie likes to leave you this far. Empty, it picks from the clubs in your bag.">
        <label className="row">
          <span className="row-text">Distance you like to leave</span>
          <NumberInput
            label="Distance you like to leave"
            value={settings.favouriteM ? units.show(settings.favouriteM) : null}
            placeholder="Any"
            min={20}
            max={units.show(200)}
            onChange={(v) => void saveSettings({ favouriteM: v === null ? null : units.metres(v) })}
          />
          <span className="unit">{units.short}</span>
        </label>
      </Group>
      <section className="section">
        <h2>Strokes to finish {!settings.strokes && <Estimate />}</h2>
        <p className="note">
          About how many strokes it takes you to finish the hole from each place, putts included. {settings.strokes ? 'You have changed these.' : 'They are approximate, and go by your handicap.'} The caddie picks the club that leaves the fewest.
        </p>
        {wrong > 0 && (
          <p className="warn" role="alert">
            {units.say(row[wrong]![0])} takes fewer strokes than {units.say(row[wrong - 1]![0])} here. Being further away never helps, so the caddie won’t count it as fewer.
          </p>
        )}
        <div className="group">
          <label className="row">
            <span className="row-text">From</span>
            <Select label="From" value={place} options={PLACES} onChange={setPlace} />
          </label>
          {row.map(([m, strokes], i) => (
            <label key={`${place}/${m}`} className="row">
              <span className="row-text">{units.say(m)}</span>
              <NumberInput label={`Strokes from ${units.say(m)}, ${PLACES.find(([p]) => p === place)![1].toLowerCase()}`} decimals value={Math.round(strokes * 100) / 100} min={1} max={12} onChange={(v) => v !== null && set(i, v)} />
            </label>
          ))}
        </div>
      </section>
      {settings.strokes && (
        <Group>
          <button
            className="row action"
            onClick={() => {
              void saveSettings({ strokes: null });
              announce('Our estimates are back');
            }}
          >
            Put our estimates back
          </button>
        </Group>
      )}
    </SubPage>
  );
}
export const caddieNote = (s: Settings): string => STRATEGY_WORDS[s.strategy ?? 'normal'].name;
