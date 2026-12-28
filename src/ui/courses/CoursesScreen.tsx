import { useLiveQuery } from 'dexie-react-hooks';
import { provider } from '../../store/courses.ts';
import { db } from '../../store/db.ts';
import { Group, Screen } from '../layout.tsx';
import { coursePath } from '../route.ts';
import type { AreaProps } from './props.ts';

export function CoursesScreen({ current }: AreaProps & { current?: string | undefined }) {
  const saved = useLiveQuery(() => db.packs.toCollection().primaryKeys(), []);
  return (
    <Screen title="Courses">
      <Group>
        {provider.list().map((c) => (
          <a key={c.id} className="row" href={`#${coursePath(c.id)}`} aria-current={c.id === current || undefined}>
            <span className="row-text">{c.name}</span>
            <span className="row-value">{saved?.includes(c.id) ? 'On phone' : ''}</span>
          </a>
        ))}
      </Group>
    </Screen>
  );
}
