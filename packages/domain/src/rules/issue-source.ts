import type { IssueAnswer } from '../entities/issue.js';
import type { TicketSource } from './ownership.js';

/** A tracker scheme some connector can list open issues from. */
export interface IssueLister {
  /** The scheme, lowercased, as the `Tracker` key's first word names it. */
  readonly scheme: string;
  /** The one git host this scheme lists from, where it lists from only one. */
  readonly onlyOnHost?: string;
  /** How this scheme's issues name their assignees; absent where they cannot be matched to a reader. */
  readonly assignees?: TicketSource;
}

/** A git host whose own issue list names assignees, and how it names them. */
export interface HostIssueLister {
  /** The git host's backend word, as `plot-host.sh backend` reports it. */
  readonly backend: string;
  /** How this host's issues name their assignees. */
  readonly assignees: TicketSource;
}

/** What a repository says about where its issues live, and what can list them. */
export interface IssueSourceReading {
  /** The `Tracker` config key's value, verbatim; `''` where the repository declared none. */
  readonly declared: string;
  /** The git host's backend word, as `plot-host.sh backend` reports it. */
  readonly gitHost: string;
  /** The schemes a connector lists issues from, as the adapters declare them. */
  readonly listers: readonly IssueLister[];
  /** The git hosts that keep an issue list of their own, as the adapters declare them. */
  readonly hosts: readonly HostIssueLister[];
}

/**
 * Why no open-issue list can be asked.
 *
 * `no-tracker` is a repository that declared `Tracker: plot`, no external
 * tracker, on a git host that keeps no issue list: nothing exists to read, and
 * nothing failed. `not-listed` is every other absence: a tracker that no
 * connector lists here, or a repository that declared none and whose git host
 * keeps none, so a list may exist that the board cannot read.
 */
export type IssueAbsenceKind = 'no-tracker' | 'not-listed';

/**
 * Who answers the open-issue list.
 *
 * `tracker` is a declared tracker whose connector lists issues; `git-host` is a
 * repository that declared no tracker, whose git host lists its own issues;
 * `nobody` is a declared tracker that no connector lists here, or a git host
 * with no issue list, and carries the sentence that says why and the kind of
 * absence.
 */
export type IssueSource =
  | { readonly ask: 'tracker'; readonly scheme: string }
  | { readonly ask: 'git-host' }
  | { readonly ask: 'nobody'; readonly reason: string; readonly absence: IssueAbsenceKind };

/** The prefix `plot-host.sh` puts on every sentence it writes to stderr. */
const SCRIPT_PREFIX = /^plot-host:\s*/;

/** The `Tracker` scheme that means "no external tracker", same as an empty declaration. */
const NO_EXTERNAL_TRACKER = 'plot';

/**
 * The `Tracker` config key's scheme: its first word, lowercased; `''` where
 * `declared` names none.
 *
 * @param declared - the `Tracker` config key's value, verbatim.
 * @returns the scheme, lowercased.
 */
const trackerScheme = (declared: string): string =>
  // The first word, as one string: `split` with a limit of 1 joins to it.
  declared.trim().split(/\s+/, 1).join('').toLowerCase();

/**
 * The reason for a repository that declared no external tracker on a git host
 * with no issue list of its own.
 *
 * An empty declaration is told to declare a tracker. A declaration of
 * {@link NO_EXTERNAL_TRACKER} is told the working pair instead:
 * `Tracker: <suggested> <base URL>` makes the issue list readable, and
 * `Sprint owner: plot` keeps `/plot-sprint` operating, which a declared
 * external tracker alone would hand to that tracker. The suggestion is the
 * first lister that reads from any git host; with none, both declarations are
 * told to declare a tracker.
 *
 * @param reading - the declared `Tracker` value, the git host's backend, and
 *   the listers a suggestion is chosen from.
 * @param scheme - the declared scheme: `''` or {@link NO_EXTERNAL_TRACKER}.
 * @returns the reason an {@link issueSource} `nobody` answer carries.
 */
const hostHasNoIssues = (reading: IssueSourceReading, scheme: string): string => {
  const base = `the git host \`${reading.gitHost}\` has no issue list to read`;
  const suggested = reading.listers.find((l) => l.onlyOnHost === undefined)?.scheme ?? '';
  return scheme === NO_EXTERNAL_TRACKER && suggested !== ''
    ? `${base}; declare \`Tracker: ${suggested} <base URL>\` with \`Sprint owner: plot\``
    : `${base}; declare the issue tracker with the \`Tracker\` config key`;
};

/**
 * Decides who answers a repository's open-issue list.
 *
 * A declared tracker is never answered by the git host in its place: a list
 * from the wrong service is wrong about every row. A repository that declared
 * no tracker, or declared {@link NO_EXTERNAL_TRACKER}, asks its git host where
 * `hosts` names that host, and answers `nobody` where it does not. An
 * unresolved git host (`''`) is asked: the caller resolves it when it asks.
 *
 * @param reading - the declared `Tracker` value, the git host's backend, the
 *   schemes a connector lists, and the git hosts that keep issues.
 * @returns the source to ask, or `nobody` with the reason no list exists and its kind of absence: `no-tracker`
 *   for a declared `plot` on a git host with no issue list, `not-listed` for every other.
 */
