/** The ? on the round screen: tap it, then tap anything to see what it means. The rest is loaded with the first tap. */
import { useRef, useState, type ComponentType } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../controls.tsx';
import { toast } from '../../toast.tsx';
import './explain.css';

let Layer: ComponentType<{ onClose: () => void }> | null = null;

export function Explain() {
  const [on, setOn] = useState(false);
  const asked = useRef(false);
  const start = async () => {
    if (asked.current) return;
    asked.current = true;
    try {
      Layer ??= (await import('./Layer.tsx')).default;
      setOn(true);
    } catch {
      toast('That didn’t load. Open the app again when you have signal.');
    }
    asked.current = false;
  };
  return (
    <>
      <button className="nav-btn explain-btn" aria-label="What’s this? Then tap anything to see what it means" onClick={() => void start()}>
        <Icon name="help" />
      </button>
      {on && Layer && createPortal(<Layer onClose={() => setOn(false)} />, document.body)}
    </>
  );
}
