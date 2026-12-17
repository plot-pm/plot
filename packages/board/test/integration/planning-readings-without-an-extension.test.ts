import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodePrIndex, PR_INDEX_VERSION } from '@plot-pm/domain/entities/pr-index';

import { fetchBoard, fetchRaw, makeRepo, rmTree, SCRIPTS_DIR, startServer } from '../helpers.ts';

/**
 * A board started with no extension installed reads what Discovery and
 * Planning show from the tracker, the PR index and `origin`: the ticket lanes
 * with open and closed issues, the PR links on cards, the branch and issue page
 * prefixes, and `GET /api/issues/closed`.
 */

const PLAN = `# A garden bed

## Status

- **Phase:** Approved
- **Type:** feature
- **Issue:** #7

## Slices

### Bed

- \`feature/garden-bed\` — dig the bed → #12

## Changelog

- Planted.
`;

const issueLine = (n: number, title: string, closedAt: string | null): string => JSON.stringify({
  number: n,
  title,
  url: `https://github.com/acme/garden/issues/${n}`,
  createdAt: '2026-12-01T00:00:00Z',
  status: closedAt === null ? 'open' : 'closed',
  statusCategory: closedAt === null ? 'To Do' : 'Done',
  closedAt,
});

describe('the planning readings of a board with no extension', () => {
  let scratch: string;
  let repo: string;
  let env: NodeJS.ProcessEnv;

  beforeAll(() => {
    scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-planning-readings-'));
    const scripts = path.join(scratch, 'scripts');
    fs.mkdirSync(scripts);
    for (const name of fs.readdirSync(SCRIPTS_DIR)) {
      if (name === 'plot-host.sh') continue;
      fs.symlinkSync(path.join(SCRIPTS_DIR, name), path.join(scripts, name));
    }
    const closedAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
    fs.writeFileSync(path.join(scratch, 'open.out'), `${issueLine(7, 'Water the beans', null)}\n`);
    fs.writeFileSync(path.join(scratch, 'closed.out'), `${issueLine(5, 'Buy a spade', closedAt)}\n`);
    fs.writeFileSync(path.join(scripts, 'plot-host.sh'), [
      '#!/usr/bin/env bash',
      'case "$1" in',
      '  backend) echo github ;;',
      '  issue-list)',
      '    case "$*" in',
      `      *"--state closed"*) cat ${JSON.stringify(path.join(scratch, 'closed.out'))} ;;`,
      `      *) cat ${JSON.stringify(path.join(scratch, 'open.out'))} ;;`,
      '    esac ;;',
      '  *) exit 2 ;;',
      'esac',
      '',
    ].join('\n'), { mode: 0o755 });

    const prHome = path.join(scratch, 'pr-index');
    const issueHome = path.join(scratch, 'issue-index');
    const registry = path.join(scratch, 'registry');
    for (const dir of [prHome, issueHome, registry]) fs.mkdirSync(dir);
    const at = new Date().toISOString();
    fs.writeFileSync(path.join(prHome, 'github.json'), encodePrIndex({
      v: PR_INDEX_VERSION,
      connector: 'github',
      watermark: at,
      complete: true,
      at,
      rows: [{
        number: 12, head: 'feature/garden-bed', state: 'OPEN', draft: false, checks: 'green', review: '',
        url: 'https://github.com/acme/garden/pull/12', mergeable: 'mergeable',
      }],
    }));

    repo = makeRepo({ plans: [{ name: '2026-12-01-a-garden-bed.md', content: PLAN }] });
    const run = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
    run('init', '--quiet', '--initial-branch=main');
    run('remote', 'add', 'origin', 'https://github.com/acme/garden.git');
    run('add', '-A');
    run('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '--quiet', '-m', 'plant');

    env = {
      PLOT_SCRIPTS_DIR: scripts,
      PLOT_PLUGIN_ROOT: registry,
      PLOT_PR_INDEX_HOME: prHome,
      PLOT_ISSUE_INDEX_HOME: issueHome,
    };
  });

  afterAll(() => {
    rmTree(repo);
    fs.rmSync(scratch, { recursive: true, force: true });
  });

  it('answers the ticket lanes, the PR links and the closed issues', async () => {
    const server = await startServer(repo, env);
    try {
      let board: any = null;
      for (let i = 0; i < 50; i += 1) {
        board = await fetchBoard(server.port);
        if (board.tickets) break;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      expect(board.issueAnswer).toBe('answered');
      expect(board.issueError).toBeNull();
      const lanes = JSON.stringify(board.tickets);
      expect(lanes).toContain('Water the beans');
      expect(lanes).toContain('Buy a spade');
      expect(lanes).toContain('a-garden-bed');
      expect(board.branchUrlBase).toBe('https://github.com/acme/garden/tree/');
      expect(board.issueUrlBase).toBe('https://github.com/acme/garden/issues/');
      const card = board.columns.flatMap((c: any) => c.cards).find((c: any) => c.slug === 'a-garden-bed');
      expect(card.prs).toEqual([expect.objectContaining({ number: 12, url: 'https://github.com/acme/garden/pull/12', checks: 'green' })]);

      const closed = JSON.parse((await fetchRaw(server.port, '/api/issues/closed')).body);
      expect(closed.absence).toBeNull();
      expect(closed.rows.map((r: any) => r.title)).toEqual(['Buy a spade']);
    } finally {
      server.kill();
    }
  });

  it('serves the mock estate under PLOT_BOARD_MOCK=1', async () => {
    const server = await startServer(repo, { ...env, PLOT_BOARD_MOCK: '1' });
    try {
      const board = await fetchBoard(server.port);
      const slugs = board.columns.flatMap((c: any) => c.cards).map((c: any) => c.slug);
      expect(slugs).toContain('fleet-scan-asks-the-host');
      expect(slugs).not.toContain('a-garden-bed');
    } finally {
      server.kill();
    }
  });
});
