import type { StatsProps } from './props.ts';

/** The player's own handicap: the one in My bag, or the one they last played off. */
export const ownHandicap = ({ bag, all }: Pick<StatsProps, 'bag' | 'all'>): number | null => bag?.handicap ?? all.find((r) => r.handicapIndex !== null)?.handicapIndex ?? null;
/** The one their shots are held against. */
export const targetHandicap = (p: Pick<StatsProps, 'bag' | 'all' | 'settings'>): number => p.settings.targetHandicap ?? ownHandicap(p) ?? 20;
