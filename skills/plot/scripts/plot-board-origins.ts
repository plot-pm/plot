#!/usr/bin/env node
// The origins half of `plot-boardctl.sh`: which origins the board it starts
// accepts write requests from, and where that answer came from.
//
// Usage: plot-board-origins.ts <repo-root> <Board origins key value>
// Output: ONE line on stdout, `<source>\t<origins>`, where <origins> is the
//         kept entries joined by `,` (possibly empty) and <source> names the
//         layer that answered. A dropped entry is named on stderr. Exit 0.
//
// THREE LAYERS, THE FIRST NON-EMPTY ONE WINS, and a winner is never merged
// with a loser:
//   1. `PLOT_BOARD_ORIGINS` exported in the calling shell — one run's word.
//   2. `PLOT_BOARD_ORIGINS=` in this checkout's `.env`, else the main
//      checkout's — this machine's word. An origin usually names ONE machine
//      (a `tailscale serve` host), and `.env` is the file Plot already reads
//      for a value that must never enter the shared repository: it is
//      gitignored, and `plot-host.sh` reads Jira and Bitbucket credentials
//      from the same two places in the same order.
//   3. The `Board origins` key of `## Plot Config` — the repository's word,
//      for an origin every clone shares (a team proxy). The shell reads it
//      through `plot-config.sh`, the one place that knows where config lives,
//      and passes it here.
// An empty or blank layer is absent, not a value: it falls through.
//
// ONE RULE FOR AN ENTRY, THE SERVER'S. An entry counts only where it equals
// `new URL(entry).origin` — scheme and host in lower case, no default port, no
// path, no trailing slash — exactly as `declaredOrigins` in
// packages/board/src/server/http.ts reads `PLOT_BOARD_ORIGINS`. It is not
// rewritten into that form: a key that canonicalised would admit an origin the
// same text in the variable does not, and the two sources must mean one thing.
// The board drops such an entry silently; this names it, with the form that
// would count, so the operator learns it at start rather than from a 403.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ENV_NAME = 'PLOT_BOARD_ORIGINS';

/** One `NAME=value` from a dotenv file, read as `read_env_var` in plot-host.sh does. */
export const envFileValue = (text: string, name: string): string => {
  const line = text.split('\n').find((l) => new RegExp(`^\\s*(export\\s+)?${name}=`).test(l));
  if (line === undefined) return '';
  const raw = line.replace(new RegExp(`^\\s*(export\\s+)?${name}=`), '').trimEnd();
  return raw.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1').trimEnd();
};

/** The entries the board keeps, and each dropped entry with the form that would count. */
export const sortOrigins = (value: string): { kept: string[]; dropped: { entry: string; hint: string }[] } => {
  const kept: string[] = [];
  const dropped: { entry: string; hint: string }[] = [];
  for (const entry of value.split(',').map((e) => e.trim()).filter((e) => e !== '')) {
    let origin = '';
    try {
      origin = new URL(entry).origin;
    } catch {
      origin = '';
    }
    if (origin === entry) kept.push(entry);
    else dropped.push({ entry, hint: origin === '' || origin === 'null' ? '' : origin });
  }
  return { kept, dropped };
};

/** This checkout's `.env`, then the main checkout's: the two places plot-host.sh reads. */
const envFiles = (root: string): string[] => {
  let main = '';
  try {
    const common = execFileSync('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    main = path.dirname(common);
  } catch {
    main = '';
  }
  const files = [path.join(root, '.env')];
  if (main !== '' && path.resolve(main) !== path.resolve(root)) files.push(path.join(main, '.env'));
  return files;
};

/** The first non-empty layer, named. */
export const resolveOrigins = (
  root: string,
  key: string,
  env: NodeJS.ProcessEnv = process.env,
): { source: string; value: string } => {
  if ((env[ENV_NAME] ?? '').trim() !== '') return { source: `${ENV_NAME} in the environment`, value: env[ENV_NAME] ?? '' };
  for (const file of envFiles(root)) {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const value = envFileValue(text, ENV_NAME);
    if (value.trim() !== '') return { source: `${ENV_NAME} in ${file}`, value };
  }
  if (key.trim() !== '') return { source: 'the Board origins key of ## Plot Config', value: key };
  return { source: 'no declaration', value: '' };
};

// Run, not imported: a test imports the three functions above.
if (process.argv[1]?.endsWith('plot-board-origins.ts')) {
  const [root = process.cwd(), key = ''] = process.argv.slice(2);
  const { source, value } = resolveOrigins(root, key);
  const { kept, dropped } = sortOrigins(value);
  for (const { entry, hint } of dropped) {
    process.stderr.write(
      `plot-boardctl: board origin '${entry}' from ${source} is not an exact origin, and the board ignores it` +
        (hint ? ` — write '${hint}'\n` : '\n'),
    );
  }
  process.stdout.write(`${source}\t${kept.join(',')}\n`);
}
