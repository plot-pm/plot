import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { agentLogDir, agentLogPath } from './agent-log.ts';
import { execFileSync } from 'node:child_process';
import {
  collectStoryCards, configFor, defaultBranchOf, readAgentSettings, readConfig, readConfigAsync, refsFor, scriptsFor,
  type BuildBoardOptions,
} from './board.ts';
import { agentSettingsBlock } from '@plot-pm/domain/rules/adoption';
import { jiraProjectsOf, planAnswersTicket, repoIssuePrefixOf, STORY_SLUG_PATTERN, storyIsLive, type StoryIssueContext } from '@plot-pm/domain';
import { refFilesFs, TRACKER_PROJECT_KEY_SCHEMES } from '@plot-pm/domain/adapters';
import type { Known, Ref } from '@plot-pm/domain/entities/card-facts';
import { ticketStoriesOf } from './story-facts.ts';
import { markBoardRun, readRunState, startBoardRun } from './board-run.ts';
import { isSameOrigin, readJsonBody } from './http.ts';
import { localCapability } from './controllers/caller.ts';
import { defaultPlanMetas } from './default-plans.ts';
import { deliveryReadings } from './delivery-readings.ts';

/**
 * Turning an issue into a plan — the row's one action, and the board's FOURTH
 * state-changing route.
 *
 * **It creates a Draft, and that is the whole design rather than a detail.**
 * The row exists because an issue is *not a plan in an earlier state, it is a
 * signal that has not become one yet*, and the decision it asks for is **is
 * this worth planning?** — not *do it*. An action that produced anything past
 * Draft would answer a question the operator has not been asked, which is the
 * one thing the row was built to avoid. So this route reaches `/plot-idea` and
 * stops there; approving stays a separate, deliberate click on the card that
 * appears.
 *
 * **Nothing is written to the tracker. Ever.** No comment, no label, no state
 * change, no close-on-merge. Plot reads the tracker and never writes to it —
 * the plan's own `Issue: #<n>` reference IS the record, one-directional and
 * living in the plan. This module therefore uses exactly one host op,
 * `issue-view`, and it reads. (The manifesto's rule stated as a mechanism: a
 * copy of tracker state ages into a lie, so there is no copy.)
 *
 * **The reference is what makes the row disappear.** `fleet.ts` filters the
 * inbox by the `Issue:` field every plan file carries, so a created plan that
 * omits it leaves the row standing beside the plan that answered it — the exact
 * failure `an-issue-is-a-signal` exists to remove. The prompt therefore states
 * that field as a requirement rather than as a suggestion; see
 * {@link composeIdeaPrompt}.
 *
 * ## The shape is borrowed, not invented
 *
 * The guards are IMPORTED from `dispatch.ts` — availability, the same-origin
 * check, the bounded body reader — for the reason `approve.ts` and
 * `continue.ts` both state: a second copy of a security decision is a second
 * place for it to be weakened. This is the same class of endpoint as those
 * three (it spawns a process on the machine the board runs on), so it is
 * deliberately the same shape and not a fourth one.
 */

/**
 * How the board runs `/plot-idea`. The FOURTH agent-runner key, and a member of
 * an existing family rather than a new mechanism.
 *
 * REQUIRED, unlike `Approve command` — and the asymmetry is the same one that
 * separates `/api/approve` from `/api/continue`. Approving has a script:
 * `plot-approve.sh` performs the mechanical half (merge, flip the phase, fill
 * the record) and refuses everything needing a reader, so the board can fall
 * back to it. Creating a plan has no such script and cannot have one. Every
 * step of `/plot-idea` is judgement — the two ceremony questions, the
 * triage, the slug, the Type, the template — and no script in this repo
 * invokes a skill, because bash cannot reach one at all.
 *
 * So an absent key is a REFUSAL that names itself, never a silent no-op. A
 * board that accepted the click and did nothing would be this repo's recurring
 * defect (an unobserved thing reported as an observed one) wearing a button.
 */
export const IDEA_COMMAND_KEY = 'Idea command';

/**
 * Where the problem statement is written inside the repo, and why it is a FILE.
 *
 * **This is a safety property, not a convenience** — the same one
 * `continue.ts` documents for `.plot-worker.continue.md`. `Idea command` is a
 * shell FRAGMENT run through `sh -c`, so anything interpolated into it is shell
 * source. An issue body is free text written by whoever can file an issue,
 * which on a public tracker is anyone at all; a single `"; rm -rf ~` in it
 * would execute. Writing the statement to a file and naming that file in the
 * ENVIRONMENT means no part of an issue ever becomes a shell word, whatever it
 * contains.
 *
 * Keyed by issue number so two clicks on two rows cannot overwrite each other's
 * statement, and so the file left behind says which issue it was for.
 */
  // OUTSIDE THE REPO, beside the log and the state this command already keeps
  // there — see {@link agentLogDir} for the measurement that put them there.
