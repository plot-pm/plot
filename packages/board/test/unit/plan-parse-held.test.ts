import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { boardAnswer } from '../../src/server/controllers/board-answer.ts';
import { NO_DELIVERY_READINGS, registerDeliveryReadings } from '../../src/server/delivery-readings.ts';
import { realEstate } from '../../src/server/estate.ts';
import { removeTree } from '../rm-tree.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');

const made: string[] = [];
const git = (cwd: string, ...args: string[]): void => {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'ignore' });
};

const tmp = (prefix: string): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};

const PLAN = (title: string, phase: string): string =>
  `# ${title}\n\n## Status\n\n- **Phase:** ${phase}\n- **Type:** feature\n\n## Slices\n\n- \`feature/${title.toLowerCase().replace(/\s+/g, '-')}\`\n`;

/** The real scripts, with a `plot-host.sh` that answers nothing, so no request reaches a git host. */
const scriptsWithSilentHost = (): string => {
  const dir = tmp('plot-parse-held-scripts-');
  for (const name of fs.readdirSync(REAL_SCRIPTS)) {
    if (name === 'plot-host.sh') continue;
    fs.symlinkSync(path.join(REAL_SCRIPTS, name), path.join(dir, name));
  }
  fs.writeFileSync(path.join(dir, 'plot-host.sh'), '#!/usr/bin/env bash\nexit 0\n');
  fs.chmodSync(path.join(dir, 'plot-host.sh'), 0o755);
  return dir;
};

/** A repository whose `origin/main` holds three plans. */
const estate = () => {
  const repo = tmp('plot-parse-held-');
  git(repo, 'init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(repo, 'docs/plans'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'CLAUDE.md'), '# P\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n');
  for (const name of ['2026-10-01-alpha', '2026-10-02-beta', '2026-10-03-gamma']) {
    fs.writeFileSync(path.join(repo, `docs/plans/${name}.md`), PLAN(name.slice(11), 'Delivered'));
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'plans');
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  return { repoRoot: repo, scriptsDir: scriptsWithSilentHost() };
};

afterEach(() => {
  registerDeliveryReadings(null);
  for (const dir of made.splice(0)) removeTree(dir);
});

describe('the lanes run once per request', () => {
  it('asks ticketLaneData exactly once from boardAnswer', async () => {
    let calls = 0;
    registerDeliveryReadings({
      ...NO_DELIVERY_READINGS,
      ticketLaneData: async () => {
        calls += 1;
        return null;
      },
    });
    const opts = estate();
    await boardAnswer(opts, realEstate(opts), 'localhost', 7777, false);
    expect(calls).toBe(1);
  });
});
