import { bitbucketPrState, bitbucketReview } from '@plot-pm/domain/rules/bitbucket-pr-reading';
import {
  bindStatusRows,
  rowsToRead,
  type BuildStatus,
} from '@plot-pm/domain/adapters/host/bitbucket-build-statuses';
import type { PrRowHead } from '@plot-pm/domain/rules/sha-lookups';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';

/**
 * Folds what `plot-host.sh` read from Bitbucket for `pr-state`, `pr-review`
 * and `pr-list --rich`. Reads stdin and its arguments only, and spawns nothing.
 *
 * ```
 * printf '<pr json|null>\n<status-bind answer|null>\n' | plot-bitbucket-reading.mjs state
 * printf '<sha>\n<statuses json>\n<comments json>\n' | plot-bitbucket-reading.mjs review
 * plot-bitbucket-reading.mjs status-rows '<open rows json>' '<bound json|null>'
 * <branch>\t<sha>                             # one row to read statuses for
 * printf '<branch>\t<statuses json>\n' | plot-bitbucket-reading.mjs status-bind '<open rows json>' '<bound json|null>'
 * {"<branch>":{"checks":"failing","checksSha":"<sha>","failing_checks":["<key>"]}}
 * ```
 *
 * `state` answers the `pr-state` row; the entry of the second line for the
 * row's head replaces the row's check fields, and with none the row reads
 * `checks: unknown`. `status-bind` answers every OPEN row: a named row with no
 * array line reads `checksLookup: 'broken'`, and a row past the cap
 * `checksLookup: 'skipped'`.
 */

/** The exit codes the caller reads. */
export const EXIT = {
  /** The rule answered. */
  ok: 0,
  /** The caller named no verb, or one this does not have. */
  usage: 2,
} as const;

const parseLine = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};

/**
 * Answers the verb.
 *
 * @param argv - the arguments after the script name.
 * @param stdin - the readings.
 * @param write - where the answer goes.
 * @param warn - where a usage refusal goes.
 * @returns the process exit code.
 */
export const run = (
  argv: string[],
  stdin: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
  warn: (s: string) => void = (s) => process.stderr.write(s),
): number => {
  const verb = argv[0];
  if (!['state', 'review', 'status-rows', 'status-bind'].includes(verb ?? '')) {
    warn('plot-bitbucket-reading: usage: plot-bitbucket-reading.mjs <state|review|status-rows|status-bind> < readings\n');
    return EXIT.usage;
  }
  const lines = stdin.split('\n');
  if (verb === 'status-rows' || verb === 'status-bind') {
    const parsedRows = parseLine(argv[1] ?? '');
    const rows = Array.isArray(parsedRows) ? (parsedRows as PrRowHead[]) : [];
    const parsedBound = parseLine(argv[2] ?? '');
    const bound = parsedBound !== null && typeof parsedBound === 'object' ? (parsedBound as Record<string, string>) : {};
    if (verb === 'status-rows') {
      for (const r of rowsToRead(rows, bound)) write(`${r.branch}\t${r.sha}\n`);
      return EXIT.ok;
    }
    const answers: Record<string, BuildStatus[]> = {};
    for (const line of lines) {
      const [branch, statuses] = line.split('\t');
      const parsed = parseLine(statuses ?? '');
      if (branch !== undefined && Array.isArray(parsed)) answers[branch] = parsed as BuildStatus[];
    }
    write(`${JSON.stringify(bindStatusRows(rows, bound, answers))}\n`);
    return EXIT.ok;
  }
  if (verb === 'state') {
    const [pr, overlay] = [0, 1].map((i) => parseLine(lines[i] ?? ''));
    const row = bitbucketPrState(pr as never, null, null);
    const statusChecks = (overlay as Record<string, object> | null)?.[row.head ?? ''] ?? {};
    write(`${JSON.stringify({ ...row, ...statusChecks })}\n`);
    return EXIT.ok;
  }
  const [statuses, comments] = [1, 2].map((i) => (parseLine(lines[i] ?? '') as { values?: never[] } | null)?.values ?? []);
  write(`${JSON.stringify(bitbucketReview(lines[0] ?? '', statuses, comments))}\n`);
  return EXIT.ok;
};

// Only when RUN, never when imported; `pathToFileURL` for the macOS `/tmp`
// symlink reason `merge-subject.ts` records.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  void endEntry(run(process.argv.slice(2), Buffer.concat(chunks).toString('utf8')));
}
