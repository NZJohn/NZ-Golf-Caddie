/**
 * The version people have on their phones now, built from its own source, so a test can update from it.
 *
 * That is whatever `main` holds on GitHub, looked up each time. Set LIVE_COMMIT to test updating from another commit.
 * Each one is built once, into `.live/<commit>`. If it can't be had, this throws: a test that quietly skipped would
 * let through an update that loses someone's clubs.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Beside node_modules, because the old source is built with the packages installed here. */
const KEPT = join(ROOT, '.live');

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}): string {
  const r = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 120_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env } });
  if (r.error || r.status !== 0) {
    throw new Error(`Can't get the version that is live now, so updating from it can't be tested.\n${command} ${args.join(' ')}\n${r.error?.message ?? r.stdout + r.stderr}`);
  }
  return r.stdout;
}
const git = (args: string[], env?: NodeJS.ProcessEnv): string => run('git', args, ROOT, env).trim();

export interface Built {
  /** What was built: the project's own folder at that commit. */
  source: string;
  /** The files that go on the web. */
  dist: string;
}

/** Every worker calls this. Whoever finishes a build first keeps it, and the others use that one. */
export async function liveVersion(): Promise<Built & { commit: string }> {
  const commit = process.env.LIVE_COMMIT || git(['ls-remote', '--exit-code', 'origin', 'refs/heads/main']).split(/\s/)[0]!;
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`"${commit}" isn't a commit, so updating from the live version can't be tested.`);
  const source = join(KEPT, commit);
  const dist = join(source, 'dist');
  if (existsSync(source)) return { commit, source, dist };

  for (let tries = 1; spawnSync('git', ['cat-file', '-e', `${commit}^{commit}`], { cwd: ROOT }).status !== 0; tries++) {
    // A short copy of the project, as on GitHub's machines, only needs this one commit. A full one is left full.
    const short = git(['rev-parse', '--is-shallow-repository']) === 'true';
    try {
      git(['fetch', '--no-tags', ...(short ? ['--depth=1'] : []), 'origin', commit]);
    } catch (e) {
      // Git lets one worker fetch at a time. The other finds the commit here once that is done.
      if (tries === 5) throw e;
      await wait(2000);
    }
  }
  const mine = `${commit}.${process.pid}`;
  const temp = join(KEPT, mine);
  mkdirSync(temp, { recursive: true });
  for (const old of readdirSync(KEPT)) if (!old.startsWith(commit)) rmSync(join(KEPT, old), { recursive: true, force: true });
  try {
    // Its own index, so nothing you have staged is touched.
    const index = { GIT_INDEX_FILE: join(temp, '.index') };
    git(['read-tree', commit], index);
    git(['checkout-index', '--all', `--prefix=.live/${mine}/`], index);
    run(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build'], temp, { SKIP_COURSES: '1' });
    for (const file of ['index.html', 'sw.js']) if (!readFileSync(join(temp, 'dist', file), 'utf8')) throw new Error(`The live version was built without ${file}.`);
    try {
      renameSync(temp, source);
    } catch (e) {
      if (!existsSync(source)) throw e;
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  return { commit, source, dist };
}
