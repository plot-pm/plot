import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  adoptionReadingsFrom,
  answersFrom,
  decide,
  requestFrom,
  personFrom,
  readPerson,
  run,
  runRoles,
} from '../../src/server/entry/adopt.ts';
import { agentSettingsContent, isAdoptionRefusal } from '@plot-pm/domain/rules/adoption';

/**
 * THE ENTRY IS AN ADAPTER AND THESE TEST THE ADAPTATION.
 *
 * `composeAdoption`'s own refusals are asserted in the domain, once. What can
 * only fail here is the translation: a probe's `hub_docs` is one
 * comma-separated string and the rule takes a list, `has_plot_config` arrives as
 * a JSON boolean from one collector and a string from a shell that quoted it,
 * and an answers object written by a person may be missing any field.
 *
 * EVERY ABSENT FIELD IS READ AS *NOTHING WAS FOUND* AND NEVER AS A DEFAULT.
 * That direction is the whole safety property of the one command that writes
 * into a repository Plot does not own: a field this adapter invented would make
 * a repository look answered when nobody answered it.
 */

/** A probe report shaped as `plot-detect-repo.sh` prints one. */
const REPORT = {
  git_host: 'github',
  default_branch: 'main',
  dod_candidates: ['test', 'lint'],
  ticket_prefix: 'ACME',
  ticket_prefix_count: 38,
  subjects_read: 80,
  commit_style_counts: { colon: 0, dash: 0, conventional: 44 },
  existing_systems: '',
  hub_docs: 'CLAUDE.md',
  has_plot_config: false,
  has_settings: false,
  german_words: 0,
};

const request = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({
    report: REPORT,
    answers: { definitionOfDone: ['test', 'lint'] },
    unattended: false,
    ...over,
  });

describe('adoptionReadingsFrom', () => {
  it('splits the probe’s comma-separated hub docs into a list', () => {
    expect(adoptionReadingsFrom({ hub_docs: 'CLAUDE.md,AGENTS.md' }).hubDocs)
      .toEqual(['CLAUDE.md', 'AGENTS.md']);
    expect(adoptionReadingsFrom({ hub_docs: 'CLAUDE.md, AGENTS.md' }).hubDocs)
      .toEqual(['CLAUDE.md', 'AGENTS.md']);
  });

  it('takes a list where a collector already sent one', () => {
    expect(adoptionReadingsFrom({ hub_docs: ['AGENTS.md', 7] }).hubDocs).toEqual(['AGENTS.md']);
  });

  it('reads no hub docs as none, and never as one named “”', () => {
    expect(adoptionReadingsFrom({}).hubDocs).toEqual([]);
    expect(adoptionReadingsFrom({ hub_docs: '' }).hubDocs).toEqual([]);
  });

  it('reads `has_plot_config` in both spellings a collector may print', () => {
    expect(adoptionReadingsFrom({ has_plot_config: true }).hasPlotConfig).toBe(true);
    expect(adoptionReadingsFrom({ has_plot_config: 'true' }).hasPlotConfig).toBe(true);
    expect(adoptionReadingsFrom({ has_plot_config: false }).hasPlotConfig).toBe(false);
    // ABSENT IS FALSE, and that is the safe direction here: it lets adoption
    // proceed to the rule, which then decides on every other reading. Reading an
    // absent field as `true` would refuse a virgin repository as adopted.
    expect(adoptionReadingsFrom({}).hasPlotConfig).toBe(false);
  });

});

