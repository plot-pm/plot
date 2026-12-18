import type { Issue, IssueAnswer, IssueIndex, IssueIndexRow, Landed, TicketPlan } from '@plot-pm/domain';
import { fleetdHeartbeatIn, trackerForIssues, HOST_ISSUE_LISTERS, TICKET_SOURCES, TRACKER_LISTERS } from '@plot-pm/domain/adapters';
import { HOST_BRANCH_URL_SCHEMES } from '@plot-pm/domain/adapters/host/host-branch-urls';
import { issueIndexFile } from '@plot-pm/domain/adapters/issue-index/issue-index-file';
import { ISSUE_INDEX_CLOSED_DAYS, ISSUE_INDEX_OPEN_LIMIT } from '@plot-pm/domain/entities/issue-index';
import { branchUrlBase } from '@plot-pm/domain/rules/branch-url';
import { issueIntervalMs } from '@plot-pm/domain/rules/cadence';
import { fleetdReadsIssues } from '@plot-pm/domain/rules/fleetd-live';
import { offlineIssueRows } from '@plot-pm/domain/rules/issue-offline-fallback';
import { issueAbsence, issueSource, type IssueSource } from '@plot-pm/domain/rules/issue-source';
import { ticketSourceOf } from '@plot-pm/domain/rules/ownership';
import { mapsOfRows, type PrRecord } from '@plot-pm/domain/rules/pr-maps';
import { issueKey, type PlanMeta } from '../contract/schema.ts';
import { planSlug, scriptsFor, type BuildBoardOptions } from './board.ts';
import { defaultPlanMetas } from './default-plans.ts';
import { registerIssuesClosedReader, type IssuesClosedAnswer } from './builtin-extensions.ts';
import { deliverabilityOf, type DeliverabilityPorts } from './controllers/deliverability.ts';
import {
  NO_DELIVERY_READINGS,
  registerDeliveryReadings,
  type DeliveryReadings,
  type HostLandedPlan,
  type IssueReading,
  type TicketLaneData,
} from './delivery-readings.ts';
import { realEstate } from './estate.ts';
import { people } from './server-info.ts';
import { stateHomeFor } from './state-home.ts';

/** How long a PR index read serves before the file is read again, in milliseconds. */
const PR_INDEX_READ_MS = 5_000;

/** The open and closed rows the last issue read left, unfiltered. */
interface IssueSets {
  readonly open: readonly IssueIndexRow[];
  readonly closed: readonly IssueIndexRow[];
}

/** What this board read about one repository, outside the agent runtime. */
interface Entry {
  backend: string | null;
  branchUrlBase: string;
  basics: Promise<void> | null;
  prs: Map<number, PrRecord> | null;
  prsReadAt: number;
  issueSets: IssueSets | null;
  issueConnector: string | null;
  reading: IssueReading;
  issueRequests: number;
  issueNextAt: number;
  issueBackoffUntil: number | null;
  issueRun: Promise<void> | null;
}

const entries = new Map<string, Entry>();

const entryFor = (opts: BuildBoardOptions): Entry => {
  const key = `${opts.repoRoot}\0${opts.scriptsDir}`;
  const held = entries.get(key);
  if (held !== undefined) return held;
  const created: Entry = {
    backend: null,
    branchUrlBase: '',
    basics: null,
    prs: null,
    prsReadAt: 0,
    issueSets: null,
    issueConnector: null,
    reading: { issueAnswer: null, issueAbsence: null, issueError: null },
    issueRequests: 0,
    issueNextAt: 0,
    issueBackoffUntil: null,
    issueRun: null,
  };
  entries.set(key, created);
  return created;
};

/** Reads the backend word and the `origin` URL once per repository. */
const readBasics = (opts: BuildBoardOptions, entry: Entry): Promise<void> => {
  entry.basics ??= (async () => {
    const estate = realEstate(opts);
    const backend = await estate.host.backend();
    entry.backend = backend.ok ? backend.value : null;
    const origin = await estate.refs.remoteUrl('origin');
    entry.branchUrlBase = origin.ok ? branchUrlBase(origin.value, HOST_BRANCH_URL_SCHEMES) : '';
  })();
  return entry.basics;
};

