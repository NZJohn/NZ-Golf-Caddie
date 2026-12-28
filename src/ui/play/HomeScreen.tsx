import { Screen } from '../layout.tsx';
import type { PlayProps } from './props.ts';

export function HomeScreen(_props: PlayProps & { courseId?: string | undefined }) {
  return <Screen title="Play">{null}</Screen>;
}