describe('answersFrom', () => {
  it('reads every absent field as not answered', () => {
    expect(answersFrom({})).toEqual({
      hub: '',
      definitionOfDone: [],
      tracker: '',
      trackerUrl: '',
      sprintOwner: '',
      ticketPrefixes: [],
      ci: '',
      worktreeRoot: '',
      // A DECLINED PROPOSAL, which is what an absent answer means for this one
      // too: no `Main branch` key is written and the disagreement is reported
      // rather than decided. The assertion stays EXHAUSTIVE on purpose — a new
      // answer field must cost a line here, because a field silently defaulting
      // to something other than *not answered* is how a proposal becomes a write.
      mainBranch: '',
      // NOBODY SAID YES, so no agent command is written.
      boardSession: false,
    });
  });

  it('reads the board-session answer only from an explicit `true`', () => {
    expect(answersFrom({ boardSession: true }).boardSession).toBe(true);
    expect(answersFrom({ boardSession: 'yes' }).boardSession).toBe(false);
  });

  it('reads a confirmed sprint owner', () => {
    expect(answersFrom({ sprintOwner: 'plot' }).sprintOwner).toBe('plot');
    expect(answersFrom({ sprintOwner: 7 }).sprintOwner).toBe('');
  });

  it('reads a confirmed default branch', () => {
    expect(answersFrom({ mainBranch: 'develop' }).mainBranch).toBe('develop');
    // A non-string is not an answer.
    expect(answersFrom({ mainBranch: 7 }).mainBranch).toBe('');
  });

  it('survives a request whose `answers` is not an object', () => {
    expect(answersFrom(null).definitionOfDone).toEqual([]);
    expect(answersFrom('yes').definitionOfDone).toEqual([]);
  });

  it('drops a Definition of Done entry that is not a gate name', () => {
    expect(answersFrom({ definitionOfDone: ['test', 3, null] }).definitionOfDone)
      .toEqual(['test']);
  });

  it('reads the ticket prefixes a person confirmed, dropping anything that is not one', () => {
    expect(answersFrom({ ticketPrefixes: ['PROJ-A', 7, 'PROJ-B'] }).ticketPrefixes)
      .toEqual(['PROJ-A', 'PROJ-B']);
  });
});

describe('requestFrom', () => {
  it('refuses a request carrying no probe report', () => {
    expect(() => requestFrom('{"answers":{}}')).toThrow(/'report' object/);
    expect(() => requestFrom('{"report":[]}')).toThrow(/'report' object/);
  });

  it('refuses stdin that is not one JSON object', () => {
    expect(() => requestFrom('[]')).toThrow(/one JSON object/);
    expect(() => requestFrom('"a"')).toThrow(/one JSON object/);
  });

  it('takes a proposal the caller already has, rather than recomputing it', () => {
    const proposal = {
      node: { major: 24, floor: 24, supported: true },
      commitStyle: { style: 'arlo-dash' as const, matched: 9, outOf: 9 },
      ticket: { prefix: null, matched: 0, outOf: 9 },
      language: { language: null, germanWords: 0 },
    };
    const parsed = requestFrom(request({ proposal }));
    expect(parsed.proposal).toEqual(proposal);
    const decided = decide(parsed);
    if (isAdoptionRefusal(decided)) throw new Error(decided.detail);
    // The report says `conventional: 44`; the supplied proposal says
    // `arlo-dash`. The supplied one wins, which is what proves it was not
    // recomputed.
    expect(decided.keys.find((k) => k.key === 'Commit style')?.value).toBe('arlo-dash');
  });

  it('recomputes the proposal from the report where the caller sent none', () => {
    const decided = decide(requestFrom(request()));
    if (isAdoptionRefusal(decided)) throw new Error(decided.detail);
    expect(decided.keys.find((k) => k.key === 'Commit style')?.value).toBe('conventional');
  });

  it('reads `unattended` only from an explicit `true`', () => {
    expect(requestFrom(request({ unattended: 'yes' })).unattended).toBe(false);
    expect(requestFrom(request({ unattended: true })).unattended).toBe(true);
  });
});

