import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { scriptsShell } from '@plot-pm/domain/adapters/scripts/scripts-shell';
import { deskRoot } from '@plot-pm/domain/rules/desk-root';
import { agentLogPath } from './agent-log.ts';
import type { Refs, Trees } from '@plot-pm/domain';
import { isPlanFile, namesPlan } from '@plot-pm/domain/rules/plan-pr';
import { planSourceOf } from '@plot-pm/domain/rules/plan-source';
import { hostFor, readAgentSettings, readConfig, readConfigAsync, refsFor, treesFor, type BuildBoardOptions } from './board.ts';
import { agentSettingsBlock } from '@plot-pm/domain/rules/adoption';
import { choosePlanPr, unreadPrsLine, type UnreadPr } from './entry/open-prs.ts';
import { markBoardRun, readRunState, startBoardRun, STOPPED_RECORD } from './board-run.ts';
import { isSameOrigin, readJsonBody, SLUG_RE } from './http.ts';
import { ideaAvailability, lastLines, usableCommand, type IdeaState } from './idea.ts';
import { PlanMetaSchema } from '../contract/schema.ts';

/**
 * Interrogating a Draft or Design plan: `POST /api/interrogate` runs the
 * configured `Interrogate command` with a prompt asking for
 * `/challenge-the-plan <plan path>`.
 *
 * The shape is `reslice.ts`'s: slug-scoped, Draft-and-Design-only, a plot
 * agent started through the `agentRun` port and answered 202, and a
 * slug-keyed status read-back. The guards are imported from `dispatch.ts` and
 * `idea.ts`, not copied.
 *
 * Under `Plan PRs: required` a Draft plan exists only on its plan PR until
 * that PR merges — `idea/<slug>`, or a batch PR on another head — so the route
 * resolves the plan's source first: the head of the open plan PR that carries
 * it, then the default branch as fetched, then the main checkout. A PR head
 * or the default branch runs the command in a detached worktree of that tip,
 * and the prompt names the branch Phase 7b of `/challenge-the-plan` pushes the
 * round to. A host that cannot answer refuses `plan-unreadable` naming its
 * reason, never silently falling back. The worktree stays in place after the
 * run, and this module pushes nothing from it.
 *
 * The route decides nothing about the plan either. The skill writes five
 * artifacts: the verdict files, `panel.md`, the plan's `Rounds:` increment,
 * the Open Points section in the plan body, and the
 * `CHALLENGE-THE-PLAN-METADATA` block beside `Rounds:`. This module writes
 * only the prompt, the log and the state file, all outside the repository.
 */

/** The `## Plot Config` key naming the runner. REQUIRED: no script can run a panel. */
export const INTERROGATE_COMMAND_KEY = 'Interrogate command';

/**
 * Whether the route will act, and why not.
 *
 * Two conditions, in order: the localhost binding every agent-spawning route
 * shares (`ideaAvailability`), then a usable `Interrogate command`. An absent
 * key or `none` answers unavailable with a reason that names the key.
 *
 * @param host the interface the server bound to (`HOST`), verbatim
 * @param opts the board options, for reading the config key
 */
export const interrogateAvailability = async (
  host: string,
  opts: BuildBoardOptions,
): Promise<{ available: boolean; reason: string }> => {
  const binding = ideaAvailability(host);
  if (!binding.available) return binding;
  if (!usableCommand(await readConfigAsync(opts, INTERROGATE_COMMAND_KEY, ''))) {
    return {
      available: false,
      reason: `no \`${INTERROGATE_COMMAND_KEY}\` in Plot Config — interrogating a plan runs /plot-panel, which no script can do; add the key or run /plot-panel yourself`,
    };
  }
  return binding;
};

/** Where the prompt file goes: outside the repo, keyed by slug. */
export const interrogatePromptPath = (repoRoot: string, slug: string): string =>
  agentLogPath(repoRoot, 'interrogate', slug, 'prompt');

