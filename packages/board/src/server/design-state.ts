import fs from 'node:fs';
import path from 'node:path';

/** How long a run whose agent pid is not yet recorded counts as going. */
export const DESIGN_START_GRACE_MS = 5 * 60 * 1000;

/** The branch a plan's spec run claims and writes to. */
export const designBranch = (slug: string): string => `idea/${slug}-spec`;

/** One spec run, as `.plot/state/auto-design-in-flight.json` records it. */
export interface DesignRun {
  /** The agent's pid; `0` until the run has started it. */
  readonly pid: number;
  /** Epoch milliseconds of the start. */
  readonly startedAt: number;
  /** The exit code, once the run ended. */
  readonly code?: number;
}

/** One spec-run row of the design state, with the fields this package reads. */
export interface SpecRow {
  readonly plan: string;
  /** What the row says, in one line; `''` for a going run. */
  readonly reason: string;
  /** The log of the failed run; `''` for a going run. */
  readonly log: string;
  /** The command that restarts the run by hand; `''` for a going run. */
  readonly restart: string;
}

/** The fields of the design state this package reads. */
export interface DesignState {
  readonly failedAt: readonly number[];
  readonly lastSuccessAt: number;
  readonly running: Readonly<Record<string, DesignRun>>;
  readonly refusals: Readonly<Record<string, string>>;
  readonly rows: readonly SpecRow[];
}

/** What the spec-run status says. */
export interface DesignStatus {
  readonly halted: boolean;
  readonly running: readonly string[];
  readonly refusals: Readonly<Record<string, string>>;
  readonly rows: readonly SpecRow[];
}

/** Where the design state lives. */
export const designStatePath = (repoRoot: string): string =>
  path.join(repoRoot, '.plot', 'state', 'auto-design-in-flight.json');

/**
 * Reads the design state.
 *
 * @param repoRoot - the repository root.
 * @returns the state; the empty state where no file exists; `null` where a file exists and cannot be read or parsed.
 */
export const readDesignState = (repoRoot: string): DesignState | null => {
  let raw: Partial<DesignState>;
  try {
    raw = JSON.parse(fs.readFileSync(designStatePath(repoRoot), 'utf8')) as Partial<DesignState>;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') return null;
    raw = {};
  }
  return {
    failedAt: Array.isArray(raw.failedAt) ? raw.failedAt : [],
    lastSuccessAt: typeof raw.lastSuccessAt === 'number' ? raw.lastSuccessAt : 0,
    running: raw.running ?? {},
    refusals: raw.refusals ?? {},
    rows: Array.isArray(raw.rows) ? raw.rows : [],
  };
};

/**
 * Whether a process with this pid is alive. `EPERM` means a process exists
 * that this one may not signal.
 *
 * @param pid - the process id.
 * @returns `true` when the process exists.
 */
export const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/**
 * Whether a spec run is still going: no end recorded, and its agent alive,
 * or its agent not yet recorded inside {@link DESIGN_START_GRACE_MS}.
 */
export const designRunGoing = (run: DesignRun, alive: (pid: number) => boolean, now: number): boolean => {
  if (run.code !== undefined) return false;
  return run.pid > 0 ? alive(run.pid) : now - run.startedAt < DESIGN_START_GRACE_MS;
};

/**
 * The spec-run status, read from the design state.
 *
 * @param repoRoot - the repository root.
 * @returns the status; `null` where the state file cannot be read.
 */
export const readDesignStatus = (repoRoot: string): DesignStatus | null => {
  const state = readDesignState(repoRoot);
  if (state === null) return null;
  const halted = state.failedAt.filter((at) => at > state.lastSuccessAt).length >= 3;
  return { halted, running: Object.keys(state.running), refusals: state.refusals, rows: state.rows };
};

/**
 * The spec-run status block.
 *
 * @param status - the status, or `null` where the state file cannot be read.
 * @returns the lines, each ending in a newline; empty where nothing was recorded.
 */
export const designStatusLines = (status: DesignStatus | null): string => {
  if (status === null) return 'spec runs: the state file cannot be read\n';
  const refused = Object.entries(status.refusals);
  if (!status.halted && status.running.length === 0 && refused.length === 0 && status.rows.length === 0) return '';
  const out = [
    `spec runs: ${status.halted ? 'halted' : 'not halted'}, ${status.running.length} running, ${refused.length} refused`,
  ];
  for (const slug of status.running) out.push(`  ${slug}  running`);
  for (const [slug, reason] of refused) out.push(`  ${slug}  refused: ${reason}`);
  for (const row of status.rows) {
    if (row.reason !== '') out.push(`  ${row.plan}  waiting on you: ${row.reason} — ${row.restart} (log ${row.log})`);
  }
  return `${out.join('\n')}\n`;
};
