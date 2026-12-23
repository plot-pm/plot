import {
  isSlicePrRefusal,
  openSlicePr,
  type SlicePrAnswer,
  type SlicePrReadings,
  type SlicePrResult,
  type SlicePrRow,
  type SlicePrState,
} from '@plot-pm/domain/rules/slice-pr';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { planningCloneGit } from '@plot-pm/domain/adapters/plan-store/planning-clone-git';
import { BRIEFS_DIR } from '@plot-pm/domain/rules/state-sync';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { scriptsShell } from '@plot-pm/domain/adapters/scripts/scripts-shell';
import { DEFAULT_BRANCH_PREFIXES, parseBranchPrefixes } from '@plot-pm/domain/rules/cross-repo-reference';

/**
 * The `node` entry point `plot-open-pr.sh` runs, once per slice PR.
 *
 * ```
 * node plot-slice-pr.mjs < readings.json
 * {"outcome":"decided","head":"feature/…","title":"…","body":"…","notice":"carries-work"}
 * ```
 *
 * **THE ACTION THAT HAD NO CONTROLLER.** Measured 2026-09-08 against the nine
 * endpoints the board exposes: four lifecycle actions were performed by hand
 * that afternoon and each had a controller that was not called — and the fifth,
 * opening a PR, had none to skip. Three were opened with `gh pr create`, and
 * the sprint before, fifteen branches carried finished work nobody could see
 * because no PR was raised at all. This is the missing one.
 *
 * **IT ASKS `openSlicePr` AND STOPS ON ITS ANSWER.** The plan measures three
 * endpoints that only spawn — `{"available":true}` in front of a script with
 * zero rule calls — and names them shells rather than controllers. This one
 * performs nothing: it decides, and `plot-open-pr.sh` calls `plot-host.sh
 * pr-create` with what it decided.
 *
 * **A SEVENTEENTH ARTIFACT, for the reason `entry/transition.ts` gives.**
 * `plot-ask.mjs` answers `board` and `fleet` by RUNNING `plot-fleet-scan.sh`,
 * so a script asking the board to open its PR would be a script calling an
 * artifact that calls the script. Every reading about the branch, its plan and
 * its PRs arrives on stdin, taken by the shell that owns the git and host
 * calls. The entry takes one reading itself: the declared planning clone,
 * which names a plan and brief that live there, and the `Branch prefixes`
 * config, which decides whether a plan-less branch may open with a reason. It
 * passes no desk answers, so the PR body carries no answers section.
 *
 * **JSON IN, JSON OUT**, where the transition entries take tab-separated words:
 * the answer carries a multi-line markdown body, and a tab-separated wire would
 * mean the shell re-assembling a shape the rule just composed.
 */

/** What a caller asks: everything the rule decides by. */
export interface Request {
  /** What the shell measured about the branch, its plan and its commits. */
  readonly readings: SlicePrReadings;
  /** Whether to open the PR as a draft. */
  readonly draft: boolean;
  /** Why a branch no plan names is opened, or `''` where none was stated. */
  readonly reason: string;
}

/**
 * Read one string from a request.
 *
 * @param value - what the field held.
 * @returns the string, or `''` where the field was absent or not a string.
 */
const stringOr = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * Read one whole number from a request.
 *
 * AN ABSENT COUNT IS ZERO, and for the commits that is a REFUSAL rather than a
 * guess — `branch-empty` fires, and the shell that failed to count says so
 * rather than opening a PR on a branch it never read.
 *
 * @param value - what the field held.
 * @returns the number, or 0 where the field was absent or not a finite number.
 */
const numberOr = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0;

/**
 * Read what the branch's commits carried.
 *
 * ANYTHING BUT `true` OR `false` IS `unknown`, which is the answer that claims
 * nothing. A shell whose `git show` failed sends neither boolean, and reading
 * that absence as `false` would put the *carries no implementation* notice on a
 * branch whose diff was simply never taken.
 *
 * @param value - what the field held.
 * @returns the reading.
 */
const carriedWorkFrom = (value: unknown): boolean | 'unknown' =>
  typeof value === 'boolean' ? value : 'unknown';

