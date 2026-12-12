import {
  correctForRefusal,
  LimitBasisSchema,
  type LimitBasis,
  type LimitReading,
} from '../../entities/limit.js';
import type { Checks, Mergeability, Pr, PrState, ReviewVerdict } from '../../entities/pr.js';
import { answered, failed, unaskable, type PortResult } from '../../port-result.js';
import type {
  CommitStatusWrite,
  Host,
  HostBackend,
  HostRefusal,
  LimitObservation,
  MergedAnswer,
  MergeDest,
  PrListing,
  PrListingQuery,
  PrListingRow,
  PrLookup,
  PrConversationReading,
  PrReviewReading,
} from '../../ports/host.js';
import {
  EXIT_BROKE,
  EXIT_OK,
  EXIT_PARTIAL,
  EXIT_QUOTA,
  EXIT_SECONDARY,
  EXIT_UNASKABLE,
} from '../host-exit.js';
import { bbLimitReading } from '../../rules/bb-ledger.js';
import { asksOtherHost, crossRepoAnswer } from '../../rules/cross-repo-probe.js';
import {
  asJson,
  asJsonLines,
  asLines,
  asText,
  resultOf,
  type RunOptions,
  type ScriptRun,
} from '../run-script.js';
import { processAnswers, scriptRunner, type FixedAnswers } from '../git-dirs/git-dirs.js';
import { listingCompleteness } from './listing-notices.js';
import { scriptPath, type ShellContext } from '../scripts.js';

/** One PR as `plot-host.sh` reports it, before it is read as the entity. */
interface RawPr {
  number?: number;
  repo?: string;
  head?: string;
  base?: string;
  state?: string;
  mergedAt?: string | null;
  mergeCommit?: string;
  draft?: boolean;
  mergeable?: string;
  review?: string;
  checks?: string;
  failing_checks?: string[];
  url?: string;
  title?: string;
  author?: string;
  headSha?: string;
  checksSha?: string;
  ciChecks?: string;
  checkRuns?: { name?: string; status?: string; conclusion?: string; at?: string }[];
}

/** One limit reading as `plot-host.sh` reports it, before it is read as the entity. */
interface RawLimit {
  connector?: string;
  bucket?: string;
  limit?: number | null;
  remaining?: number | null;
  reset?: number | null;
  basis?: string;
  /** `bb rate-limit --json`'s fields, present only where `bb` answered it. */
  requests?: number | null;
  ceiling?: number | null;
  paused_until?: number | null;
  wait_seconds?: number | null;
}

const PR_STATES: readonly string[] = ['OPEN', 'MERGED', 'CLOSED'];
const MERGEABILITY: readonly string[] = ['mergeable', 'conflicting', 'unknown'];
const CHECKS: readonly string[] = ['green', 'pending', 'failing', 'none', 'unknown'];
const REVIEWS: readonly string[] = ['APPROVED', 'CHANGES_REQUESTED', 'REVIEW_REQUIRED', ''];

/** A clean `pr-state` miss: the host holds no PR for the ref. */
const isNoPr = (value: PrLookup): boolean => value === null;

/** A clean `pr-merged` miss: the host merged no PR for the branch. */
const isNotMerged = (value: MergedAnswer): boolean => value === 'not-merged';

/**
 * Reads a host value against the set the entity allows.
 *
 * An unrecognised word becomes the fallback rather than being passed through:
 * the fallbacks here are all the "cannot verify" member of their enum, so a
 * host wording nobody has seen degrades toward unknown and never toward a
 * confident answer.
 */
const oneOf = <T extends string>(value: string | undefined, allowed: readonly string[], fallback: T): T =>
  value !== undefined && allowed.includes(value) ? (value as T) : fallback;

/**
 * Reads one host PR object as the domain's entity.
 *
 * @param raw - the host adapter's JSON object.
 * @returns the PR, with every unstated field at its cannot-verify value.
 */
