import { BackButton, Screen } from '../layout.tsx';
import type { StatsProps } from './props.ts';

export default function TrendsScreen(_props: StatsProps) {
  return (
    <Screen title="Over time" pushed split left={<BackButton to="play/stats" />}>
      <p className="lead">Nothing here yet.</p>
    </Screen>
  );
}
