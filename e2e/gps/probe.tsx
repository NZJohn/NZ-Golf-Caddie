/** A page that uses the GPS code the way the screens do, and shows what it says as text. Only for gps.spec.ts. */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { markHere, pretend, roughWarning, useGps, useLocationAllowed } from '../../src/ui/gps.ts';

function Watcher({ name, practice = false }: { name: string; practice?: boolean }) {
  const [on, setOn] = useState(false);
  const gps = useGps(on, practice);
  return (
    <section aria-label={name}>
      <button onClick={() => setOn(!on)}>{name}</button>
      <pre>{JSON.stringify(gps)}</pre>
    </section>
  );
}
function Marker() {
  const [stop, setStop] = useState<AbortController | null>(null);
  const [said, setSaid] = useState('');
  const [seen, setSeen] = useState<string[]>([]);
  const go = async () => {
    const c = new AbortController();
    setStop(c);
    setSeen([]);
    setSaid('marking');
    try {
      const f = await markHere({ signal: c.signal, onProgress: (part, soFar) => setSeen((s) => [...s, `${part.toFixed(2)} ${soFar ? Math.round(soFar.accuracyM) : '-'}`]) });
      setSaid(JSON.stringify({ ...f, warning: roughWarning(f) }));
    } catch (e) {
      setSaid(`${(e as Error).name}: ${(e as Error).message}`);
    }
  };
  return (
    <section aria-label="Mark">
      <button onClick={() => void go()}>Mark</button>
      <button onClick={() => stop?.abort()}>Stop marking</button>
      <pre>{said}</pre>
      <pre>{seen.join(', ')}</pre>
    </section>
  );
}
const Permission = () => <p>Allowed: {useLocationAllowed()}</p>;

const box = document.body.appendChild(document.createElement('div'));
document.getElementById('root')!.remove();
createRoot(box).render(
  <main>
    <Permission />
    <Watcher name="One" />
    <Watcher name="Two" />
    <Watcher name="Practice" practice />
    <button onClick={() => pretend({ at: [170, -45], accuracyM: 3, time: Date.now() })}>Pretend</button>
    <button onClick={() => pretend(null)}>Stop pretending</button>
    <Marker />
  </main>,
);
