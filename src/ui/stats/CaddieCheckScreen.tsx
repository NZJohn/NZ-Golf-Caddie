import { BackButton, Screen } from '../layout.tsx';
import type { StatsProps } from './props.ts';

export default function CaddieCheckScreen(_props: StatsProps) {
  return (
    <Screen title="The caddie’s club or yours" pushed split left={<BackButton to="play/stats" />}>
      <p className="lead">Nothing here yet.</p>
    </Screen>
  );
}
