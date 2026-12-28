import { Icon } from '../controls.tsx';
import { Group } from '../layout.tsx';

const SOURCES = [
  ['© OpenStreetMap contributors, ODbL', 'Holes, par, greens, tees, bunkers, water, trees and paths', 'https://www.openstreetmap.org/copyright'],
  ['LINZ, CC BY 4.0', 'Aerial photos, and the height of the ground and trees', 'https://creativecommons.org/licenses/by/4.0/'],
  ['Weather by Open-Meteo.com, CC BY 4.0', 'The wind and weather forecast', 'https://open-meteo.com/'],
] as const;

/** The licences ask for these to be shown wherever the data is used. */
export const Credits = () => (
  <Group title="Where the maps and weather come from" note="LINZ is Land Information New Zealand. These links open outside the app.">
    {SOURCES.map(([name, what, href]) => (
      <a key={href} className="row" href={href} target="_blank" rel="noreferrer">
        <span className="row-text">
          {name}
          <small>{what}</small>
        </span>
        <Icon name="next" />
      </a>
    ))}
  </Group>
);
