/**
 * Puts the photos in `data/photos` on their own branch, `course-photos`, where publishing the app picks them up.
 *
 *   npm run publish-photos
 *   npm run publish-photos -- --dry-run     does everything but the upload
 *
 * About 300 MB of photos would make this project slow to download for ever, so the branch holds one commit with no history and
 * each upload replaces it. Your own files, branch and git history aren't touched: the work is done in a temporary folder.
 */
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PHOTOS, ROOT } from './lib/paths.ts';
import { photoFileProblems, photoIndex } from './lib/photo-files.ts';

const BRANCH = 'course-photos';
const README = `Aerial photos for the golf caddie app, one file for each course. Made by \`npm run build-photos\` on the main branch.

This branch is replaced by every \`npm run publish-photos\`, so don't build anything on it.

Photos: Toitū Te Whenua Land Information New Zealand and the councils named inside each file, licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Cropped, reprojected and recompressed.
`;

const problems = await photoFileProblems();
const index = await photoIndex();
const ids = Object.keys(index).sort();
if (problems.length || !ids.length) {
  console.error(problems.length ? `Not published:\n  ${problems.join('\n  ')}` : 'There are no photos yet. Run: npm run build-photos');
  process.exit(1);
}

const temp = await mkdtemp(path.join(tmpdir(), 'course-photos-'));
// Everything new goes to the temporary folder. The project's git settings, such as how you sign in, still apply.
const env = {
  ...process.env,
  GIT_OBJECT_DIRECTORY: temp,
  GIT_AUTHOR_NAME: 'NZ golf caddie',
  GIT_AUTHOR_EMAIL: 'photos@example.invalid',
  GIT_COMMITTER_NAME: 'NZ golf caddie',
  GIT_COMMITTER_EMAIL: 'photos@example.invalid',
};
/** WebP doesn't squash any further, so don't spend minutes trying. */
const FAST = ['-c', 'core.compression=0', '-c', 'pack.compression=0', '-c', 'pack.window=0', '-c', 'http.postBuffer=629145600'];
function git(args: string[], input?: string | Uint8Array): string {
  const run = spawnSync('git', [...FAST, ...args], { cwd: ROOT, env, input, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`git ${args[0]} failed: ${run.stderr}`);
  return run.stdout.trim();
}
try {
  const rows = [`100644 blob ${git(['hash-object', '-w', '--stdin'], README)}\tREADME.md`];
  for (const id of ids) rows.push(`100644 blob ${git(['hash-object', '-w', '--stdin'], await readFile(path.join(PHOTOS, `${id}.photo`)))}\t${id}.photo`);
  const tree = git(['mktree'], `${rows.join('\n')}\n`);
  const commit = git(['commit-tree', tree, '-m', `Aerial photos of ${ids.length} courses`]);
  const size = `${ids.length} photos, ${(ids.reduce((s, id) => s + index[id]!.bytes, 0) / 1e6).toFixed(0)} MB`;
  if (process.argv.includes('--dry-run') || process.env.npm_config_dry_run) {
    console.log(`Ready: ${size}. Nothing was uploaded.`);
  } else {
    console.log(`Uploading ${size}`);
    // By address, not by name, so git doesn't note the branch down here and then miss its files.
    git(['push', '--force', git(['remote', 'get-url', '--push', 'origin']), `${commit}:refs/heads/${BRANCH}`]);
    console.log(`Done. The next time the app is published it will use them.`);
  }
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
