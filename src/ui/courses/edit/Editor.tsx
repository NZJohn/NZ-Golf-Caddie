/** Fixing a course: the map, the tools under it, and what each tap does. */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { cornersOf, isDrawn, shapeAt, type Plan } from '../../../course/draw.ts';
import { holeOrder } from '../../../course/measure.ts';
import type { Course } from '../../../course/mine.ts';
import type { PhotoPack } from '../../../course/photo.ts';
import { distanceM, type LngLat } from '../../../geo/geo.ts';
import { useLinz } from '../../../store/courses.ts';
import { newId } from '../../../store/db.ts';
import { announce } from '../../announce.tsx';
import { Icon } from '../../controls.tsx';
import type { Fix } from '../../gps.ts';
import { back, coursePath, go, swap } from '../../route.ts';
import type { Units } from '../../units.ts';
import { capital, holesWith, partOf, placeWords, type Part } from './about.ts';
import { CoursePanel } from './CoursePanel.tsx';
import { CLOSE, Cross, dotUnder, EditMap, startAt, type MapHands } from './EditMap.tsx';
import { HolePanel, PartPanel, ShapePanel, type Acts } from './Panels.tsx';
import { Questions } from './Questions.tsx';
import { SharePanel } from './Sharing.tsx';
import { ToolPanel } from './ToolPanel.tsx';
import { draftOf, finish, holeOf, movesPoints, partFor, place, pointsOf, removePoint, straighten, type Draft, type Outcome, type Tool } from './tools.ts';
import { useVisit, type More } from './visit.ts';

interface View {
  hole: string | null;
  /** Something about the whole course, in place of the list of holes. */
  about?: 'share' | 'questions' | null;
  part: Part | null;
  selected: string | null;
}
/** Room for the buttons around the map. The cross and the hole keep to what is left. */
const EDGES = { top: 60, right: 68, bottom: 52, left: 12 };

