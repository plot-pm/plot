import fs from 'node:fs';
import http from 'node:http';
import { agentLogPath } from './agent-log.js';
import { scriptsFor, type BuildBoardOptions } from './board.js';
import {
  isSameOrigin,
  readJsonBody,
  SLUG_RE,
} from './dispatch.js';
import { recordActionReceipt } from './action-receipt.js';
import { NO_EXIT_RECORD, processStartedAt, readRunState, runMarker, STOPPED_RECORD, writeState } from './board-run.js';
import { optionalProof, type PasskeyDeps } from './passkey.js';

/**
 * The board's EIGHTH state-changing route, and the one that cuts a Delivered
 * plan's `Released:` record — the other half of `an-in-session-approval-has-a-
 * controller`'s slice 2, beside `/api/approve`'s `--who` arm.
 *
 * **It has NO AGENT ARM, unlike `/api/deliver`.** Delivering is a judgement —
 * is every branch really merged, does a partial deliverable count — so that
 * route spawns `/plot-deliver` to decide it. Releasing a plan that is already
 * Delivered is not: the version, the tag and the merge commit it must contain
 * are all facts `plot-deliver.sh --release` reads and refuses on by itself
 * (`plot-approve.sh`'s argument for its own two entrances, applied here with
 * one entrance rather than two). So this route calls the SCRIPT directly,
 * the way `/api/approve` does when no `Approve command` is configured —
 * never `sh -c` through a configured command, because there is no judgement
 * step for a command to stand in for.
 *
 * **It writes none of the transition itself.** `plot-deliver.sh --release`
 * resolves the version from the plan's merge commit, asks the domain's
 * `release` verb for the write, and performs it — this route only starts that
 * script and reports back. The standing rule for board writes: reuse an
 * agent-spawn or script-start shape rather than inventing a lifecycle
 * transition in TypeScript.
 */

/** The script this route runs — Plot ships it, so there is no configuration gap. */
export const RELEASE_SCRIPT = 'plot-deliver.sh';

/** A version as a caller may spell it: with or without the `v` prefix. */
export const VERSION_RE = /^v?\d+\.\d+\.\d+(-[A-Za-z0-9.]+)?$/;

export interface ReleaseOptions extends BuildBoardOptions {
  /** The interface the server bound to (`HOST`), verbatim. */
  host: string;
  port: number;
}

/**
 * Where the command's own words go, keyed by slug and in {@link agentLogDir} —
 * the same neighbourhood `approveLogPath` and `dispatchLogPath` use.
 */
export function releaseLogPath(repoRoot: string, slug: string): string {
  return agentLogPath(repoRoot, 'release', slug, 'log');
}

/** Where the outcome is recorded, so a later GET can read it back. */
function releaseStatePath(repoRoot: string, slug: string): string {
  return agentLogPath(repoRoot, 'release', slug, 'state');
}

/**
 * What a card may say about a release it asked for — the same three-and-
 * `unknown` shape `approve.ts`'s `ApproveState` carries, for the same reason.
 */
export type ReleaseState = 'unknown' | 'running' | 'done' | 'failed';

export interface ReleaseStatus {
  state: ReleaseState;
  /** The command's own last words — empty while running and on success. */
  message: string;
  /** Where the full transcript is, for anything the card cannot hold. */
  log: string;
}

/**
 * The tail of the log, as a message for a card. Shares {@link lastLines}'s
 * shape rather than importing it from `approve.ts`, so the two routes do not
 * reach across each other for a four-line helper — matched by
 * `test/reconcile`'s byte comparison of the two, which is what keeps them from
 * drifting silently.
 */
function lastLines(text: string, max = 3, maxChars = 400): string {
  const lines = text.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '');
  const tail = lines.slice(-max).join('\n');
  return tail.length > maxChars ? `…${tail.slice(-maxChars)}` : tail;
}

/**
 * Read back what an earlier POST started. Never spawns, never blocks.
 *
 * The route marks a run with the release script's own pid and the `detached`
 * flag, because the script leads its own process group and outlives a board
 * stop. `running` holds while that pid lives. A gone pid with no exit code
 * reads `failed`: the script ended while no board observed it.
 */
