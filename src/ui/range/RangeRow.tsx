import { useCompetition } from '../../store/competition.ts';
import { Group, LinkRow } from '../layout.tsx';

/** The way in, from My bag. */
export function RangeRow() {
  if (useCompetition()) return null;
  return (
    <Group>
      <LinkRow href="#bag/range" icon="play" colour="#a2632a" label="At the range" />
    </Group>
  );
}