interface Props {
  course: Course;
  photo: PhotoPack | null;
  holeId: string | null;
  units: Units;
  /** What they last chose on the map screen. */
  look: 'photo' | 'drawn';
}
export function Editor({ course, photo, holeId, units, look: first }: Props) {
  const hole = holeOf(course, holeId);
  const at = hole?.id ?? null;
  const holes = useMemo(() => holeOrder(course.pack), [course.pack]);
  const [view, setView] = useState<View>({ hole: at, part: null, selected: null });
  const { part, selected, about }: Omit<View, 'hole'> = view.hole === at ? view : { part: null, selected: null };
  const [look, setLook] = useState(first);
  const [problem, setProblem] = useState('');
  const [standing, setStanding] = useState<Fix | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  /** A hole to go to as soon as it is on the map: one just added, or one that Undo is bringing back. */
  const [opening, setOpening] = useState<{ id: string; added: boolean } | null>(null);
  const linz = useLinz();
  const sharper = useOnline() ? (linz?.url ?? null) : null;
  const cross = useRef(new Cross()).current;
  const hands = useRef<MapHands | null>(null);
  const [frame, safeTop] = useSafeTop();
  const padding = useMemo(() => ({ ...EDGES, top: EDGES.top + safeTop }), [safeTop]);

  const goHole = useCallback(
    (id: string | null) => {
      const to = id ? coursePath(course.id, 'edit', id) : coursePath(course.id, 'edit');
      // Opening a hole goes a level down. Moving between holes, or back up, doesn't pile up screens to go back through.
      if (at === null && id) go(to);
      else swap(to);
    },
    [at, course.id],
  );
  const visit = useVisit(course, (id) => {
    setProblem('');
    if (id !== null && id !== at) setOpening({ id, added: false });
  });
  // A half-drawn shape belongs to the hole it was started on.
  const draft = visit.draft && visit.draft.hole === at ? visit.draft : null;
  const shape = selected ? course.pack.features.find((x) => x.id === selected) : undefined;

  useEffect(() => {
    if (visit.draft && visit.draft.hole !== at) visit.setDraft(null);
    setStanding(null);
    setProblem('');
  }, [at]);
  useEffect(() => {
    if (!opening) return;
    if (!holeOf(course, opening.id)) {
      // Undoing "Hole 1 added" takes the hole away, so there is nothing to wait for.
      const late = window.setTimeout(() => setOpening(null), 2000);
      return () => window.clearTimeout(late);
    }
    setOpening(null);
    visit.setDraft(null);
    if (opening.added) setAdded(opening.id);
    if (opening.id !== at) goHole(opening.id);
    return undefined;
  }, [opening, course, at]);
  // A new shape goes to the hole it is nearest to, which may not be this one. Say so, or it would seem to have vanished.
  const [fresh, setFresh] = useState<{ id: string; label: string } | null>(null);
  useEffect(() => {
    const x = fresh && course.pack.features.find((f) => f.id === fresh.id);
    if (!x) return;
    setFresh(null);
    const on = holesWith(course, x.id);
    if (x.kind === 'out_of_bounds' || !hole || on.some((h) => h.id === at)) return;
    const other = on.find((h) => h.number !== null)?.number;
    visit.say(`${fresh.label}. ${other ? `It’s nearest to hole ${other}, so it’s listed there.` : 'It’s on the map, but too far from this hole to count on it.'}`);
  }, [fresh, course]);
  // The shape or point being changed can go away underneath, by Undo or from another tab.
  useEffect(() => {
    if (draft && movesPoints(draft.tool)) {
      const { points } = pointsOf(course, draft);
      if (!points.length) visit.setDraft(null);
      else if (draft.picked !== null && draft.picked >= points.length) visit.setDraft({ ...draft, picked: null });
    }
  }, [course, draft, visit]);

  const close = () => {
    visit.setDraft(null);
    setProblem('');
    setStanding(null);
    if (hole) hands.current?.home(hole);
  };
  const start = (tool: Tool) => {
    const d = draftOf(tool, at);
    setProblem('');
    setStanding(null);
    visit.setDraft(d);
    const h = hands.current;
    if (!h) return;
    // The next tee is usually near the last green.
    if (tool.do === 'hole' && hole) h.go(hole.green.centre, 0.55, true);
    else startAt(course, d, h);
  };
  const commit = async (plan: Plan, label: string, on: string | null, more?: More) => {
    const saved = await visit.commit(plan, label, on, more);
    const added = plan.changes.find((c) => c.field === 'shape' && c.value && isDrawn(c.target) && !course.pack.features.some((f) => f.id === c.target));
    if (saved === 'saved' && added && !more) setFresh({ id: added.target, label });
    return saved;
  };
  /** After a reload the map shows the whole hole again. Go back to where they were drawing. */
  const resumed = useRef(false);
  const resume = () => {
    const h = hands.current;
    if (resumed.current || !h) return;
    resumed.current = true;
    if (!draft) return;
    const last = draft.points[draft.points.length - 1];
    if (last && draft.tool.do !== 'hole') h.go(last, CLOSE);
    else startAt(course, draft, h);
  };
  const apply = async (o: Outcome) => {
    setProblem('');
    if ('no' in o) return setProblem(o.no);
    setStanding(null);
    if (!('plan' in o)) {
      visit.setDraft(o.draft);
      if (o.said) announce(`${o.said}.`);
      const tee = o.draft.points[0];
      if (o.draft.tool.do === 'hole' && tee) hands.current?.go(tee, 1.2, true);
      return;
    }
    const saved = await commit(o.plan, o.label, o.hole);
    if (saved === 'failed') return;
    if (saved === 'same') visit.say('Nothing changed.');
    if (o.hole !== null && o.hole !== at) return setOpening({ id: o.hole, added: true });
    visit.setDraft(o.draft);
    if (!o.draft && draft) setView({ hole: at, part: partFor(draft.tool), selected: null });
    if (!o.draft && hole) hands.current?.home(hole);
  };
  /** A second tap while the first is being saved would draw the same thing twice. */
  const busy = useRef(false);
  const once = (o: () => Outcome) => {
    if (busy.current) return;
    busy.current = true;
    void apply(o()).finally(() => (busy.current = false));
  };
  const press = () => {
    if (!draft || !cross.at) return;
    const here = standing && distanceM(standing.at, cross.at) < 1 ? standing : null;
    const spot = here?.at ?? cross.at;
    once(() => place(course, draft, spot, here?.accuracyM ?? null, newId));
  };
  const pick = (d: Draft, i: number | null) => {
    setProblem('');
    setStanding(null);
    visit.setDraft({ ...d, picked: i });
    const p = i === null ? undefined : pointsOf(course, d).points[i];
    if (p) hands.current?.go(p, d.tool.do === 'line' ? 0.4 : 0.2);
  };
  const tap = (p: LngLat) => {
    if (draft) {
      setProblem('');
      setStanding(null);
      const dot = movesPoints(draft.tool) && draft.picked === null ? dotUnder(course, draft, p, cross.mPerPx) : null;
      if (dot !== null) return pick(draft, dot);
      const big = 'kind' in draft.tool && !['bunker', 'green', 'tee'].includes(draft.tool.kind);
      hands.current?.go(p, cross.mPerPx > 0.6 ? (big ? 0.4 : CLOSE) : undefined);
      return;
    }
    if (!hole) return;
    const found = shapeAt(course.pack.features.filter((x) => partOf(x.kind)), p, 14 * cross.mPerPx);
    setView({ hole: at, part: found ? partOf(found.kind) : null, selected: found?.id ?? null });
  };

  // Arrow keys move the cross over the ground: a metre at a time, or a fifth of one with Shift.
  const nudged = useRef<(e: KeyboardEvent) => void>(() => undefined);
  nudged.current = (e) => {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!draft || !way || e.altKey || e.ctrlKey || e.metaKey || (e.target as Element).closest?.('input, select, textarea, dialog')) return;
    e.preventDefault();
    e.stopPropagation();
    const m = e.shiftKey ? 0.2 : 1;
    setStanding(null);
    setProblem('');
    hands.current?.nudge(way[0]! * m, way[1]! * m);
    if (hole && cross.at) announce(capital(placeWords(hole, cross.at, units)));
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => nudged.current(e);
    window.addEventListener('keydown', f, { capture: true });
    return () => window.removeEventListener('keydown', f, { capture: true });
  }, []);

  const acts: Acts = {
    course,
    units,
    start,
    commit: async (plan, label, more) => (await commit(plan, label, at, more)) !== 'failed',
    say: visit.say,
    open: (p) => setView({ hole: at, part: p, selected: null }),
    select: (id) => {
      setView({ hole: at, part, selected: id });
      const x = course.pack.features.find((f) => f.id === id);
      if (x) hands.current?.fit(cornersOf(x.geometry));
    },
    goHole: (id) => {
      setAdded(null);
      goHole(id);
    },
  };
  const show = (what: View['about']) => setView({ hole: null, part: null, selected: null, about: what ?? null });
  const up = () => {
    setView({ hole: at, part, selected: null });
    if (hole) hands.current?.home(hole);
  };

  return (
    <main className={`edit${draft ? ' placing' : ''}`}>
      <div className="ed-map" ref={frame}>
        <EditMap
          course={course}
          photo={photo}
          look={photo || sharper ? look : 'drawn'}
          sharper={sharper}
          hole={hole}
          part={part}
          selected={shape?.id ?? null}
          draft={draft}
          cross={cross}
          hands={hands}
          standing={standing}
          showCross={!!draft || about === 'questions'}
          onTap={tap}
          onHole={goHole}
          onDrag={() => {
            setStanding(null);
            setProblem('');
          }}
          onReady={resume}
          padding={padding}
        />
        {!draft && (
          <button className="ed-glass ed-back" aria-label={hole ? 'All holes' : 'Back to the course'} onClick={() => (hole ? goHole(null) : back(coursePath(course.id)))}>
            <Icon name="back" />
          </button>
        )}
        <div className="ed-side">
          {(photo || sharper) && (
            <button className="ed-glass" aria-label={look === 'photo' ? 'Show the drawn map' : 'Show the photo'} onClick={() => setLook(look === 'photo' ? 'drawn' : 'photo')}>
              <Icon name="layers" />
            </button>
          )}
          <i />
          <div className="ed-glass ed-two" role="group" aria-label="Zoom">
            <button aria-label="Zoom in" onClick={() => hands.current?.zoom(1)}>
              <Icon name="plus" />
            </button>
            <button aria-label="Zoom out" onClick={() => hands.current?.zoom(-1)}>
              <Icon name="minus" />
            </button>
          </div>
          <div className="ed-glass ed-two" role="group" aria-label="Undo and redo">
            <button aria-label={visit.undo ? `Undo: ${visit.undoLabel}` : 'Undo'} disabled={!visit.undo} onClick={() => visit.undo?.()}>
              <Icon name="undo" />
            </button>
            <button aria-label={visit.redo ? `Redo: ${visit.redoLabel}` : 'Redo'} disabled={!visit.redo} onClick={() => visit.redo?.()}>
              <Icon name="redo" />
            </button>
          </div>
        </div>
        {visit.said && !problem && <p className="ed-said">{visit.said}</p>}
      </div>
      <section className="ed-panel" aria-label="Tools">
        {draft ? (
          <ToolPanel
            key={JSON.stringify(draft.tool)}
            course={course}
            draft={draft}
            cross={cross}
            hands={hands}
            units={units}
            problem={problem}
            standing={standing}
            setStanding={(f) => {
              setStanding(f);
              if (f) hands.current?.go(f.at, CLOSE);
            }}
            onPlace={press}
            onFinish={() => once(() => finish(draft, newId))}
            onRemove={() => once(() => removePoint(course, draft))}
            onStraighten={() => once(() => straighten(course, draft))}
            onPick={(i) => pick(draft, i)}
            onClose={close}
          />
        ) : !hole && about === 'share' ? (
          <SharePanel acts={acts} onUp={() => show(null)} />
        ) : !hole && about === 'questions' ? (
          <Questions acts={acts} lookAt={(p) => hands.current?.go(p, 0.3)} onUp={() => show(null)} />
        ) : !hole ? (
          <CoursePanel holes={holes} acts={acts} onShare={() => show('share')} onQuestions={() => show('questions')} />
        ) : shape ? (
          <ShapePanel shape={shape} hole={hole} acts={acts} onUp={up} />
        ) : part && part !== 'line' ? (
          <PartPanel part={part} hole={hole} acts={acts} />
        ) : (
          <HolePanel hole={hole} holes={holes} added={added === hole.id} acts={acts} />
        )}
      </section>
    </main>
  );
}

const useOnline = (): boolean =>
  useSyncExternalStore(
    (f) => {
      for (const e of ['online', 'offline']) window.addEventListener(e, f);
      return () => {
        for (const e of ['online', 'offline']) window.removeEventListener(e, f);
      };
    },
    () => navigator.onLine,
  );

/** How far down the phone's own clock and camera reach. The map runs under them, its buttons don't. */
function useSafeTop() {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  useEffect(() => {
    const read = () => setTop(Number.parseFloat(getComputedStyle(ref.current!).getPropertyValue('scroll-padding-top')) || 0);
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  return [ref, top] as const;
}