/**
 * One `plot-host.sh pr-list` row, or a listing row of the same shape, as a {@link Pr}.
 *
 * @param raw - the row.
 * @returns the pull request.
 */
export const prOf = (raw: RawPr): Pr => ({
  number: raw.number ?? 0,
  repo: raw.repo ?? '',
  head: raw.head ?? '',
  base: raw.base ?? '',
  state: oneOf<PrState>(raw.state, PR_STATES, 'OPEN'),
  mergedAt: raw.mergedAt === undefined || raw.mergedAt === '' ? null : raw.mergedAt,
  mergeCommit: raw.mergeCommit ?? '',
  draft: raw.draft ?? false,
  mergeable: oneOf<Mergeability>(raw.mergeable, MERGEABILITY, 'unknown'),
  review: oneOf<ReviewVerdict>(raw.review, REVIEWS, ''),
  checks: oneOf<Checks>(raw.checks, CHECKS, 'unknown'),
  failingChecks: raw.failing_checks ?? [],
  url: raw.url ?? '',
  author: raw.author ?? '',
  ...(raw.headSha ? { headSha: raw.headSha } : {}),
  ...(raw.checksSha ? { checksSha: raw.checksSha } : {}),
  ...(raw.ciChecks ? { ciChecks: oneOf<Checks>(raw.ciChecks, CHECKS, 'unknown') } : {}),
  ...(raw.checkRuns ? { checkRuns: raw.checkRuns.map((run) => ({ name: run.name ?? '', status: run.status ?? '', conclusion: run.conclusion ?? '', at: run.at ?? '' })) } : {}),
});

/** Milliseconds in a second — the script reports `reset` in epoch SECONDS. */
const MS_PER_SECOND = 1000;

/**
 * Reads a number the script may have reported as null, absent or nonsense.
 *
 * ABSENT IS NOT ZERO, and this is the one mapper where that costs something
 * real: a `remaining` of 0 means the bucket is spent and every call is refused,
 * while an absent one means the connector did not say. A fallback of 0 would
 * make an unreported field read as an exhausted budget.
 */
const numberOr = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/**
 * Reads one limit line as the domain's entity.
 *
 * An unrecognised `basis` degrades to `unknown` rather than being passed
 * through — the same rule `oneOf` applies above, and the cannot-verify member
 * here is `unknown`. A word nobody has seen must never arrive as `actual`,
 * which is the one basis a caller is entitled to trust.
 *
 * A reading whose basis is `unknown` carries a null limit whatever the script
 * said: the two would otherwise be able to disagree, and a number tagged
 * *unknown* is the collapse this slice exists to refuse.
 *
 * A line carrying `bb rate-limit --json`'s fields (a numeric `wait_seconds`)
 * is read by `bbLimitReading`, with the line's `limit` as the declared limit.
 *
 * @param raw - the script's JSON object.
 * @param now - the adapter's clock, epoch milliseconds.
 * @returns the reading, with `resetAt` in epoch MILLISECONDS.
 */
const limitOf = (raw: RawLimit, now: number): LimitReading => {
  const waitSeconds = numberOr(raw.wait_seconds);
  if (waitSeconds !== null) {
    const fields = {
      requests: numberOr(raw.requests),
      ceiling: numberOr(raw.ceiling),
      pausedUntil: numberOr(raw.paused_until),
      waitSeconds,
    };
    return bbLimitReading(fields, numberOr(raw.limit), now, raw.connector ?? '');
  }
  const parsed = LimitBasisSchema.safeParse(raw.basis);
  const basis: LimitBasis = parsed.success ? parsed.data : 'unknown';
  const reset = numberOr(raw.reset);
  return {
    connector: raw.connector ?? '',
    bucket: raw.bucket ?? '',
    limit: basis === 'unknown' ? null : numberOr(raw.limit),
    remaining: numberOr(raw.remaining),
    resetAt: reset === null ? null : reset * MS_PER_SECOND,
    basis,
  };
};

