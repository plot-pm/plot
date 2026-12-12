import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { agentLogDir, agentLogPath } from './agent-log.ts';
import { readConfig, type BuildBoardOptions } from './board.ts';
import { markBoardRun, readRunState, startBoardRun } from './board-run.ts';
import {
  dispatchAvailability,
  isSameOrigin,
  readJsonBody,
  SLUG_RE,
  type DispatchAvailability,
} from './dispatch.ts';
import { scriptsFor } from './board.ts';
import { recordActionReceipt } from './action-receipt.ts';
import { approvalArm, type ArmShape } from '@plot-pm/domain/rules/approval-arm';
import { jurorAbsentWords, personCause, shapeLetters } from '@plot-pm/domain/rules/person-cause';
import { fleetdWroteFor, ticketPlanRecordsIn } from './fleetd-wrote-read.ts';
import { stateHomeFor } from './state-home.ts';
import { panelDir } from '@plot-pm/domain/rules/panel';
import { shapeGatesOf } from '@plot-pm/domain/rules/shape-gates';
import { shapeReadingAt } from '@plot-pm/domain/rules/shape-reading';
import { PlanMetaSchema } from '../contract/schema.ts';

/**
 * The board's SECOND state-changing route — and the one that acts on the git
 * host rather than on this disk.
 *
 * It exists because approving is what a reader most obviously wants to do from
 * a Draft card, and because the alternative is worse than it looks: a
 * copy-a-command affordance would put two buttons side by side, one acting and
 * one merely offering text, indistinguishable by looking. A surface with
 * exactly one action vocabulary keeps it.
 *
 * The irreversibility is real — `/plot-approve` under `Review: pr` merges the
 * plan PR, rewrites the phase, writes the `Approved:` record and clears
 * `.plot/hold` — and it is *identical* to the irreversibility of typing the
 * command, which gets typed by rote: eight approvals in one evening, each
 * through the same sequence, with nothing confirming anything. A button is not
 * more dangerous than that; it is the same act with less friction. The
 * confirmation lives in the button (see ApproveButton), which is friction the
 * click needs and the typed command never had.
 *
 * Every guard `/api/dispatch` established applies here unchanged, and is
 * IMPORTED rather than restated: the localhost binding, the same-origin check,
 * the slug validation. A second copy of a security decision is a second place
 * for it to be weakened.
 */

/**
 * How the board runs `/plot-approve` when the project has said how — and why
 * that is now an OPTION rather than the price of entry.
 *
 * This key used to be required, on the argument that `/plot-approve` is a SKILL
 * and reimplementing its rules beside the board would put them in two places.
 * The rules half of that is still true and still enforced. What was wrong was
 * the conclusion: `plot-approve.sh` now performs the mechanical half — merge the
 * plan PR, flip the phase, fill `Approved:`, clear the `.plot/hold` entries,
 * update the sprint annotation, push — and refuses, with a reason, everything
 * that needs a reader. So there IS a script to spawn, exactly as
 * `/api/dispatch` spawns `plot-dispatch.sh`.
 *
 * `Worker command` is genuinely per-project because dispatch starts an agent
 * that writes an implementation. Approving writes one line. The asymmetry it
 * was modelled on was never the same asymmetry.
 *
 * DEMOTED, NOT REMOVED. A project that wants the full skill — the ceremony
 * questions, the tracer-bullet heuristic, the `in-session` walkthrough — still
 * declares one, and the board prefers it when present. And the two entrances are
 * not two implementations: the skill calls the script, so the seven mechanical
 * steps go through ONE implementation either way.
 *
 *     no Approve command:    board → plot-approve.sh
 *     with Approve command:  board → agent → SKILL.md → plot-approve.sh
 */
export const APPROVE_COMMAND_KEY = 'Approve command';

/** The script the board falls back to — the one Plot ships. */
export const APPROVE_SCRIPT = 'plot-approve.sh';

/** The prompt handed to that command. The slug is the only variable. */
export function approvePrompt(slug: string): string {
  return `/plot-approve ${slug}`;
}

export interface ApproveOptions extends BuildBoardOptions {
  /** The interface the server bound to (`HOST`), verbatim. */
  host: string;
  port: number;
}