/** Reads the PR index file of the backend into the PR map, at most once per {@link PR_INDEX_READ_MS}. */
const readPrIndex = async (opts: BuildBoardOptions, entry: Entry): Promise<void> => {
  const now = Date.now();
  if (entry.backend === null || now - entry.prsReadAt < PR_INDEX_READ_MS) return;
  entry.prsReadAt = now;
  const held = await realEstate(opts).prIndex.read(entry.backend);
  if (held.ok && held.value !== null) entry.prs = mapsOfRows(held.value.rows).byNumber;
};

/** One issue as the issue index holds it. */
const rowOf = (issue: Issue): IssueIndexRow => ({
  number: issue.id,
  title: issue.title,
  url: issue.url,
  ...(issue.createdAt === null ? {} : { createdAt: issue.createdAt }),
  ...(issue.updatedAt === undefined ? {} : { updatedAt: issue.updatedAt }),
  ...(issue.status === '' ? {} : { status: issue.status }),
  ...(issue.statusCategory === '' ? {} : { statusCategory: issue.statusCategory }),
  ...(issue.closedAt === null ? {} : { closedAt: issue.closedAt }),
  ...(issue.assignees.length === 0 ? {} : { assignees: issue.assignees }),
  ...(issue.releases === undefined ? {} : { releases: [...issue.releases] }),
  ...(issue.type === undefined ? {} : { type: issue.type }),
});

const answered = (answer: IssueAnswer, absence: string | null, error: string | null): IssueReading => ({
  issueAnswer: answer,
  issueAbsence: absence,
  issueError: error,
});

/** The source this repository's issues are read from. */
const sourceOf = async (opts: BuildBoardOptions, entry: Entry): Promise<{ declared: string; source: IssueSource }> => {
  const read = await scriptsFor(opts).config('Tracker', '');
  const declared = read.ok ? read.value : '';
  return {
    declared,
    source: issueSource({ declared, gitHost: entry.backend ?? '', listers: TRACKER_LISTERS, hosts: HOST_ISSUE_LISTERS }),
  };
};

/** Installs the issue index fleetd writes, and asks the tracker nothing. */
const installIndex = (entry: Entry, index: IssueIndex | null, expected: 'tracker' | 'git-host'): void => {
  if (index === null) {
    entry.reading = answered('unsupported', 'Open issues are not listed: the fleet has left no issue index to read.', null);
    return;
  }
  if (index.source !== expected) {
    entry.issueSets = null;
    entry.reading = answered(
      'failed',
      null,
      `the issue index holds issues from \`${index.source}\`, and this repository reads them from \`${expected}\``,
    );
    return;
  }
  if (index.connector) entry.issueConnector = index.connector;
  entry.issueSets = { open: index.rows ?? [], closed: index.closed?.rows ?? [] };
  if (index.answer === 'unsupported') {
    entry.reading = answered('unsupported', issueAbsence(index.reason ?? ''), null);
    return;
  }
  entry.reading = index.answer === 'failed'
    ? answered('failed', null, index.reason ?? 'the issue gate failed to read open issues')
    : answered('answered', null, null);
};

/**
 * Reads the open issues and the issues closed in the last
 * {@link ISSUE_INDEX_CLOSED_DAYS} days.
 *
 * Where fleetd's heartbeat says its issue reader runs, the rows come from
 * `issues.json` and the tracker is not asked. A failed open read keeps the
 * rows of the same connector, else the rows of a matching `issues.json`, and
 * waits one issue interval before the next read.
 */
