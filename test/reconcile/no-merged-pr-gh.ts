/**
 * A `gh` stub for sandbox repositories whose `origin` is a local path: it
 * answers the `pr-merged` question (`gh api …/pulls?state=all…`) with an empty
 * list, so `plot-host.sh pr-merged` reads `not-merged`, and fails every other
 * call as the real `gh` does against a path remote. A worker loop's take-up
 * asks that question before it claims a slice (`askMergedName`), and a host
 * that cannot answer refuses the claim as `unaskable`.
 */
import fs from 'node:fs';
import path from 'node:path';

const STUB = `#!/usr/bin/env bash
if [ "$1" = api ] && [[ "$2" == */pulls\\?state=all* ]]; then
  printf 'HTTP/2 200\\r\\n\\r\\n[]'
  exit 0
fi
echo "gh stub: no host behind a path remote" >&2
exit 1
`;

/**
 * Writes the stub under `dir/no-merged-pr-bin` and returns the environment
 * entries that put it first on `PATH` and name `github` as the host.
 *
 * @param dir - a sandbox directory the caller owns and removes.
 * @param pathVar - the `PATH` to extend; defaults to `process.env.PATH`.
 */
export const noMergedPrGh = (dir: string, pathVar: string = process.env.PATH ?? ''): { PATH: string; PLOT_HOST: string } => {
  const bin = path.join(dir, 'no-merged-pr-bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'gh'), STUB);
  fs.chmodSync(path.join(bin, 'gh'), 0o755);
  return { PATH: `${bin}:${pathVar}`, PLOT_HOST: 'github' };
};
