import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import type { FeatureCollection } from 'geojson';
import { whereOnCourse } from '../../course/fix.ts';
import { climb, goodHeights, holeClimb, holeName, holeOrder, toGreen } from '../../course/measure.ts';
import type { Course } from '../../course/mine.ts';
import { holeInfo, sayFact, type Fact } from '../../course/scorecard.ts';
import type { Terrain } from '../../course/terrain.ts';
import type { Hole } from '../../course/types.ts';
import { distanceM, type LngLat } from '../../geo/geo.ts';
import { loadTerrain, useCourse, useLinz, usePhoto } from '../../store/courses.ts';
import { saveSettings } from '../../store/db.ts';
import { announce } from '../announce.tsx';
import { Estimate, Icon, type IconName } from '../controls.tsx';
import { useGps } from '../gps.ts';
import { BackButton, Group, Sheet } from '../layout.tsx';
import CourseMap, { credit, useMap, type Edges } from '../map/CourseMap.tsx';
import { GreenSlopes, hasSlopes, SlopeKey } from '../map/GreenSlopes.tsx';
import { GreenCloseUp } from '../map/GreenCloseUp.tsx';
import { HoleDetails, sayClimb, Sources } from '../map/HoleDetails.tsx';
import { Pin, Shapes } from '../map/overlays.tsx';
import { WhereAmI } from '../map/WhereAmI.tsx';
import { coursePath, swap } from '../route.ts';
import type { Units } from '../units.ts';
import type { CourseProps } from './props.ts';

/** Map on one half and details on the other: an unfolded phone, a tablet, or any phone on its side. */
export const SIDE = '(min-width: 700px), (min-width: 520px) and (orientation: landscape)';
export const useMedia = (query: string): boolean =>
  useSyncExternalStore(
    (f) => {
      const m = matchMedia(query);
      m.addEventListener('change', f);
      return () => m.removeEventListener('change', f);
    },
    () => matchMedia(query).matches,
  );
export const useOnline = (): boolean =>
  useSyncExternalStore(
    (f) => {
      window.addEventListener('online', f);
      window.addEventListener('offline', f);
      return () => {
        window.removeEventListener('online', f);
        window.removeEventListener('offline', f);
      };
    },
    () => navigator.onLine,
  );

export default function MapScreen(props: CourseProps) {
  const course = useCourse(props.courseId);
  const photo = usePhoto(props.courseId);
  if (course === null) {
    return (
      <main className="page map-none">
        <BackButton to={coursePath(props.courseId)} />
        <h1>Not on this phone</h1>
        <p>Download the course first, then its map works anywhere, with or without signal.</p>
        <a className="btn" href={`#${coursePath(props.courseId)}`}>
          Go to the course
        </a>
      </main>
    );
  }
  if (!course || photo === undefined) return null;
  return <OnTheMap {...props} course={course} photo={photo} />;
}