const refreshIssues = async (opts: BuildBoardOptions, entry: Entry): Promise<void> => {
  const startedAt = Date.now();
  const { declared, source } = await sourceOf(opts, entry);
  if (source.ask === 'nobody') {
    entry.issueSets = null;
    entry.reading = answered('unsupported', issueAbsence(source.reason), null);
    entry.issueNextAt = startedAt + issueIntervalMs(1);
    return;
  }
  const heartbeat = await fleetdHeartbeatIn(stateHomeFor(opts)).read();
  if (fleetdReadsIssues(heartbeat.ok ? heartbeat.value : null, startedAt)) {
    const held = await issueIndexFile({ cwd: opts.repoRoot }).read();
    installIndex(entry, held.ok ? held.value : null, source.ask);
    entry.issueNextAt = startedAt + issueIntervalMs(1);
    return;
  }
  const tracker = trackerForIssues(declared, entry.backend ?? '', { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });
  const spent = await tracker.spender();
  const connector = spent.ok ? spent.value.connector : entry.backend ?? '';
  const kept = entry.issueConnector === connector ? entry.issueSets : null;
  entry.issueConnector = connector;
  entry.issueBackoffUntil = null;
  const said = await tracker.issueListOpen(ISSUE_INDEX_OPEN_LIMIT);
  if (!said.ok && said.why === 'unaskable') {
    entry.issueSets = null;
    entry.reading = answered('unsupported', issueAbsence(tracker.lastRefusal() ?? said.reason ?? ''), null);
    entry.issueNextAt = startedAt + issueIntervalMs(1);
    return;
  }
  if (!said.ok) {
    const message = tracker.lastRefusal() ?? 'the issue read failed and said nothing';
    const held = await issueIndexFile({ cwd: opts.repoRoot }).read();
    const offline = offlineIssueRows({ memoryRows: kept?.open ?? null, index: held.ok ? held.value : null, ownSource: source.ask });
    entry.issueSets = offline.from === 'memory'
      ? kept
      : offline.from === 'index'
        ? { open: offline.rows, closed: held.ok ? (held.value?.closed?.rows ?? []) : [] }
        : null;
    entry.reading = answered('failed', null, message);
    entry.issueBackoffUntil = Date.now() + issueIntervalMs(1);
    entry.issueNextAt = entry.issueBackoffUntil;
    return;
  }
  const since = new Date(startedAt - ISSUE_INDEX_CLOSED_DAYS * 86_400_000).toISOString();
  const closed = await tracker.issueListClosed(since, ISSUE_INDEX_OPEN_LIMIT);
  entry.issueRequests = said.value.pages + (closed.ok ? closed.value.pages : 1);
  entry.issueNextAt = startedAt + issueIntervalMs(entry.issueRequests);
  entry.issueSets = {
    open: said.value.issues.map(rowOf),
    closed: closed.ok ? closed.value.issues.map(rowOf) : (kept?.closed ?? []),
  };
  entry.reading = answered('answered', null, null);
};

/** Starts an issue read where one is due and none runs; never waits for it. */
const issuesDue = (opts: BuildBoardOptions, entry: Entry): void => {
  if (entry.issueRun !== null || Date.now() < entry.issueNextAt) return;
  entry.issueRun = refreshIssues(opts, entry)
    .catch((err: unknown) => {
      entry.reading = answered('failed', null, err instanceof Error ? err.message : String(err));
      entry.issueNextAt = Date.now() + issueIntervalMs(1);
    })
    .finally(() => {
      entry.issueRun = null;
    });
};

/** Reads what every reading below needs, and starts an issue read where one is due. */
const prime = async (opts: BuildBoardOptions): Promise<Entry> => {
  const entry = entryFor(opts);
  await readBasics(opts, entry);
  await readPrIndex(opts, entry);
  issuesDue(opts, entry);
  return entry;
};

/** The plans naming each issue key, with no merged count: no pulse is read. */
const ticketPlansOver = (metas: readonly PlanMeta[]): Map<string, TicketPlan[]> => {
  const byIssue = new Map<string, TicketPlan[]>();
  for (const meta of metas) {
    if (meta.issues.length === 0) continue;
    const plan: TicketPlan = {
      slug: planSlug(meta.file),
      title: meta.title || planSlug(meta.file),
      story: meta.story,
      state: meta.phase.toLowerCase(),
      total: meta.slices.flatMap((w) => w.branches).filter((b) => !b.deferred).length,
      merged: null,
    };
    for (const n of meta.issues) {
      const key = issueKey(n);
      byIssue.set(key, [...(byIssue.get(key) ?? []), plan]);
    }
  }
  return byIssue;
};

/** The closed rows `GET /api/issues/closed` last answered, and the wait its last failure set. */
const closedAnswers = new Map<string, { at: number; requests: number; rows: readonly IssueIndexRow[] }>();
const closedBackoffs = new Map<string, { until: number; reason: string }>();

/**
 * Answers `GET /api/issues/closed`: up to 1000 closed issues of any age.
 *
 * A call inside one issue interval of the last answer, or inside a wait the
 * issue read or this route's last failure set, answers the kept rows and asks
 * nothing.
 *
 * @param opts - the board's repo root and scripts directory.
 * @returns the closed rows, whether a tracker call was spent, and the absence sentence.
 */
