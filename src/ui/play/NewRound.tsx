import { Screen } from '../layout.tsx';
import type { PlayProps } from './props.ts';

export function NewRound(_props: PlayProps & { courseId?: string | undefined }) {
  return <Screen title="New round">{null}</Screen>;
}
