import { isUnnamed, whereabouts } from '../../course/search.ts';
import { provider } from '../../store/courses.ts';

const all = provider.list();
const names = new Map(all.map((c) => [c.id, isUnnamed(c) ? `${c.name}, ${whereabouts(c, all)}` : c.name]));
/** Says where the ones with no name are, to tell them apart. */
export const nameOf = (id: string): string => names.get(id) ?? id;