export const issuesClosedReading = async (opts: BuildBoardOptions): Promise<IssuesClosedAnswer> => {
  const entry = entryFor(opts);
  await readBasics(opts, entry);
  const { declared, source } = await sourceOf(opts, entry);
  if (source.ask === 'nobody') return { rows: [], asked: false, absence: issueAbsence(source.reason) };
  const key = `${opts.repoRoot}\0${opts.scriptsDir}`;
  const cached = closedAnswers.get(key) ?? null;
  const now = Date.now();
  const own = closedBackoffs.get(key) ?? null;
  const holds = [
    entry.issueBackoffUntil !== null && entry.issueBackoffUntil > now ? { until: entry.issueBackoffUntil, reason: entry.reading.issueError } : null,
    own !== null && own.until > now ? { until: own.until, reason: own.reason } : null,
  ].filter((hold): hold is { until: number; reason: string | null } => hold !== null);
  if (holds.length > 0) {
    const last = holds.reduce((a, b) => (b.until > a.until ? b : a));
    const sentence = `Closed issues are not listed: ${last.reason ?? 'the tracker named a wait'}. The next read opens at ${new Date(last.until).toISOString()}.`;
    return { rows: cached?.rows ?? [], asked: false, absence: cached === null ? sentence : null };
  }
  if (cached !== null && now - cached.at < Math.max(issueIntervalMs(entry.issueRequests), issueIntervalMs(cached.requests))) {
    return { rows: cached.rows, asked: false, absence: null };
  }
  const tracker = trackerForIssues(declared, entry.backend ?? '', { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });
  const said = await tracker.issueListClosed(new Date(0).toISOString(), 1000);
  if (!said.ok) {
    const reason = tracker.lastRefusal() ?? (said.why === 'unaskable' ? said.reason : undefined) ?? 'the closed issue read failed and said nothing';
    closedBackoffs.set(key, { until: Date.now() + issueIntervalMs(1), reason });
    return { rows: cached?.rows ?? [], asked: true, absence: cached === null ? `Closed issues are not listed: ${reason}` : null };
  }
  closedBackoffs.delete(key);
  const rows = said.value.issues.map(rowOf);
  closedAnswers.set(key, { at: now, requests: said.value.pages, rows });
  return { rows, asked: true, absence: null };
};

/**
 * The ticket rows and readings the Discovery lanes group, or null before the
 * first issue read answers or where no source lists issues.
 *
 * @param opts - the board's repo root and scripts directory.
 * @returns the lanes' data, or null.
 */
export const ticketLaneData = async (opts: BuildBoardOptions): Promise<TicketLaneData | null> => {
  const entry = await prime(opts);
  if (entry.issueSets === null) return null;
  const metas = await defaultPlanMetas(opts);
  const { source } = await sourceOf(opts, entry);
  return {
    ticketSource: ticketSourceOf(source, entry.backend ?? '', TICKET_SOURCES),
    directory: await people(opts),
    open: entry.issueSets.open,
    closed: entry.issueSets.closed,
    plans: metas === null ? null : ticketPlansOver(metas),
    categoryStated: entry.issueConnector === 'jira',
  };
};

/**
 * The host's issue-page prefix where the git host answers the issues.
 *
 * @param opts - the board's repo root and scripts directory.
 * @param declaredTracker - the `Tracker` value as read, or null where it could not be read.
 * @returns the prefix, or `''`.
 */
const issueUrlBase = (opts: BuildBoardOptions, declaredTracker: string | null): string => {
  const entry = entryFor(opts);
  const repo = entry.branchUrlBase.match(/^(.*\/)(?:tree|branch)\/$/)?.[1];
  if (repo === undefined || declaredTracker === null) return '';
  const source = issueSource({ declared: declaredTracker, gitHost: entry.backend ?? '', listers: TRACKER_LISTERS, hosts: HOST_ISSUE_LISTERS });
  return source.ask === 'git-host' ? `${repo}issues/` : '';
};

/** How long one plan's host answer serves the card before the host is asked again, in milliseconds. */
export const HOST_LANDED_MS = 60_000;