export const issueSource = (reading: IssueSourceReading): IssueSource => {
  const scheme = trackerScheme(reading.declared);
  if (scheme === '' || scheme === NO_EXTERNAL_TRACKER) {
    return reading.gitHost === '' || reading.hosts.some((h) => h.backend === reading.gitHost)
      ? { ask: 'git-host' }
      : {
        ask: 'nobody',
        reason: hostHasNoIssues(reading, scheme),
        absence: scheme === NO_EXTERNAL_TRACKER ? 'no-tracker' : 'not-listed',
      };
  }
  const lister = reading.listers.find((l) => l.scheme === scheme);
  if (lister === undefined) {
    return {
      ask: 'nobody',
      absence: 'not-listed',
      reason:
        `no connector lists issues from the declared tracker \`${scheme}\`, ` +
        'and the git host is not asked in its place',
    };
  }
  if (lister.onlyOnHost !== undefined && lister.onlyOnHost !== reading.gitHost) {
    return {
      ask: 'nobody',
      absence: 'not-listed',
      reason:
        `the declared tracker \`${scheme}\` lists issues only where the git host is ` +
        `\`${lister.onlyOnHost}\`, and this repository's git host is \`${reading.gitHost}\``,
    };
  }
  return { ask: 'tracker', scheme };
};

/**
 * The sentence a board shows where the open-issue list cannot be asked.
 *
 * @param reason - why no list exists: an {@link issueSource} reason, or the
 *   sentence `plot-host.sh` wrote with exit 4. A leading `plot-host:` is dropped.
 * @returns one sentence naming the absence and its reason.
 */
export const issueAbsence = (reason: string): string => {
  const why = reason.trim().replace(SCRIPT_PREFIX, '');
  return why === ''
    ? 'Open issues are not listed: this host has no issue tracker.'
    : `Open issues are not listed: ${why}`;
};

/**
 * What the board reads of the tracker: the fetch's answer, or `no-tracker`
 * where the repository declared no external tracker and its git host keeps no
 * issue list.
 */
export type TrackerReading = IssueAnswer | 'no-tracker';

/**
 * Reads the tracker's answer together with the kind of absence behind it.
 *
 * Only an `unsupported` answer that carries the `no-tracker` absence reads as
 * `no-tracker`. An absence never hides a `failed` read or an `answered` one.
 *
 * @param answer - whether the tracker could be asked; `null` before the first read.
 * @param absence - the kind of absence the board recorded beside an `unsupported` answer; `null` or absent where none is known.
 * @returns the answer, with `no-tracker` in place of `unsupported` where the absence says so.
 */
export const trackerReading = (
  answer: IssueAnswer | null,
  absence: IssueAbsenceKind | null | undefined,
): TrackerReading | null => (answer === 'unsupported' && absence === 'no-tracker' ? 'no-tracker' : answer);

/**
 * Who owns a repository's sprints: plot itself, or an external tracker plot
 * defers to.
 *
 * `plot` means `/plot-sprint` operates; `external` carries the tracker's
 * scheme so the decline sentence can name it.
 */
export type SprintOwner =
  | { readonly owns: 'plot' }
  | { readonly owns: 'external'; readonly scheme: string };

/**
 * Decides who owns a repository's sprints.
 *
 * `Sprint owner` and `Tracker` answer independent questions — this repo's
 * sprints versus where its issues live — and a repository that sets neither,
 * or sets only `Tracker`, keeps today's rule unchanged: a declared external
 * tracker's own sprint board and a plot-kept one would update independently of
 * each other and drift apart, so plot declines to keep the second one unless
 * `Sprint owner: plot` says otherwise. `Sprint owner` exists only to let a
 * repository say "plot" to the first question while still naming an external
 * tracker for the second — declaring `Sprint owner` with any other value, or
 * declaring `Sprint owner: plot` with no `Tracker`, decides nothing a bare
 * `Tracker` reading didn't already decide, so the key is read only where it
 * is present and non-empty.
 *
 * @param declaredSprintOwner - the `Sprint owner` config key's value,
 *   verbatim; `''` where the repository declared none.
 * @param declaredTracker - the `Tracker` config key's value, verbatim; `''`
 *   where the repository declared none.
 * @returns `plot` where `/plot-sprint` operates, or `external` with the
 *   tracker's scheme where it declines.
 */
export const sprintOwner = (declaredSprintOwner: string, declaredTracker: string): SprintOwner => {
  const owner = declaredSprintOwner.trim().toLowerCase();
  if (owner === NO_EXTERNAL_TRACKER) return { owns: 'plot' };
  const scheme = trackerScheme(declaredTracker);
  return scheme === '' || scheme === NO_EXTERNAL_TRACKER ? { owns: 'plot' } : { owns: 'external', scheme };
};
