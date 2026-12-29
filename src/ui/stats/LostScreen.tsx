import { BackButton, Screen } from '../layout.tsx';
import type { StatsProps } from './props.ts';

export default function LostScreen(_props: StatsProps) {
  return (
    <Screen title="Where you lose shots" pushed split left={<BackButton to="play/stats" />}>
      <p className="lead">Nothing here yet.</p>
    </Screen>
  );
}
