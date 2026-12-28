/** The shot from the side: ground, trees, flight and where it comes down, with the same facts in words. Never in a competition. */
import { useId, useMemo } from 'react';
import type { Choice } from '../../caddie/caddie.ts';
import type { Scene, Surface } from '../../caddie/scene.ts';
import { climbWords, sideView, sideWords, stretches, type SideView as View } from '../../caddie/side.ts';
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
}

export function SideView({ scene, from, choice, flag, units: u, stance, advice, underTrees }: Props) {
  const competition = useCompetition();
  const v = useMemo(() => (competition ? null : sideView(scene, from, choice, flag, underTrees)), [competition, scene, from[0], from[1], choice, flag[0], flag[1], underTrees]);
  if (!v) return null;
  const { option } = choice;
  const trees = treeWords(v.trees, u);
  const slope = stance ? stanceWords(stance) : [];
  const ways = v.trees.verdict === 'clear' ? [] : (advice?.ways ?? []);
  const scale = scaleOf(v);
  return (
    <>
      <Group
        title="From the side"
        note={[scale.stretch === 1 ? 'Drawn to scale.' : 'Heights are drawn twice as tall as they are.', v.hills ? '' : 'There are no laser heights here, so the ground is drawn level.', treeSource(v.known)].filter(Boolean).join(' ')}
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

// ---- The drawing ----

const PAD = { left: 10, right: 12, top: 30, bottom: 26 };
/** Under the ground line: the band of colour for sand, water and mown grass, and the words below it. */
const BAND = 7;
const WORDS = 18;
/** Shorter than this and the flight is a flat line, so heights are doubled. About how wide a phone's picture is. */
const LOW_PX = 84;
const USUAL_PX = 330;
const TALLEST_PX = 250;
/** A mapped wood of unknown height is drawn this tall, with no top to it. */
const WOOD_PX = 26;

interface Scale {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  stretch: 1 | 2;
}
function scaleOf(v: View): Scale {
  const minX = v.ground[0]!.alongM;
  const maxX = v.ground.at(-1)!.alongM;
  const near = v.ground.filter((g) => g.alongM <= maxX);
  const minZ = Math.min(0, ...near.map((g) => g.heightM));
  const maxZ = Math.max(v.apex.heightM, ...near.map((g) => g.heightM + g.treeM));
  return { minX, maxX, minZ, maxZ, stretch: ((maxZ - minZ) * USUAL_PX) / (maxX - minX) < LOW_PX ? 2 : 1 };
}

const NAMES: Partial<Record<Surface, string>> = { bunker: 'Bunker', water: 'Water', green: 'Green' };
const wide = (text: string, px: number): number => text.length * px * 0.56;

function Drawing({ v, name, u, stretch }: { v: View; name: string; u: Units; stretch: 1 | 2 }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const id = useId();
  const { minX, maxX, minZ, maxZ } = scaleOf(v);
  const room = Math.max(0, width - PAD.left - PAD.right);
  // The same scale both ways, unless it says otherwise. A steep climb is drawn narrower and not flatter.
  const k = Math.min(room / (maxX - minX), TALLEST_PX / ((maxZ - minZ) * stretch));
  const left = PAD.left + (room - k * (maxX - minX)) / 2;
  const x = (m: number) => left + (m - minX) * k;
  const y = (m: number) => PAD.top + (maxZ - m) * k * stretch;
  const floor = y(minZ) + BAND + WORDS;
  const height = floor + PAD.bottom;
  const d = (points: [number, number][]) => points.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join('');
  const land = v.ground.map((g): [number, number] => [x(g.alongM), y(g.heightM)]);
  const under = (from: number, to: number, down: number): string => {
    const part = v.ground.filter((g) => g.alongM > from - 2 && g.alongM < to + 2).map((g): [number, number] => [x(Math.max(from, Math.min(to, g.alongM))), y(g.heightM)]);
    return `${d(part)}${d(part.map(([a, b]): [number, number] => [a, b + down]).reverse()).replace('M', 'L')}Z`;
  };
  const shownMax = u.show(maxX);
  const step = shownMax > 140 ? 50 : 25;
  const ticks = Array.from({ length: Math.floor(shownMax / step) + 1 }, (_, i) => i * step).filter((t) => x(u.metres(t)) < width - 12);

  // The edges of a tree are upright, so each step of it is a post, and posts side by side run together.
  const posts = v.ground.filter((g) => g.treeM > 0).map((g) => `M${x(g.alongM - 1).toFixed(1)} ${y(g.heightM).toFixed(1)}V${y(g.heightM + g.treeM).toFixed(1)}H${x(g.alongM + 1).toFixed(1)}V${y(g.heightM).toFixed(1)}Z`);
  const woods = v.known.trees === 'map' ? stretches(v, 'trees') : [];
  const marks = stretches(v, 'bunker', 'water', 'green', 'fairway', 'tee');
  const named = stretches(v, 'bunker', 'water', 'green').map((m) => ({ text: NAMES[m.on]!, at: (x(m.from) + x(m.to)) / 2, on: m.on }));
  // What can hurt gets its name first, and a name with no room is left to the words.
  const labels: typeof named = [];
  for (const n of [...named.filter((n) => n.on !== 'green'), ...named.filter((n) => n.on === 'green')]) {
    const half = wide(n.text, 13) / 2;
    const at = Math.min(Math.max(n.at, half + 2), width - half - 2);
    if (labels.every((l) => Math.abs(l.at - at) > half + wide(l.text, 13) / 2 + 6)) labels.push({ ...n, at });
  }

  const { at, side, verdict, guessed } = v.trees;
  const gauge = at && !side && !guessed ? { x: x(at.alongM), ball: at.ballM, tree: at.heightM, ground: v.ground.reduce((a, b) => (Math.abs(b.alongM - at.alongM) < Math.abs(a.alongM - at.alongM) ? b : a)).heightM } : null;
  const hit = gauge && verdict === 'blocked' && gauge.ball < gauge.tree;
  const gap = gauge && !hit && gauge.ball > gauge.tree ? u.say(gauge.ball - gauge.tree) : null;
  const gaugeEnd = gauge && gap && gauge.x + 6 + wide(gap, 14) > width - 4;
  const run: [number, number][] = v.ground.filter((g) => g.alongM >= v.landing.alongM && g.alongM <= v.finish.alongM).map((g) => [x(g.alongM), y(g.heightM)]);
  const [fx, fy] = [x(v.finish.alongM), y(v.finish.heightM)];
  const apexText = `${u.say(v.apex.heightM)} up`;
  const apexAt = Math.min(Math.max(x(v.apex.alongM), wide(apexText, 16) / 2 + 4), width - wide(apexText, 16) / 2 - 4);

  return (
    <figure className="chart side">
      <div ref={ref} style={{ height: width > 0 ? height : 190 }}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={[sideWords(v, name, u), treeWords(v.trees, u)].filter(Boolean).join(' ')}>
            <defs>
              <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <path d="M0 0V6" className="side-hatch" />
              </pattern>
            </defs>
            {woods.map((w) => (
              <path key={w.from} d={under(w.from, w.to, -WOOD_PX)} fill={`url(#${id})`} />
            ))}
            {posts.length > 0 && <path className="side-tree" d={posts.join('')} />}
            <path className="side-ground" d={`${d(land)}L${x(maxX).toFixed(1)} ${floor}L${x(minX).toFixed(1)} ${floor}Z`} />
            {marks.map((m) => (
              <path key={`${m.on}${m.from}`} className={`side-band ${m.on}`} d={under(m.from, m.to, BAND)} />
            ))}
            <path className="side-line" d={d(land)} />
            {labels.map((l) => (
              <text key={`${l.text}${l.at}`} className="tick side-name" x={l.at} y={floor - 5} textAnchor="middle">
                {l.text}
              </text>
            ))}
            {ticks.map((t) => (
              <g key={t}>
                <line className="grid" x1={x(u.metres(t))} x2={x(u.metres(t))} y1={floor} y2={floor + 5} />
                <text className="tick" x={x(u.metres(t))} y={floor + 19} textAnchor={t ? 'middle' : 'start'}>
                  {t ? t : `0 ${u.short}`}
                </text>
              </g>
            ))}
            {v.flag && <path className="flag" d={`M${x(v.flag.alongM)} ${y(v.flag.heightM)}v-24l12 5-12 6`} />}
            {run.length > 1 && <path className="side-run" d={d(run)} />}
            <path className="flight on side-flight" d={d(v.flight.map(([a, b]) => [x(a), y(b)]))} />
            {gauge && gap && <path className="side-gap" d={`M${gauge.x} ${y(gauge.ground + gauge.ball) + 3}V${y(gauge.ground + gauge.tree)}`} />}
            {gauge && gap && (
              <text className="name side-gap-name" x={gauge.x + (gaugeEnd ? -6 : 6)} y={(y(gauge.ground + gauge.ball) + y(gauge.ground + gauge.tree)) / 2 + 5} textAnchor={gaugeEnd ? 'end' : 'start'}>
                {gap}
              </text>
            )}
            {hit && <path className="side-hit" d={`M${gauge.x - 7} ${y(gauge.ground + gauge.ball) - 7}l14 14m0-14l-14 14`} />}
            <circle className="land" cx={x(v.landing.alongM)} cy={y(v.landing.heightM)} r="4.5" />
            <circle className="side-stop" cx={fx} cy={fy} r="5" />
            <circle className="side-ball" cx={x(0)} cy={y(0) - 3} r="4" />
            <text className="name side-apex" x={apexAt} y={y(v.apex.heightM) - 10} textAnchor="middle">
              {apexText}
            </text>
          </svg>
        )}
      </div>
    </figure>
  );
}
