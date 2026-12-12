import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ShellContext } from '../../src/adapters/scripts.js';

/**
 * Makes shell contexts whose `plot-host.sh` is a given body.
 *
 * @param prefix - the temp directory prefix for each context's root.
 * @returns `hostThat(body)`, which writes `scripts/plot-host.sh` under a new
 *   root and returns its context, and `removeAll()`, which removes every root
 *   `hostThat` made.
 */
export const hostScripts = (prefix: string) => {
  const roots: string[] = [];
  const hostThat = (body: string): ShellContext => {
    const root = mkdtempSync(join(tmpdir(), prefix));
    roots.push(root);
    const scriptDir = join(root, 'scripts');
    mkdirSync(scriptDir);
    const file = join(scriptDir, 'plot-host.sh');
    writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(file, 0o755);
    return { repoRoot: root, scriptDir };
  };
  const removeAll = (): void => {
    for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
  };
  return { hostThat, removeAll };
};