/**
 * Whether the route will act, and why not — the answer the button needs BEFORE
 * it is clicked, for the same reason `dispatchAvailability` exists.
 *
 * ONE question, and it is the SAME question `Start work` asks: is this a local,
 * same-origin request. It used to ask a second one — is `Approve command`
 * declared — and that second question is what made two controls on one surface
 * disagree about whether the board could act. `plot-approve.sh` ships with Plot,
 * so the answer no longer depends on configuration.
 *
 * Over a non-localhost binding this is unavailable, and that is CORRECT rather
 * than a gap: approving merges a PR and writes to the default branch, and a
 * Tailscale address is deliberately not localhost (see `dispatchAvailability`).
 * The phone that reads the board does not approve from it, and `Start work`
 * behaves identically for the same reason.
 */
export function approveAvailability(host: string): DispatchAvailability {
  return dispatchAvailability(host);
}

/** Read the configured command, or "" — the one place that key is looked up. */
export function approveCommand(opts: BuildBoardOptions): string {
  return readConfig(opts, APPROVE_COMMAND_KEY, '').trim();
}

/**
 * The plan file a slug names, resolved the way `plot-approve.sh` resolves it
 * under `Review: pr` and `in-session` alike — the active index first, then
 * the date-prefixed file in the plan directory.
 *
 * A PRIVATE copy of `transition.ts`'s `resolvePlanBySlug` rather than an
 * import, for the reason every other route's own copy states: that module
 * does not export it, and a short copy that agrees by construction is the
 * smaller change than reaching across to export one another worker owns.
 */
function resolvePlanBySlug(opts: BuildBoardOptions, slug: string): string | null {
  const repoRoot = opts.repoRoot;
  const planDir = readConfig(opts, 'Plan directory', 'docs/plans/');
  const activeDir = readConfig(opts, 'Active index', 'docs/plans/active/');

  const active = path.join(repoRoot, activeDir, `${slug}.md`);
  if (fs.existsSync(active)) return active;

  let entries: string[];
  try {
    entries = fs.readdirSync(path.join(repoRoot, planDir));
  } catch {
    return null;
  }
  const hit = entries.find((e) => e.endsWith(`${slug}.md`));
  return hit ? path.join(repoRoot, planDir, hit) : null;
}

/**
 * The plan's phase, its declared `Review:` channel and its shape reading,
 * read from the file and its panel directory in the checkout — never inferred.
 *
 * Null where the plan cannot be found or parsed, which the 409 check below
 * reads as "nothing to refuse on" rather than guessing: a plan this route
 * cannot read is a plan `plot-approve.sh` will refuse for its own reason a
 * moment later, and inventing a 409 for it here would report a cause this
 * route never measured.
 */
const readPlanFacts = async (
  opts: BuildBoardOptions,
  slug: string,
): Promise<{ phase: string; review: string; shape: ArmShape } | null> => {
  const file = resolvePlanBySlug(opts, slug);
  if (!file) return null;
  let meta: ReturnType<typeof PlanMetaSchema.parse>;
  try {
    const answer = scriptsFor(opts).planMetaSync([file], { maxBuffer: 8 * 1024 * 1024 });
    if (!answer.ok) return null;
    const line = answer.value.split('\n').map((l) => l.trim()).find(Boolean);
    if (!line) return null;
    meta = PlanMetaSchema.parse(JSON.parse(line));
  } catch {
    return null;
  }
  const shape = shapeInCheckout(opts, file, meta.phase);
  // Only `disagree` and `all` pair a juror against the author, so only they read the start record.
  if (shape.gates !== 'disagree' && shape.gates !== 'all') return { phase: meta.phase, review: meta.review, shape };
  const wrote = await fleetdWroteFor(ticketPlanRecordsIn(stateHomeFor(opts)), meta.issues);
  return { phase: meta.phase, review: meta.review, shape: { ...shape, ...wrote } };
};

/**
 * The shape reading of a plan file in the checkout: the `Shape gates` level,
 * and under `on`, `disagree` or `all` the author letter and the juror letter
 * read from the plan file and `.plot/panels/<plan basename>/` on disk.
 *
 * Answers `off` under `off` or an unrecognised word, for a plan in neither
 * Draft nor Design, and where the plan or its panel directory cannot be read:
 * `plot-approve.sh` refuses each of those for its own reason a moment later.
 */
