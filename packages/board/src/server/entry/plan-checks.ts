// The narrow import path, not the package root: `@plot-pm/domain` re-exports
// every entity and rule, and esbuild bundles what it is given.
import { blindPlanText, planShape } from '@plot-pm/domain/rules/plan-shape';
import { duplicateBuilds, type SliceBuilds } from '@plot-pm/domain/rules/duplicate-builds';
import { formatKappa, shapeTally, type PanelFiles, type PlanText } from '@plot-pm/domain/rules/shape-tally';
import { PANEL_DIRECTORY, panelDir } from '@plot-pm/domain/rules/panel';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';

/**
 * Reads of plans, reached without HTTP.
 *
 * ```
 * plot-plan-checks.mjs shape < docs/plans/<plan>.md
 * {"shape":"A","shape_raw":"A — data model; a technology expert","slices":[{"branch":"feature/x","shape":"A"}]}
 *
 * plot-plan-checks.mjs blind < docs/plans/<plan>.md
 * (the plan's text without its shape)
 *
 * plot-plan-meta.sh docs/plans/*.md | plot-plan-checks.mjs duplicate-builds
 * docs/plans/<plan>.md<TAB>youCaseOfItem<TAB>feature/x-one<TAB>feature/x-two
 *
 * plot-plan-checks.mjs shape-tally [plan-dir]
 * <slug><TAB><round><TAB><author><TAB><juror><TAB><agreement><TAB><cited><TAB><cost><TAB><light><TAB><kept>
 * summary<TAB>pairs=<n><TAB>kappa=<k><TAB>excluded=<n><TAB><author>/<juror>=<n> …
 * ```
 *
 * `shape`, `blind` and `duplicate-builds` read stdin, so they spawn nothing and
 * open nothing, for the reason `entry/panel.ts` gives: the one I/O call stays in
 * the caller. `shape-tally` reads files: every `*.md` directly in `plan-dir`
 * (default `docs/plans/`) and every `shape-r<N>-*.md` under `.plot/panels/`, both
 * relative to the working directory. Its input is a few hundred plans and their
 * panel directories, which no caller can pass on one stdin. It spawns nothing,
 * so it does not read the `Plan directory` config key; the caller passes that
 * value as `plan-dir`.
 */

/** The exit codes the caller reads. */
export const EXIT = {
  /** The verb read the plan. */
  ok: 0,
  /** The verb is unknown. */
  usage: 2,
  /** The verb could not read its input. */
  input: 2,
} as const;

/** Thrown by a verb whose input it cannot read; {@link run} prints the message and exits {@link EXIT.input}. */
export class BadInput extends Error {}

const record = (line: string, at: number): Record<string, unknown> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    throw new BadInput(`line ${at}: not JSON`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new BadInput(`line ${at}: not a JSON object`);
  return parsed as Record<string, unknown>;
};

const slicesOf = (rec: Record<string, unknown>): SliceBuilds[] => {
  // `plot-plan-meta.sh` names the slice list `waves`.
  const groups = Array.isArray(rec.waves) ? (rec.waves as unknown[]) : [];
  return groups.flatMap((group) => {
    const branches = (group as { branches?: unknown } | null)?.branches;
    return (Array.isArray(branches) ? branches : []).flatMap((slice: unknown): SliceBuilds[] => {
      const { branch, builds } = (slice ?? {}) as { branch?: unknown; builds?: unknown };
      if (typeof branch !== 'string') return [];
      return [typeof builds === 'string' ? { branch, builds } : { branch }];
    });
  });
};

/**
 * Reports the `builds:` names two or more slices of one plan share.
 *
 * @param text - `plot-plan-meta.sh` JSONL, one record per line; blank lines are skipped.
 * @returns one line per shared name: the record's `file`, the name and every
 *   branch that shares it, separated by tabs; `''` where no name is shared.
 *   A record with an `error` key prints `error<TAB><file>` on stderr and is
 *   skipped.
 * @throws {BadInput} for a line that is not a JSON object.
 */
const duplicateBuildsVerb = (text: string): string => {
  const records = text.split('\n').flatMap((line, i) => (line.trim() === '' ? [] : [record(line, i + 1)]));
  return records
    .flatMap((rec) => {
      const file = typeof rec.file === 'string' ? rec.file : '';
      if ('error' in rec) {
        process.stderr.write(`error\t${file}\n`);
        return [];
      }
      return duplicateBuilds(slicesOf(rec)).map(({ name, branches }) => `${[file, name, ...branches].join('\t')}\n`);
    })
    .join('');
};