export function ideaPromptPath(repoRoot: string, number: number): string {
  return agentLogPath(repoRoot, 'idea-issue', number, 'prompt');
}

/** The environment variable naming that file, beside `PLOT_CONTINUATION`. */
export const IDEA_PROMPT_ENV = 'PLOT_IDEA_PROMPT';

/** Where the command's own words go — the neighbourhood `approve` established. */
export function ideaLogPath(repoRoot: string, number: number): string {
  return agentLogPath(repoRoot, 'idea-issue', number, 'log');
}

/** Where the outcome is recorded, so a later GET can read it back. */
function ideaStatePath(repoRoot: string, number: number): string {
  return agentLogPath(repoRoot, 'idea-issue', number, 'state');
}

/**
 * How much of an issue body to carry into the prompt, in characters.
 *
 * A well-written issue is exactly what `/plot-idea` wants — Manifesto Principle
 * 11 names a free-form brain dump as its PREFERRED input — so this is generous
 * where {@link ANSWER_MAX}'s sibling is strict. It is bounded all the same: an
 * issue with a megabyte of pasted logs would fill the agent's context before it
 * read the instruction, and the truncation is STATED in the prompt so the agent
 * knows to open the issue itself rather than planning against a fragment.
 */
export const BODY_MAX = 32 * 1024;

/** Why creating a plan was refused — each sends the reader somewhere different. */
export type IdeaRefusal =
  /** No `Idea command` is configured, so no agent can be started. */
  | 'no-idea-command'
  /** The agent settings record an install that does not exist, so a session would refuse every script call. */
  | 'agent-settings-stale'
  /** This host has no issue read at all (Bitbucket) — see `plot-host.sh` exit 4. */
  | 'tracker-unsupported'
  /** The issue could not be read. NOT the same as "it has no body". */
  | 'issue-unreadable'
  /** A plan already references this issue — the row is answered already. */
  | 'already-planned'
  /** The stories that answer this issue could not be read from the default branch. */
  | 'stories-unread'
  /** Two or more live stories answer this issue; the request cannot say which gets the plan. */
  | 'linked-from-many-stories';

export interface IdeaOptions extends BuildBoardOptions {
  /** The interface the server bound to (`HOST`), verbatim. */
  host: string;
  port: number;
}

/**
 * Whether the route will act, and why not — the answer the button needs BEFORE
 * it is clicked, for the reason `dispatchAvailability` exists.
 *
 * Its own function rather than a re-export of `dispatchAvailability`, which is
 * the lesson `approve.ts` records: today all four capabilities answer the same
 * binding question, and one flag for several capabilities is precisely how they
 * diverge without anyone noticing.
 *
 * Over a non-localhost binding this is unavailable, and that is CORRECT rather
 * than a gap: creating a plan spawns an agent that writes to this disk, and a
 * Tailscale address is deliberately not localhost. The phone that reads the
 * board does not plan from it.
 */
export function ideaAvailability(host: string): { available: boolean; reason: string } {
  return localCapability(host, 'turning an issue into a plan', 'the repo');
}

/**
 * The runnable command, or "" — the ONE place the `none` sentinel is honoured.
 *
 * `none` is the repo's established answer for *asked, and we do this by hand*
 * (`Worker command: none`, `Implementation home: none`). It is a DELIBERATE
 * absence, distinct from a missing key, and it must never be RUN — which is
 * exactly what a bare emptiness check would do, spawning `none: command not
 * found` and logging that as the reason a plan does not exist.
 *
 * A pure function of the string so the route and the test agree by
 * construction rather than by both remembering the sentinel.
 */
export { usableCommand } from './usable-command.ts';
import { usableCommand } from './usable-command.ts';

/** Read the configured command, or "" — the one place that key is looked up. */
export function ideaCommand(opts: BuildBoardOptions): string {
  return usableCommand(readConfig(opts, IDEA_COMMAND_KEY, ''));
}

/** One issue, as the host reports it. */
export interface IssueDetail {
  number: number;
  title: string;
  body: string;
  url: string;
}