/** Where the command's output goes. Truncated on every run. */
export const interrogateLogPath = (repoRoot: string, slug: string): string =>
  agentLogPath(repoRoot, 'interrogate', slug, 'log');

/**
 * Where the run's state goes: `running <board pid>` from the start until the
 * run ends, then its code (`0`, `1`, `124` on the bound, or the board's own
 * exit code where the board stopped first).
 */
const interrogateStatePath = (repoRoot: string, slug: string): string =>
  agentLogPath(repoRoot, 'interrogate', slug, 'state');

/** Why interrogating a plan was refused. Each value names a different fix. */
export type InterrogateRefusal =
  /** No usable `Interrogate command` is configured. */
  | 'no-interrogate-command'
  /** The agent settings record an install that does not exist, so a session would refuse every script call. */
  | 'agent-settings-stale'
  /** The plan could not be found or its phase could not be read. */
  | 'plan-unreadable'
  /** The plan is past Design. */
  | 'not-a-draft'
  /** A panel for this plan is still running. */
  | 'already-running'
  /** Git does not hold the head of the plan PR that carries the plan. */
  | 'pr-head-unheld'
  /** The plan PR named `idea/<slug>` changes no plan file the slug names. */
  | 'pr-carries-no-plan'
  /** Two open PRs carry differing copies of the plan file. */
  | 'pr-copies-differ';

export interface InterrogateOptions extends BuildBoardOptions {
  /** The interface the server bound to (`HOST`), verbatim. */
  host: string;
  port: number;
}

/**
 * The plan file a slug names under `root`: the active index first, then the
 * date-prefixed file in the plan directory. The same two candidates, in the
 * same order, as `transition.ts`'s `readPhase` — but parameterized by the root
 * to read, which `readPhase` is not. `root` is `opts.repoRoot` on the fallback
 * path and a plan-PR worktree otherwise, so this cannot reuse `readPhase`
 * unmodified without widening it for every other caller, which the brief
 * forbids. The phase check and the prompt below both call this, so they name
 * one file.
 */
const resolvePlanInRoot = (opts: BuildBoardOptions, root: string, slug: string): string | null => {
  const planDir = readConfig(opts, 'Plan directory', 'docs/plans/');
  const activeDir = readConfig(opts, 'Active index', 'docs/plans/active/');

  const active = path.join(root, activeDir, `${slug}.md`);
  if (fs.existsSync(active)) return active;

  let entries: string[];
  try {
    entries = fs.readdirSync(path.join(root, planDir));
  } catch {
    return null;
  }
  const hit = entries.find((e) => e.endsWith(`${slug}.md`));
  return hit ? path.join(root, planDir, hit) : null;
};

/**
 * The plan's phase at `file`, read through `root`'s own `plot-plan-meta.sh` —
 * never `opts.repoRoot`'s, so a plan read from a worktree is parsed by the
 * copy of the parser checked out there. Null where the file cannot be found
 * or parsed.
 */
const readPhaseAt = (opts: BuildBoardOptions, root: string, file: string): string | null => {
  try {
    const answer = scriptsShell({ repoRoot: root, scriptDir: opts.scriptsDir }).planMetaSync([file], {
      maxBuffer: 8 * 1024 * 1024,
    });
    if (!answer.ok) return null;
    const line = answer.value.split('\n').map((l) => l.trim()).find(Boolean);
    if (!line) return null;
    return PlanMetaSchema.parse(JSON.parse(line)).phase || null;
  } catch {
    return null;
  }
};

