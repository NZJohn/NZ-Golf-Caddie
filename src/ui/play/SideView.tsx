/** The shot from the side: ground, trees, flight and where it comes down, with the same facts in words. Never in a competition. */
import { useMemo } from 'react';
import type { Choice } from '../../caddie/caddie.ts';
import type { Scene } from '../../caddie/scene.ts';
import { climbWords, sideView } from '../../caddie/side.ts';
import { stanceWords, type Stance } from '../../caddie/stance.ts';
import { treeSource, treeWords } from '../../caddie/trees.ts';
import { wayWords, type TreeAdvice } from '../../caddie/ways.ts';
import type { LngLat } from '../../geo/geo.ts';
import { useCompetition } from '../../store/competition.ts';
import { Estimate } from '../controls.tsx';
import { useWidth } from '../FlightChart.tsx';
import { Fact, Group } from '../layout.tsx';
import type { Units } from '../units.ts';
import './side.css';
import { Picture, scaleOf, type PictureProps } from './SidePicture.tsx';

interface Props {
  scene: Scene;
  /** Where the ball was when `choice` was worked out. */
  from: LngLat;
  choice: Choice;
  flag: LngLat;
  units: Units;
  /** The slope under their feet, and what else to do about trees, where those are known. */
  stance?: Stance | null;
  advice?: TreeAdvice | null;
  underTrees?: boolean;
  leftHanded?: boolean | undefined;
}

export function SideView({ scene, from, choice, flag, units: u, stance, advice, underTrees, leftHanded }: Props) {
  const competition = useCompetition();
  const v = useMemo(() => (competition ? null : sideView(scene, from, choice, flag, underTrees)), [competition, scene, from[0], from[1], choice, flag[0], flag[1], underTrees]);
  if (!v) return null;
  const { option } = choice;
  const trees = treeWords(v.trees, u);
  const slope = stance ? stanceWords(stance, leftHanded) : [];
  const ways = v.trees.verdict === 'clear' ? [] : (advice?.ways ?? []);
  const scale = scaleOf(v);
  return (
    <>
      <Group
        title="From the side"
        note={[scale.stretch === 1 ? 'Drawn to scale.' : 'Heights are drawn twice as tall as they are.', v.hills ? '' : 'There are no laser heights here, so the ground is drawn level.', treeSource(v.known, v.leftOut)].filter(Boolean).join(' ')}
      >
        <Drawing v={v} name={option.name} u={u} stretch={scale.stretch} />
        {trees && <p className={`row prose side-trees ${v.trees.verdict}`}>{trees}</p>}
        <Fact label="Highest point" value={`${u.say(v.apex.heightM)} up`} />
        <Fact label="Comes down" value={`${u.say(v.landing.alongM)} away, at ${Math.round(v.landing.deg)}°`} />
        <Fact label="Stops" estimate value={`${u.say(v.finish.alongM)} away`} />
        {v.flag && v.hills && <Fact label="Flag" value={climbWords(v.flag.heightM, u).replace(/^l/, 'L')} />}
      </Group>
      {ways.length > 0 && (
        <Group
          title={
            <>
              Past the trees <Estimate />
            </>
          }
        >
          {ways.map((w) => {
            const [label, what] = wayWords(w, u);
            return (
              <p key={w.kind} className="row prose">
                <span>
                  <b>{label}.</b> {what}
                </span>
              </p>
            );
          })}
        </Group>
      )}
      {slope.length > 0 && (
        <Group
          title={
            <>
              Your stance <Estimate />
            </>
          }
        >
          {slope.map((s) => (
            <p key={s} className="row prose">
              {s}
            </p>
          ))}
        </Group>
      )}
    </>
  );
}

function Drawing(p: Omit<PictureProps, 'width'>) {
  const [ref, width] = useWidth<HTMLDivElement>();
  return (
    <figure className="chart side">
      <div ref={ref} className="side-room">
        {width > 0 && <Picture {...p} width={width} />}
      </div>
    </figure>
  );
}
