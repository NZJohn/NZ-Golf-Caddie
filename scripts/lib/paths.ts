import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CACHE = path.join(ROOT, 'data', 'cache');
export const COURSES = path.join(ROOT, 'data', 'courses');
export const REPORTS = path.join(ROOT, 'reports');
/** One gap report and one map per course. */
export const COURSE_REPORTS = path.join(REPORTS, 'courses');
