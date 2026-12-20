// The four agent session routes refuse settings that record a removed install
// (#4340): `POST /api/idea`, `/api/story`, `/api/interrogate` and
// `/api/implement`.
//
// The spawn is not injectable on these routes, so a session is observed through
// its command: the configured command touches a marker file outside the repo.
// A refused request also leaves nothing beside the repo, where every route
// writes its prompt, log, state and run record, and creates no worktree.
import { afterEach, describe, it } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { AGENT_SETTINGS_STALE_REASON, agentSettingsContent } from '@plot-pm/domain/rules/adoption';
import { handleIdea, IDEA_COMMAND_KEY } from '../../src/server/idea.ts';
import { handleStory, STORY_COMMAND_KEY } from '../../src/server/story.ts';
import { handleInterrogate, INTERROGATE_COMMAND_KEY } from '../../src/server/interrogate.ts';
import { handleImplement, IMPLEMENT_COMMAND_KEY } from '../../src/server/implement.ts';
import { agentSessionActions } from '../../src/server/controllers/board-answer.ts';
import { boardRunsSettled } from '../../src/server/board-run.ts';
import { rmTree } from '../helpers.ts';

const SCRIPTS = path.resolve(__dirname, '../../../../skills/plot/scripts');
const SLUG = 'the-session-routes-refuse-stale-settings';
const SETTINGS = '.plot/agent-settings.json';

const made: string[] = [];
afterEach(async () => {
  await boardRunsSettled();
  while (made.length) {
    const dir = made.pop();
    if (dir) rmTree(dir);
  }
});

const tmp = (prefix: string): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};

/** What the settings file records: no key, an install that exists, or one that was removed. */
type Settings = 'absent' | 'exists' | 'stale';

interface Fixture {
  /** The repo root, one level below a directory that holds nothing else. */
  readonly repoRoot: string;
  /** The file the configured command creates when a session starts. */
  readonly marker: string;
}

/**
 * A repo nested one level down, so every file a route writes beside the repo
 * lands in a directory that holds nothing else, with a plan for the slug and a
 * `## Plot Config` that declares `Interrogate command`, and the settings file
 * where `settings` is not `absent`.
 */
const fixture = (settings: Settings): Fixture => {
  const parent = tmp('plot-agent-settings-');
  const repoRoot = path.join(parent, 'repo');
  fs.mkdirSync(path.join(repoRoot, 'docs/plans'), { recursive: true });
  fs.writeFileSync(path.join(repoRoot, 'docs/plans', `2026-12-20-${SLUG}.md`), [
    '# The session routes refuse stale settings', '', '## Status', '',
    '- **State:** Draft', '- **Type:** bug', '', '## Changelog', '', '- a draft', '',
  ].join('\n'), 'utf8');
  // `Interrogate command` makes the interrogate button's own rule available, so only the settings decide.
  const keys = ['- **Interrogate command:** true', ...(settings === 'absent' ? [] : [`- **Agent settings:** ${SETTINGS}`])];
  fs.writeFileSync(path.join(repoRoot, 'CLAUDE.md'), `## Plot Config\n\n${keys.join('\n')}\n`, 'utf8');
  if (settings !== 'absent') {
    const install = settings === 'exists' ? tmp('plot-install-') : path.join(tmp('plot-install-'), 'removed');
    fs.mkdirSync(path.join(repoRoot, '.plot'), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, SETTINGS), agentSettingsContent(install), 'utf8');
  }
  return { repoRoot, marker: path.join(tmp('plot-marker-'), 'started') };
};

/** Every path under `dir`, relative to it, sorted. */
const tree = (dir: string): string[] =>
  (fs.readdirSync(dir, { recursive: true }) as string[]).map(String).sort();

const request = (body: unknown): http.IncomingMessage => {
  const req = Readable.from([JSON.stringify(body)]) as unknown as http.IncomingMessage;
  req.headers = {};
  req.method = 'POST';
  return req;
};

interface Captured {
  status: number;
  body: Record<string, unknown>;
}

const response = (): { res: http.ServerResponse; got: Captured } => {
  const got: Captured = { status: 0, body: {} };
  const res = {
    headersSent: false,
    writeHead(status: number) { got.status = status; return this; },
    end(payload?: string) { got.body = payload ? JSON.parse(payload) : {}; return this; },
  } as unknown as http.ServerResponse;
  return { res, got };
};

/** A command that records that a session started, and ignores the prompt it is handed. */
const touching = (marker: string): string => `touch '${marker}'; true`;

const options = (repoRoot: string) => ({ repoRoot, scriptsDir: SCRIPTS, host: 'localhost', port: 7777 });

interface Route {
  readonly name: 'idea' | 'story' | 'interrogate' | 'implement';
  readonly post: (f: Fixture) => Promise<Captured>;
}