/** Where the slug's plan is read from, or why it cannot be read. */
export type PlanPrLookup =
  /** An open PR carries the plan; the route reads it in a worktree at `at` (default `origin/<head>`). */
  | { kind: 'found'; head: string; at?: string; number?: number }
  /** The checkout does not hold the plan and the default branch as fetched does; the route reads it in a worktree of `origin/<branch>`. */
  | { kind: 'default'; branch: string }
  /** No open PR carries the plan. The route reads the main checkout. */
  | { kind: 'none' }
  /** The plan could not be resolved. `reason` names the refusal; absent means `plan-unreadable`. */
  | { kind: 'refused'; detail: string; reason?: 'pr-head-unheld' | 'pr-carries-no-plan' | 'pr-copies-differ' };

/** The plan files directly under the plan directory at `ref`, without index symlinks. */
const planFilesAt = async (refs: Refs, planDir: string, ref: string): Promise<string[]> => {
  const listed = await refs.listBlobs(ref, planDir);
  if (!listed.ok) return [];
  return listed.value.filter((blob) => blob.mode !== '120000' && isPlanFile(planDir, blob.path)).map((blob) => blob.path);
};

/** The blob id of `file` at `sha`, or `''` where git does not hold it. */
const blobAt = async (refs: Refs, sha: string, file: string): Promise<string> => {
  const resolved = await refs.resolve(`${sha}:${file}`);
  return resolved.ok ? resolved.value : '';
};

/**
 * Resolves where the slug's plan is read from, through the same plan-PR
 * finder `plot-approve.mjs` and `plot-needs-design.mjs` use (`choosePlanPr`,
 * which asks `planPrOf`), then `planSourceOf` chooses: the head of the open
 * plan PR that carries the plan (`idea/<slug>`, or any open PR whose head
 * changes the plan file, such as a batch PR), then the default branch as
 * fetched, then the checkout.
 *
 * Reads the local mirror only: the `Trees` handed to the finder fetches
 * nothing, so a PR head git does not hold reads as unread and the request path
 * stays off the network. A plan the default branch holds skips the merged-PR
 * trace, which only names the PR a plan already merged through.
 */
export const resolveInterrogatePlanPr = async (opts: BuildBoardOptions, slug: string): Promise<PlanPrLookup> => {
  const planDir = readConfig(opts, 'Plan directory', 'docs/plans/');
  const trees = treesFor(opts);
  const refs = refsFor(opts);
  const offline: Trees = { ...trees, fetch: async () => ({ ok: true, value: undefined }) };
  const ctx = { repoRoot: opts.repoRoot, host: hostFor(opts), refs, trees: offline };
  const head = await trees.originHead(opts.repoRoot);
  const main = head.ok && head.value.trim() !== '' ? head.value.trim() : 'main';
  const onMainFile = (await planFilesAt(refs, planDir, `origin/${main}`)).find((f) => namesPlan(slug, f)) ?? '';
  let unread: readonly UnreadPr[] = [];
  let asked: Awaited<ReturnType<typeof choosePlanPr>>;
  try {
    asked = await choosePlanPr(
      ctx,
      { slug, planDir, onMain: onMainFile !== '', ...(onMainFile !== '' ? { addition: { sha: '', secondParent: '' } } : {}) },
      main,
      onMainFile,
      (rows) => { unread = rows; },
      (detail) => new Error(detail),
    );
  } catch (err) {
    const said = ctx.host.lastRefusal()?.said ?? '';
    return { kind: 'refused', detail: `${err instanceof Error ? err.message : String(err)}${said ? ` ${said}` : ''}` };
  }
  // A merge whose PR the host could not name reads as no PR, as `undefined` does.
  const found = asked?.outcome === 'unnamed' ? undefined : asked;
  const atHead = found !== undefined && found.outcome === 'found' && found.read.at === 'head' ? found.read : undefined;
  const answer = planSourceOf({
    slug,
    inCheckout: resolvePlanInRoot(opts, opts.repoRoot, slug) !== null,
    onMainFile,
    main,
    pr: found,
    blob: atHead ? await blobAt(refs, atHead.sha, atHead.file) : '',
    rivals: found !== undefined && found.outcome === 'found'
      ? await Promise.all(found.rivals.map(async (rival) => ({ number: rival.number, blob: await blobAt(refs, rival.sha, rival.file) })))
      : [],
  });
  if (answer.outcome === 'refused') {
    const line = answer.reason === 'plan-not-found' ? unreadPrsLine(unread) : '';
    const detail = line === '' ? answer.detail : `${answer.detail}; ${line}`;
    return answer.reason === 'plan-not-found' ? { kind: 'refused', detail } : { kind: 'refused', detail, reason: answer.reason };
  }
  const { source } = answer;
  if (source.at === 'pr-head') return { kind: 'found', head: source.branch, at: source.sha, number: source.number };
  if (source.at === 'default') return { kind: 'default', branch: source.branch };
  return { kind: 'none' };
};