/**
 * Read ONE issue from the host, body included.
 *
 * Per click, never per refresh — the cost note the plan attached to this
 * feature. `issue-list` runs on the 60 s PR timer and deliberately omits
 * bodies; this asks for exactly the one issue a human just pointed at, at a
 * cadence no timer sets.
 *
 * Rejects where the host call itself rejects, so a caller never waits on an
 * answer that cannot come.
 *
 * Rejects with `code` preserved so the caller can keep exit 4 (this host cannot
 * be asked) apart from every other failure — the same split `refreshIssues`
 * makes, and the reason the codes were reused.
 */
export function readIssue(
  opts: BuildBoardOptions,
  number: number,
): Promise<IssueDetail> {
  return new Promise((resolve, reject) => {
    void scriptsFor(opts)
      .hostSaid(['issue-view', String(number)], { maxBuffer: 8 * 1024 * 1024 })
      .then((said) => {
        if (said.answer !== 'answered') {
          // THE WORD, not the number. `unaskable` is a host with no tracker at
          // all and `failed` is an attempt that broke; the caller reads which,
          // and the sentence the host wrote travels either way.
          const e = new Error(said.said) as Error & { unaskable?: boolean };
          e.unaskable = said.answer === 'unaskable';
          reject(e);
          return;
        }
        const stdout = said.stdout;
        try {
          const raw = JSON.parse(stdout) as Partial<IssueDetail>;
          resolve({
            number: typeof raw.number === 'number' ? raw.number : number,
            title: raw.title ?? '',
            body: raw.body ?? '',
            url: raw.url ?? '',
          });
        } catch {
          // A parse failure is a FAILURE, never an empty issue. Planning
          // against a body the adapter did not actually return is the shape of
          // error this repo keeps removing.
          reject(new Error('the host returned something that is not an issue'));
        }
      }, reject);
  });
}

/**
 * The prompt handed to `/plot-idea`: the issue as a problem statement, plus the
 * three facts that would otherwise go unstated and silently produce nothing.
 *
 * **The issue is QUOTED, never summarised.** `/plot-idea` takes a free-form
 * brain dump as its preferred input, and a well-written issue already is one —
 * this repo's own #226-#228 carried request counts, timings, file paths and
 * line numbers. Summarising here would put a lossy copy between the operator's
 * words and the plan, which is the same mistake as mirroring tracker state one
 * layer up.
 *
 * Three instructions ride with it, and each answers a measured failure:
 *
 * 1. **`Issue: #<n>` in the Status block.** The field `fleet.ts` reads to make
 *    the row disappear. Stated as a requirement because a plan that omits it
 *    leaves its own signal sitting in the inbox — the failure this plan exists
 *    to remove, reintroduced by the thing that was supposed to fix it.
 *
 * 2. **The Type, given rather than asked.** `/plot-idea` unattended STOPS
 *    without one and writes no plan file — deliberately, since Type drives
 *    release notes and the version bump and inferring it from a title is the
 *    one thing that skill forbids. A click that produced nothing and exited 0
 *    is the silent failure `docs/unattended.md` was written about. So the
 *    caller states it, and the board says which one it stated.
 *
 * 3. **Draft, and stop.** Named twice — here and in the route's contract —
 *    because it is the property the whole row rests on.
 */
export function composeIdeaPrompt(input: {
  issue: IssueDetail;
  slug: string;
  type: string;
  truncated: boolean;
  /** The live story the plan belongs to; absent creates the plan outside any story. */
  story?: string;
}): string {
  const { issue, slug, type, truncated, story } = input;
  const parts: string[] = [];

  parts.push(
    `/plot-idea ${slug}: ${issue.title || `issue #${issue.number}`}`,
    '',
    `Type: ${type}`,
    ...(story === undefined ? [] : [`Story: ${story}`]),
    '',
    'This plan comes from a tracker issue somebody decided was worth planning.',
    'The issue below is the problem statement — read it as the brain dump',
    '`/plot-idea` prefers, not as a specification to copy into the plan.',
    '',
  );

  parts.push(
    '## Two things this plan must do',
    '',
    // The load-bearing instruction. See the header.
    `1. Record \`- **Issue:** #${issue.number}\` in the plan's \`## Status\` block.`,
    '   That field is how the board knows this signal has become a plan; without',
    '   it the issue stays in the inbox beside the plan that answered it.',
    '2. Stop at **Draft**. Do not approve it, and do not start implementing it —',
    '   whether this is worth doing is the decision the reader makes next, and',
    '   creating anything past Draft would make it for them.',
    '',
    'Write nothing to the tracker: no comment, no label, no state change. The',
    "plan's `Issue:` reference is the only link, and it points one way.",
    '',
  );

  parts.push(
    `## Issue #${issue.number}${issue.url ? ` — ${issue.url}` : ''}`,
    '',
    `**${issue.title}**`,
    '',
    issue.body.trim() || '_The issue has no body — its title is the whole of it._',
    '',
  );

  if (truncated) {
    parts.push(
      `_This issue's body was truncated at ${BODY_MAX} characters. Read the whole_`,
      '_issue on the tracker before deciding anything that turns on its detail._',
      '',
    );
  }

  return parts.join('\n');
}

