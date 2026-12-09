// The narrow import path, not the package root: `@plot-pm/domain` re-exports
// every entity and rule, and esbuild bundles what it is given.
import { planShape } from '@plot-pm/domain/rules/plan-shape';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';

/**
 * Reads of one plan's text, reached without HTTP.
 *
 * ```
 * plot-plan-checks.mjs shape < docs/plans/<plan>.md
 * {"shape":"A","shape_raw":"A — data model; a technology expert","slices":[{"branch":"feature/x","shape":"A"}]}
 * ```
 *
 * The plan arrives on stdin, so the entry spawns nothing and opens nothing, for
 * the reason `entry/panel.ts` gives: the one I/O call stays in the caller.
 */

/** The exit codes the caller reads. */
export const EXIT = {
  /** The verb read the plan. */
  ok: 0,
  /** The verb is unknown. */
  usage: 2,
} as const;

/** Each verb: the plan's text in, the answer out. */
export const VERBS: Readonly<Record<string, (text: string) => string>> = {
  shape: (text) => `${JSON.stringify(planShape(text))}\n`,
};

/**
 * Prints the answer of one verb.
 *
 * @param argv - the verb.
 * @param stdin - the plan's text.
 * @param write - where the answer goes.
 * @returns the process exit code: 0 for every plan a verb reads, a plan with
 *   no shape included; 2 for an unknown verb.
 */
export const run = (
  argv: readonly string[],
  stdin: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
): number => {
  const verb = argv[0] === undefined ? undefined : VERBS[argv[0]];
  if (!verb) {
    process.stderr.write(`plot-plan-checks: usage: plot-plan-checks.mjs ${Object.keys(VERBS).join('|')} < plan.md\n`);
    return EXIT.usage;
  }
  write(verb(stdin));
  return EXIT.ok;
};

// Only when run, never when imported. `pathToFileURL` over the realpath, for
// the reason `entry/panel.ts` gives.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  void endEntry(run(process.argv.slice(2), Buffer.concat(chunks).toString('utf8')));
}
