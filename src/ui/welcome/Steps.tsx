import { useSyncExternalStore, type ReactNode } from 'react';
import { installPrompt, isInstalled, isIPhone } from '../phone.ts';
import { toast } from '../toast.tsx';
import { browserOf, INSTALL_STEPS, isElsewhere, type Browser } from './install.ts';
import './welcome.css';

export const browser = (): Browser => browserOf(navigator.userAgent, isIPhone());
/** As a person would type it. */
const address = (): string => `${location.host}${location.pathname}`;

/** Words between stars are names on the screen, and come out bold. */
export const rich = (text: string): ReactNode[] =>
  text
    .replace('{address}', address())
    .split('*')
    .map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));

/** The browser's own Install button where it offers one, and otherwise what to tap. */
export function InstallSteps() {
  const prompt = useSyncExternalStore(installPrompt.subscribe, installPrompt.get);
  const b = browser();
  if (isInstalled()) return <p className="row prose">It’s there already. You have it open now.</p>;
  if (prompt) {
    return (
      <div className="row prose">
        <button className="btn" onClick={() => void installPrompt.show()}>
          Install
        </button>
      </div>
    );
  }
  const copy = () => {
    const failed = () => toast('That didn’t copy. Type the address in by hand.');
    if (!navigator.clipboard) return failed();
    navigator.clipboard.writeText(location.href.split('#')[0]!).then(() => toast('Copied. Now paste it there.'), failed);
  };
  return (
    <>
      <ol className="taps">
        {INSTALL_STEPS[b].map((step) => (
          <li key={step}>
            <span>{rich(step)}</span>
          </li>
        ))}
      </ol>
      {isElsewhere(b) && (
        <button className="row action" onClick={copy}>
          Copy the address
        </button>
      )}
    </>
  );
}
