import {
  bindChecks,
  rowsToBind,
  SHA_LOOKUPS_PER_PASS,
  type BoundChecks,
  type JenkinsShaRun,
  type PrRowHead,
} from '@plot-pm/domain/rules/jenkins-pr-checks';
import { bitbucketPrState, bitbucketReview } from '@plot-pm/domain/rules/bitbucket-pr-reading';
import {
  bindReviewRows,
  bindStatusRows,
  reviewRowsToRead,
  rowsToRead,
  type BuildStatus,
  type CheckedRowHead,
} from '@plot-pm/domain/adapters/host/bitbucket-build-statuses';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';

/**
 * Binds Jenkins PR-row checks to head commits — the rules `rowsToBind` and
 * `bindChecks` reached from `plot-host.sh`, once per `pr-list` pass.
 *
 * ```
 * { jq -c . <<<"$colours"; jq -c . <<<"$rows"; jq -c . <<<"${bound:-null}"; } | plot-jenkins-pr-checks.mjs rows
 * <branch>\t<sha>\t<job>                      # one row to read by sha
 * printf '<branch>\t<sha>\t<job>\t<runs json>\n' | plot-jenkins-pr-checks.mjs bind
 * {"<branch>":{"checks":"green","job":"<job>","checksSha":"<sha>"}}
 * ```
 *
 * `rows`'s third stdin line is the caller's PR index, read-only: branch ->
 * the `checksSha` already on record there. Absent (`null` or no line) where
 * the caller holds no index — every row then sorts exactly as it always has.
 * See `rowsToBind`'s rotation note.
 *
 * Two more verbs fold what the shell read for Bitbucket (`pr-state`, `pr-review`):
 *
 * ```
 * printf '<pr json|null>\n<colours json|null>\n<bound json|null>\n<status-bind answer|null>\n' | plot-jenkins-pr-checks.mjs state
 * printf '<sha>\n<statuses json>\n<comments json>\n' | plot-jenkins-pr-checks.mjs review
 * ```
 *
 * Two verbs fold a Bitbucket head commit's build statuses where no Jenkins
 * answered (`pr-list`, `pr-state --with-checks`):
 *
 * ```
 * plot-jenkins-pr-checks.mjs status-rows '<open rows json>' '<bound json|null>'
 * <branch>\t<sha>                             # one row to read statuses for
 * printf '<branch>\t<statuses json>\n' | plot-jenkins-pr-checks.mjs status-bind '<open rows json>' '<bound json|null>'
 * {"<branch>":{"checks":"failing","checksSha":"<sha>","failing_checks":["<key>"]}}
 * ```
 *
 * `status-bind` answers every OPEN row: a named row with no array line reads
 * `checksLookup: 'broken'`, a row past the cap `checksLookup: 'skipped'`. A
 * row read in full also carries `ciChecks` and the `plot/review` fields
 * (`plotReview`, `plotReviewSha`, `plotReviewAt`) from the same statuses.
 *
 * Where Jenkins answered, a third argument names the Jenkins-bound checks
 * (`bind`'s answer, `null` where it gave none), and both verbs read
 * `plot/review` only: `status-rows` names the rows Jenkins reads green on
 * their head (`reviewRowsToRead`), and `status-bind` answers those rows'
 * review fields alone (`bindReviewRows`):
 *
 * ```
 * plot-jenkins-pr-checks.mjs status-rows '<open rows json>' '<bound json|null>' '<jenkins bound json|null>'
 * printf '<branch>\t<statuses json>\n' | plot-jenkins-pr-checks.mjs status-bind '<open rows json>' '<bound json|null>' '<jenkins bound json|null>'
 * {"<branch>":{"plotReview":"success","plotReviewSha":"<sha>","plotReviewAt":"<time>"}}
 * ```
 * `state`'s fourth line is that answer, and its entry for the row's head
 * replaces the row's check fields.
 *
 * `state` reads the row as named for a sha lookup where `rowsToBind` names it
 * from `colours` alone — the same answer `rows` gave the shell for this one
 * row — so a named row with no `bound` entry reads `checksLookup: 'broken'`.
 *
 * The shell keeps the transport: it makes the Jenkins call per listed row and
 * the branch-colour map. This entry reads stdin only and spawns nothing.
 *
 * `bind` answers only the rows whose `<runs json>` is a JSON array. A row whose
 * lookup could not ask Jenkins is left out or carries anything else, and gets
 * no bound entry; the caller decides what that row reads.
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
  if (!['rows', 'bind', 'state', 'review', 'status-rows', 'status-bind'].includes(verb ?? '')) {
    warn('plot-jenkins-pr-checks: usage: plot-jenkins-pr-checks.mjs <rows|bind|state|review|status-rows|status-bind> < readings\n');
    return EXIT.usage;
  }
  const lines = stdin.split('\n');
  if (verb === 'status-rows' || verb === 'status-bind') {
    const parsedRows = parseLine(argv[1] ?? '');
    const rows = Array.isArray(parsedRows) ? (parsedRows as PrRowHead[]) : [];
    const parsedBound = parseLine(argv[2] ?? '');
    const bound = parsedBound !== null && typeof parsedBound === 'object' ? (parsedBound as Record<string, string>) : {};
    const reviewOnly = argv.length > 3;
    const parsedJenkins = parseLine(argv[3] ?? '');
    const jenkins = parsedJenkins !== null && typeof parsedJenkins === 'object'
      ? (parsedJenkins as Record<string, Partial<BoundChecks>>)
      : {};
    const checked: CheckedRowHead[] = rows.map((row) => ({
      ...row, checks: jenkins[row.headRefName]?.checks ?? '', checksSha: jenkins[row.headRefName]?.checksSha ?? '',
    }));
    if (verb === 'status-rows') {
      for (const r of reviewOnly ? reviewRowsToRead(checked, bound) : rowsToRead(rows, bound)) write(`${r.branch}\t${r.sha}\n`);
      return EXIT.ok;
    }
    const answers: Record<string, BuildStatus[]> = {};
    for (const line of lines) {
      const [branch, statuses] = line.split('\t');
      const parsed = parseLine(statuses ?? '');
      if (branch !== undefined && Array.isArray(parsed)) answers[branch] = parsed as BuildStatus[];
    }
    write(`${JSON.stringify(reviewOnly ? bindReviewRows(checked, bound, answers) : bindStatusRows(rows, bound, answers))}\n`);
    return EXIT.ok;
  }
  if (verb === 'state') {
    const [pr, colours, bound, overlay] = [0, 1, 2, 3].map((i) => parseLine(lines[i] ?? ''));
    const head = pr as { source?: { branch?: { name?: string }; commit?: { hash?: string } } } | null;
    const wasNamed = head !== null && colours !== null && typeof colours === 'object'
      && rowsToBind(
        [{ headRefName: head.source?.branch?.name ?? '', headRefOid: head.source?.commit?.hash ?? '' }],
        colours as Record<string, { checks?: string; job?: string }>,
      ).length > 0;
    const row = bitbucketPrState(pr as never, colours as never, bound as never, wasNamed);
    const statusChecks = (overlay as Record<string, object> | null)?.[row.head ?? ''] ?? {};
    write(`${JSON.stringify({ ...row, ...statusChecks })}\n`);
    return EXIT.ok;
  }
  if (verb === 'review') {
    const [statuses, comments] = [1, 2].map((i) => (parseLine(lines[i] ?? '') as { values?: never[] } | null)?.values ?? []);
    write(`${JSON.stringify(bitbucketReview(lines[0] ?? '', statuses, comments))}\n`);
    return EXIT.ok;
  }
  if (verb === 'rows') {
    const colours = parseLine(lines[0] ?? '');
    const rows = parseLine(lines[1] ?? '');
    if (colours === null || typeof colours !== 'object' || !Array.isArray(rows)) return EXIT.ok;
    const parsedBound = parseLine(lines[2] ?? '');
    const bound = parsedBound !== null && typeof parsedBound === 'object'
      ? (parsedBound as Record<string, string>)
      : {};
    for (const r of rowsToBind(
      rows as PrRowHead[], colours as Record<string, { checks?: string; job?: string }>,
      SHA_LOOKUPS_PER_PASS, bound,
    )) {
      write(`${r.branch}\t${r.sha}\t${r.job}\n`);
    }
    return EXIT.ok;
  }
  const bound: Record<string, BoundChecks> = {};
  for (const line of lines) {
    if (line === '') continue;
    const [branch, sha, job, runs] = line.split('\t');
    const parsed = parseLine(runs ?? '');
    if (branch === undefined || sha === undefined || job === undefined) continue;
    const hit = bindChecks(Array.isArray(parsed) ? (parsed as JenkinsShaRun[]) : null, job, sha);
    if (hit !== null) bound[branch] = hit;
  }
  write(`${JSON.stringify(bound)}\n`);
  return EXIT.ok;
};

// Only when RUN, never when imported; `pathToFileURL` for the macOS `/tmp`
// symlink reason `merge-subject.ts` records.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  void endEntry(run(process.argv.slice(2), Buffer.concat(chunks).toString('utf8')));
}