/**
 * The prompt handed to the runner. It names `/challenge-the-plan` and the plan,
 * and nothing else: no lenses, no commitment, no rubric. `/challenge-the-plan`
 * is the Draft-or-Design-plan caller of `/plot-panel` and supplies all four of
 * its parameters; under `PLOT_UNATTENDED=1` it runs the panel rather than the
 * interview. Naming `/plot-panel` directly supplies only the subject, and an
 * unattended panel refuses when a parameter is missing.
 *
 * Where the plan was read from a branch's tip in a detached worktree, the
 * prompt names that branch, so Phase 7b pushes the round to it. Where that
 * branch is the default branch, the prompt says so: the default branch moves
 * during a run, and Phase 7b rebases the round onto its new tip where the plan
 * file did not change.
 *
 * @param planPath the plan file, relative to the repository root
 * @param branch the branch the detached worktree was cut from; `''` for the main checkout
 * @param onDefault whether `branch` is the default branch
 */
export const composeInterrogatePrompt = (planPath: string, branch = '', onDefault = false): string =>
  [
    `/challenge-the-plan ${planPath}`,
    '',
    `Run /challenge-the-plan on the plan at ${planPath}, unattended, and follow`,
    'the skill to its end, including recording the round in the plan. Act on no',
    'verdict: approve nothing, reject nothing, and change no phase.',
    ...(branch === ''
      ? []
      : [
        '',
        `This checkout is a detached worktree of \`${branch}\`. Phase 7b pushes the`,
        `round to \`${branch}\` (also in PLOT_INTERROGATE_BRANCH), and to no other branch.`,
        ...(onDefault
          ? [`\`${branch}\` is the default branch: commit the round there and push it, rebasing`, 'it onto the new tip where the branch moved and the plan file did not.']
          : []),
      ]),
    '',
  ].join('\n');

/** What the board may say about an interrogation it started. */
export interface InterrogateStatus {
  state: IdeaState;
  /** The command's last lines on failure; empty while running and on success. */
  message: string;
  /** The full transcript. */
  log: string;
}

/**
 * Read back what an earlier POST started. Never spawns, never blocks.
 *
 * `running` holds only while the board that started the run still holds it. A
 * `running <pid>` state whose board is gone reads `failed`: the board stopped
 * before the command ended, and the command ended with it.
 */
export const interrogateStatus = (opts: BuildBoardOptions, slug: string): InterrogateStatus => {
  const log = interrogateLogPath(opts.repoRoot, slug);
  const { state, recorded } = readRunState(interrogateStatePath(opts.repoRoot, slug), log);
  if (state !== 'failed') return { state, message: '', log };
  if (recorded === STOPPED_RECORD) {
    return {
      state: 'failed',
      message: 'the interrogate command stopped without recording an exit code — see its log',
      log,
    };
  }
  let text = '';
  try {
    text = fs.readFileSync(log, 'utf8');
  } catch {
    /* the log is gone; the exit code still stands */
  }
  return {
    state: 'failed',
    message: lastLines(text) || `the interrogate command exited ${recorded}`,
    log,
  };
};