const ROUTES: readonly Route[] = [
  {
    name: 'idea',
    post: async (f) => {
      const { res, got } = response();
      await handleIdea(request({ number: 228, type: 'bug' }), res, options(f.repoRoot), {
        config: (_o, key, fallback) => (key === IDEA_COMMAND_KEY ? touching(f.marker) : fallback),
        issue: async () => ({ number: 228, title: 'A stale install', body: 'b', url: 'https://example.test/issues/228' }),
        referenced: async () => new Set<number>(),
        stories: async () => ({ value: [] }),
      });
      return got;
    },
  },
  {
    name: 'story',
    post: async (f) => {
      const { res, got } = response();
      await handleStory(request({ number: 228 }), res, options(f.repoRoot), {
        config: (_o, key, fallback) => (key === STORY_COMMAND_KEY ? touching(f.marker) : fallback),
        issue: async () => ({ number: 228, title: 'A stale install', body: 'b', url: 'https://example.test/issues/228' }),
      });
      return got;
    },
  },
  {
    name: 'interrogate',
    post: async (f) => {
      const { res, got } = response();
      await handleInterrogate(request({ slug: SLUG }), res, options(f.repoRoot), {
        config: (_o, key, fallback) => (key === INTERROGATE_COMMAND_KEY ? touching(f.marker) : fallback),
        phase: () => 'draft',
        resolvePlanPr: async () => ({ kind: 'none' }),
        prepareWorktree: async () => null,
      });
      return got;
    },
  },
  {
    name: 'implement',
    post: async (f) => {
      const { res, got } = response();
      await handleImplement(request({ slug: SLUG }), res, options(f.repoRoot), {
        config: (_o, key, fallback) => (key === IMPLEMENT_COMMAND_KEY ? touching(f.marker) : fallback),
        startReading: () => ({ kind: 'no-reading' }),
      });
      return got;
    },
  },
];

/** Polls for `file` for at most 10 s, and answers whether it appeared. */
const appears = async (file: string): Promise<boolean> => {
  const deadline = Date.now() + 10_000;
  while (!fs.existsSync(file) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  return fs.existsSync(file);
};

describe.each(ROUTES)('POST /api/$name', (route) => {
  it('refuses agent-settings-stale and starts no session where the recorded install is gone', async () => {
    const f = fixture('stale');
    const parent = path.dirname(f.repoRoot);
    const before = tree(parent);
    const got = await route.post(f);
    assert.equal(got.status, 409, JSON.stringify(got.body));
    assert.equal(got.body.ok, false);
    assert.equal(got.body.reason, 'agent-settings-stale');
    assert.equal(got.body.detail, AGENT_SETTINGS_STALE_REASON);
    assert.deepEqual(tree(parent), before, 'a refusal writes no prompt, log, state, run record or worktree');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(fs.existsSync(f.marker), false, 'the command never ran');
  });

  it('starts the session where the recorded install exists', async () => {
    const f = fixture('exists');
    const got = await route.post(f);
    assert.equal(got.status, 202, JSON.stringify(got.body));
    assert.equal(await appears(f.marker), true, 'the command ran');
  });

  it('starts the session where no agent settings are declared', async () => {
    const f = fixture('absent');
    const got = await route.post(f);
    assert.equal(got.status, 202, JSON.stringify(got.body));
    assert.equal(await appears(f.marker), true, 'the command ran');
  });

  it('reads the install on each request, so one removed after the first request refuses the next', async () => {
    const f = fixture('exists');
    assert.equal((await route.post(f)).status, 202);
    await appears(f.marker);
    await boardRunsSettled();
    const install = JSON.parse(fs.readFileSync(path.join(f.repoRoot, SETTINGS), 'utf8')).env.PLOT_AGENT_SETTINGS_INSTALL;
    fs.rmSync(install, { recursive: true });
    const got = await route.post(f);
    assert.equal(got.status, 409, JSON.stringify(got.body));
    assert.equal(got.body.reason, 'agent-settings-stale');
  });
});

describe('the button and the route agree', () => {
  it.each(['absent', 'exists', 'stale'] as const)('marks an action unavailable exactly where its route refuses: %s settings', async (settings) => {
    const f = fixture(settings);
    const actions = await agentSessionActions(options(f.repoRoot), 'localhost');
    for (const route of ROUTES) {
      const got = await route.post(f);
      await boardRunsSettled();
      const refused = got.body.reason === 'agent-settings-stale';
      assert.equal(actions[route.name].available, !refused, `${route.name}: button ${actions[route.name].available}, route ${JSON.stringify(got.body)}`);
      if (refused) assert.equal(actions[route.name].reason, got.body.detail);
    }
  });
});