/**
 * Which refusal one of `plot-host.sh`'s exit codes names.
 *
 * THE SPLIT FALLS ONE WAY ONLY, which is why this is a switch on known codes
 * rather than a range. `plot-host.sh` gives the specific name only to a message
 * it recognised, and a code this does not know must not be promoted into one:
 * `throttled` and `secondary` each counsel a wait, and a wait does not fix an
 * auth error.
 *
 * `EXIT_PARTIAL` is named here and answers `failed`, which is a decision rather
 * than the fallback it looks like. This kind answers ONE question — how long
 * should a caller wait — and on a partial the states that did not answer failed
 * for ordinary reasons a wait does not fix. The partiality is carried by the
 * rows `record` keeps, not by this word; a fourth kind would be a second place
 * to read it from, and the two would drift.
 *
 * Exported for test — the mapping is the contract between the script's exit
 * codes and the port.
 *
 * @param code - the script's exit code.
 * @returns the refusal kind that code names.
 */
export const refusalKindOfExit = (code: number): HostRefusal['kind'] => {
  if (code === EXIT_QUOTA) return 'throttled';
  if (code === EXIT_SECONDARY) return 'secondary';
  if (code === EXIT_PARTIAL) return 'failed';
  return 'failed';
};

/**
 * The words of a credential a host refused with a `401`: `gh`'s `HTTP 401` and
 * `Bad credentials`, and `bb`'s `error: HTTP 401 — …` or `401 Unauthorized`.
 */
const AUTH_REFUSED = /\bHTTP 401\b|\bBad credentials\b|\b401 Unauthorized\b/i;

/**
 * Which refusal one `plot-host.sh` run names, from its exit code and its words.
 *
 * Exits 5 and 6 name a spent quota and a burst; every other non-zero exit is
 * `auth` where the words name a `401` and `failed` otherwise.
 *
 * @param code - the script's exit code.
 * @param said - what the script said on the failed run.
 * @returns the refusal kind.
 */
export const refusalKindOfRun = (code: number, said: string): HostRefusal['kind'] => {
  const kind = refusalKindOfExit(code);
  if (kind !== 'failed' || code === EXIT_PARTIAL) return kind;
  return AUTH_REFUSED.test(said) ? 'auth' : 'failed';
};

/**
 * The `plot-host.sh` arguments one listing query asks with.
 *
 * @param query - the listing query.
 * @returns the arguments, starting with `pr-list`.
 */
export const prListingArgs = (query: PrListingQuery): string[] => [
  'pr-list',
  ...(query.richOpen === true ? ['--rich-open'] : query.rich === true ? ['--rich'] : []),
  '--state',
  query.state,
  ...(query.limit === undefined ? [] : ['--limit', String(query.limit)]),
  ...(query.since === undefined ? [] : ['--since', query.since]),
  ...(query.branches ?? []).flatMap((branch) => ['--branch', branch]),
  ...(query.boundShas === undefined || Object.keys(query.boundShas).length === 0
    ? []
    : ['--bound-shas', JSON.stringify(query.boundShas)]),
];

/**
 * Parses `pr-list` stdout, one JSON object per line.
 *
 * @returns the rows, or null where a line is not a JSON object.
 */
const listingRowsOf = (stdout: string): PrListingRow[] | null => {
  const rows: PrListingRow[] = [];
  for (const line of stdout.split('\n')) {
    if (line.trim() === '') continue;
    let row: unknown;
    try {
      row = JSON.parse(line);
    } catch {
      return null;
    }
    if (row === null || typeof row !== 'object' || Array.isArray(row)) return null;
    rows.push(row as PrListingRow);
  }
  return rows;
};