const shapeInCheckout = (opts: BuildBoardOptions, file: string, phase: string): ArmShape => {
  const gates = shapeGatesOf(readConfig(opts, 'Shape gates', ''));
  if (gates.gates !== 'on' && gates.gates !== 'disagree' && gates.gates !== 'all') return { gates: 'off' };
  const normalized = phase.trim().toLowerCase();
  if (normalized !== 'draft' && normalized !== 'design') return { gates: 'off' };
  try {
    const dir = path.join(opts.repoRoot, panelDir(path.basename(file, '.md')));
    const entries = fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : [];
    const files = entries
      .filter((entry) => entry.isFile())
      .map((entry) => ({ name: entry.name, text: fs.readFileSync(path.join(dir, entry.name), 'utf8') }));
    return { gates: gates.gates, reading: shapeReadingAt(fs.readFileSync(file, 'utf8'), files) };
  } catch {
    return { gates: 'off' };
  }
};

/**
 * Where the command's own words go, keyed by slug and in {@link agentLogDir} —
 * the same shape and the same neighbourhood as `dispatchLogPath`, so a human
 * looking for "what happened when I clicked" finds both in one directory.
 *
 * The directory is named in one place, not here: prose that spells a path out
 * goes stale silently, and this comment did between 2026-08-30's two slices.
 *
 * Named for the ACT, not the tool: `plot-approve-<slug>.log` beside
 * `plot-dispatch-<slug>.log`, and neither can be mistaken for the other.
 */
export function approveLogPath(repoRoot: string, slug: string): string {
  return agentLogPath(repoRoot, 'approve', slug, 'log');
}

/** Where the outcome is recorded, so a later GET can read it back. */
function approveStatePath(repoRoot: string, slug: string): string {
  return agentLogPath(repoRoot, 'approve', slug, 'state');
}

/**
 * What a card may say about an approval it asked for.
 *
 * `unknown` is not a degraded `failed`: nothing has been attempted for that
 * plan, and painting a red message on a card whose button was never pressed
 * would be the board asserting something it does not know.
 */
export type ApproveState = 'unknown' | 'running' | 'done' | 'failed';

export interface ApproveStatus {
  state: ApproveState;
  /**
   * The command's own last words — the whole value of the route.
   *
   * `/plot-approve` already explains itself: *"Plan is still a draft. Mark it
   * ready for review first."*, a closed PR, a rejected push. Replacing that with
   * "failed" sends the reader to a terminal, and then the command could have
   * been typed there in the first place. Empty while running and on success,
   * where there is nothing to explain.
   */
  message: string;
  /** Where the full transcript is, for anything the card cannot hold. */
  log: string;
}

/**
 * The tail of the log, as a message for a card.
 *
 * The LAST lines rather than the first: a command that explains itself does so
 * on the way out, and a wrapper's startup banner is not the reason. Bounded,
 * because a card is not a terminal — the log path travels beside this for
 * anything longer.
 */
export function lastLines(text: string, max = 3, maxChars = 400): string {
  const lines = text.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '');
  const tail = lines.slice(-max).join('\n');
  return tail.length > maxChars ? `…${tail.slice(-maxChars)}` : tail;
}

/** Read back what an earlier POST started. Never spawns, never blocks. */
export function approveStatus(opts: BuildBoardOptions, slug: string): ApproveStatus {
  const log = approveLogPath(opts.repoRoot, slug);
  const statePath = approveStatePath(opts.repoRoot, slug);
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
    // Falls back to naming the exit code rather than to "failed": a number is
    // at least a fact the reader can act on, and it is the honest answer when a
    // command failed silently.
    message: lastLines(text) || `the approve command exited ${recorded}`,
    log,
  };
}

/**
 * Handle `POST /api/approve`. Refuses, or spawns and answers 202 — never both,
 * and never a result.
 *
 * Detached and immediate, for the reason `/api/dispatch` documents: this server
 * is single-threaded and an approval reaches the git host, so awaiting it would
 * freeze every viewer's board for the duration of someone else's click. The
 * outcome therefore cannot ride on this response — it is read back from
 * `GET /api/approve/<slug>` once the command has finished.
 */
