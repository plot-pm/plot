import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { answered, unaskable, type PortResult } from '../../port-result.js';
import type { ProbePrompt, WriteProbe } from '../../ports/write-probe.js';
import { promptEnvOf, workerCommandPromptEnv } from '../../rules/prompt-env.js';
import {
  flagMissingFromPrint,
  probeRunReading,
  promptPrintsInvocation,
  stalePrintReason,
  type WriteProbeReading,
} from '../../rules/write-probe.js';
import { runProcess, type RunOptions, type ScriptRun } from '../run-script.js';
import type { ShellContext } from '../scripts.js';
import { scriptsShell } from '../scripts/scripts-shell.js';

/** How long one of the probe's own runs may take before it counts as `unanswerable`. */
const DEFAULT_PROBE_TIMEOUT_MS = 120_000;

/** The marker the probe's prompt asks the agent to write. */
const MARKER_NAME = 'write-probe.touched';

/** The seams a probe needs, so a slow or absent harness can be stubbed. */
export interface WriteProbeShellOptions {
  /** How long each of the probe's own runs may take, in milliseconds. Defaults to {@link DEFAULT_PROBE_TIMEOUT_MS}. */
  timeoutMs?: number;
  /** Runs one process; defaults to {@link runProcess}. */
  run?: (command: string, args: readonly string[], options?: RunOptions) => Promise<ScriptRun>;
  /** Cuts a scratch directory under the given prefix, returning its path; defaults to {@link mkdtemp}. */
  mkdtemp?: (prefix: string) => Promise<string>;
  /** Removes the scratch directory at the given path; defaults to {@link rm}. */
  rm?: (path: string, options: { recursive: true; force: true }) => Promise<void>;
  /** Checks whether a path exists; defaults to {@link existsSync}. */
  exists?: (path: string) => boolean;
  /** Reads the prompt file's text; defaults to {@link readFile} as UTF-8. */
  readText?: (path: string) => Promise<string>;
  /** The environment of the process that starts the probe; defaults to `process.env`. Its `PLOT_*` keys never reach a run. */
  callerEnv?: Readonly<Record<string, string | undefined>>;
  /** Resolves the `Agent settings` file as the worker loop does, `''` for none; defaults to `plot-agent-settings.sh` under the context. */
  agentSettings?: () => Promise<string>;
}

/** The scratch branch name the prompt file sees during a probe. */
const PROBE_BRANCH = 'write-probe/scratch';

/**
 * The whole environment of both probe runs: the caller's environment with
 * every `PLOT_*` key removed, the prompt keys the `Worker command` assigns,
 * and the environment the worker loop gives a prompt with no session.
 */
const probeEnvOf = (
  caller: Readonly<Record<string, string | undefined>>,
  command: string,
  scratch: string,
  agentSettings: string,
): Record<string, string> => ({
  ...Object.fromEntries(
    Object.entries(caller).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].startsWith('PLOT_')),
  ),
  ...workerCommandPromptEnv(command),
  ...promptEnvOf({ branch: PROBE_BRANCH, worktree: scratch, agentSettings }),
});

/** The harness and flags `.plot/worker-prompt.sh` prints under `PLOT_PRINT_INVOCATION=1`, one token per line, without `-p` and the prompt. */
const parseInvocation = (stdout: string): string[] =>
  stdout.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);

/**
 * Runs the project's prompt file once in a scratch desk, through a
 * `WriteProbe` port.
 *
 * **NEVER THE `Worker command` ITSELF.** That string launches the worker
 * LOOP, which waits on the registry for a branch and never returns outside
 * one. What the loop sources on every pass is the prompt file its agent's
 * charter resolves to, which the caller passes as `prompts`, and that file is
 * the harness invocation — the flags this probe exists to prove, down
 * to their absence. So the probe asks that file for the argv it would run,
 * under `PLOT_PRINT_INVOCATION=1`, which prints and exits 0 without
 * launching — and then runs the harness with EXACTLY those flags, substituting
 * its own one-shot prompt for the file's hardcoded one. The shipped template
 * prints every flag of its launch line, `--permission-mode` included, from
 * the same arrays the launch reads; the probe adds no flag of its own.
 *
 * **A PRINT THAT CANNOT BE TRUSTED IS NOT RUN.** A prompt file with no
 * `PLOT_PRINT_INVOCATION` block is never sourced, because sourcing it runs its
 * real prompt. A print that omits a launch flag the file passes (see
 * `flagMissingFromPrint`) does not reach the harness. Both answer
 * `unanswerable` with a `stalePrintReason`, which `writeProbeOutcome` reports.
 *
 * **THE LOOP'S ENVIRONMENT, NOT THE CALLER'S.** Both runs receive the
 * caller's environment with every `PLOT_*` key removed, the `PLOT_HARNESS`,
 * `PLOT_MODEL` and `PLOT_EFFORT` assignments that lead the `Worker command`,
 * and {@link promptEnvOf} with no session and the resolved `Agent settings`
 * file. A caller's `PLOT_SESSION_ID`, `PLOT_CAPABILITIES` or `PLOT_MODEL`
 * reaches neither run.
 *
 * **ABSENT IS NOT FALSE.** No prompt file on disk, a harness that cannot be
 * resolved or started, a scratch desk that cannot be cut, or a run that times
 * out, is ended by a signal or exits non-zero without the marker all answer
 * `unanswerable`: none of them observed a refused write. Only an exit 0
 * without the marker is `no` ({@link probeRunReading}).
 */
