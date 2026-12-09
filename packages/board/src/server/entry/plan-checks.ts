// The narrow import path, not the package root: `@plot-pm/domain` re-exports
// every entity and rule, and esbuild bundles what it is given.
import { blindPlanText, planShape } from '@plot-pm/domain/rules/plan-shape';
import { duplicateBuilds, type SliceBuilds } from '@plot-pm/domain/rules/duplicate-builds';
import { realpathSync } from 'node:fs';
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
 * ```
 *
 * The input arrives on stdin, so the entry spawns nothing and opens nothing, for
 * the reason `entry/panel.ts` gives: the one I/O call stays in the caller.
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

/** Each verb: its input in, the answer out. A verb throws {@link BadInput} for input it cannot read. */
export const VERBS: Readonly<Record<string, (text: string) => string>> = {
  shape: (text) => `${JSON.stringify(planShape(text))}\n`,
  'duplicate-builds': duplicateBuildsVerb,
  blind: blindPlanText,
};

/**
 * Prints the answer of one verb.
 *
 * @param argv - the verb.
 * @param stdin - the verb's input: a plan's text for `shape` and `blind`,
 *   `plot-plan-meta.sh` JSONL for `duplicate-builds`.
 * @param write - where the answer goes.
 * @returns the process exit code: 0 for every input a verb reads, a plan with
 *   no shape, an empty plan and a batch with no shared name included; 2 for an unknown verb,
 *   or for input the verb cannot read, which prints nothing on stdout.
 */
export const run = (
  argv: readonly string[],
  stdin: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
): number => {
  const verb = argv[0] === undefined ? undefined : VERBS[argv[0]];
  if (!verb) {
    process.stderr.write(`plot-plan-checks: usage: plot-plan-checks.mjs ${Object.keys(VERBS).join('|')} < input\n`);
    return EXIT.usage;
  }
  let answer: string;
  try {
    answer = verb(stdin);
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
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  void endEntry(run(process.argv.slice(2), Buffer.concat(chunks).toString('utf8')));
}