/**
 * A plan slug proposed from the issue, and deliberately the SAME string the row
 * already shows.
 *
 * The row renders `inferredPlanName(title)` in the plan track, and a click that
 * produced a differently-named plan would make the row a liar about its own
 * action. `/plot-idea` may still choose otherwise — it has the whole problem
 * statement and this has six words of a title — and that is fine: this is the
 * proposal the operator saw, not a decision.
 *
 * Kept in the SERVER rather than imported from the component for the reason
 * `briefPathFor` states about its own duplication: a server module reaching
 * into `app/` to share a slug function would couple the route to the renderer.
 * They agree by construction instead — both truncate to six words — and the
 * unit test asserts the two produce the same string, so a drift fails loudly.
 */
export function slugFromTitle(title: string, number: number): string {
  const slug = title
    .toLowerCase()
    .replace(/^[a-z0-9 ]{1,20}:\s*/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const words = slug.split('-').filter(Boolean).slice(0, 6).join('-');
  // A title with nothing sluggable still needs a name, and the issue number is
  // the one fact that is always there and always unique.
  return words || `issue-${number}`;
}

/**
 * What the board may say about a plan it asked for — the same four states
 * `ApproveState` carries, for the same reason.
 *
 * `unknown` is not a degraded `failed`: nothing has been attempted for that
 * issue, and painting a message on a row whose button was never pressed would
 * be the board asserting something it does not know.
 */
export type IdeaState = 'unknown' | 'running' | 'done' | 'failed';

export interface IdeaStatus {
  state: IdeaState;
  /** The command's own last words — empty while running and on success. */
  message: string;
  /** Where the full transcript is, for anything the row cannot hold. */
  log: string;
}

/**
 * The tail of the log, as a message for a row. The same bound and the same
 * reasoning as `approve.ts`'s — the last lines, because a command that explains
 * itself does so on the way out.
 *
 * Its own copy rather than an import across modules that do not otherwise know
 * each other; four lines, and the alternative is a shared util nobody owns.
 */
export function lastLines(text: string, max = 3, maxChars = 400): string {
  const lines = text.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '');
  const tail = lines.slice(-max).join('\n');
  return tail.length > maxChars ? `…${tail.slice(-maxChars)}` : tail;
}

/** Read back what an earlier POST started. Never spawns, never blocks. */
export function ideaStatus(opts: BuildBoardOptions, number: number): IdeaStatus {
  const log = ideaLogPath(opts.repoRoot, number);
  const statePath = ideaStatePath(opts.repoRoot, number);
  const { state, recorded } = readRunState(statePath, log);
  if (state !== 'failed') return { state, message: '', log };
  let text = '';
  try {
    text = fs.readFileSync(log, 'utf8');
  } catch {
    /* the log is gone; the exit code still stands */
  }
  return {
    state: 'failed',
    message: lastLines(text) || `the idea command exited ${recorded}`,
    log,
  };
}

/**
 * The issue numbers every plan at `origin/<default>` — plus every open draft
 * plan — references, except a plan `planAnswersTicket` counts as answering
 * nothing (`rejected`, `superseded`), read through the same {@link defaultPlanMetas} every
 * other plan-naming caller reads.
 *
 * There `ticketPlansOf` filters a list on a timer; here it is a PRECONDITION
 * on a write. A second click on a row the board has not yet refreshed away
 * would otherwise start a second `/plot-idea` for an issue that already has a
 * plan — including one still in Draft or Design, not yet merged to the
 * default branch, which `defaultPlanMetas`'s draft-plan read now also
 * covers — and two plans answering one signal is worse than the row that
 * prompted them.
 *
 * Null on any failure, and the caller then REFUSES rather than proceeding. That
 * is the opposite of `refreshIssues`'s choice, deliberately: reporting an
 * unfiltered list is a display error that a refresh corrects, while spawning an
 * agent on an unchecked precondition writes a plan file nobody asked for.
 */
