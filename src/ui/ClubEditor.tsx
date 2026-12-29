import { useEffect, useRef, useState, type ReactNode } from 'react';
import { carryFromSpeed, estimateCarry, HALF, measuredAir, startingPartSwings, THREE_QUARTER } from '../bag/estimate.ts';
import { CATALOGUE, newClub, usesPartSwings, type Bag, type BagKind, type CatalogueClub, type Club, type Distance } from '../bag/model.ts';
import { tooFar } from '../caddie/calibrate.ts';
import { naturalShot } from '../flight/clubs.ts';
import type { Learned } from '../stats/learn.ts';
import { db, deleteClub, newId, saveClubs, undeleteClub } from '../store/db.ts';
import { FromShots } from './bag/FromShots.tsx';
import { Choice, Estimate, Icon, NumberInput, Select, Stepper, Switch } from './controls.tsx';
import { BackButton, Group, Screen } from './layout.tsx';
import { back, go, swap } from './route.ts';
import { toast } from './toast.tsx';
import type { Units } from './units.ts';

const KINDS: readonly (readonly [BagKind, string])[] = [
  ['driver', 'Driver'], ['wood', 'Wood'], ['hybrid', 'Hybrid'], ['iron', 'Iron'], ['wedge', 'Wedge'], ['putter', 'Putter'],
];
const LOFTS: Record<BagKind, [number, number]> = { driver: [7, 16], wood: [12, 30], hybrid: [14, 34], iron: [14, 48], wedge: [42, 66], putter: [0, 10] };

export function AddClub({ bag, clubs }: { bag: Bag; clubs: Club[] }) {
  const have = new Set(clubs.map((c) => c.name));
  const add = async (from: CatalogueClub) => {
    const club = startingPartSwings(newClub(bag.id, from, Math.max(-1, ...clubs.map((c) => c.order)) + 1, newId(), Date.now()));
    // Slot it in by loft: longest first, putter last.
    const place = clubs.findIndex((c) => c.kind === 'putter' || c.loft > club.loft);
    const list = [...clubs];
    if (from.kind !== 'putter' && place >= 0) list.splice(place, 0, club);
    else list.push(club);
    await saveClubs(bag.id, list.map((c, order) => ({ ...c, order })));
    swap(`bag/club/${club.id}`);
  };
  const groups: [string, CatalogueClub[]][] = [
    ['Woods', CATALOGUE.filter((c) => c.kind === 'driver' || c.kind === 'wood')],
    ['Hybrids', CATALOGUE.filter((c) => c.kind === 'hybrid')],
    ['Irons', CATALOGUE.filter((c) => c.kind === 'iron')],
    ['Wedges and putter', CATALOGUE.filter((c) => c.kind === 'wedge' || c.kind === 'putter')],
    ['Something else', [{ key: 'other', kind: 'iron', name: 'My own club', short: '', loft: 34 }]],
  ];
  return (
    <Screen pushed title="Add a club" left={<BackButton to="bag">My bag</BackButton>}>
      {groups.map(([title, list]) => (
        <Group key={title} title={title}>
          {list.map((c) => (
            <button key={c.key} className="row" onClick={() => void add(c)}>
              <span className="row-text">{c.name}</span>
              <span className="row-value">{have.has(c.name) ? 'In your bag' : c.key === 'other' ? '' : `${c.loft}°`}</span>
              <Icon name="plus" />
            </button>
          ))}
        </Group>
      ))}
    </Screen>
  );
}