/** Asks the host whether every non-deferred slice of one plan merged. */
const askHostLanded = async (ports: DeliverabilityPorts, plan: HostLandedPlan): Promise<Landed> => {
  const answer = await deliverabilityOf(ports, plan.slug, plan.file);
  if (answer.deliverable && answer.merged > 0) return 'merged';
  return answer.reason === 'cannot-tell' ? 'unknown' : 'not-merged';
};

/**
 * The ports with the plan directory's listing and parse shared across one reading.
 *
 * `deliverabilityOf` reads every plan beside the one it asks about, so each
 * plan asked in one board build reads the same directory; this reads it once.
 *
 * @param ports - the ports of one repository.
 * @returns the same ports, whose `listDir` and `readPlans` answer each argument once.
 */
const sharedPlanReads = (ports: DeliverabilityPorts): DeliverabilityPorts => {
  const listed = new Map<string, ReturnType<DeliverabilityPorts['planStore']['listDir']>>();
  const parsed = new Map<string, ReturnType<DeliverabilityPorts['planStore']['readPlans']>>();
  const store = ports.planStore;
  const planStore: DeliverabilityPorts['planStore'] = {
    ...store,
    listDir: (dir: string) => {
      const held = listed.get(dir) ?? store.listDir(dir);
      listed.set(dir, held);
      return held;
    },
    readPlans: (files: readonly string[]) => {
      const key = files.join('\0');
      const held = parsed.get(key) ?? store.readPlans(files);
      parsed.set(key, held);
      return held;
    },
  };
  return { ...ports, planStore };
};

/**
 * The reading of each plan's landing as the host answers it, for a board with no pulse.
 *
 * One plan's answer serves for {@link HOST_LANDED_MS}; an ask that throws reads `unknown`.
 *
 * @param portsOf - the plan store, host and refs `deliverabilityOf` asks for a repository.
 * @returns the reading: each plan's landing, keyed by plan file.
 */
export const hostLandedOver = (portsOf: (opts: BuildBoardOptions) => DeliverabilityPorts): DeliveryReadings['hostLanded'] => {
  const answers = new Map<string, { at: number; landed: Promise<Landed> }>();
  return async (opts, plans) => {
    const now = Date.now();
    let shared: DeliverabilityPorts | null = null;
    const ports = (): DeliverabilityPorts => (shared ??= sharedPlanReads(portsOf(opts)));
    const landed = await Promise.all(
      plans.map(async (plan): Promise<[string, Landed]> => {
        const key = `${opts.repoRoot}\0${plan.file}`;
        const held = answers.get(key);
        const entry = held !== undefined && now - held.at < HOST_LANDED_MS
          ? held
          : { at: now, landed: askHostLanded(ports(), plan).catch((): Landed => 'unknown') };
        answers.set(key, entry);
        return [plan.file, await entry.landed];
      }),
    );
    return new Map(landed);
  };
};

/** The host-landed reading over this repository's own estate. */
const hostLanded = hostLandedOver((opts) => {
  const estate = realEstate(opts);
  return { planStore: estate.planStore, host: estate.host, refs: estate.refs };
});

/** The readings only the agent runtime answers, which an extension may supply. */
export type RuntimeReadings = Partial<
  Pick<DeliveryReadings, 'pulse' | 'pulseComplete' | 'lastCompletePulse' | 'boardInputs' | 'fleetState'>
>;

/**
 * Registers the readings Discovery and Planning show from the tracker, the
 * PR index and `origin`, and the closed-issue reader.
 *
 * @param runtime - the pulse, the board inputs and the fleet state an
 *   extension supplies. Every reading it leaves out keeps its
 *   {@link NO_DELIVERY_READINGS} answer, and `deliverability` then asks the
 *   host for each slice's merge.
 */
export const registerPlanningReadings = (runtime: RuntimeReadings = {}): void => {
  registerDeliveryReadings({
    ...NO_DELIVERY_READINGS,
    ...runtime,
    prsByNumber: (opts) => entryFor(opts).prs,
    branchUrlBase: (opts) => entryFor(opts).branchUrlBase,
    issueUrlBase,
    ticketLaneData,
    keptClosedRows: (opts) => closedAnswers.get(`${opts.repoRoot}\0${opts.scriptsDir}`)?.rows ?? null,
    issueReading: (opts) => entryFor(opts).reading,
    hostLanded,
  });
  registerIssuesClosedReader(issuesClosedReading);
};