export async function referencedIssues(
  opts: BuildBoardOptions,
): Promise<Set<number> | null> {
  const metas = await defaultPlanMetas(opts);
  if (metas === null) return null;
  const referenced = new Set<number>();
  for (const meta of metas) {
    // A rejected or superseded plan answers nothing: the rule the ticket card reads.
    if (!planAnswersTicket(meta.phase)) continue;
    for (const n of meta.issues ?? []) referenced.add(typeof n === 'string' ? Number(n) : n);
  }
  return referenced;
}

/**
 * The detached worktree `/plot-idea` runs in, cut fresh from `origin/<default>`
 * (HEAD where no remote is there) under the agent log directory, so the branch
 * `/plot-idea` checks out never moves the board's own checkout. A `repoRoot`
 * that is no git repository is returned as it is: it has no checkout to move.
 *
 * @param opts - the board's repo root.
 * @param name - the worktree's directory name, unique per request target.
 * @returns the worktree's path.
 * @throws where the worktree could not be made; the caller refuses rather than
 *   running in the board's checkout.
 */
export const prepareIdeaTree = (opts: BuildBoardOptions, name: string): string => {
  // THE DEFAULT BRANCH by the chain `board.ts` already settled on — configured
  // `Main branch` first, then origin's symbolic ref, then `main`. Not
  // `origin/HEAD` directly: that ref is unset in a fresh clone, and not
  // `plot-host.sh default-branch`, which shells out to `gh repo view`. The ref
  // files answer first; git answers where they cannot.
  const configured = readConfig(opts, 'Main branch', '');
  const fromFiles = configured ? undefined : refFilesFs(opts.repoRoot).defaultBranch();
  const base = configured || (fromFiles?.ok ? fromFiles.value : '') || (() => {
    try {
      return execFileSync('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'],
        { cwd: opts.repoRoot, encoding: 'utf8' }).trim().replace(/^origin\//, '') || 'main';
    } catch { return 'main'; }
  })();

  // ONLY WHERE THERE IS A WORKTREE TO MOVE. `git worktree add` needs a git
  // repository; a caller whose repoRoot is a plain directory — every unit test
  // here builds one — has no checkout for `/plot-idea` to displace, so there is
  // nothing to protect it from. Spawning in place is then correct rather than
  // a fallback, and the distinction is measurable: `rev-parse --git-dir`
  // answers it without a network or a remote.
  const isGitRepo = (() => {
    try {
      execFileSync('git', ['rev-parse', '--git-dir'],
        { cwd: opts.repoRoot, stdio: 'ignore' });
      return true;
    } catch { return false; }
  })();

  const ideaTree = isGitRepo
    ? path.join(agentLogDir(opts.repoRoot), name)
    : opts.repoRoot;
  if (isGitRepo) {
    // Detached, so the tree holds no branch of its own — `/plot-idea` creates
    // and checks out `idea/<slug>` here, and a detached start leaves it free to.
    fs.rmSync(ideaTree, { recursive: true, force: true });
    execFileSync('git', ['worktree', 'prune'], { cwd: opts.repoRoot });
    // `origin/<base>` where the remote is there, HEAD otherwise. A repo with no
    // remote is an ordinary case — a fresh `git init`, an offline clone — and
    // `origin/main` is simply an invalid reference there, not a signal of
    // trouble. HEAD gives the new tree the same commit the board is already
    // serving, which is what `origin/<base>` approximates when a remote exists.
    const start = (() => {
      try {
        execFileSync('git', ['rev-parse', '--verify', `origin/${base}`],
          { cwd: opts.repoRoot, stdio: 'ignore' });
        return `origin/${base}`;
      } catch { return 'HEAD'; }
    })();
    execFileSync('git', ['worktree', 'add', '--detach', ideaTree, start], {
      cwd: opts.repoRoot,
      stdio: 'ignore',
    });
  }
  return ideaTree;
};

/**
 * The stories that answer one issue, read from `origin/<default>` at call time:
 * the stories whose `issue:` names it and the stories named by a plan that
 * references it, through the same index `Board.ticketStories` carries.
 *
 * @param opts - the board's repo root and scripts directory.
 * @param number - the issue number.
 * @returns the story refs; `unknown` where the default branch's stories or the
 *   plans could not be read, or a story's `issue:` could not be decided.
 */
