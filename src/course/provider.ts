import type { LngLat } from '../geo/geo.ts';
import type { CoursePack, TerrainMeta } from './types.ts';

/** Enough to list and search every course without downloading any of them. */
export interface CourseSummary {
  id: string;
  name: string;
  /** Region and sometimes district, as LINZ names its height survey there: "Otago - Wanaka". Null where there is no survey. */
  area?: string | null;
  centre: LngLat;
  holes: number;
  /** How many of those have a number. */
  numbered?: number;
  withPar: number;
  withStrokeIndex: number;
  withGreen: number;
  bunkers: number;
  ground: TerrainMeta['ground']['source'] | null;
  treeHeights: boolean;
  /** Changes only when the course data does. */
  version: string;
  /** Course and heights, without the photo. */
  bytes: number;
  photo: PhotoSummary | null;
}
export interface PhotoSummary {
  version: string;
  bytes: number;
  year: string;
  detailM: number;
}

export interface CourseFiles {
  pack: CoursePack;
  /** Still gzipped, to save room on the phone. See `readTerrain`. */
  terrain: Uint8Array | null;
  /** The heights the phone already has are still right, so they weren't fetched. */
  sameTerrain?: boolean;
}

export interface FetchOptions {
  onProgress?: (doneBytes: number, totalBytes: number) => void;
  signal?: AbortSignal;
  /** The heights already on the phone. They are fetched again only if they have changed. */
  haveTerrain?: TerrainMeta | null;
}

export type Problem = 'offline' | 'gone' | 'busy' | 'damaged' | 'newer' | 'space';
/** Why a course didn't come. The message is fit to show the player. */
export class CourseError extends Error {
  constructor(
    readonly problem: Problem,
    message: string,
  ) {
    super(message);
    this.name = 'CourseError';
  }
}

/** Where courses come from. A paid source could be added as a second one of these. */
export interface CourseProvider {
  name: string;
  list(): CourseSummary[];
  /** The course and its heights. The photo comes apart, because it is the big one and the one that fails. */
  fetch(id: string, options?: FetchOptions): Promise<CourseFiles>;
  fetchPhoto(id: string, options?: Omit<FetchOptions, 'haveTerrain'>): Promise<Uint8Array>;
}