function OnTheMap({ course, photo, sub, settings, units }: CourseProps & { course: Course; photo: NonNullable<ReturnType<typeof usePhoto>> | null }) {
  const { pack } = course;
  const order = useMemo(() => holeOrder(pack), [pack]);
  const index = order.findIndex((h) => h.id === sub);
  const hole = order[index] ?? null;
  const side = useMedia(SIDE);
  const linz = useLinz();
  const online = useOnline();
  const sharper = online && linz ? linz.url : null;
  const look = photo || sharper ? settings.courseLook : 'drawn';

  const [open, setOpen] = useState<'holes' | 'details' | null>(null);
  const [slopes, setSlopes] = useState(false);
  const [following, setFollowing] = useState(false);
  const [spot, setSpot] = useState<{ hole: string; at: LngLat } | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const gps = useGps(following);

  const to = hole && spot?.hole === hole.id ? spot.at : null;
  const sloping = slopes && !!hole && hasSlopes(course);
  const terrain = useHeights(course, !!to || slopes || following || (hasSlopes(course) && (side || open === 'details')) || (!!hole && (hole.teeElevationM === null || hole.greenElevationM === null)));

  // Distances start from the player if they are out there, or else from the tee.
  const place = useMemo(() => (gps.fix ? whereOnCourse(gps.fix.at, pack, hole?.id) : null), [gps.fix, pack, hole?.id]);
  const here = gps.fix && place && place.distanceM <= 100 ? gps.fix : null;
  const from = here?.at ?? hole?.line[0] ?? null;
  const elsewhere = here && place?.hole && place.hole !== hole?.id ? (order.find((h) => h.id === place.hole) ?? null) : null;

  const far = following && place && !here ? place.distanceM : null;
  useEffect(() => {
    if (far !== null) setSaid(`You’re ${far < 2000 ? units.say(far) : `${Math.round(far / 1000)} km`} from the course${hole ? ', so distances are from the tee' : ''}.`);
  }, [far === null]);

  const info = useMemo(() => hole && holeInfo(course, hole.id), [course, hole]);
  const rise = hole && holeClimb(pack, hole, terrain);

  const goTo = (h: Hole | null) => {
    setOpen(null);
    setSaid(null);
    swap(h ? coursePath(course.id, 'map', h.id) : coursePath(course.id, 'map'));
  };
  // Two quick taps move two holes, even if the first hasn't reached the screen yet.
  const at = useRef(index);
  at.current = index;
  const step = (by: 1 | -1) => {
    at.current = at.current < 0 && by < 0 ? order.length - 1 : (at.current + by + order.length) % order.length;
    goTo(order[at.current]!);
  };

  const spoken = hole && info ? [holeName(pack, hole), sayFact(info.par) && `par ${sayFact(info.par)}`, info.lengthM.value && `${units.show(info.lengthM.value)} ${units.long}`].filter(Boolean).join(', ') : pack.name;
  const first = useRef(true);
  useEffect(() => {
    if (!first.current) announce(spoken);
    first.current = false;
  }, [hole?.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // The map moves with the arrows when it has the focus, and so do boxes and lists.
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.metaKey || e.ctrlKey || !order.length) return;
      if (e.target instanceof Element && e.target.closest('canvas, input, select, textarea, dialog')) return;
      step(e.key === 'ArrowRight' ? 1 : -1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  useEffect(() => {
    if (!said) return;
    const t = window.setTimeout(() => setSaid(null), 7000);
    return () => window.clearTimeout(t);
  }, [said]);

  const area = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const edges = useEdges(area, panel, side, credit(photo, !!sharper).length);

  const measure = useMemo(() => {
    if (!hole || !from || !to) return null;
    const t = goodHeights(pack) ? terrain : null;
    return { there: distanceM(from, to), thereUp: climb(t, from, to), on: distanceM(to, hole.green.centre), onUp: climb(t, to, hole.green.centre) };
  }, [hole, from?.[0], from?.[1], to, terrain, pack]);
  useEffect(() => {
    if (measure) announce(`${units.say(measure.there)} ${start.toLowerCase()}. Then ${units.say(measure.on)} to the middle of the green.`);
  }, [to]);

  const changeLook = () => {
    if (!photo && !sharper) return setSaid('There’s no aerial photo of this course on this phone.');
    void saveSettings({ courseLook: look === 'photo' ? 'drawn' : 'photo' });
    announce(look === 'photo' ? 'Drawn map' : 'Aerial photo');
  };
  const changeSlopes = () => {
    if (!hasSlopes(course)) return setSaid('No laser survey here, so no slope map.');
    setSlopes(!slopes);
    announce(slopes ? 'Slopes off' : 'Slopes on. The green is close up.');
  };

  const details = hole && info && (
    <HoleDetails course={course} hole={hole} info={info} climbM={rise} photo={photo} units={units}>
      {course.heightsHidden ? null : hasSlopes(course) ? (
        <section className="section">
          <h2>Slope of the green</h2>
          <GreenCloseUp course={course} terrain={terrain} hole={hole.id} units={units} noKey={sloping && side} />
        </section>
      ) : (
        <Group title="Slope of the green">
          <div className="row prose">No laser survey here, so no slope map.</div>
        </Group>
      )}
    </HoleDetails>
  );
  const start = here ? (gps.old ? 'From where you were' : 'From you') : 'From the tee';
  const rest = here && hole ? climb(terrain, here.at, hole.green.centre) : rise;
  const origin = `${start}${here ? ` (±${units.say(here.accuracyM)})` : ''}${rest === null ? '' : `, green ${sayClimb(rest, units)}`}`;

  return (
    <div className="map-screen" data-hole={hole?.id} data-side={side || undefined}>
      <div className="map-area" ref={area} style={{ '--panel': `${edges.panel}px`, '--credit': `${edges.panel + (side ? 8 : 5)}px` } as React.CSSProperties}>
        <CourseMap
          course={course}
          photo={photo}
          look={look}
          sharper={sharper}
          hole={hole?.id ?? null}
          close={sloping}
          padding={edges}
          label={hole ? `Map of ${holeName(pack, hole).toLowerCase()}. Enter measures to the cross in the middle.` : `Map of ${pack.name}. Choose a hole below.`}
          onHole={(id) => goTo(order.find((h) => h.id === id) ?? null)}
          onTap={hole ? (at) => setSpot({ hole: hole.id, at }) : undefined}
        >
          {sloping && terrain && <GreenSlopes course={course} terrain={terrain} hole={hole.id} />}
          {hole && from && to && <Measured from={from} to={to} green={hole.green.centre} there={units.say(measure!.there)} on={units.say(measure!.on)} />}
          {following && <WhereAmI gps={gps} units={units} />}
          {here && <InView at={here.at} edges={edges} />}
        </CourseMap>

        <div className="map-top">
          <BackButton to={coursePath(course.id)} />
          {elsewhere && (
            <button className="nav-btn" aria-label={`You look to be on ${holeName(pack, elsewhere).toLowerCase()}. Go there`} onClick={() => goTo(elsewhere)}>
              {elsewhere.number === null ? 'Your hole' : `Go to hole ${elsewhere.number}`}
            </button>
          )}
          <a className="nav-btn" href={`#${coursePath(course.id, 'edit', ...(hole ? [hole.id] : []))}`} aria-label={hole ? 'Fix this hole on the map' : 'Fix the map'}>
            <Icon name="edit" />
            Fix
          </a>
        </div>
        <div className="map-hint" role="status">
          {said ?? (following ? (gps.problem ?? (gps.finding ? 'Finding you…' : null)) : null)}
        </div>
        <div className="map-tools">
          {hole && !course.heightsHidden && <Tool icon="slope" text="Slopes" on={sloping} off={!hasSlopes(course)} onClick={changeSlopes} />}
          <Tool icon="layers" text={look === 'photo' ? 'Drawn' : 'Photo'} label={look === 'photo' ? 'Show the drawn map' : 'Show the aerial photo'} off={!photo && !sharper} onClick={changeLook} />
          <Tool icon="here" text="Me" label="Show where I am" on={following} onClick={() => setFollowing(!following)} />
        </div>
      </div>

      <section className="hole-panel" ref={panel} aria-label={hole ? 'Hole' : 'Course'}>
        {hole && info ? (
          <>
            <div className="hole-scroll" data-sloping={sloping || undefined} data-measuring={!!measure || undefined}>
              <div className="hole-board">
                <header>
                  <span className="hole-sign" aria-hidden>
                    {hole.number ?? '?'}
                  </span>
                  <div>
                    <h1 tabIndex={-1} className={hole.number === null || !hole.name ? '' : 'named'}>
                      <span className="sr">{holeName(pack, hole)}. </span>
                      <span aria-hidden={!hole.name}>{hole.name ?? holeName(pack, hole)}</span>
                    </h1>
                    <p className="hole-facts">
                      <span>{sayFact(info.par) ? `Par ${sayFact(info.par)}` : 'Par not known'}</span>
                      {sayFact(info.strokeIndex) && <span>Index {sayShort(info.strokeIndex)}</span>}
                      {info.lengthM.value !== null && (
                        <span>
                          {units.say(info.lengthM.value)} {info.lengthM.source === 'derived' && <Estimate>From map</Estimate>}
                        </span>
                      )}
                      {!goodHeights(pack) && !course.heightsHidden && <span>Rough heights</span>}
                    </p>
                  </div>
                  {!side && (
                    <button className="round-btn" aria-label="More about this hole" onClick={() => setOpen('details')}>
                      <Icon name="info" />
                    </button>
                  )}
                </header>
                {measure ? (
                  <Reading
                    figures={[
                      [start, units.show(measure.there), measure.thereUp === null ? '' : sayClimb(measure.thereUp, units)],
                      ['On to the green', units.show(measure.on), measure.onUp === null ? '' : sayClimb(measure.onUp, units)],
                    ]}
                    unit={units.short}
                    action={
                      <button className="btn small on-board" onClick={() => setSpot(null)}>
                        Clear
                      </button>
                    }
                  />
                ) : (
                  <Greens course={course} hole={hole} from={from!} units={units} title={origin} />
                )}
              </div>
              {sloping && (
                <div className="slope-box">
                  <SlopeKey course={course} />
                </div>
              )}
              {side && <div className="hole-more">{details}</div>}
            </div>
            <nav className="hole-nav" aria-label="Holes">
              <button aria-label="Previous hole" onClick={() => step(-1)}>
                <Icon name="back" />
              </button>
              <button className="pick" aria-haspopup="dialog" onClick={() => setOpen('holes')}>
                {hole.number === null ? 'Unnumbered' : `Hole ${hole.number}`}
                <small>
                  {index + 1} of {order.length}
                </small>
              </button>
              <button aria-label="Next hole" onClick={() => step(1)}>
                <Icon name="next" />
              </button>
            </nav>
          </>
        ) : (
          <div className="hole-scroll">
            <h1 tabIndex={-1}>{pack.name}</h1>
            {order.length ? (
              <>
                <p className="hole-count">
                  {order.length} {order.length === 1 ? 'hole' : 'holes'}, {units.say(order.reduce((sum, h) => sum + h.lineLengthM, 0))} <Estimate>From map</Estimate>
                </p>
                <HoleGrid course={course} current={null} onPick={goTo} />
              </>
            ) : (
              <NoHoles id={course.id} />
            )}
            {side && <Sources course={course} photo={photo} />}
          </div>
        )}
      </section>

      <Sheet open={open === 'holes'} onClose={() => setOpen(null)} title="Holes">
        <HoleGrid course={course} current={hole?.id ?? null} onPick={goTo} />
        <button className="btn grey" onClick={() => goTo(null)}>
          <Icon name="map" />
          Whole course
        </button>
      </Sheet>
      <Sheet open={open === 'details' && !side && !!hole} onClose={() => setOpen(null)} title={hole ? holeName(pack, hole) : ''}>
        {details}
      </Sheet>
    </div>
  );
}

export const Tool = ({ icon, text, label, on, off, onClick }: { icon: IconName; text: string; label?: string; on?: boolean; off?: boolean; onClick: () => void }) => (
  <button className="tool" aria-label={label} aria-pressed={on} aria-disabled={off || undefined} onClick={onClick}>
    <Icon name={icon} />
    <span>{text}</span>
  </button>
);

/** "4 or 5", but not a string of numbers when every set of tees has its own. */
export const sayShort = (f: Fact): string => (new Set(f.varies?.map((v) => v.value)).size > 2 ? 'by tee' : sayFact(f));

/** Large figures in a row, with a line above saying what they are measured from. */
export function Reading({ title, figures, unit, action }: { title?: string; figures: [label: string, value: number | null, more: string][]; unit: string; action?: ReactNode }) {
  return (
    <div className="reading">
      {title && <h2>{title}</h2>}
      <dl>
        {figures.map(([label, value, more]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {value === null ? (
                '–'
              ) : (
                <>
                  {value}
                  <small> {unit}</small>
                </>
              )}
              {!title && <span>{more}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {action}
    </div>
  );
}

export function Greens({ course, hole, from, units, title }: { course: Course; hole: Hole; from: LngLat; units: Units; title: string }) {
  const g = useMemo(() => toGreen(course, hole, from), [course, hole, from[0], from[1]]);
  const middle: [string, number, string] = [g.front === null ? 'Middle of the green' : 'Middle', units.show(g.centre), ''];
  return (
    <Reading
      title={g.onGreen ? 'You’re on the green' : title}
      unit={units.short}
      figures={g.front === null || g.back === null ? [middle] : [['Front', units.show(g.front), ''], middle, ['Back', units.show(g.back), '']]}
    />
  );
}

/** A line to the tapped spot and on to the green. */
export function Measured({ from, to, green, there, on }: { from: LngLat; to: LngLat; green: LngLat; there: string; on: string }) {
  const data = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [from, to, green] } },
        { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: to } },
      ],
    }),
    [from[0], from[1], to, green],
  );
  const half = (a: LngLat, b: LngLat): LngLat => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return (
    <>
      <Shapes
        id="measured"
        data={data}
        onTop
        layers={[
          { type: 'line', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#000000', 'line-width': 7, 'line-opacity': 0.75 } },
          { type: 'line', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffe600', 'line-width': 3.5 } },
          { type: 'circle', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 9, 'circle-color': '#ffe600', 'circle-stroke-color': '#000000', 'circle-stroke-width': 3 } },
        ]}
      />
      <Pin at={half(from, to)} passive>
        <span className="map-label" aria-hidden>
          {there}
        </span>
      </Pin>
      <Pin at={half(to, green)} passive>
        <span className="map-label" aria-hidden>
          {on}
        </span>
      </Pin>
    </>
  );
}