describe('run', () => {
  it('prints the decision and exits 0', async () => {
    let out = '';
    expect(await run(request(), (s) => (out += s))).toBe(0);
    const decided = JSON.parse(out);
    expect(decided.outcome).toBe('decided');
    expect(decided.hub).toBe('CLAUDE.md');
    expect(decided.ignoreLines.map((e: { line: string }) => e.line)).toEqual(['.plot/state/', '.plot/logs/', '.plot/agents/']);
    expect(decided.keys.map((k: { key: string }) => k.key)).not.toContain('Worktree root');
  });

  it('prints the worktree root and its ignore line where the answers name one', async () => {
    let out = '';
    expect(await run(request({ answers: { definitionOfDone: ['test'], worktreeRoot: 'trees' } }), (s) => (out += s))).toBe(0);
    const decided = JSON.parse(out);
    expect(decided.keys.find((k: { key: string }) => k.key === 'Worktree root')?.value).toBe('trees');
    expect(decided.ignoreLines[0].line).toBe('trees/');
  });

  it('prints the text that appends the ignore lines the repository’s .gitignore lacks', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-adopt-ignore-'));
    try {
      writeFileSync(join(dir, '.gitignore'), 'node_modules/\n.plot/state/\n');
      let out = '';
      expect(await run(request({ dryRun: true }), (s) => (out += s), null, dir)).toBe(0);
      const append: string = JSON.parse(out).ignoreAppend;
      expect(append.split('\n').filter((l) => !l.startsWith('#') && l !== '')).toEqual(['.plot/logs/', '.plot/agents/']);
      expect(readFileSync(join(dir, '.gitignore'), 'utf8')).toBe('node_modules/\n.plot/state/\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prints a refusal as JSON too, and exits 1', async () => {
    // THE REFUSAL'S JSON IS THE ANSWER, not only the stderr sentence: `unasked`
    // is what an unattended run turns into its `PLOT-UNASKED` lines, and a
    // caller scraping that list out of prose would be re-deriving what the rule
    // already answered.
    let out = '';
    const code = await run(
      JSON.stringify({ report: { ...REPORT, has_plot_config: true }, answers: {} }),
      (s) => (out += s),
    );
    expect(code).toBe(1);
    const refused = JSON.parse(out);
    expect(refused.outcome).toBe('refused');
    expect(refused.reason).toBe('already-adopted');
    expect(refused.detail).toContain('CLAUDE.md');
  });

  it('names the brew install for a Bitbucket repository where no bb answers', async () => {
    let out = '';
    const report = { ...REPORT, git_host: 'bitbucket', bb_version_line: '', bb_paths: [], bb_brew_prefix: '' };
    expect(await run(request({ report }), (s) => (out += s))).toBe(0);
    const gaps: string[] = JSON.parse(out).gaps;
    expect(gaps.filter((g) => g.includes('brew install quatico-solutions/tap/quatico-bb'))).toHaveLength(1);
  });

  it('prints a GitHub adoption byte-identical to a probe that reports no bb fields', async () => {
    let before = '';
    let after = '';
    await run(request(), (s) => (before += s));
    const report = { ...REPORT, bb_version_line: '', bb_paths: [], bb_brew_prefix: '' };
    await run(request({ report }), (s) => (after += s));
    expect(after).toBe(before);
    expect(after).not.toMatch(/\bbb\b/);
  });

  it('exits 2 on input no operator can act on, and writes nothing', async () => {
    let out = '';
    expect(await run('not json', (s) => (out += s))).toBe(2);
    expect(out).toBe('');
  });

  it('names the missing answer as PLOT-UNASKED where no person is present', async () => {
    let out = '';
    const code = await run(
      JSON.stringify({ report: REPORT, answers: {}, unattended: true }),
      (s) => (out += s),
    );
    expect(code).toBe(1);
    const refused = JSON.parse(out);
    expect(refused.detail).toMatch(/^PLOT-UNASKED:/);
    expect(refused.unasked).toEqual(['Which gates make the Definition of Done?']);
  });
});

describe('runRoles', () => {
  const fixture = (): { shipped: string; repo: string; done: () => void } => {
    const root = mkdtempSync(join(tmpdir(), 'plot-adopt-roles-'));
    const shipped = join(root, 'shipped');
    const repo = join(root, 'repo');
    mkdirSync(join(shipped, '.claude/agents'), { recursive: true });
    mkdirSync(repo, { recursive: true });
    for (const r of ['reviewer', 'fixer', 'unblocker', 'main-repair']) {
      writeFileSync(join(shipped, `.claude/agents/${r}.md`), `shipped ${r}\n`);
    }
    return { shipped, repo, done: () => rmSync(root, { recursive: true, force: true }) };
  };
  const answer = (args: string[]): Record<string, unknown> => {
    let out = '';
    expect(runRoles(args, (s) => (out += s))).toBe(0);
    return JSON.parse(out) as Record<string, unknown>;
  };

  it('writes absent files, leaves a differing one stale, and writes nothing the second time', () => {
    const { shipped, repo, done } = fixture();
    try {
      mkdirSync(join(repo, '.claude/agents'), { recursive: true });
      writeFileSync(join(repo, '.claude/agents/fixer.md'), 'mine\n');
      const first = answer(['--repo', repo, '--shipped', shipped]);
      expect(first.written).toHaveLength(3);
      expect(first.stale).toEqual(['.claude/agents/fixer.md']);
      expect(readFileSync(join(repo, '.claude/agents/fixer.md'), 'utf8')).toBe('mine\n');
      expect(readFileSync(join(repo, '.claude/agents/reviewer.md'), 'utf8')).toBe('shipped reviewer\n');
      const second = answer(['--repo', repo, '--shipped', shipped]);
      expect(second.written).toEqual([]);
      expect(second.stale).toEqual(['.claude/agents/fixer.md']);
    } finally {
      done();
    }
  });

  it('writes nothing under --dry-run', () => {
    const { shipped, repo, done } = fixture();
    try {
      const out = answer(['--repo', repo, '--shipped', shipped, '--dry-run']);
      expect(out.written).toHaveLength(4);
      expect(() => readFileSync(join(repo, '.claude/agents/fixer.md'))).toThrow();
    } finally {
      done();
    }
  });
});

describe('the person adopting', () => {
  const ok = <T>(value: T) => ({ ok: true as const, value });
  const host = (login: { ok: true; value: string } | { ok: false; why: 'failed' | 'unaskable'; reason?: string }) =>
    ({ account: async () => login }) as unknown as Parameters<typeof readPerson>[0];
  const trees = (name: { ok: true; value: string } | { ok: false; why: 'failed' }) =>
    ({ userName: async () => name }) as unknown as Parameters<typeof readPerson>[1];

  it('reads the host login and git user.name', async () => {
    expect(await readPerson(host(ok(' ada\n')), trees(ok('Ada Lovelace\n')), '/r')).toEqual({ handle: 'ada', name: 'Ada Lovelace', why: '' });
  });

  it('carries the reason where the login does not read, and invents no handle', async () => {
    const got = await readPerson(host({ ok: false, why: 'failed', reason: 'exit 4\n' }), trees(ok('Ada')), '/r');
    expect(got).toEqual({ handle: '', name: 'Ada', why: 'the host login did not read (failed: exit 4)' });
  });

  it('names an unset user.name', async () => {
    expect((await readPerson(host(ok('ada')), trees({ ok: false, why: 'failed' }), '/r')).why).toBe('git config user.name is unset');
  });

  it('reads a request person field by field, and no person from anything else', () => {
    expect(personFrom({ handle: 'ada', name: 3 })).toEqual({ handle: 'ada', name: '', why: '' });
    expect(personFrom(null)).toBeNull();
    expect(personFrom(['ada'])).toBeNull();
  });

  it('writes People from the person read through the ports', async () => {
    let out = '';
    const request = JSON.stringify({ report: REPORT, answers: { definitionOfDone: ['test', 'lint'] }, unattended: false });
    await run(request, (s) => (out += s), { handle: 'ada', name: 'Ada Lovelace', why: '' });
    const keys = JSON.parse(out).keys as { key: string; value: string }[];
    expect(keys.find((k) => k.key === 'People')?.value).toBe('ada = Ada Lovelace');
  });

  it('a person in the request wins over the one read, and an unread person writes no People', async () => {
    let out = '';
    const request = JSON.stringify({ report: REPORT, answers: { definitionOfDone: ['test', 'lint'] }, unattended: false, person: { handle: 'bob', name: 'Bob', why: '' } });
    await run(request, (s) => (out += s), { handle: 'ada', name: 'Ada', why: '' });
    expect((JSON.parse(out).keys as { key: string; value: string }[]).find((k) => k.key === 'People')?.value).toBe('bob = Bob');
    out = '';
    await run(JSON.stringify({ report: REPORT, answers: { definitionOfDone: ['test', 'lint'] }, unattended: false }), (s) => (out += s));
    const decision = JSON.parse(out);
    expect(decision.keys.some((k: { key: string }) => k.key === 'People')).toBe(false);
    expect(decision.unasked[0]).toMatch(/^PLOT-UNASKED: .*the host login was not read/);
  });
});

describe('run creates the agent settings file', () => {
  const DIR = '/opt/plot/3.1.0/skills/plot/scripts';
  const made: string[] = [];
  beforeEach(() => {
    vi.stubEnv('PLOT_SCRIPTS_DIR', DIR);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  const repo = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'plot-adopt-settings-'));
    made.push(dir);
    return dir;
  };
  const yes = (over: Record<string, unknown> = {}): string =>
    request({ answers: { definitionOfDone: ['test'], boardSession: true }, agent: { scriptsDir: DIR, settings: null }, ...over });
  const fromDisk = (): string => request({ answers: { definitionOfDone: ['test'], boardSession: true } });
  const settings = (root: string): string => join(root, '.plot', 'agent-settings.json');
  const place = (root: string, text: string): void => {
    mkdirSync(join(root, '.plot'), { recursive: true });
    writeFileSync(settings(root), text);
  };
  const runIn = async (root: string, body: string): Promise<Record<string, unknown>> => {
    let out = '';
    expect(await run(body, (s) => (out += s), null, root)).toBe(0);
    return JSON.parse(out) as Record<string, unknown>;
  };
  /** The file #4333's `/plot-init` wrote, which carries no marker. */
  const unmarked = (): string => readFileSync(new URL('../../../domain/test/fixtures/agent-settings-4333.json', import.meta.url), 'utf8');

  it('creates the file for the install in PLOT_SCRIPTS_DIR on yes and lists it as created', async () => {
    const root = repo();
    expect((await runIn(root, fromDisk())).created).toEqual(['.plot/agent-settings.json']);
    expect(readFileSync(settings(root), 'utf8')).toBe(agentSettingsContent(DIR));
  });

  it('creates nothing on a dry run', async () => {
    const root = repo();
    const decided = await runIn(root, yes({ dryRun: true }));
    expect(decided.created).toEqual([]);
    expect(decided.files).toHaveLength(1);
    expect(existsSync(settings(root))).toBe(false);
  });

  it('writes once when it runs twice on a fresh repository', async () => {
    const root = repo();
    expect((await runIn(root, fromDisk())).created).toEqual(['.plot/agent-settings.json']);
    const second = await runIn(root, fromDisk());
    expect(second.created).toEqual([]);
    expect(second.files).toEqual([]);
    expect((second.gaps as string[]).some((g) => g.startsWith('Agent settings:'))).toBe(false);
  });

  it('rewrites a file Plot wrote for another install', async () => {
    const root = repo();
    place(root, agentSettingsContent('/opt/plot/3.0.0/skills/plot/scripts'));
    expect((await runIn(root, fromDisk())).created).toEqual(['.plot/agent-settings.json']);
    expect(readFileSync(settings(root), 'utf8')).toBe(agentSettingsContent(DIR));
  });

  it('keeps a file with no marker, the #4333 file included, and names it in the gaps', async () => {
    const root = repo();
    place(root, unmarked());
    const decided = await runIn(root, fromDisk());
    expect(decided.created).toEqual([]);
    expect((decided.gaps as string[]).some((g) => g.includes('carries no PLOT_AGENT_SETTINGS_WRITER marker, and is kept'))).toBe(true);
    expect(readFileSync(settings(root), 'utf8')).toBe(unmarked());
  });

  it('keeps a file that does not parse, and names it in the gaps', async () => {
    const root = repo();
    place(root, '{ "permissions": ');
    const decided = await runIn(root, fromDisk());
    expect(decided.created).toEqual([]);
    expect((decided.gaps as string[]).some((g) => g.includes('does not parse as JSON, and is kept'))).toBe(true);
    expect(readFileSync(settings(root), 'utf8')).toBe('{ "permissions": ');
  });

  it('keeps a file that changed after the reading, even where the reading was a file Plot wrote', async () => {
    const root = repo();
    place(root, '{"marker":true}\n');
    const decided = await runIn(root, yes({ agent: { scriptsDir: DIR, settings: agentSettingsContent('/opt/plot/3.0.0/skills/plot/scripts') } }));
    expect(decided.created).toEqual([]);
    expect(readFileSync(settings(root), 'utf8')).toBe('{"marker":true}\n');
  });

  it('keeps a file that appeared after the reading', async () => {
    const root = repo();
    mkdirSync(join(root, '.plot'));
    writeFileSync(settings(root), '{"marker":true}\n');
    let out = '';
    expect(await run(yes(), (s) => (out += s), null, root)).toBe(0);
    expect(JSON.parse(out).created).toEqual([]);
    expect(readFileSync(settings(root), 'utf8')).toBe('{"marker":true}\n');
  });
});