export const storiesOfIssue = async (
  opts: BuildBoardOptions, number: number,
): Promise<Known<readonly Ref[]>> => {
  const refs = refsFor(opts);
  const [storyDir, defaultBranch, tracker, ticketPrefixes, metas] = await Promise.all([
    readConfigAsync(opts, 'Story directory', 'docs/stories/'),
    defaultBranchOf(opts, refs),
    configFor(opts).config('Tracker', ''),
    readConfigAsync(opts, 'Ticket prefixes', ''),
    defaultPlanMetas(opts),
  ]);
  if (metas === null) return { unknown: 'failed' };
  const issueContext: StoryIssueContext = {
    issuePrefix: repoIssuePrefixOf(deliveryReadings().branchUrlBase(opts)),
    jiraProjects: tracker.ok ? jiraProjectsOf(tracker.value, TRACKER_PROJECT_KEY_SCHEMES, ticketPrefixes) : [],
  };
  const ref = `origin/${defaultBranch}`;
  const [live, archived] = await Promise.all([
    collectStoryCards(opts.repoRoot, storyDir, metas, false, ref, refs),
    collectStoryCards(opts.repoRoot, storyDir, metas, true, ref, refs),
  ]);
  const index = ticketStoriesOf(
    [...live.stories, ...archived.stories], live.refRead && archived.refRead, metas, issueContext,
  );
  if ('unknown' in index) return index;
  return { value: index.value[String(number)] ?? [] };
};

/** The facts this route reads from outside itself, injectable for test. */
export interface IdeaDeps {
  /** The stories that answer one issue, read from the default branch. */
  stories?: (opts: BuildBoardOptions, number: number) => Promise<Known<readonly Ref[]>>;
  /** The configured `Idea command`. */
  config?: (opts: BuildBoardOptions, key: string, fallback: string) => string;
  /** The host's account of one issue. */
  issue?: (opts: BuildBoardOptions, number: number) => Promise<IssueDetail>;
  /** Which issues the plan estate already answers. */
  referenced?: (opts: BuildBoardOptions) => Promise<Set<number> | null>;
}

/**
 * Handle `POST /api/idea` — refuse, or write the problem statement and spawn
 * `/plot-idea` on it.
 *
 * Detached and answered 202 immediately, for the reason `/api/approve`
 * documents: this server is single-threaded, and awaiting an agent would freeze
 * every viewer's board for the length of somebody else's click. The outcome is
 * read back from `GET /api/idea/<number>` — and the ROW DISAPPEARING is the
 * real confirmation, derived from git on the next refresh rather than asserted
 * from this reply.
 *
 * ## What it refuses, and why each refusal exists
 *
 * | refusal | because |
 * |---|---|
 * | not localhost | it spawns an agent that writes to this disk |
 * | cross-origin | any page can POST to localhost; the binding cannot cover that |
 * | `tracker-unsupported` | a host with no issue read cannot answer, and an action that cannot work must not be offered |
 * | `issue-unreadable` | an outage is not an answer — planning against a body nobody returned is the failure this repo keeps removing |
 * | `no-idea-command` | no script can do `/plot-idea`'s job; accepting the click and doing nothing is the silent failure |
 * | `agent-settings-stale` | the agent settings record an install that no longer exists, so the session refuses every script call and stops; the same reading disables the button |
 * | `already-planned` | two plans answering one signal is worse than the row |
 */