export function ClubEditor({ club, clubs, bag, units: u, learned }: { club: Club; clubs: Club[]; bag: Bag; units: Units; learned: Learned | null }) {
  // Only the edits are kept here, over the club as stored. A change made elsewhere while this is
  // open, such as a new place in the list, then shows up here and isn't undone by Save.
  const [edits, setEdits] = useState<Partial<Club>>({});
  const c = { ...club, ...edits };
  const set = (change: Partial<Club>) => setEdits((old) => ({ ...old, ...change }));
  const hits = c.kind !== 'putter';
  const [lo, hi] = LOFTS[c.kind];
  const fromSpeed = carryFromSpeed(c, measuredAir(bag));
  const carry = fromSpeed ?? c.carry;
  const ownTotal = c.total !== null && carry ? c.total < carry.metres : false;
  const wrong = tooFar({ ...c, carry }, bag);
  const changed = JSON.stringify(c) !== JSON.stringify(club);

  const known = clubs.flatMap((k) => (k.id !== c.id && k.kind !== 'putter' && k.carry && !k.carry.estimate ? [{ kind: k.kind, loft: k.loft, carry: k.carry.metres }] : []));
  const guess = c.kind !== 'putter' ? estimateCarry(c.kind, c.loft, known) : null;

  const store = (k: Club) => saveClubs(bag.id, [{ ...k, name: k.name.trim() || club.name }]);

  // Leaving by the phone's Back, a swipe or another club offers the changes back instead of dropping them.
  const finished = useRef(false);
  const latest = useRef({ c, edits, changed, store, wrong });
  latest.current = { c, edits, changed, store, wrong };
  useEffect(
    () => () => {
      const { c: last, edits: mine, changed: unsaved, store: keep, wrong: bad } = latest.current;
      // Saved over the club as it is by then: it may have been moved in the list since.
      const saveIt = async () => keep({ ...last, ...(await db.clubs.get(last.id)), ...mine });
      if (unsaved && !finished.current && !bad) toast(`${last.name || 'Club'} wasn’t saved.`, { label: 'Save it', run: () => void saveIt() });
    },
    [],
  );

  const save = async () => {
    finished.current = true;
    await store(c);
    back('bag');
  };
  const remove = async () => {
    finished.current = true;
    await deleteClub(club);
    toast(`${club.name} removed.`, { label: 'Undo', run: () => void undeleteClub(club) });
    go('bag');
  };
  const typed = (v: number | null): Distance | null => (v === null ? null : { metres: u.metres(v), estimate: false });

  return (
    <Screen
      pushed
      title={club.name}
      left={
        <button
          className="nav-btn"
          onClick={() => {
            finished.current = true;
            back('bag');
          }}
        >
          Cancel
        </button>
      }
      right={
        <button className="nav-btn strong" disabled={!changed || wrong} onClick={() => void save()}>
          Save
        </button>
      }
    >
      <Group>
        <Switch label="In the bag" value={c.enabled} onChange={(enabled) => set({ enabled })} />
      </Group>

      {hits && (
        <>
          <Group title="How far you hit it" note="Your usual hit, not your best one. Calm day, flat ground.">
            {fromSpeed ? (
              <div className="row">
                <span className="row-text">
                  Carry<small>From your ball speed, below</small>
                </span>
                <b>{u.say(fromSpeed.metres)}</b>
              </div>
            ) : (
              <NumberRow id="carry" label="Carry" hint="In the air" unit={u.short} min={10} max={400} value={c.carry && u.show(c.carry.metres)} onChange={(v) => set({ carry: typed(v) })} />
            )}
            {!fromSpeed && c.carry?.estimate && (
              <div className="row confirm">
                <Estimate />
                <span className="row-text">From your other clubs</span>
                <button className="btn small" onClick={() => set({ carry: { ...c.carry!, estimate: false } })}>
                  That’s right
                </button>
              </div>
            )}
            <NumberRow id="total" label="Total" hint="With roll, if you know it" unit={u.short} min={10} max={450} value={c.total === null ? null : u.show(c.total)} onChange={(v) => set({ total: v === null ? null : u.metres(v) })} />
          </Group>
          {wrong && (
            <p className="warn" role="alert">
              That’s further than this club can send a ball. Check the number and the loft.
            </p>
          )}
          {!wrong && carry && !carry.estimate && guess !== null && Math.abs(guess - carry.metres) / guess > 0.2 && (
            <p className="warn">Your other clubs suggest about {u.say(guess)}. Check this one if it wasn’t what you meant.</p>
          )}
          {ownTotal && <p className="warn">The total is shorter than the carry, so roll will count as zero.</p>}
        </>
      )}

      {hits && usesPartSwings(c) && (
        <Group title="Part swings">
          <PartSwing label="¾ swing" value={c.threeQuarter} full={carry} share={THREE_QUARTER} u={u} onChange={(threeQuarter) => set({ threeQuarter })} />
          <PartSwing label="Half swing" value={c.half} full={carry} share={HALF} u={u} onChange={(half) => set({ half })} />
        </Group>
      )}

      {hits && <FromShots club={c} learned={learned} units={u} onUse={({ carry, total, monitor, threeQuarter, half }) => set({ carry, total, monitor, threeQuarter, half })} />}

      {hits && (
        <Group title="Ball flight" note={`How much these change a shot is an estimate. Shape and miss count on a course, and not on the Shot tab. A draw goes ${bag.leftHanded ? 'left to right, and a fade right to left, because you play left-handed' : 'right to left, and a fade left to right. If you play left-handed, say so in Settings, Player and bag, and they swap'}.`}>
          <div className="row stack">
            <Choice label="Height" value={c.trajectory} options={[['low', 'Low'], ['normal', 'Normal'], ['high', 'High']]} onChange={(trajectory) => set({ trajectory })} />
          </div>
          <div className="row stack">
            <Choice label="Usual shape" value={c.shape} options={[['draw', 'Draw'], ['straight', 'Straight'], ['fade', 'Fade']]} onChange={(shape) => set({ shape })} />
          </div>
          <div className="row stack">
            <Choice label="Usual miss" value={c.miss} options={[['none', 'None'], ['left', 'Left'], ['right', 'Right'], ['short', 'Short'], ['long', 'Long']]} onChange={(miss) => set({ miss })} />
          </div>
        </Group>
      )}

      {hits && (
        <Group title="Where you’ll use it" note="With the rough off, the caddie won’t pick this club there.">
          {c.kind === 'driver' && <Switch label="Off the ground" hint="Without a tee" value={c.offGround} onChange={(offGround) => set({ offGround })} />}
          <Switch label="From the rough" value={c.fromRough} onChange={(fromRough) => set({ fromRough })} />
        </Group>
      )}

      <Group title="The club">
        <label className="row">
          <span className="row-text">Name</span>
          <input className="text" value={c.name} maxLength={24} autoComplete="off" enterKeyHint="done" onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label className="row">
          <span className="row-text">Type</span>
          <Select
            label="Type"
            value={c.kind}
            options={KINDS}
            onChange={(kind) => {
              const [a, b] = LOFTS[kind];
              set({ kind, loft: Math.max(a, Math.min(b, c.loft)) });
            }}
          />
        </label>
        <Stepper label="Loft" value={c.loft} step={c.kind === 'driver' ? 0.5 : 1} min={lo} max={hi} show={(v) => `${v}°`} onChange={(loft) => set({ loft })} />
      </Group>

      {hits && <Monitor c={c} set={set} />}

      <Group>
        <button className="row action danger" onClick={() => void remove()}>
          Remove {club.name}
        </button>
      </Group>
    </Screen>
  );
}