/**
 * Read one row's state.
 *
 * ANYTHING THE ENTRY CANNOT READ IS `OPEN`, so it refuses as today. The other
 * direction opens a duplicate PR on a parse defect, and Bitbucket does not
 * always refuse a duplicate, so the host is no safety net there.
 *
 * @param value - what the row's `state` field held.
 * @returns the state.
 */
const stateFrom = (value: unknown): SlicePrState =>
  value === 'MERGED' || value === 'CLOSED' ? value : 'OPEN';

/**
 * Read the `pr-list` rows a caller took for the branch.
 *
 * AN ABSENT `prs` IS NO ROWS FOUND, which is the outage path: a `pr-list` that
 * could not be asked gives the shell nothing and the opening proceeds. It never
 * means *closed* — a missing answer is not a negative one.
 *
 * A ROW NAMING NO PR IS DROPPED, because it can neither be refused on nor named
 * in a body.
 *
 * @param value - the request's `prs` array, or anything else.
 * @returns the rows, in the order the caller gave them.
 */
const prsFrom = (value: unknown): readonly SlicePrRow[] => {
  if (!Array.isArray(value)) return [];
  const rows: SlicePrRow[] = [];
  for (const row of value as unknown[]) {
    if (typeof row !== 'object' || row === null) continue;
    const given = row as Record<string, unknown>;
    const number = numberOr(given.number);
    if (number <= 0) continue;
    rows.push({ number, state: stateFrom(given.state) });
  }
  return rows;
};

/**
 * Read the readings a caller took.
 *
 * @param value - the request's `readings` object, or anything else.
 * @returns the readings, every absent field read as *nothing was found*.
 */
export const readingsFrom = (value: unknown): SlicePrReadings => {
  const given = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  return {
    branch: stringOr(given.branch),
    base: stringOr(given.base),
    planSlug: stringOr(given.planSlug),
    planFile: stringOr(given.planFile),
    planTitle: stringOr(given.planTitle),
    sliceName: stringOr(given.sliceName),
    briefFile: stringOr(given.briefFile),
    prs: prsFrom(given.prs),
    commits: numberOr(given.commits),
    carriedWork: carriedWorkFrom(given.carriedWork),
  };
};

/**
 * Parse one request.
 *
 * @param text - the whole of stdin, one JSON object.
 * @returns the request.
 * @throws when stdin is not one JSON object carrying a `readings` object.
 */
export const requestFrom = (text: string): Request => {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('expected one JSON object on stdin');
  }
  const body = parsed as Record<string, unknown>;
  const readings = body.readings;
  if (typeof readings !== 'object' || readings === null || Array.isArray(readings)) {
    throw new Error("expected a 'readings' object — what the shell measured about the branch");
  }
  return { readings: readingsFrom(readings), draft: body.draft === true, reason: stringOr(body.reason) };
};

/**
 * The path of a branch's brief, relative to the repository root.
 *
 * @param branch - the slice's branch.
 * @returns `.plot/briefs/<last segment of the branch>.md`.
 */
const briefPath = (branch: string): string => `${BRIEFS_DIR}/${branch.slice(branch.lastIndexOf('/') + 1)}.md`;

/** A planning clone that holds the slice's plan, as the body names it. */
export interface PlanPlace {
  /** The clone's absolute path. */
  readonly root: string;
  /** The planning repository as `owner/repo`. */
  readonly repo: string;
  /** Whether the clone's `origin/<default>` holds a file. */
  readonly held: (file: string) => boolean;
}

/**
 * The readings with a plan in a planning clone named there: `planRepo` set,
 * `planFile` relative to the clone, and `briefFile` the clone's brief where
 * its `origin/<default>` holds one. A plan file outside the clone leaves the
 * readings as given.
 *
 * @param readings - what the shell measured.
 * @param place - the declared planning clone, or `undefined`.
 * @returns the readings the rule decides by.
 */
export const placedReadings = (readings: SlicePrReadings, place: PlanPlace | undefined): SlicePrReadings => {
  if (place === undefined) return readings;
  const prefix = place.root.endsWith('/') ? place.root : `${place.root}/`;
  if (!readings.planFile.startsWith(prefix)) return readings;
  const brief = briefPath(readings.branch);
  return {
    ...readings,
    planRepo: place.repo,
    planFile: readings.planFile.slice(prefix.length),
    briefFile: place.held(brief) ? brief : '',
  };
};