export async function handleIdea(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: IdeaOptions,
  deps: IdeaDeps = {},
): Promise<void> {
  const readCfg = deps.config ?? readConfig;
  const readOne = deps.issue ?? readIssue;
  const readReferenced = deps.referenced ?? referencedIssues;
  const readStories = deps.stories ?? storiesOfIssue;
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const refuse = (status: number, reason: IdeaRefusal, number: number, detail: string) =>
    json(status, { ok: false, number, reason, detail });

  // The same-origin gate, imported rather than reimplemented. The loopback gate
  // that used to sit above it is enforced in the router for every write route at
  // once — see `write-gate.ts`, and the note in `handleDispatch` for why one
  // surviving copy would have made the named opt-in mean different things on
  // different routes.
  //
  // `ideaAvailability` still answers this control's capability flag, which is
  // the question the BUTTON asks before it is clicked.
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

  // THE NUMBER IS THE WHOLE REQUEST. The title, the body and the URL are read
  // from the host by this server — never taken from the caller — so no text a
  // page supplies can become the problem statement an agent acts on. The same
  // rule `handleContinue` follows with the branch: the request names a record,
  // it does not carry one.
  const raw = (body as { number?: unknown })?.number;
  const number = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(number) || number <= 0) {
    json(400, { error: 'number must be a positive issue number' });
    return;
  }

  // The Type, which the caller states because `/plot-idea` unattended stops
  // without one. Bounded to the four the skill defines rather than passed
  // through: an unrecognised Type would reach the plan file and drive a wrong
  // version bump, and the skill explicitly forbids inferring it.
  const typeRaw = (body as { type?: unknown })?.type;
  const type = typeof typeRaw === 'string' ? typeRaw : 'feature';
  if (!['feature', 'bug', 'docs', 'infra'].includes(type)) {
    json(400, { error: 'type must be feature, bug, docs or infra' });
    return;
  }

  // ASKED BEFORE ANYTHING IS READ OR WRITTEN. A repo with no runner cannot act
  // on this click at all, and finding that out after fetching an issue would
  // spend a host call to reach the same refusal.
  const usable = usableCommand(readCfg(opts, IDEA_COMMAND_KEY, ''));
  if (!usable) {
    refuse(
      409,
      'no-idea-command',
      number,
      `no \`${IDEA_COMMAND_KEY}\` in Plot Config — creating a plan runs the /plot-idea SKILL, which no script can do; add the key or run /plot-idea yourself`,
    );
    return;
  }

  // Read on every request, so an install removed after the page loaded refuses here.
  const stale = agentSettingsBlock(await readAgentSettings(opts));
  if (stale !== '') {
    refuse(409, 'agent-settings-stale', number, stale);
    return;
  }

  // ALREADY ANSWERED? Checked before the host call, because it needs no network
  // and a row the board has not yet refreshed away is the likeliest second
  // click.
  const referenced = await readReferenced(opts);
  if (referenced === null) {
    refuse(
      409,
      'already-planned',
      number,
      'the plans could not be read, so whether this issue already has one is unknown — refusing rather than risking a second plan for one signal',
    );
    return;
  }
  if (referenced.has(number)) {
    refuse(
      409,
      'already-planned',
      number,
      `a plan already references #${number} — the row is answered and will go on the next refresh`,
    );
    return;
  }

  // THE STORIES, RE-DERIVED FROM THE DEFAULT BRANCH AT CLICK TIME. The request
  // carries only the number, so the card the person saw cannot vouch for them:
  // an index that could not be built refuses rather than reading as *no story*.
  const stories = await readStories(opts, number);
  if ('unknown' in stories) {
    refuse(
      409,
      'stories-unread',
      number,
      `the stories that answer #${number} could not be read from the default branch — refusing rather than creating a plan that may belong in one`,
    );
    return;
  }
  const liveStories = stories.value.filter(
    (r): r is Extract<Ref, { kind: 'story' }> => r.kind === 'story' && storyIsLive(r),
  );
  if (liveStories.length > 1) {
    refuse(
      409,
      'linked-from-many-stories',
      number,
      `#${number} is linked from ${liveStories.length} stories (${liveStories.map((r) => r.slug).join(', ')}) — create the plan from the story that should hold it`,
    );
    return;
  }
  // A slug enters the prompt only when it has the shape of a story directory name.
  const storySlug = liveStories[0]?.slug;
  if (storySlug !== undefined && !STORY_SLUG_PATTERN.test(storySlug)) {
    refuse(
      409,
      'stories-unread',
      number,
      `the story slug \`${storySlug.slice(0, 80)}\` is not a valid slug — refusing rather than putting it in a prompt`,
    );
    return;
  }

  let issue: IssueDetail;
  try {
    issue = await readOne(opts, number);
  } catch (err) {
    const code = (err as { code?: number | string }).code;
    const detail = err instanceof Error ? err.message : String(err);
    if (code === 4) {
      // The standing fact, not an outage: this host has no issue read at all.
      // The button is not offered in this case — see `IssueRowView` — so
      // reaching here means the board and the host disagree, and saying which
      // is the only useful answer.
      refuse(409, 'tracker-unsupported', number, detail ||
        'this host has no issue read, so an issue cannot become a plan from here');
      return;
    }
    refuse(502, 'issue-unreadable', number, detail ||
      `issue #${number} could not be read — an outage is not an answer, so nothing was created`);
    return;
  }

  const truncated = issue.body.length > BODY_MAX;
  const prompt = composeIdeaPrompt({
    issue: truncated ? { ...issue, body: issue.body.slice(0, BODY_MAX) } : issue,
    slug: slugFromTitle(issue.title, issue.number),
    type,
    truncated,
    story: storySlug,
  });

  const promptPath = ideaPromptPath(opts.repoRoot, number);
  try {
    fs.mkdirSync(path.dirname(promptPath), { recursive: true });
    fs.writeFileSync(promptPath, prompt, 'utf8');
  } catch (err) {
    json(500, {
      error: `cannot write ${promptPath}: ${err instanceof Error ? err.message : String(err)}`,
    });
    return;
  }

  const log = ideaLogPath(opts.repoRoot, number);
  const statePath = ideaStatePath(opts.repoRoot, number);
  try {
    // Truncated, not appended — this log is read back AS the answer, and an
    // appended one would show a previous attempt's error after a later
    // success. The same choice `approve.ts` makes, for the same reason.
    // The run appends to it; this write is also the 500-on-unwritable-log check, run
    // before the worktree gets created.
    fs.rmSync(statePath, { force: true });
    fs.writeFileSync(log, '', 'utf8');
  } catch (err) {
    json(500, { error: `cannot open ${log}: ${err instanceof Error ? err.message : String(err)}` });
    return;
  }

  // Through `sh -c` because `Idea command` is a shell FRAGMENT, the same
  // interpretation `Worker command` and `Approve command` get. NOTHING from the
  // issue is interpolated into that string: the problem statement reached the
  // repo as a file, and its PATH travels in the environment. The prompt is
  // passed as ONE argument via `"$@"` — already the shape `approve.ts` uses,
  // and here it carries only a path this server itself composed.
  // ITS OWN WORKTREE, because `/plot-idea` CHECKS OUT the branch it creates
  // (`git checkout -b idea/<slug>`, SKILL.md:250). Run in the board's own
  // checkout — which is what `cwd: opts.repoRoot` meant — that checkout is the
  // one that moves, and the board then serves a branch it did not choose.
  //
  // Measured 2026-08-25: clicking *Create plan* on issue #333 left the board's
  // worktree on `idea/the-pr-list-join-is-silently` with NO worktree anywhere on
  // `main`. The header still read `main` — it is computed once at startup — so
  // the one display a reader is told to trust when a row looks wrong was the
  // display that had gone stale. A row then inherited that branch's PR and
  // offered *Review* for a PR the agent had not opened.
  //
  // The other spawning routes keep `opts.repoRoot` and are right to: approve,
  // deliver and reslice edit plan files on the default branch and change no
  // checkout. `idea` is the one that moves HEAD, so it is the one that needs
  // somewhere else to stand.
  //
  // FAILING TO MAKE ONE IS A REFUSAL, not a fallback to the board's checkout.
  // Spawning into `repoRoot` is exactly the defect above; doing it silently
  // when a worktree could not be made would reintroduce it on the rarer path,
  // which is the path nobody watches.
  let ideaTree: string;
  try {
    ideaTree = prepareIdeaTree(opts, `plot-idea-issue-${number}`);
  } catch (err) {
    // A REFUSAL, not a fallback to the board's checkout. Spawning into
    // `repoRoot` in a real repo is precisely the defect this exists to stop;
    // doing it silently when the worktree could not be made would reintroduce
    // it on the rarer path — the one nobody watches.
    json(500, {
      error: `cannot make a worktree for the idea: ${err instanceof Error ? err.message : String(err)}`,
    });
    return;
  }

  // THROUGH THE `agentRun` PORT, never a raw `spawn`: `startBoardRun` asks
  // `runnerChoice` for the role and starts the `command` or `sdk` connector.
  //
  // `detached`: on the `command` runner the run outlives the board and records
  // its own exit code in the state file; on the `sdk` runner it runs in this
  // process and a board stop ends it. The run is NOT awaited before the 202
  // answers: this server is single-threaded, and awaiting an agent would
  // freeze every viewer's board for the length of somebody else's click.
  try {
    markBoardRun(statePath, log);
  } catch (err) {
    json(500, { error: `cannot write ${statePath}: ${err instanceof Error ? err.message : String(err)}` });
    return;
  }
  await startBoardRun(opts, {
    role: 'idea',
    fragmentKey: IDEA_COMMAND_KEY,
    readCfg,
    tree: ideaTree,
    prompt: `Read ${promptPath} and follow it.`,
    env: {
      PLOT_UNATTENDED: '1',
      [IDEA_PROMPT_ENV]: promptPath,
      PLOT_ISSUE: String(number),
    },
    logFile: log,
    statePath,
    detached: { alsoState: [] },
  });

  // Said in the answer: a done or archived story, or none, means the plan is
  // created outside any story, and the person is told which.
  const placed = storySlug !== undefined
    ? { story: storySlug }
    : { story: null, outsideStory: stories.value.length === 0 ? 'no-story' : 'story-closed' };
  json(202, { ok: true, number, prompt: promptPath, log, ...placed });
}