/**
 * Reads one `plot-host.sh pr-list` run as a {@link PrListing}.
 *
 * Exit 0 is `answered`, exit 7 `partial` with its rows kept, exit 4
 * `unaskable`, and every other exit `failed` with no rows. The completeness
 * words come from the run's stderr notices ({@link listingCompleteness}). A
 * line of stdout that is not a JSON object fails the call.
 *
 * @param query - the query the run answered.
 * @param run - the run's exit code and streams.
 * @returns the listing; `refusal` is null only on exit 0.
 */
export const prListingOfRun = (query: PrListingQuery, run: ScriptRun): PrListing => {
  const unclaimed = { [query.state]: 'possibly-truncated' as const };
  const said = run.stderr.trim() || run.stdout.trim() || `plot-host.sh exited ${run.code}`;
  if (run.code === EXIT_UNASKABLE) {
    return { answer: 'unaskable', rows: [], complete: unclaimed, refusal: { kind: 'failed', said } };
  }
  if (run.code !== EXIT_OK && run.code !== EXIT_PARTIAL) {
    return { answer: 'failed', rows: [], complete: unclaimed, refusal: { kind: refusalKindOfRun(run.code, said), said } };
  }
  const rows = listingRowsOf(run.stdout);
  if (rows === null) {
    return {
      answer: 'failed',
      rows: [],
      complete: unclaimed,
      refusal: { kind: 'failed', said: 'pr-list printed a line that is not a PR row' },
    };
  }
  if (run.code === EXIT_PARTIAL) {
    return { answer: 'partial', rows, complete: listingCompleteness(said, query.state), refusal: { kind: 'failed', said } };
  }
  return { answer: 'answered', rows, complete: listingCompleteness(run.stderr, query.state), refusal: null };
};

/**
 * Reads the git host through `plot-host.sh`, the one place that speaks to a
 * host CLI.
 *
 * Neither `gh` nor `bb` is invoked here. The script already normalizes both
 * backends and already carries the exit-code contract this layer reads, so
 * calling a CLI directly would be a second implementation of the mapping the
 * script exists to hold.
 *
 * @param context - where the scripts and the repository are.
 * @param answers - the held backend answer; this process's own by default.
 * @param now - the clock a Bitbucket limit reading is taken at, epoch milliseconds; `Date.now` by default.
 * @returns a `Host` backed by the shell adapter.
 */
