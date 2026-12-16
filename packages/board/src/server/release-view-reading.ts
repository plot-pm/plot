import { planStoreRef } from '@plot-pm/domain/adapters/plan-store/plan-store-ref';
import { reportsCiChecks } from '@plot-pm/domain/adapters/host/reports-ci-checks';
import { checkedReview, judgedReviewState } from '@plot-pm/domain/rules/checked-review';
import { RELEASE_BRANCH } from '@plot-pm/domain/rules/release-branch';
import { releaseUnbooked, type ReleaseUnbookedAnswer } from '@plot-pm/domain/rules/release-unbooked';
import type { ReleaseViewPr, ReleaseViewReading } from '@plot-pm/domain/rules/release-view';
import type { Host } from '@plot-pm/domain/ports/host';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { BuildBoardOptions } from './board.ts';
import { readConfigAsync } from './board.ts';
import type { Estate } from './estate.ts';
import { releaseUnbookedReadingsFor } from './release-readings.ts';

/** How long the board reuses one release view reading per repository, in milliseconds. */
export const RELEASE_VIEW_READ_MS = 60_000;

/** The host and the refs the release view reads through. */
export type ReleaseViewEstate = Pick<Estate, 'host' | 'refs'>;

/**
 * Reads the open release PR from the host: the PR on `changeset-release/<default branch>`, its
 * `plot/review` judged against the Review app's login, and whether the host reports a CI rollup.
 *
 * @param host - the host port.
 * @param defaultBranch - the default branch's name.
 * @returns the PR reading, `'none'` where no release PR is open, `'unaskable'` where the host did not answer;
 *   with `reviewApp` and `ciAsked`.
 */
const readReleasePr = async (
  host: Host,
  defaultBranch: string,
): Promise<Pick<ReleaseViewReading, 'pr' | 'reviewApp' | 'ciAsked'>> => {
  const [backend, writer, lookup] = await Promise.all([
    host.backend(),
    host.reviewWriter(),
    host.prState(`changeset-release/${defaultBranch}`, { withChecks: true }),
  ]);
  const reviewApp: ReleaseViewReading['reviewApp'] = writer.ok ? writer.value !== '' : 'unaskable';
  const ciAsked = backend.ok ? reportsCiChecks(backend.value) : true;
  if (!lookup.ok) return { pr: 'unaskable', reviewApp, ciAsked };
  const pr = lookup.value;
  if (pr === null || pr.state !== 'OPEN' || !RELEASE_BRANCH.test(pr.head)) return { pr: 'none', reviewApp, ciAsked };
  const base: ReleaseViewPr = {
    number: pr.number,
    head: pr.head,
    url: pr.url,
    ...(pr.headSha === undefined ? {} : { headSha: pr.headSha }),
    ...(pr.ciChecks === undefined ? {} : { ciChecks: pr.ciChecks }),
    ...(pr.checksSha === undefined ? {} : { checksSha: pr.checksSha }),
  };
  if (reviewApp !== true || pr.headSha === undefined) return { pr: base, reviewApp, ciAsked };
  const review = await host.prReview(pr.number);
  if (!review.ok || !writer.ok) return { pr: base, reviewApp, ciAsked };
  const state = judgedReviewState(checkedReview(review.value, writer.value));
  if (state === null) return { pr: base, reviewApp, ciAsked };
  return {
    pr: { ...base, plotReview: state, plotReviewSha: review.value.sha, plotReviewJudged: state, plotReviewCheckedSha: review.value.sha },
    reviewApp,
    ciAsked,
  };
};

/**
 * Asks `releaseUnbooked` over git at `origin/<default branch>`.
 *
 * @param opts - the board options.
 * @param refs - the refs port.
 * @param defaultBranch - the default branch's name.
 * @returns the rule's answer.
 */
const readUnbooked = async (opts: BuildBoardOptions, refs: Refs, defaultBranch: string): Promise<ReleaseUnbookedAnswer> => {
  const ref = `origin/${defaultBranch}`;
  const planDir = (await readConfigAsync(opts, 'Plan directory', 'docs/plans/')).replace(/\/+$/, '');
  const readings = await releaseUnbookedReadingsFor({
    refs,
    plans: planStoreRef(refs, { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }, ref, planDir),
    ref,
    sprintDir: await readConfigAsync(opts, 'Sprint directory', 'docs/sprints/'),
  });
  return releaseUnbooked(readings);
};

/**
 * The release view's reading: the open release PR from the host and the unbooked release from git.
 * Reads no fleet payload and no fleetd file.
 *
 * @param opts - the board options.
 * @param estate - the host and the refs.
 * @returns the reading; each part `'unaskable'` where its read failed.
 */
export const readReleaseView = async (opts: BuildBoardOptions, estate: ReleaseViewEstate): Promise<ReleaseViewReading> => {
  const branch = await estate.refs.defaultBranch().catch(() => null);
  if (branch === null || !branch.ok) return { pr: 'unaskable', unbooked: 'unaskable', reviewApp: 'unaskable', ciAsked: true };
  const [pr, unbooked] = await Promise.all([
    readReleasePr(estate.host, branch.value).catch(
      (): Pick<ReleaseViewReading, 'pr' | 'reviewApp' | 'ciAsked'> => ({ pr: 'unaskable', reviewApp: 'unaskable', ciAsked: true }),
    ),
    readUnbooked(opts, estate.refs, branch.value).catch((): ReleaseUnbookedAnswer => 'unaskable'),
  ]);
  return { ...pr, unbooked };
};

const memo = new Map<string, { at: number; reading: Promise<ReleaseViewReading> }>();

/**
 * The release view's reading, read at most once per {@link RELEASE_VIEW_READ_MS} per repository.
 *
 * @param opts - the board options.
 * @param estate - the host and the refs.
 * @param now - the current time, epoch milliseconds.
 * @param read - the reading; {@link readReleaseView} where absent.
 * @returns the held reading while it is younger than the bound, else a new one.
 */
export const releaseViewReadingFor = async (
  opts: BuildBoardOptions,
  estate: ReleaseViewEstate,
  now: number = Date.now(),
  read: typeof readReleaseView = readReleaseView,
): Promise<ReleaseViewReading> => {
  const held = memo.get(opts.repoRoot);
  if (held !== undefined && now - held.at >= 0 && now - held.at < RELEASE_VIEW_READ_MS) return held.reading;
  const reading = read(opts, estate);
  memo.set(opts.repoRoot, { at: now, reading });
  return reading;
};

/**
 * Drops every held reading, so the next call reads again; called after an approval or a booking lands.
 */
export const forgetReleaseView = (): void => {
  memo.clear();
};