export const releaseStatus = (opts: BuildBoardOptions, slug: string): ReleaseStatus => {
  const log = releaseLogPath(opts.repoRoot, slug);
  const { state, recorded } = readRunState(releaseStatePath(opts.repoRoot, slug), log);
  if (state !== 'failed') return { state, message: '', log };
  if (recorded === NO_EXIT_RECORD || recorded === STOPPED_RECORD) {
    return {
      state: 'failed',
      message: `the release command ended while no board observed it, so no exit code was recorded — see ${log}`,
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
    message: lastLines(text) || `the release command exited ${recorded}`,
    log,
  };
};

/**
 * Handle `POST /api/release`. Refuses, or spawns and answers 202 — never both,
 * and never a result.
 *
 * Detached and immediate, for the reason `/api/approve` documents: this server
 * is single-threaded, and a release writes to the git host, so awaiting it
 * would freeze every viewer's board. The outcome is read back from
 * `GET /api/release/<slug>` once the command has finished.
 */
export async function handleRelease(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: ReleaseOptions,
  deps: PasskeyDeps = {},
): Promise<void> {
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  // The loopback boundary is enforced in the router by `write-gate.ts` for
  // every write route at once — see the note in `handleDispatch`.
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

  const version = (body as { version?: unknown })?.version;
  if (typeof version !== 'string' || !VERSION_RE.test(version)) {
    json(400, { error: 'version must be a version such as 1.2.3 or v1.2.3' });
    return;
  }

  // AN OPTIONAL PASSKEY ASSERTION. A verified one reads `person` whatever this
  // board's own `PLOT_UNATTENDED` reads, so the script starts with it cleared;
  // without one, the environment reading applies as before.
  const proof = await optionalProof(body, { action: 'release', slug }, opts, deps);
  if (proof.kind === 'refused') {
    json(403, { ok: false, slug, reason: proof.reason, detail: proof.detail });
    return;
  }

  // ABOVE THE TRUNCATION, the same ordering `interrogate.ts` uses for its
  // `already-running` guard: a second POST for a slug already running must
  // never reach `fs.rmSync`/`fs.openSync`, because those truncate the FIRST
  // job's still-open log and state. Checked per slug, not globally — a second
  // slug's release proceeds while this one is refused.
  if (releaseStatus(opts, slug).state === 'running') {
    json(409, {
      ok: false,
      slug,
      reason: 'already-running',
      detail: `a release for \`${slug}\` is already running — wait for it to finish; see ${releaseLogPath(opts.repoRoot, slug)}`,
    });
    return;
  }

  const log = releaseLogPath(opts.repoRoot, slug);
  const statePath = releaseStatePath(opts.repoRoot, slug);
  let out: number;
  try {
    // Truncated, not appended: this route's log is read back AS the answer,
    // the same choice `approve.ts` makes for the same reason.
    fs.rmSync(statePath, { force: true });
    out = fs.openSync(log, 'w');
  } catch (err) {
    json(500, { error: `cannot open ${log}: ${err instanceof Error ? err.message : String(err)}` });
    return;
  }

  const onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
    writeState(statePath, signal ? 1 : code ?? 1);
    if (!signal) return;
    try {
      // The signal's name is the more useful record; any non-numeric record reads `failed`.
      fs.writeFileSync(statePath, `signal ${signal}`, 'utf8');
    } catch {
      /* the numeric record written above still reads `failed` */
    }
  };
  const onError = (err: Error): void => {
    console.error('release failed to spawn:', err);
    try {
      fs.appendFileSync(log, `\n${err.message}\n`, 'utf8');
    } catch {
      /* the state file still records the outcome */
    }
    writeState(statePath, 1);
  };
  // ABOVE THE SPAWN, because the controller's authorisation precedes the
  // write it authorises. `plot-controller-gate.sh` refuses `plot-deliver.sh
  // --release` invoked with no receipt, and reads the command line to tell
  // this action apart from a bare `plot-deliver.sh <slug>` delivery — see the
  // note in `action-receipt.ts` on why `release` is a distinct action sharing
  // this script.
  recordActionReceipt(opts.repoRoot, 'release', proof.kind === 'verified' ? `${slug} passkey:${proof.credentialId}` : slug);
  const started = scriptsFor(opts).start(RELEASE_SCRIPT, ['--release', version, slug], {
    log: out,
    onExit,
    onError,
    ...(proof.kind === 'verified' ? { env: { PLOT_UNATTENDED: '0' } } : {}),
  });
  // THE SCRIPT'S OWN PID, marked `detached`, BEFORE the 202. `start` spawns
  // the script as the leader of its own process group, so it outlives a board
  // stop or restart. A marker naming the board would read `failed` while the
  // script still runs, and let a second release of the slug start beside it.
  // This marker reads `running` while the script lives and `failed` with no
  // exit record once it is gone. The board does not hold the marker, so a
  // board exit writes nothing over it; `onExit` records the code while the
  // board lives. A failed spawn leaves the marker to `onError`.
  if (started.started) {
    try {
      fs.writeFileSync(statePath, `${runMarker(started.pid, processStartedAt(started.pid) ?? Date.now())} detached`, 'utf8');
    } catch (err) {
      console.error(`release could not mark ${statePath}:`, err);
    }
  }
  // `detached` WITHOUT `unref` — see `approve.ts` for why both matter and
  // neither substitutes for the other.
  fs.closeSync(out);

  json(202, { slug, version, log });
}
