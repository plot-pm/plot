/**
 * The environment a prompt file receives from the worker loop, and the part of
 * a `Worker command` that reaches it.
 */
import { backgroundGateEnv } from './agent-run-env.ts';
import { spawnContractEnv } from './spawn-contract.ts';

/** The session a prompt resumes or starts; absent for a run that has none, such as the write probe. */
export interface PromptSession {
  /** `--resume` where the transcript already holds the session, `--session-id` otherwise. */
  readonly flag: '--resume' | '--session-id';
  /** The session handle; the loop passes `''` where it holds none. */
  readonly id: string;
}

/** The readings the loop holds when it sources a prompt file. */
export interface PromptEnvReadings {
  /** The branch the prompt works on. */
  readonly branch: string;
  /** The worktree the prompt runs in. */
  readonly worktree: string;
  /** The session; omitted, the result carries no `PLOT_SESSION_FLAG` and no `PLOT_SESSION_ID`. */
  readonly session?: PromptSession;
  /** The correction file's path; omitted, the result carries no `PLOT_CORRECTION_FILE`. */
  readonly correctionFile?: string;
  /** The heading of the answer the prompt resumes with; omitted, the result carries no `PLOT_CONTINUATION_HEADING`. */
  readonly continuationHeading?: string;
  /** The heading of the person's amendment the prompt resumes with; omitted, the result carries no `PLOT_AMENDMENT_HEADING`. */
  readonly amendmentHeading?: string;
  /** Plot's script directory; `''` or omitted, the result carries no `PLOT_SCRIPT_DIR`. */
  readonly scriptDir?: string;
  /** The `Agent settings` file the loop resolved; `''` for none, and the result then carries no `PLOT_AGENT_SETTINGS`. */
  readonly agentSettings: string;
}

/**
 * The `PLOT_*` keys and background-gate keys a prompt file receives from the
 * worker loop. It carries no `PLOT_CAPABILITIES`, `PLOT_MODEL`, `PLOT_HARNESS`
 * or `PLOT_EFFORT`: those reach a dispatched worker through its process
 * environment, not from the loop.
 *
 * @param readings - what the loop holds for this prompt.
 * @returns the variables and their values, with {@link backgroundGateEnv} and
 *   {@link spawnContractEnv} included.
 */
export const promptEnvOf = (readings: PromptEnvReadings): Readonly<Record<string, string>> => ({
  PLOT_BRANCH: readings.branch,
  PLOT_WORKTREE: readings.worktree,
  ...(readings.session === undefined
    ? {}
    : { PLOT_SESSION_FLAG: readings.session.flag, PLOT_SESSION_ID: readings.session.id }),
  ...(readings.correctionFile === undefined ? {} : { PLOT_CORRECTION_FILE: readings.correctionFile }),
  ...(readings.continuationHeading === undefined ? {} : { PLOT_CONTINUATION_HEADING: readings.continuationHeading }),
  ...(readings.amendmentHeading === undefined ? {} : { PLOT_AMENDMENT_HEADING: readings.amendmentHeading }),
  ...(readings.scriptDir ? { PLOT_SCRIPT_DIR: readings.scriptDir } : {}),
  ...backgroundGateEnv(),
  ...spawnContractEnv(),
  ...(readings.agentSettings === '' ? {} : { PLOT_AGENT_SETTINGS: readings.agentSettings }),
});

/**
 * The launch keys a prompt file reads that a `Worker command` may set ahead of
 * its command word: the harness, the model and the effort.
 */
export const WORKER_COMMAND_PROMPT_KEYS: readonly string[] = ['PLOT_HARNESS', 'PLOT_MODEL', 'PLOT_EFFORT'];

/** One `NAME=value` word with no quote, escape, expansion or substitution in its value. */
const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=([^'"\\$`]*)$/;

/**
 * The leading `NAME=value` words of a `Worker command` that name a key in
 * {@link WORKER_COMMAND_PROMPT_KEYS}. Reading stops at the first word that is
 * not a plain assignment, so a quoted or expanded value ends the read. No shell
 * runs.
 *
 * @param command - the configured `Worker command`.
 * @returns the assignments to prompt keys, later words overriding earlier ones.
 */
export const workerCommandPromptEnv = (command: string): Readonly<Record<string, string>> => {
  const env: Record<string, string> = {};
  for (const word of command.trim().split(/\s+/)) {
    const match = ASSIGNMENT.exec(word);
    if (match === null) break;
    const [, name, value] = match;
    if (name !== undefined && value !== undefined && WORKER_COMMAND_PROMPT_KEYS.includes(name)) env[name] = value;
  }
  return env;
};