export const hostShell = (
  context: ShellContext,
  answers: FixedAnswers = processAnswers,
  now: () => number = Date.now,
): Host => {
  const host = scriptPath(context, 'plot-host.sh');
  const inRepo = { cwd: context.repoRoot };
  /** Starts `plot-host.sh` with `PLOT_REPO_ROOT` and `PLOT_GIT_COMMON_DIR` set from the held answers. */
  const runScripted = scriptRunner(context.repoRoot, answers);

  /**
   * Why the last call did not answer — see {@link Host.lastRefusal}.
   *
   * Held here rather than returned because a `PortResult` carries no sentence,
   * and the sentence is the only place the host names its own reset.
   */
  let refusal: HostRefusal | null = null;

  /**
   * Records what this run refused with, and maps it as every adapter does.
   *
   * THE EXIT CODE IS READ EXACTLY ONCE, HERE. `5` is a spent quota, `6` a
   * secondary limit, and `3` anything else that broke — a split `plot-host.sh`
   * makes off the host's wording because `gh` exits 1 for a throttle and for a
   * 503 alike. All three are `failed` to `resultOf` — a caller holding no value
   * holds no value either way — and only the refusal below tells them apart.
   *
   * `4` is `unaskable` and is NOT a refusal: a Bitbucket repo with no tracker
   * is answering, permanently and correctly. Recording it as one would make a
   * standing configuration fact look like an incident worth waiting out.
   *
   * `7` IS AN INCOMPLETE ANSWER, NOT AN ABSENT ONE, and it is the only code
   * that carries both streams. Where several states are asked and some answer,
   * the rows already printed are a real partial answer; `resultOf` maps every
   * non-zero code to `failed` and would discard them. So this parses stdout
   * itself for that one code, and the run still records its refusal — a partial
   * both answers and has something to report, and `lastRefusal` is where the
   * missing states are named.
   *
   * `resultOf` IS NOT TAUGHT THIS. It is shared by seven adapters, and a
   * partial answer is this connector's fact: the multi-state call that produces
   * one exists nowhere else. Teaching it there would hand every filesystem port
   * a reading it never asked for.
   */
  const record = <T>(run: ScriptRun, parse: (stdout: string) => T): PortResult<T> => {
    if (run.code === EXIT_OK || run.code === EXIT_UNASKABLE) {
      refusal = null;
    } else {
      const said = run.stderr.trim() || run.stdout.trim() || `plot-host.sh exited ${run.code}`;
      refusal = { kind: refusalKindOfRun(run.code, said), said };
    }
    if (run.code === EXIT_PARTIAL) {
      try {
        return answered(parse(run.stdout));
      } catch {
        // Rows that will not parse are no answer at all. Falling through to
        // `answered([])` would report a host holding nothing, which is the one
        // reading a partial must never collapse into.
        return resultOf({ ...run, code: EXIT_BROKE }, parse);
      }
    }
    return resultOf(run, parse);
  };

  const ask = async <T>(args: readonly string[], parse: (stdout: string) => T) =>
    record(await runScripted('bash', [host, ...args], inRepo), parse);

  /**
   * The predictions this session has corrected, by `connector/bucket`.
   *
   * THE SESSION IS THE SCOPE, deliberately. A prediction corrected by a refusal
   * is worth more than the shipped guess and less than a measurement, so it
   * lives as long as the process that observed the refusal and no longer.
   * Persisting it is the budget record's question, and that is another slice.
   *
   * Only predictions are held. An `actual` reading is re-read from the response
   * headers of the next call, which is what makes it actual.
   */
  const corrected = new Map<string, number>();
  const keyOf = (reading: LimitReading): string => `${reading.connector}/${reading.bucket}`;

  /** Applies this session's corrections to a freshly-read prediction. */
  const withCorrections = (reading: LimitReading): LimitReading => {
    if (reading.basis !== 'predicted') return reading;
    const learnt = corrected.get(keyOf(reading));
    return learnt === undefined ? reading : { ...reading, limit: learnt };
  };

  /** The readings this session last saw, so an observation knows what to lower. */
  let lastRead: readonly LimitReading[] = [];

  /** Asks the other drivable backend: `plot-host.sh` switches on `PLOT_HOST_OTHER`. */
  const onOtherHost: RunOptions = { ...inRepo, env: { PLOT_HOST_OTHER: '1' } };

  /** Asks `pr-state` once, on the backend `where` selects. */
  const prStateOn = async (args: readonly string[], where: RunOptions): Promise<PortResult<PrLookup>> => {
    const run = await runScripted('bash', [host, ...args], where);
    const answer = record(run, (stdout) => {
      const raw = asJson<RawPr & { state?: string }>(stdout);
      return raw.state === 'NONE' ? null : prOf(raw);
    });
    // Exit 4 keeps its words: a caller refusing on `unaskable` prints what
    // the script said, and `record` clears the refusal for that code.
    if (run.code === EXIT_UNASKABLE && run.stderr.trim() !== '') {
      refusal = { kind: 'failed', said: run.stderr.trim() };
    }
    return answer;
  };

  /** Asks `pr-merged` once, on the backend `where` selects. */
  const prMergedOn = async (args: readonly string[], where: RunOptions): Promise<PortResult<MergedAnswer>> => {
    const run = await runScripted('bash', [host, ...args], where);
    if (run.code === 3) {
      // NOT A REFUSAL. `pr-merged` exits 3 to SAY `unknown` — a contract
      // answer, not a broken call — and it is answered below. Clearing the
      // refusal keeps `lastRefusal` about the last call rather than the last
      // non-zero exit.
      refusal = null;
      return answered<MergedAnswer>('unknown');
    }
    return record(run, (stdout) => {
      const value = asText(stdout);
      if (value !== 'merged' && value !== 'not-merged' && value !== 'unknown') {
        throw new Error(`plot-host: unrecognised merge answer ${value}`);
      }
      return value as MergedAnswer;
    });
  };

  /** Clears the retry's refusal where the first answer stands. */
  const settled = <T>(first: PortResult<T>, answer: PortResult<T>): PortResult<T> => {
    if (answer === first) refusal = null;
    return answer;
  };

  return {
    // THIS ADAPTER JUDGES NO VENDOR. It asks, and it passes on the word the
    // script printed — `HostBackend` is any string, and there is no list here
    // to check it against.
    //
    // DRIVABILITY IS THE SCRIPT'S FACT, NOT A COPY OF IT. `plot-host.sh` either
    // has an arm for a backend or it does not; it exits 4 for one it has no arm
    // for and NAMES the word it was told on stderr. A list here would be a
    // second record of that, and the two would drift in the direction that
    // matters: this file would refuse a host the script had already been
    // taught. Adding a third host is an edit to the script and to nothing in
    // `packages/domain`.
    //
    // SO THE REFUSAL DID NOT DISAPPEAR — IT MOVED, AND IT STILL NAMES THE HOST.
    // `unaskable` is the right answer (no wait fixes an untaught host) but it
    // carries no sentence, and the name is the whole of what a person needs.
    // `record` clears the refusal on exit 4 deliberately — a Bitbucket repo
    // with no tracker is answering, not refusing — so this op sets it after,
    // rather than teaching `record` a distinction only this op can draw.
    backend: async (): Promise<PortResult<HostBackend>> => {
      const run = await answers.backend(host, context.repoRoot);
      const answer = record(run, asText);
      if (run.code === 4) {
        // Falls back to the code because a script that refused without a word
        // still refused. `failed` is the honest kind of the three: `throttled`
        // and `secondary` both promise a wait that would fix it.
        refusal = { kind: 'failed', said: run.stderr.trim() || 'plot-host.sh exited 4' };
      }
      return answer;
    },

    // `unknown` IS REFUSED HERE AS WELL AS IN THE SCRIPT. It is the budget's
    // group name for an unread account, and as a login it matches nobody.
    account: async (): Promise<PortResult<string>> => {
      const read = await ask(['account'], asText);
      return read.ok && (read.value === '' || read.value === 'unknown') ? failed() : read;
    },

    prState: async (ref, opts): Promise<PortResult<PrLookup>> => {
      const args = [
        'pr-state',
        String(ref),
        ...(opts?.withChecks === true ? ['--with-checks'] : []),
        ...(opts?.repo !== undefined ? ['--repo', opts.repo] : []),
      ];
      const first = await prStateOn(args, inRepo);
      if (opts?.repo === undefined || !asksOtherHost(first, isNoPr)) return first;
      return settled(first, crossRepoAnswer(first, await prStateOn(args, onOtherHost), isNoPr));
    },

    prReady: async (pr): Promise<PortResult<void>> => {
      const run = await runScripted('bash', [host, 'pr-ready', String(pr)], inRepo);
      return record(run, () => undefined);
    },

    prClose: async (pr): Promise<PortResult<void>> => {
      const run = await runScripted('bash', [host, 'pr-close', String(pr)], inRepo);
      return record(run, () => undefined);
    },

    prMerged: async (branch, opts): Promise<PortResult<MergedAnswer>> => {
      const args = ['pr-merged', branch, ...(opts?.repo !== undefined ? ['--repo', opts.repo] : [])];
      const first = await prMergedOn(args, inRepo);
      if (opts?.repo === undefined || !asksOtherHost(first, isNotMerged)) return first;
      return settled(first, crossRepoAnswer(first, await prMergedOn(args, onOtherHost), isNotMerged));
    },

    prMergeCommit: async (branch): Promise<PortResult<string>> => {
      const run = await runScripted('bash', [host, 'pr-merge-commit', branch], inRepo);
      // EMPTY IS AN ANSWER AND A FAILURE IS NOT. `pr-merge-commit` exits 0
      // printing nothing where no PR merged; exit 3 is the question failing,
      // and `record` carries that through as a failed result so no caller reads
      // an unreachable host as a branch that carried nothing.
      return record(run, (stdout) => asText(stdout));
    },

    prMergedHeads: async (branch): Promise<PortResult<readonly string[]>> =>
      // Empty stdout is an answer: no PR for this branch merged. Exit 3 is the
      // question failing, and `record` carries it as a failed result.
      ask(['pr-merged-heads', branch], asLines),

    prMergeDests: async (branch): Promise<PortResult<readonly MergeDest[]>> =>
      // One `number<TAB>base<TAB>sha<TAB>mergedAt` line per merged PR. Empty
      // stdout is an answer: no PR for this branch merged. Exit 3 is the
      // question failing, and `record` carries it as a failed result.
      ask(['pr-merge-dest', branch], (stdout) =>
        asLines(stdout).map((line): MergeDest => {
          const [number = '', base = '', mergeCommit = '', mergedAt = ''] = line.split('\t');
          return { number: Number(number), base, mergeCommit, mergedAt };
        }),
      ),

    prCreate: async (request): Promise<PortResult<string>> => {
      // THE BODY GOES THROUGH ARGV, not a heredoc or a temp file. It is
      // markdown holding backticks and newlines, and `plot-host.sh` passes
      // `--body` straight to `gh api`/`bb` — so quoting is the shell's problem
      // only if a shell is involved, and `runProcess` spawns without one.
      const args = [
        host,
        'pr-create',
        '--title',
        request.title,
        '--body',
        request.body,
        '--head',
        request.head,
      ];
      if (request.base !== undefined && request.base !== '') args.push('--base', request.base);
      if (request.draft) args.push('--draft');
      const run = await runScripted('bash', args, inRepo);
      // The URL is the only thing `pr-create` prints: the REST answer's
      // `html_url` on GitHub, the CLI's own line on Bitbucket. A
      // host that opened one and said nothing about where answers `''` — the
      // PR exists either way, and a caller that treated silence as failure
      // would ask for a second one.
      return record(run, (stdout) => asText(stdout));
    },

    prList: (state, limit, since, rich) =>
      ask(
        [
          'pr-list',
          '--state',
          state,
          ...(limit === undefined ? [] : ['--limit', String(limit)]),
          ...(since === undefined ? [] : ['--since', since]),
          ...(rich === true ? ['--rich-open'] : []),
        ],
        (stdout) => asJsonLines<RawPr>(stdout).map(prOf),
      ),

    prListing: async (query): Promise<PrListing> => {
      const listing = prListingOfRun(query, await runScripted('bash', [host, ...prListingArgs(query)], inRepo));
      refusal = listing.refusal;
      return listing;
    },

    limit: async (): Promise<PortResult<readonly LimitReading[]>> => {
      // THE GIT HOST'S BUCKETS, AND ONLY THOSE. CI used to be asked here in the
      // same call, on the grounds that the two are separate axes — which is
      // true, and is why the CI connector now answers for itself. A port that
      // reported another service's headroom beside its own left a caller
      // pacing GitHub calls against a Jenkins estimate it never measured.
      const git = await runScripted('bash', [host, 'limit'], inRepo);
      const readings = record(git, (stdout) => asJsonLines<RawLimit>(stdout).map((raw) => limitOf(raw, now())));
      if (!readings.ok) return readings;
      const all = readings.value.map(withCorrections);
      lastRead = all;
      return answered(all);
    },

    observe: (observed: LimitObservation): void => {
      // A refusal lowers every prediction this session has read, and touches no
      // `actual` one. Nothing here asks the host: an observation is evidence
      // the caller already holds, and spending a request to record it would be
      // the failure mode in miniature.
      if (observed !== 'throttled') return;
      for (const reading of lastRead) {
        const lowered = correctForRefusal(withCorrections(reading), observed);
        if (lowered.limit !== null && lowered.basis === 'predicted') {
          corrected.set(keyOf(reading), lowered.limit);
        }
      }
    },

    // `commit-status` IS BACKEND-GATED IN THE SCRIPT, NOT HERE. `plot-host.sh`
    // exits 4 on anything but GitHub, naming the backend on stderr, so this
    // adapter judges no vendor here either — it reads `resultOf`'s ordinary
    // table (0 answered, 1/3 failed, 4 unaskable) exactly as `prMergeCommit`
    // does, and the script's own exit-1 (bad args) and exit-3 (the App's JWT,
    // installation or write failing) both collapse to `failed`, which is
    // right: neither is a wait-and-retry condition.
    commitStatus: async (write: CommitStatusWrite): Promise<PortResult<true>> => {
      const args = [
        'commit-status',
        write.sha,
        write.state,
        write.context,
        write.description,
        write.targetUrl,
      ];
      const run = await runScripted('bash', [host, ...args], inRepo);
      return record(run, () => true as const);
    },

    // UNLIKE `commit-status`, THIS IS NOT APP-GATED IN THE SCRIPT: a PR
    // comment is an ordinary write the signed-in CLI identity can make, so
    // `plot-host.sh` dispatches it straight to `gh` rather than through a
    // dedicated Node helper minting separate credentials. Bitbucket has no
    // verified `bb` write for this (see `plot-host.sh`'s usage header) and
    // answers `unaskable`.
    prComment: async (pr: number, body: string, marker?: string): Promise<PortResult<true>> => {
      const run = await runScripted('bash', [host, 'pr-comment', String(pr), body, ...(marker === undefined ? [] : [marker])], inRepo);
      return record(run, () => true as const);
    },

    prReview: (number) =>
      ask(['pr-review', String(number)], (stdout) => asJson<PrReviewReading>(stdout)),

    // The shell has no conversation read: `hostReadsFor` composes the
    // in-process one, and a process on the shell transport asks nothing.
    prConversation: async (): Promise<PortResult<PrConversationReading>> =>
      unaskable('the conversation read is in-process only and needs a host credential'),

    // The shell has no commit-to-PR read, for the same reason as the
    // conversation read: `hostReadsFor` composes the in-process one.
    prsOfCommit: async (): Promise<PortResult<readonly Pr[]>> =>
      unaskable('the PRs-of-a-commit read is in-process only and needs a host credential'),

    // BITBUCKET KEEPS NO WRITER. Its statuses claim one through the operator
    // marker (`bitbucketReview`), so `plot-review-writer.mjs bitbucket` reads
    // `Review identity` and answers `review account` under `separate`, else
    // `''`, which `checkedReview` reads as unchecked. Any other backend
    // answers `''` without reading config. `plot-review-writer.mjs` reads the
    // config from `origin/<default>` and never from the working tree.
    reviewWriter: async (): Promise<PortResult<string>> => {
      const be = await answers.backend(host, context.repoRoot);
      const word = be.code === EXIT_OK ? asText(be.stdout) : 'github';
      if (word !== 'github' && word !== 'bitbucket') return answered('');
      const args = word === 'bitbucket' ? ['bitbucket'] : [];
      const run = await runScripted('node', [scriptPath(context, 'plot-review-writer.mjs'), ...args], inRepo);
      return resultOf(run, asText);
    },

    // THE SHELL HAS NO PROTECTION OP. The read is in-process (`host-protection.ts`),
    // and a host composed without it cannot be asked: `unaskable`, never an
    // empty list.
    branchRestrictions: async (): Promise<PortResult<readonly string[]>> => unaskable(),

    lastRefusal: (): HostRefusal | null => refusal,
  };
};
