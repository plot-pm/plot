import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, it, expect } from 'vitest';

import { buildBoard } from '../../src/server/board.ts';
import { type Card } from '../../src/contract/schema.ts';
import { rmTree } from '../helpers.ts';

/**
 * A plan card carries the shape letter its plan declares, in every state. The
 * Approved fixture fails a read placed in the Draft/Design-only shape loop.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.resolve(HERE, '../../../../skills/plot/scripts');

const plan = (phase: string, shapeLine: string): string =>
  `# Fixture plan\n\n## Status\n\n- **Phase:** ${phase}\n- **Type:** feature\n- **Review:** in-session\n${shapeLine}\n## Slices\n\n### One (Branch: feature/one)\n- do the thing\n`;

const made: string[] = [];
const estate = (plans: Record<string, string>): { repoRoot: string; scriptsDir: string } => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-card-shape-'));
  made.push(repoRoot);
  fs.mkdirSync(path.join(repoRoot, 'docs/plans'), { recursive: true });
  for (const [slug, content] of Object.entries(plans)) {
    fs.writeFileSync(path.join(repoRoot, 'docs/plans', `2026-12-19-${slug}.md`), content, 'utf8');
  }
  return { repoRoot, scriptsDir: SCRIPTS_DIR };
};

const savedRoot = process.env.PLOT_REPO_ROOT;
afterEach(() => {
  if (savedRoot === undefined) delete process.env.PLOT_REPO_ROOT;
  else process.env.PLOT_REPO_ROOT = savedRoot;
  for (const dir of made.splice(0)) rmTree(dir);
});

const cardsOf = (board: { columns: readonly { cards: readonly Card[] }[] }): readonly Card[] =>
  board.columns.flatMap((c) => c.cards);

describe('a plan card carries its declared shape', () => {
  it('an Approved plan with `- **Shape:** V` yields a card with shape V', async () => {
    const opts = estate({ shaped: plan('Approved', '- **Shape:** V\n') });
    process.env.PLOT_REPO_ROOT = opts.repoRoot;
    const card = cardsOf(await buildBoard(opts)).find((c) => c.slug === 'shaped');
    expect(card?.shape).toBe('V');
  });

  it('an Approved plan with no Shape line yields a card with no shape', async () => {
    const opts = estate({ unshaped: plan('Approved', '') });
    process.env.PLOT_REPO_ROOT = opts.repoRoot;
    const card = cardsOf(await buildBoard(opts)).find((c) => c.slug === 'unshaped');
    expect(card).toBeDefined();
    expect(card?.shape).toBeUndefined();
  });
});