/**
 * The declared planning clone, read offline.
 *
 * @param repoRoot - this repository.
 * @param scriptDir - the directory holding `plot-*.sh`.
 * @returns the clone's place, or `undefined` where no clone reads as a source.
 */
export const readPlace = async (repoRoot: string, scriptDir: string): Promise<PlanPlace | undefined> => {
  try {
    const source = await planningCloneGit({ repoRoot, scriptDir }).read({ offline: true });
    if (source.kind !== 'source') return undefined;
    const ref = `origin/${source.mainBranch}`;
    return {
      root: source.root,
      repo: source.repo,
      held: (file) => {
        const read = source.refs.fileExistsSync(ref, file);
        return read.ok && read.value;
      },
    };
  } catch {
    return undefined;
  }
};

/**
 * Decide one slice PR.
 *
 * @param request - what the caller asked.
 * @returns the domain's result — the PR to open, or the rule that refused.
 */
export const decide = (request: Request): SlicePrResult =>
  openSlicePr(request.readings, { draft: request.draft, reason: request.reason });

/**
 * The `Branch prefixes` entries the rule reads, from one config read.
 *
 * @param read - the config read of `Branch prefixes` with an empty fallback.
 * @returns the configured entries; Plot's default list where the key is unset;
 *   no entry where the read failed, so a plan-less branch refuses.
 */
export const configuredPrefixes = (read: { readonly ok: boolean; readonly value?: string }): readonly string[] => {
  if (!read.ok) return [];
  const parsed = parseBranchPrefixes(read.value ?? '');
  return parsed.length > 0 ? parsed : DEFAULT_BRANCH_PREFIXES;
};

/**
 * Read stdin, print the decision.
 *
 * Three exit codes, because the caller repairs them differently. A refusal is
 * the branch's own state and the operator reads the sentence; unreadable input
 * is the caller's bug and no operator can act on it.
 *
 * A REFUSAL IS PRINTED WHOLE, as JSON on stdout and as `reason TAB detail` on
 * stderr: the reason is what a shell branches on without matching prose, and
 * the detail is the half a person acts on.
 *
 * @param text - the whole of stdin.
 * @param write - where the answer goes.
 * @param answers - the desk's answers, which the body reports.
 * @param place - the declared planning clone that may hold the plan.
 * @param prefixes - the configured `Branch prefixes` entries, without the trailing slash.
 * @returns the process exit code — 0 decided, 1 refused, 2 unreadable input.
 */
export const run = (
  text: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
  answers: readonly SlicePrAnswer[] = [],
  place?: PlanPlace,
  prefixes: readonly string[] = [],
): number => {
  let request: Request;
  try {
    request = requestFrom(text);
  } catch (err) {
    process.stderr.write(`plot-slice-pr: ${(err as Error).message}\n`);
    return 2;
  }
  const result = decide({ ...request, readings: { ...placedReadings(request.readings, place), answers, branchPrefixes: prefixes } });
  write(`${JSON.stringify(result)}\n`);
  if (isSlicePrRefusal(result)) {
    process.stderr.write(`${result.reason}\t${result.detail}\n`);
    return 1;
  }
  return 0;
};

// Only when RUN, never when imported.
//
// `pathToFileURL` RATHER THAN A TEMPLATE, for the reason `verdicts.ts` records:
// `import.meta.url` is realpath-resolved and percent-encoded and
// `process.argv[1]` is neither, so on macOS — where `/tmp` is a symlink — a
// bundle invoked from a sandbox compared two spellings of one path, the block
// never ran, and the process exited 0 having written nothing.
//
// AND NO ENTRY IN THIS DIRECTORY IMPORTS ANOTHER, which `entry/stack-readings.ts`
// states: in one bundle both spellings resolve to the bundle's own path, so an
// imported entry's main block matches too and runs FIRST.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  const repoRoot = process.env.PLOT_REPO_ROOT ?? process.cwd();
  const scriptDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const place = await readPlace(repoRoot, scriptDir);
  const prefixes = configuredPrefixes(await scriptsShell({ repoRoot, scriptDir }).config('Branch prefixes', ''));
  void endEntry(run(text, (s) => process.stdout.write(s), [], place, prefixes));
}
