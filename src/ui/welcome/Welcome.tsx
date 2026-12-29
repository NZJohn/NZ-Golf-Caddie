/** The very first screen, on a phone with nothing in it. */
import { Icon, type IconName } from '../controls.tsx';
import { Group, Screen } from '../layout.tsx';
import { LoadBackup } from '../LoadBackup.tsx';
import { isInstalled } from '../phone.ts';
import { begin } from './progress.ts';
import { browser, InstallSteps } from './Steps.tsx';
import './welcome.css';

const DOES: [IconName, string, string][] = [
  ['shot', 'Picks your club', 'and where to aim, from the wind, the ground and what’s in the way.'],
  ['download', 'Needs no signal', 'once your course is on your phone. No sign-in either.'],
  ['card', 'Keeps the score', 'and learns how far you really hit each club.'],
];

export default function Welcome() {
  // An iPhone keeps what is put in here apart from the app on the Home Screen, so that comes first. Elsewhere it can wait.
  const b = browser();
  const first = !isInstalled() && (b === 'safari' || b === 'iphone-elsewhere');
  return (
    <Screen title="NZ Golf Caddie" split>
      <section className="sign does">
        <ul>
          {DOES.map(([icon, what, how]) => (
            <li key={what}>
              <Icon name={icon} />
              <span>
                <b>{what}</b> {how}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <div className="far">
        {first && (
          <Group title="Add this to your Home Screen first" note="An iPhone keeps the app’s clubs apart from the ones you put in here, so they wouldn’t come with you.">
            <InstallSteps />
          </Group>
        )}
        <button className={first ? 'btn grey' : 'btn tall'} onClick={begin}>
          <span>
            Set up my bag
            <small>{first ? 'Here in the browser, to try it out' : 'Takes about a minute'}</small>
          </span>
        </button>
        <Group title="Used this app before?">
          <LoadBackup />
        </Group>
        <Group>
          <a className="row action" href="#courses" onClick={begin}>
            Look at the courses first
          </a>
        </Group>
      </div>
    </Screen>
  );
}