/** The `*.md` files directly in `dir`, as plan texts named by their basename without `.md`, sorted by name. */
const readPlans = (dir: string): PlanText[] => {
  let names: string[];
  try {
    names = readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => e.name)
      .sort();
  } catch (e) {
    throw new BadInput(`cannot read the plan directory ${dir}: ${(e as Error).message}`);
  }
  return names.map((name) => ({ slug: name.slice(0, -'.md'.length), text: readFileSync(join(dir, name), 'utf8') }));
};

/** The shape-round files of every panel directory under `cwd`; none where `.plot/panels/` does not exist. */
const readPanels = (cwd: string): PanelFiles[] => {
  let subjects: string[];
  try {
    subjects = readdirSync(join(cwd, PANEL_DIRECTORY), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
  return subjects.map((subject) => {
    const dir = join(cwd, panelDir(subject));
    const files = readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && /^shape-r\d+-.+\.md$/.test(e.name))
      .map((e) => ({ name: e.name, text: readFileSync(join(dir, e.name), 'utf8') }));
    return { subject, files };
  });
};

/**
 * Prints the shape tally of every plan in the plan directory.
 *
 * @param args - `[plan-dir]`, relative to `cwd`; default `docs/plans/`.
 * @param cwd - the directory both paths are relative to.
 * @returns one tab-separated line per plan (slug, round, author letter, juror
 *   letter, agreement, `Cited original:`, `Cost:`, `light` or `no`, kept list),
 *   then one `summary` line with the pair count, the kappa (empty where none
 *   exists), the `Cited original: yes` exclusions and the count per letter pair.
 * @throws {BadInput} where the plan directory cannot be read.
 */
const shapeTallyVerb = (args: readonly string[], cwd: string): string => {
  const { rows, summary } = shapeTally(readPlans(join(cwd, args[0] ?? 'docs/plans')), readPanels(cwd));
  const lines = rows.map((r) =>
    [r.slug, r.round ?? '', r.author, r.juror, r.agreement, r.cited, r.cost, r.light ? 'light' : 'no', r.kept].join('\t'),
  );
  const counts = Object.entries(summary.counts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([pair, n]) => `${pair}=${n}`);
  const head = ['summary', `pairs=${summary.pairs}`, `kappa=${formatKappa(summary.kappa)}`, `excluded=${summary.excluded}`];
  return `${[...lines, [...head, ...counts].join('\t')].join('\n')}\n`;
};

/** Each verb: its input in, the answer out. A verb throws {@link BadInput} for input it cannot read. */
export const VERBS: Readonly<Record<string, (text: string, args: readonly string[], cwd: string) => string>> = {
  shape: (text) => `${JSON.stringify(planShape(text))}\n`,
  'duplicate-builds': duplicateBuildsVerb,
  blind: blindPlanText,
  'shape-tally': (_text, args, cwd) => shapeTallyVerb(args, cwd),
};

/**
 * Prints the answer of one verb.
 *
 * @param argv - the verb and its arguments.
 * @param stdin - the verb's input: a plan's text for `shape` and `blind`,
 *   `plot-plan-meta.sh` JSONL for `duplicate-builds`; `shape-tally` reads none.
 * @param write - where the answer goes.
 * @param cwd - the directory `shape-tally` reads its paths relative to.
 * @returns the process exit code: 0 for every input a verb reads, a plan with
 *   no shape, an empty plan and a batch with no shared name included; 2 for an unknown verb,
 *   or for input the verb cannot read, which prints nothing on stdout.
 */
export const run = (
  argv: readonly string[],
  stdin: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
  cwd: string = process.cwd(),
): number => {
  const verb = argv[0] === undefined ? undefined : VERBS[argv[0]];
  if (!verb) {
    process.stderr.write(`plot-plan-checks: usage: plot-plan-checks.mjs shape|blind|duplicate-builds < input, or plot-plan-checks.mjs shape-tally [plan-dir]\n`);
    return EXIT.usage;
  }
  let answer: string;
  try {
    answer = verb(stdin, argv.slice(1), cwd);
  } catch (e) {
    if (!(e instanceof BadInput)) throw e;
    process.stderr.write(`plot-plan-checks: ${argv[0]}: ${e.message}\n`);
    return EXIT.input;
  }
  write(answer);
  return EXIT.ok;
};

// Only when run, never when imported. `pathToFileURL` over the realpath, for
// the reason `entry/panel.ts` gives.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  // `shape-tally` reads no stdin, so a run from a terminal does not wait for one.
  const chunks: Buffer[] = [];
  if (process.argv[2] !== 'shape-tally') for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  void endEntry(run(process.argv.slice(2), Buffer.concat(chunks).toString('utf8')));
}
