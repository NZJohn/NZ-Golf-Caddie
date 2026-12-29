import { BackButton, Group, LinkRow, Screen } from '../layout.tsx';
import { ShareAll } from '../share/ShareSheet.tsx';
import type { StatsProps } from './props.ts';

export function GameScreen({ all, working }: StatsProps) {
  return (
    <Screen title="Your game" pushed split left={<BackButton to="play" />}>
      {all.length === 0 && <p className="lead">No finished rounds yet.</p>}
      <div className="far">
        <Group>
          <LinkRow href="#play/stats/lost" icon="slope" colour="#b3261e" label="Where you lose shots" />
          <LinkRow href="#play/stats/caddie" icon="bag" colour="#14763b" label="The caddie’s club or yours" />
          <LinkRow href="#play/stats/records" icon="star" colour="#8a5a00" label="Records" />
        </Group>
        <ShareAll rounds={all} working={working} />
      </div>
    </Screen>
  );
}