/** Where the route found the plan to read and run against. */
interface InterrogateTarget {
  /** The checkout to read the plan from, and to run the command in: `opts.repoRoot`, or a worktree of the plan PR's head. */
  root: string;
  /** The plan PR's head branch, or the default branch, where one was used; empty on the main-checkout fallback. */
  head: string;
  /** Whether `head` is the default branch. */
  onDefault: boolean;
}

/**
 * Where a slug's interrogation worktree lives: one path per slug under the
 * desk root, the same for every run and every board process.
 */
export const interrogateWorktreePath = (opts: BuildBoardOptions, slug: string): string =>
  path.join(
    deskRoot({ configured: readConfig(opts, 'Worktree root', ''), repoRoot: opts.repoRoot }),
    `.plot-interrogate-${slug}`,
  );

/**
 * Prepares a DETACHED worktree at `at` — `origin/<head>` unless the caller
 * names the plan PR's head sha — at {@link interrogateWorktreePath}.
 *
 * Reads `origin/<head>` from the local mirror and fetches nothing: the fleet
 * scan fetches every `refs/heads/*` on its own timer, and the request path
 * stays off the network (`no-network.test.ts`). A plan PR the scan has not
 * fetched yet has no `origin/<head>`, so the add fails and the caller refuses.
 *
 * Detached, so a branch checked out in another worktree (the author's
 * `/plot-idea` desk) does not refuse it, and no local `<head>` branch is
 * created, moved or reset. A tree left at the path by an earlier run is
 * removed first, with what it holds: each run reads the plan as the mirror's
 * `origin/<head>` holds it now. The caller's `already-running` guard keeps this from
 * removing the tree of a run still in progress. The new tree stays in place
 * after the run.
 *
 * @returns the worktree path on success, or null naming no further detail —
 *   the caller refuses `plan-unreadable` either way.
 */
export const prepareInterrogateWorktree = async (
  opts: BuildBoardOptions,
  slug: string,
  head: string,
  at = `origin/${head}`,
): Promise<string | null> => {
  const trees = treesFor(opts);
  const tree = interrogateWorktreePath(opts, slug);
  await trees.prune();
  if (fs.existsSync(tree)) {
    await trees.removeOnly(tree);
    if (fs.existsSync(tree)) return null;
  }
  const added = await trees.add(tree, at);
  return added.ok ? tree : null;
};

/** The facts this route reads from outside itself, injectable for test. */
export interface InterrogateDeps {
  /** Reads a `## Plot Config` key. */
  config?: (opts: BuildBoardOptions, key: string, fallback: string) => string;
  /** The plan's current phase, or null when it cannot be read. */
  phase?: (opts: BuildBoardOptions, slug: string) => string | null;
  /** The slug's open plan PR, or why none was used. */
  resolvePlanPr?: (opts: BuildBoardOptions, slug: string) => Promise<PlanPrLookup>;
  /** Builds the worktree a found plan PR, or the default branch, is read and run from. */
  prepareWorktree?: (opts: BuildBoardOptions, slug: string, head: string, at?: string) => Promise<string | null>;
}

/**
 * Handle `POST /api/interrogate` with body `{ slug }`: refuse, or write the
 * prompt and start the configured command through the `agentRun` port,
 * answering 202.
 *
 * Refusals, each with a `detail` sentence:
 *
 * | status | reason | when |
 * |---|---|---|
 * | 403 | — | the request is cross-origin |
 * | 409 | `no-interrogate-command` | the key is absent or `none` |
 * | 409 | `agent-settings-stale` | the agent settings record an install that no longer exists |
 * | 409 | `plan-unreadable` | the plan or its phase cannot be read |
 * | 409 | `pr-head-unheld` | git does not hold the head of the plan PR |
 * | 409 | `pr-carries-no-plan` | `idea/<slug>`'s PR changes no plan file of the slug |
 * | 409 | `pr-copies-differ` | two open PRs carry differing copies of the plan |
 * | 409 | `not-a-draft` | the plan is past Design |
 * | 409 | `already-running` | a panel for this slug is still running |
 *
 * The localhost binding is enforced in the router for every write route
 * (`write-gate.ts`); {@link interrogateAvailability} answers it for the button.
 */
