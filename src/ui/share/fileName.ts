/** What files from the app are called. Pure. */
/** "2026-12-28" by the phone's clock. By hand: no language can be relied on to write it this way, and a slash can't be in a file's name. */
const day = (t: Date | number): string => ((d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'))(new Date(t));

/** "golf-card-2026-12-28-wanaka-golf-club.png": plain letters, so that Windows, a mail and a zip file all take it. */
export function fileName(what: string, ending: string, round?: { courseId: string; startedAt: number }, now = new Date()): string {
  const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return [what, day(round?.startedAt ?? now), round && plain(round.courseId)].filter(Boolean).join('-') + `.${ending}`;
}