export async function handleApprove(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: ApproveOptions,
): Promise<void> {
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  const command = approveCommand(opts);

  // The loopback boundary is enforced in the router by `write-gate.ts`, not
  // here — see the note in `handleDispatch`. `approveAvailability` still
  // answers the board's capability flag, which is the question the BUTTON asks
  // before it is clicked; this is the question the SERVER answers before it
  // acts, and it now has one implementation covering all five write routes.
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

  const slug = (body as { slug?: unknown })?.slug;
  if (typeof slug !== 'string' || !SLUG_RE.test(slug)) {
    json(400, { error: 'slug must be a plan slug' });
    return;
  }

  // `"spike": true` approves the plan's spike branch alone, a mode of this
  // action. It runs the script arm whatever `Approve command` says: the
  // configured command hands the agent a prompt that names no spike, and a
  // person approves a spike on every channel, which an unattended agent
  // refuses. `agentArm` is therefore false for every spike request.
  const spike = (body as { spike?: unknown })?.spike === true;
  const agentArm = command !== '' && !spike;

  // THE BOARD PASSES NO NAME OF ITS OWN. No config key or server field names
  // the operator, so the person who clicks supplies `who` — and the domain
  // (through `plot-approve.sh --who`) refuses a handle `People` does not
  // declare. This does not authenticate anyone: the write routes are gated by
  // loopback only, so an agent on the machine can send a declared handle. The
  // `in-session-approvals.tsv` log makes it visible and does not prevent it.
  const whoRaw = (body as { who?: unknown })?.who;
  const who = typeof whoRaw === 'string' ? whoRaw : '';

  // `POST /api/approve` ANSWERS 409 ON THE AGENT ARM FOR EVERY PERSON-ARM PLAN.
  // With an `Approve command` declared, the command arm below would run
  // `claude -p /plot-approve` UNATTENDED, and `/plot-approve` refuses the
  // `person` arm of `approvalArm` under `PLOT_UNATTENDED=1` by its own rule
  // (nobody is in the room): an `in-session` plan in any phase, a Design
  // plan on any channel but a ballot, a plan whose shape letters disagree
  // under `Shape gates: disagree` or `all`, under `all` a plan reading O, and a
  // plan that fleetd wrote with no juror letter under `disagree` or `all`. A
  // plan whose phase reads `NONE` or empty
  // is refused for `state-unreadable` by the workflow before anything else.
  // Spawning that agent would start a process that can only refuse, so this is
  // read and refused here instead — spawning nothing, recording no receipt.
  // The script arm (no `Approve command`) needs no such check:
  // `plot-approve.sh --who` performs the write itself and refuses on its own
  // terms if `who` is empty or undeclared.
  if (agentArm) {
    const facts = await readPlanFacts(opts, slug);
    if (facts !== null && ['', 'none', 'unknown'].includes(facts.phase.trim().toLowerCase())) {
      json(409, {
        error: `plan '${slug}' has no readable State: state-unreadable — the configured Approve command would run /plot-approve and be refused. Fix the 'State:' line in the plan.`,
      });
      return;
    }
    if (facts !== null && approvalArm(facts, facts.shape) === 'person') {
      const cause = personCause(facts, facts.shape);
      json(409, {
        error: cause === 'shape-disagree' || cause === 'shape-o'
          ? `plan '${slug}' reads ${shapeLetters(facts.shape)} — a person approves it. The configured Approve command would run /plot-approve unattended, which refuses it (nobody is in the room to approve it). Approve it from a session with /plot-approve ${slug} --who <handle>, or remove the 'Approve command' key so the board runs plot-approve.sh --who directly.`
          : cause === 'shape-juror-absent'
          ? `plan '${slug}' ${jurorAbsentWords(facts.shape)} — a person approves it, or the shape round runs first. The configured Approve command would run /plot-approve unattended, which refuses it (nobody is in the room to approve it). Approve it from a session with /plot-approve ${slug} --who <handle>, or remove the 'Approve command' key so the board runs plot-approve.sh --who directly.`
          : cause === 'in-session'
          ? `plan '${slug}' declares 'Review: in-session' — the configured Approve command would run /plot-approve unattended, which refuses this channel by its own rule (nobody is in the room to approve it). Approve it from a session, or remove the 'Approve command' key so the board runs plot-approve.sh --who directly.`
          : `plan '${slug}' is in the Design phase — a person approves it [decision-fleet-writes-design-specs], whatever its 'Review:' channel declares. The configured Approve command would run /plot-approve unattended, which refuses it (nobody is in the room to approve it). Approve it from a session, or remove the 'Approve command' key so the board runs plot-approve.sh --who directly.`,
      });
      return;
    }
  }

  const log = approveLogPath(opts.repoRoot, slug);
  const statePath = approveStatePath(opts.repoRoot, slug);
  let out: number;
  try {
    // Truncated, not appended: this route's log is read back AS the answer, and
    // an appended one would show a previous run's error after a later success.
    // (`/api/dispatch` appends because nothing reads its log but a human.)
    fs.rmSync(statePath, { force: true });
    out = fs.openSync(log, 'w');
  } catch (err) {
    json(500, { error: `cannot open ${log}: ${err instanceof Error ? err.message : String(err)}` });
    return;
  }

  // TWO ENTRANCES, ONE IMPLEMENTATION. With `Approve command` declared the
  // board asks for the skill by name and the project says what runs it,
  // ROUTED THROUGH THE `agentRun` PORT rather than a raw `spawn`; without one
  // it runs the script Plot ships, through the `Scripts` port as before. The
  // skill itself calls that same script, so the mechanical steps happen once
  // either way and cannot drift.
  //
  // In the command case the prompt is passed as its own request field, never
  // interpolated into a shell string. The script case never builds one at all.
  //
  // THE OUTCOME HAND-BACK DOES NOT CHANGE STATE. `outcome: 'done'` or
  // `'refused'` decides only the code the card reads; the plan's phase is
  // still read from git exactly as before — this route asserts nothing about
  // the host from the agent's own claim.
  //
  // A BOARD STOP ENDS THE AGENT ARM, which runs in the board's process group.
  // A stop between the PR merge and the `Approved:` record leaves the plan
  // merged and unrecorded; `plot-approve.sh` finds each step already done and
  // writes only what is missing, so approving again is the repair.
  //
  // ABOVE BOTH ARMS, because both are this controller acting.
  // `plot-controller-gate.sh` refuses `plot-approve.sh` invoked with no
  // receipt, and the agent arm reaches it too: a spawned `claude -p` inherits
  // these same plugin hooks and runs from the repository root, so the approve
  // agent's own script call is gated exactly as a master agent's is.
  recordActionReceipt(opts.repoRoot, 'approve', slug);
  if (agentArm) {
    fs.closeSync(out);
    // A REFUSED OUTCOME IS NOT DONE. `startBoardRun` records `outcome:
    // 'refused'` as code 1 with the summary, so the card reports the refusal;
    // the plan's phase is still read from git, never from the hand-back.
    try {
      markBoardRun(statePath, log);
    } catch (err) {
      json(500, { error: `cannot write ${statePath}: ${err instanceof Error ? err.message : String(err)}` });
      return;
    }
    await startBoardRun(opts, {
      role: 'approve',
      fragmentKey: APPROVE_COMMAND_KEY,
      tree: opts.repoRoot,
      prompt: approvePrompt(slug),
      env: {},
      logFile: log,
      statePath,
      detached: { alsoState: [] },
    });
  } else {
    // `--who` TRAVELS AS AN ARGUMENT, not folded into a shell string: this arm
    // never builds one at all, and `plot-approve.sh` itself refuses an empty
    // or undeclared handle on an in-session plan — this route supplies
    // whatever the caller sent, unvalidated, because the script is the one
    // place that rule is asked.
    const onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
      try {
        fs.writeFileSync(statePath, String(signal ? `signal ${signal}` : code ?? 1), 'utf8');
      } catch {
        /* the state file is a convenience; the log is the record */
      }
    };
    const onError = (err: Error): void => {
      console.error('approve failed to spawn:', err);
      try {
        fs.appendFileSync(log, `\n${err.message}\n`, 'utf8');
        fs.writeFileSync(statePath, '1', 'utf8');
      } catch {
        /* nothing further to do */
      }
    };
    const args = [...(spike ? ['--spike'] : []), ...(who ? ['--who', who] : []), slug];
    scriptsFor(opts).start(APPROVE_SCRIPT, args, {
      log: out,
      onExit,
      onError,
      // THE ENTRY, for `in-session-approvals.tsv`'s `board` column.
      // `plot-approve.sh` reads this to tell a board click apart from a
      // terminal run of the same script.
      env: { ...process.env, PLOT_APPROVE_ENTRY: 'board' },
    });
    // `detached` WITHOUT `unref`, which is deliberate and not the contradiction
    // it looks like — the two flags answer different questions.
    //
    // `detached` puts the command in its own process group, so a Ctrl-C in the
    // board's terminal does not land on it. An approval interrupted midway is
    // the worst outcome available here: it can have merged the PR and not yet
    // written the `Approved:` record, which is a plan whose file disagrees
    // with its host. Finishing is strictly better than stopping.
    //
    // No `unref`, unlike the dispatcher's worker: that one must outlive the
    // board by design (a fleet keeps running when the board is closed), while
    // this one is short and its EXIT CODE is what the card is waiting for.
    // Dropping the handle would drop the listener above with it, and every
    // approval would read as `running` forever.
    fs.closeSync(out);
  }

  json(202, { slug, log });
}
