/** What files from the app are called. Pure. */
const day = (t: Date | number): string => new Date(t).toLocaleDateString('en-CA'); // 2026-12-28

/** "golf-card-2026-12-28-wanaka-golf-club.png": plain letters, so that Windows, a mail and a zip file all take it. */
export function fileName(what: string, ending: string, round?: { courseId: string; startedAt: number }, now = new Date()): string {
  const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return [what, day(round?.startedAt ?? now), round && plain(round.courseId)].filter(Boolean).join('-') + `.${ending}`;
}
