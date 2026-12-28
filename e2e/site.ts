/** Set E2E_PORT if something else is using this one. */
export const PORT = Number(process.env.E2E_PORT ?? 4310);
/** GitHub Pages serves a project from a folder named after it. */
export const BASE = '/NZ-Golf-Caddie/';
