import { readdirSync, readFileSync } from 'node:fs';
import type { CoursePack } from '../src/course/types.ts';

const DIR = new URL('../data/courses/', import.meta.url);
export const readPack = (id: string): CoursePack => JSON.parse(readFileSync(new URL(`${id}.json`, DIR), 'utf8')) as CoursePack;
export const packIds = readdirSync(DIR).flatMap((f) => (/^(?!index|photos).*\.json$/.test(f) ? [f.slice(0, -5)] : []));
