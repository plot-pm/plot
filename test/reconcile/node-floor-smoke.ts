// The bundle smoke of the Node 22.18 CI job (`node-floor` in ci.yml).
//
//   node test/reconcile/node-floor-smoke.ts [bundle dir]
//
// It starts every `.mjs` bundle under `skills/plot/scripts/board/` with no
// arguments, no stdin and a private HOME, TMPDIR and working directory, and
// classifies each run:
//
//   ran     the bundle exited within the bound, and its stderr names no load
//           failure. Its exit code is not judged: a usage refusal is an answer.
//   loaded  the bundle was still running at the bound, so it reached its
//           top-level code, and the smoke stopped it.
//   failed  stderr names a load failure (`LOAD_FAILURE`): a syntax the Node
//           cannot parse, a missing builtin module or export, or an uncaught
//           TypeError or ReferenceError, which is how a call to an API the
//           Node lacks surfaces.
//
// `node --check` parses and calls nothing, so it cannot see an API the Node
// lacks. This smoke runs the code a bundle runs with no input, and no more:
// an API on a path that needs input stays unchecked.
//
// `EXCLUDED` names the four starts that refuse every major but `.nvmrc`'s
// (`rules/node-pin.ts`, `plot-fleetctl.sh`). `node-floor.test.ts` holds the
// list, so a new start bundle fails there and is not skipped here.
//
// It prints one line per bundle and a count line, and exits 1 where a bundle
// failed or the directory holds no bundle.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The bundles and the shell path the smoke never runs: each refuses Node 22 by the `.nvmrc` pin. */
export const EXCLUDED = ['plot-worker-start.mjs', 'plot-fleetctl-start.mjs', 'plot-fleetd.mjs', 'plot-fleetctl.sh'] as const;

/** A stderr line that names a load failure rather than an answer. */
export const LOAD_FAILURE =
  /^(SyntaxError|TypeError|ReferenceError)\b|ERR_UNKNOWN_BUILTIN_MODULE|ERR_MODULE_NOT_FOUND|ERR_UNKNOWN_FILE_EXTENSION|does not provide an export named/m;

/** How long a bundle runs before the smoke stops it and counts it as loaded. */
export const BOUND_MS = 5000;

/** Bundles started at once. */
const PARALLEL = 8;

export type Verdict = 'ran' | 'loaded' | 'failed';

export type Run = { bundle: string; verdict: Verdict; code: number | null; ms: number; stderr: string };

/** The `.mjs` bundles in `dir` that the smoke runs, sorted, without `EXCLUDED`. */
export const smokeBundles = (dir: string) =>
  fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.mjs') && !(EXCLUDED as readonly string[]).includes(f))
    .sort();

/** The verdict of one finished or stopped run. */
export const classify = (run: { timedOut: boolean; stderr: string }): Verdict =>
  LOAD_FAILURE.test(run.stderr) ? 'failed' : run.timedOut ? 'loaded' : 'ran';

/**
 * Runs one bundle under `node` from `PATH` in a fresh private directory.
 *
 * The child inherits `PATH` and nothing else. A fleet agent's environment
 * names its own desk (`PLOT_BRANCH`, `PLOT_EXIT_FILE`, `PLOT_MANIFEST_FILE`),
 * and `plot-worker-loop.mjs` started with it acts on that desk.
 */
const runOne = (file: string, bound: number): Promise<Run> =>
  new Promise((resolve) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-floor-smoke-'));
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      HOME: home,
      TMPDIR: home,
      PLOT_UNATTENDED: '1',
      GIT_CONFIG_NOSYSTEM: '1',
      GH_CONFIG_DIR: home,
    };
    const started = Date.now();
    const child = spawn('node', [file], { cwd: home, env, stdio: ['ignore', 'ignore', 'pipe'], detached: true });
    let stderr = '';
    let timedOut = false;
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }, bound);
    child.on('close', (code) => {
      clearTimeout(timer);
      fs.rmSync(home, { recursive: true, force: true });
      const bundle = path.basename(file);
      resolve({ bundle, verdict: classify({ timedOut, stderr }), code, ms: Date.now() - started, stderr });
    });
  });

/** Runs every bundle in `dir`, `PARALLEL` at a time, and answers the runs in name order. */
export const smoke = async (dir: string, bound = BOUND_MS) => {
  const files = smokeBundles(dir).map((f) => path.join(dir, f));
  const runs: Run[] = new Array(files.length);
  let next = 0;
  const lane = async () => {
    while (next < files.length) {
      const at = next++;
      runs[at] = await runOne(files[at], bound);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, lane));
  return runs;
};

const main = async () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const dir = path.resolve(process.argv[2] ?? path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'board'));
  console.log(`node ${process.version}, bundles in ${dir}, bound ${BOUND_MS} ms`);
  console.log(`excluded: ${EXCLUDED.join(' ')}`);
  const runs = await smoke(dir);
  for (const r of runs) console.log(`${r.verdict.padEnd(6)} ${r.bundle} exit=${r.code ?? 'killed'} ${r.ms}ms`);
  const count = (v: Verdict) => runs.filter((r) => r.verdict === v).length;
  console.log(`bundles=${runs.length} ran=${count('ran')} loaded=${count('loaded')} failed=${count('failed')}`);
  for (const r of runs.filter((x) => x.verdict === 'failed')) {
    console.log(`::error::${r.bundle} failed to load under node ${process.version}`);
    console.log(r.stderr.trimEnd());
  }
  if (runs.length === 0 || count('failed') > 0) process.exit(1);
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