export const handleInterrogate = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: InterrogateOptions,
  deps: InterrogateDeps = {},
): Promise<void> => {
  const readCfg = deps.config ?? readConfig;
  const resolvePlanPr = deps.resolvePlanPr ?? resolveInterrogatePlanPr;
  const prepareWorktree = deps.prepareWorktree ?? prepareInterrogateWorktree;
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const refuse = (reason: InterrogateRefusal, slug: string, detail: string) =>
    json(409, { ok: false, slug, reason, detail });

  if (!isSameOrigin(req, opts.port)) {
    json(403, { error: 'cross-origin request refused' });
    return;
  }

  let body: unknown;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    json(400, { error: err instanceof Error ? err.message : String(err) });
    return;
  }

  // The slug is the whole request; the plan text comes from disk.
  const slug = (body as { slug?: unknown })?.slug;
  if (typeof slug !== 'string' || !SLUG_RE.test(slug)) {
    json(400, { error: 'slug must be a plan slug' });
    return;
  }

  const usable = usableCommand(readCfg(opts, INTERROGATE_COMMAND_KEY, ''));
  if (!usable) {
    refuse(
      'no-interrogate-command',
      slug,
      `no \`${INTERROGATE_COMMAND_KEY}\` in Plot Config — interrogating a plan runs /plot-panel, which no script can do; add the key or run /plot-panel yourself`,
    );
    return;
  }

  // Read on every request, so an install removed after the page loaded refuses here.
  const stale = agentSettingsBlock(await readAgentSettings(opts));
  if (stale !== '') {
    refuse('agent-settings-stale', slug, stale);
    return;
  }

  // One panel per plan: two panels writing one subject directory interleave
  // their verdict files, and the moderator reads a mixture. Keyed by slug and
  // `opts.repoRoot` alone — a run resolving to a worktree still shares one
  // log and state path with a run resolving to the main checkout, so a second
  // POST while the first is still choosing its root is still caught.
  if (interrogateStatus(opts, slug).state === 'running') {
    refuse(
      'already-running',
      slug,
      `a panel for \`${slug}\` is already running — wait for it to finish; see ${interrogateLogPath(opts.repoRoot, slug)}`,
    );
    return;
  }

  // THE PLAN PR'S HEAD IS THE SOURCE, NOT THE MAIN CHECKOUT. A Draft plan
  // under `Plan PRs: required` exists only on `idea/<slug>` until that PR
  // merges — the main checkout cannot hold it. Absent is not false: a host
  // that cannot answer refuses here, naming its reason, rather than being
  // read as "no plan PR" and falling back to a stale or missing file.
  const lookup = await resolvePlanPr(opts, slug);
  if (lookup.kind === 'refused') {
    refuse(lookup.reason ?? 'plan-unreadable', slug, lookup.detail);
    return;
  }
  let target: InterrogateTarget;
  if (lookup.kind === 'found') {
    const at = lookup.at ?? `origin/${lookup.head}`;
    const tree = await prepareWorktree(opts, slug, lookup.head, at);
    if (tree === null) {
      refuse(
        'plan-unreadable',
        slug,
        `plan \`${slug}\`'s PR branch '${lookup.head}' could not be checked out into a worktree from \`${at}\` — if the PR is new, the next fleet scan fetches it; refusing rather than interrogating a plan that could not be read from its own branch`,
      );
      return;
    }
    target = { root: tree, head: lookup.head, onDefault: false };
  } else if (lookup.kind === 'default') {
    const tree = await prepareWorktree(opts, slug, lookup.branch);
    if (tree === null) {
      refuse(
        'plan-unreadable',
        slug,
        `plan \`${slug}\` is on \`origin/${lookup.branch}\`, and \`origin/${lookup.branch}\` could not be checked out into a worktree — refusing rather than interrogating a plan that could not be read`,
      );
      return;
    }
    target = { root: tree, head: lookup.branch, onDefault: true };
  } else {
    target = { root: opts.repoRoot, head: '', onDefault: false };
  }

  // The phase read and the prompt below both resolve the plan through
  // `target.root` — never a mix of the worktree for one and the main checkout
  // for the other. `deps.phase` overrides the whole lookup (file + phase)
  // only on the fallback root, matching its existing test contract.
  const readPh = deps.phase !== undefined && target.head === ''
    ? deps.phase
    : (o: BuildBoardOptions, s: string): string | null => {
      const file = resolvePlanInRoot(o, target.root, s);
      return file === null ? null : readPhaseAt(o, target.root, file);
    };

  const phase = readPh(opts, slug);
  if (phase === null) {
    refuse(
      'plan-unreadable',
      slug,
      `plan \`${slug}\` could not be found or its phase could not be read — refusing rather than interrogating a plan whose state is unknown`,
    );
    return;
  }
  if (phase !== 'draft' && phase !== 'design') {
    refuse(
      'not-a-draft',
      slug,
      `plan \`${slug}\` is ${phase}, past Design — a panel on a plan past Design changes nothing the lifecycle reads`,
    );
    return;
  }

  const planFile = resolvePlanInRoot(opts, target.root, slug);
  if (!planFile) {
    refuse(
      'plan-unreadable',
      slug,
      `plan \`${slug}\` could not be resolved to a file — refusing rather than interrogating a plan that is not there`,
    );
    return;
  }

  const prompt = composeInterrogatePrompt(path.relative(target.root, planFile), target.head, target.onDefault);
  const promptPath = interrogatePromptPath(opts.repoRoot, slug);
  try {
    fs.mkdirSync(path.dirname(promptPath), { recursive: true });
    fs.writeFileSync(promptPath, prompt, 'utf8');
  } catch (err) {
    json(500, {
      error: `cannot write ${promptPath}: ${err instanceof Error ? err.message : String(err)}`,
    });
    return;
  }

  const log = interrogateLogPath(opts.repoRoot, slug);
  const statePath = interrogateStatePath(opts.repoRoot, slug);
  try {
    // Truncated, not appended — this log is read back AS the answer. Created
    // and marked BEFORE the 202, so a second POST reads this run as running.
    fs.rmSync(statePath, { force: true });
    fs.writeFileSync(log, '', 'utf8');
    markBoardRun(statePath, log);
  } catch (err) {
    json(500, { error: `cannot open ${log}: ${err instanceof Error ? err.message : String(err)}` });
    return;
  }

  // THROUGH THE `agentRun` PORT, in the board's process group; the run is not
  // awaited before the 202. `Interrogate command` is a shell fragment, and
  // nothing from the request is interpolated into it: the prompt travels as a
  // file, its path as one argument and in the environment. `tree` is the
  // worktree a found plan PR resolved to, or `opts.repoRoot` on the fallback
  // — never the other way around, so `/challenge-the-plan` edits the plan
  // where it was read.
  await startBoardRun(opts, {
    role: 'interrogate',
    fragmentKey: INTERROGATE_COMMAND_KEY,
    readCfg,
    tree: target.root,
    prompt: `Read ${promptPath} and follow it.`,
    env: {
      PLOT_UNATTENDED: '1',
      PLOT_INTERROGATE_PROMPT: promptPath,
      PLOT_PLAN_SLUG: slug,
      ...(target.head === '' ? {} : { PLOT_INTERROGATE_BRANCH: target.head }),
    },
    logFile: log,
    statePath,
    detached: { alsoState: [] },
  });

  json(202, { ok: true, slug, prompt: promptPath, log });
};