interface NumberRowProps {
  id: string;
  label: string;
  hint?: ReactNode;
  unit: string;
  min: number;
  max: number;
  decimals?: boolean;
  value: number | null;
  onChange: (v: number | null) => void;
}
export const NumberRow = ({ id, label, hint, unit, ...input }: NumberRowProps) => (
  <div className="row">
    <label className="row-text" htmlFor={id}>
      {label}
      {hint && <small>{hint}</small>}
    </label>
    <NumberInput id={id} label={label} {...input} />
    <span className="unit">{unit}</span>
  </div>
);

function PartSwing({ label, value, full, share, u, onChange }: { label: string; value: Distance | null; full: Distance | null; share: number; u: Units; onChange: (d: Distance | null) => void }) {
  const start = { metres: Math.round((full?.metres ?? 0) * share), estimate: true };
  return (
    <>
      <Switch label={label} value={!!value} onChange={(on) => onChange(on ? start : null)} />
      {value && (
        <div className="row">
          <span className="row-text">
            Carry {value.estimate && <Estimate />}
          </span>
          <NumberInput label={`${label} carry`} min={5} max={300} value={u.show(value.metres)} onChange={(v) => v !== null && onChange({ metres: u.metres(v), estimate: false })} />
          <span className="unit">{u.short}</span>
        </div>
      )}
    </>
  );
}

/** For players who have been on a launch monitor. Blank boxes use the usual figures for the club. */
function Monitor({ c, set }: { c: Club; set: (change: Partial<Club>) => void }) {
  if (c.kind === 'putter') return null;
  const m = c.monitor ?? {};
  const usual = naturalShot(c.kind, c.loft);
  const put = (change: NonNullable<Club['monitor']>) => {
    const next = { ...m, ...change };
    set({ monitor: Object.values(next).some((v) => v !== null && v !== undefined) ? next : null });
  };
  const range = (k: 'launchDeg' | 'spinRpm'): string => {
    const a = Math.round(usual.lpga[k]);
    const b = Math.round(usual.pga[k]);
    return `${Math.min(a, b)} to ${Math.max(a, b)}`;
  };
  return (
    <details className="group">
      <summary className="row">
        <span className="row-text">Launch monitor numbers</span>
        <Icon name="next" />
      </summary>
      <p className="row note">
        Optional. Tour players with this club: launch {range('launchDeg')}°, spin {range('spinRpm')} rpm{usual.estimate && ' (estimated)'}.
      </p>
      <NumberRow id="speed" label="Ball speed" hint="Sets the carry, in place of the number above" unit="mph" min={30} max={210} value={m.ballSpeedMph ?? null} onChange={(ballSpeedMph) => put({ ballSpeedMph })} />
      <NumberRow id="launch" label="Launch angle" unit="°" decimals min={3} max={50} value={m.launchDeg ?? null} onChange={(launchDeg) => put({ launchDeg })} />
      <NumberRow id="spin" label="Spin" unit="rpm" min={800} max={14000} value={m.spinRpm ?? null} onChange={(spinRpm) => put({ spinRpm })} />
    </details>
  );
}