/** Slides the map across once, if the player turns up somewhere it isn't showing. */
export function InView({ at, edges }: { at: LngLat; edges: Edges }) {
  const map = useMap();
  useEffect(() => {
    const p = map.project(at);
    const box = map.getContainer();
    if (p.x > edges.left && p.x < box.clientWidth - edges.right && p.y > edges.top && p.y < box.clientHeight - edges.bottom) return;
    map.easeTo({ center: at, duration: 600 });
  }, [map]);
  return null;
}

const NoHoles = ({ id }: { id: string }) => (
  <>
    <p>Only the outline of this course is mapped. You can add its holes yourself: a tee and a green each is enough to start.</p>
    <a className="btn" href={`#${coursePath(id, 'edit')}`}>
      Add holes
    </a>
  </>
);

function HoleGrid({ course, current, onPick }: { course: Course; current: string | null; onPick: (h: Hole) => void }) {
  const { pack } = course;
  const loops = pack.loops.length ? pack.loops.map((l) => ({ name: l.name, holes: l.holeIds.flatMap((id) => pack.holes.find((h) => h.id === id) ?? []) })) : [{ name: 'Holes', holes: pack.holes }];
  const placed = new Set(loops.flatMap((l) => l.holes));
  const rest = pack.holes.filter((h) => !placed.has(h));
  if (rest.length) loops.push({ name: 'Other holes', holes: rest });
  return (
    <>
      {loops.map((l) => (
        <section key={l.name} className="hole-grid" aria-label={l.name}>
          {loops.length > 1 && <h2>{l.name}</h2>}
          <div>
            {l.holes.map((h) => {
              const par = sayFact(holeInfo(course, h.id).par);
              return (
                <button key={h.id} aria-label={`${holeName(pack, h)}${par ? `, par ${par}` : ''}`} aria-current={h.id === current || undefined} onClick={() => onPick(h)}>
                  {h.number ?? '?'}
                  <small>{par ? `Par ${par.replace(' or ', '/')}` : ''}</small>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}

/** The course's heights, opened the first time something needs them: they take a lot of memory. */
export function useHeights(course: Course, needed: boolean): Terrain | null {
  const [got, setGot] = useState<{ id: string; terrain: Terrain | null } | null>(null);
  const have = got?.id === course.id;
  useEffect(() => {
    if (!needed || have || !goodHeights(course.pack)) return;
    let stay = true;
    void loadTerrain(course.id).then(
      (terrain) => stay && setGot({ id: course.id, terrain }),
      () => stay && setGot({ id: course.id, terrain: null }),
    );
    return () => void (stay = false);
  }, [course.id, needed, have]);
  return have && !course.heightsHidden ? got.terrain : null;
}

/** How much of the map is under the buttons and the panel, so the hole can be fitted into what's left. */
export function useEdges(area: RefObject<HTMLElement | null>, panel: RefObject<HTMLElement | null>, side: boolean, letters: number): Edges & { panel: number } {
  const [edges, setEdges] = useState({ top: 72, right: 80, bottom: 280, left: 16, panel: 240 });
  useLayoutEffect(() => {
    const look = () => {
      const a = area.current!.getBoundingClientRect();
      const top = Math.ceil(area.current!.querySelector('.map-top')!.getBoundingClientRect().bottom - a.top) + 12;
      const under = side ? 0 : Math.round(a.bottom - panel.current!.getBoundingClientRect().top);
      // Room for the longest credit there will be, so changing look doesn't move the map.
      const bottom = under + 14 + 14 * Math.ceil(letters / ((a.width - 110) / 5.6));
      // Tools are down the right-hand side of a phone, and down the left of a wide screen, away from the fold.
      const tools = area.current!.querySelector('.map-tools')!.getBoundingClientRect();
      const next = { top, bottom, panel: under, ...(side ? { right: 28, left: Math.round(tools.right - a.left) + 16 } : { right: Math.round(a.right - tools.left) + 14, left: 20 }) };
      setEdges((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    };
    look();
    const o = new ResizeObserver(look);
    o.observe(area.current!);
    o.observe(panel.current!);
    return () => o.disconnect();
  }, [side, letters]);
  return edges;
}
