import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { removeTree } from '../rm-tree.ts';
import type { TicketLaneData } from '../../src/server/delivery-readings.ts';

/** The ticket lane data `ticketLaneData` answers, and the `topicSet` call count. */
const seam = vi.hoisted(() => ({ data: null as TicketLaneData | null, topicCalls: 0 }));

vi.mock('@plot-pm/domain', async (importOriginal) => {
  const real = await importOriginal<typeof import('@plot-pm/domain')>();
  return {
    ...real,
    topicSet: (...a: Parameters<typeof real.topicSet>) => {
      seam.topicCalls += 1;
      return real.topicSet(...a);
    },
  };
});

import { boardAnswer } from '../../src/server/controllers/board-answer.ts';
import { NO_DELIVERY_READINGS, registerDeliveryReadings } from '../../src/server/delivery-readings.ts';
import { realEstate } from '../../src/server/estate.ts';

registerDeliveryReadings({ ...NO_DELIVERY_READINGS, ticketLaneData: async () => seam.data });

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_SCRIPTS = path.resolve(HERE, '../../../../skills/plot/scripts');

const made: string[] = [];
const git = (cwd: string, ...args: string[]): void => {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'ignore' });
};

const STORY = (slug: string, title: string): string =>
  `---\ntitle: ${title}\nstatus: active\n---\n\n# ${title}\n\n## Objective\n\nThe ${title} objective.\n`;

/** The real scripts, with a `plot-host.sh` that answers nothing, so no request reaches a git host. */
const scriptsWithSilentHost = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-topic-tickets-scripts-'));
  made.push(dir);
  for (const name of fs.readdirSync(REAL_SCRIPTS)) {
    if (name === 'plot-host.sh') continue;
    fs.symlinkSync(path.join(REAL_SCRIPTS, name), path.join(dir, name));
  }
  fs.writeFileSync(path.join(dir, 'plot-host.sh'), '#!/usr/bin/env bash\nexit 0\n');
  fs.chmodSync(path.join(dir, 'plot-host.sh'), 0o755);
  return dir;
};

/** A repository whose `origin/main` holds three stories, two of them naming `merge-queue`. */
const estate = () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-topic-tickets-'));
  made.push(repo);
  git(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'CLAUDE.md'), '# P\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n');
  fs.mkdirSync(path.join(repo, 'docs/plans'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'docs/plans/.keep'), '');
  const stories: Array<[string, string]> = [
    ['alpha', 'alpha merge-queue retry'],
    ['beta', 'beta merge-queue backoff'],
    ['gamma', 'gamma release notes'],
  ];
  for (const [slug, title] of stories) {
    fs.mkdirSync(path.join(repo, `docs/stories/${slug}`), { recursive: true });
    fs.writeFileSync(path.join(repo, `docs/stories/${slug}/STORY-${slug}.md`), STORY(slug, title));
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'stories');
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  return { repoRoot: repo, scriptsDir: scriptsWithSilentHost() };
};

const row = (number: string, title: string, closedAt?: string) => ({
  number,
  title,
  url: '',
  ...(closedAt === undefined ? {} : { closedAt }),
});

const laneData = (): TicketLaneData => ({
  open: [row('41', 'merge-queue drops a retry'), row('42', 'dispatch timeout')],
  closed: [row('43', 'merge-queue stalls', new Date().toISOString())],
  plans: new Map(),
  categoryStated: false,
  ticketSource: null,
  directory: {},
});

/** Every ticket lane row id in the answer. */
const laneIds = (tickets: unknown): string[] =>
  Object.values((tickets ?? {}) as Record<string, unknown>)
    .flatMap((lane) => (Array.isArray(lane) ? lane : []))
    .map((r: { id: string }) => r.id);

afterEach(() => {
  seam.data = null;
  seam.topicCalls = 0;
  for (const dir of made.splice(0)) removeTree(dir);
});

describe('the topics name their tickets', () => {
  it('names ticketKeys that equal the ticket lane row ids, from one topicSet call', async () => {
    seam.data = laneData();
    const opts = estate();
    const answer = await boardAnswer(opts, realEstate(opts), 'localhost', 7777, false);

    const ids = laneIds(answer.tickets);
    expect(ids.sort()).toEqual(['41', '42', '43']);
    const keys = answer.topics.flatMap((t) => t.ticketKeys);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) expect(ids).toContain(key);
    const mergeQueue = answer.topics.find((t) => t.topic === 'merge-queue');
    expect(mergeQueue?.ticketKeys.sort()).toEqual(['41', '43']);
    expect(mergeQueue?.storySlugs.sort()).toEqual(['alpha', 'beta']);
    expect(seam.topicCalls).toBe(1);
  });

  it('builds the topics from the stories alone where no issue cache exists', async () => {
    seam.data = null;
    const opts = estate();
    const answer = await boardAnswer(opts, realEstate(opts), 'localhost', 7777, false);

    expect(answer.tickets).toBeNull();
    expect(answer.topics.flatMap((t) => t.ticketKeys)).toEqual([]);
    expect(answer.topics.find((t) => t.topic === 'merge-queue')?.storySlugs.sort()).toEqual(['alpha', 'beta']);
    expect(seam.topicCalls).toBe(1);
  });
});