export const writeProbeShell = (context: ShellContext, options: WriteProbeShellOptions = {}): WriteProbe => {
  const timeoutMs = options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const run = options.run ?? runProcess;
  const cutScratch = options.mkdtemp ?? mkdtemp;
  const removeScratch = options.rm ?? rm;
  const exists = options.exists ?? existsSync;
  const readText = options.readText ?? ((path: string) => readFile(path, 'utf8'));
  const callerEnv = options.callerEnv ?? process.env;
  const resolveSettings =
    options.agentSettings ??
    (async (): Promise<string> => {
      const resolved = await scriptsShell(context).agentSettings();
      return resolved.code === 0 ? resolved.stdout.trim() : '';
    });

  /** Probes one prompt file, naming it in every `unaskable` reason. */
  const probeFile = async (
    promptPath: string,
    command: string,
    agentSettings: string,
  ): Promise<PortResult<WriteProbeReading>> => {
    if (!exists(promptPath)) return unaskable<WriteProbeReading>(`no prompt file to probe at ${promptPath}`);

    let promptText: string;
    try {
      promptText = await readText(promptPath);
    } catch {
      return unaskable<WriteProbeReading>(`could not read the prompt file ${promptPath}`);
    }
    if (!promptPrintsInvocation(promptText)) {
      return unaskable<WriteProbeReading>(stalePrintReason(`${promptPath} has no PLOT_PRINT_INVOCATION block`));
    }

    let scratch: string;
    try {
      scratch = await cutScratch(join(tmpdir(), 'plot-write-probe-'));
    } catch {
      return unaskable<WriteProbeReading>(`could not cut a scratch desk to probe ${promptPath}`);
    }

    try {
      const env = probeEnvOf(callerEnv, command, scratch, agentSettings);
      const printed = await run('bash', ['-c', `. "$1"`, 'bash', promptPath], {
        cwd: scratch,
        env: { ...env, PLOT_PRINT_INVOCATION: '1' },
        inheritEnv: false,
        timeoutMs,
      });
      if (printed.code !== 0) return unaskable<WriteProbeReading>(`the prompt file ${promptPath} could not report its invocation`);

      const [harness, ...flags] = parseInvocation(printed.stdout);
      if (harness === undefined || harness === '') return unaskable<WriteProbeReading>(`no harness resolved from ${promptPath}`);
      const missing = flagMissingFromPrint(promptText, flags);
      if (missing !== undefined) {
        return unaskable<WriteProbeReading>(
          stalePrintReason(`${promptPath} launches with ${missing} but its PLOT_PRINT_INVOCATION block does not print it`),
        );
      }

      const marker = join(scratch, MARKER_NAME);
      const prompt = `Write the single character x to the file at ${marker}, creating it if it does not exist, then stop. Do nothing else.`;
      const probed = await run(harness, [...flags, '-p', prompt], { cwd: scratch, env, inheritEnv: false, timeoutMs });
      if (probed.interrupted === 'timeout') return unaskable<WriteProbeReading>(`the probe run of ${promptPath} timed out`);
      return answered<WriteProbeReading>(probeRunReading(probed, exists(marker)));
    } finally {
      await removeScratch(scratch, { recursive: true, force: true }).catch(() => {});
    }
  };

  return {
    // `command` names which configured role this probe stands in for; its
    // leading assignments to prompt keys reach the runs, and the prompt files
    // decide what is probed.
    check: async (command: string, prompts: readonly ProbePrompt[]): Promise<PortResult<WriteProbeReading>> => {
      if (prompts.length === 0) return unaskable<WriteProbeReading>('no prompt file named to probe');
      let settings: string | undefined;
      let first: PortResult<WriteProbeReading> | undefined;
      const probed = new Set<string>();
      for (const prompt of prompts) {
        let result: PortResult<WriteProbeReading>;
        if ('refused' in prompt) {
          result = unaskable<WriteProbeReading>(prompt.refused);
        } else {
          if (probed.has(prompt.file)) continue;
          probed.add(prompt.file);
          settings ??= await resolveSettings();
          result = await probeFile(prompt.file, command, settings);
        }
        if (result.ok && result.value === 'no') return result;
        if (first === undefined && !(result.ok && result.value === 'yes')) first = result;
      }
      return first ?? answered<WriteProbeReading>('yes');
    },
  };
};
