import type { BlockingRun, BuildRun, ShaRun, WorkflowShaRun } from '../../entities/build.ts';
import type { LimitReading } from '../../entities/limit.ts';
import { answered, failed, type PortResult } from '../../port-result.ts';
import type { BuildPort, BuildSystem } from '../../ports/build.ts';

/** The CI system a fixture answers as. */
export interface BuildFixture {
  /** Which system the fixture claims to be; `''` reads as no CI declared. */
  system?: string;
  /**
   * The run history `runs` reports, by branch.
   *
   * A branch with no entry answers `[]` — the system was asked and holds no
   * runs for it. It is never a refusal: a fixture knows its own estate and has
   * nothing to be throttled by.
   */
  runs?: Readonly<Record<string, readonly BuildRun[]>>;
  /**
   * The sha-pinned runs `runForSha` reports, by branch then sha.
   *
   * A branch with no entry, or with an entry that holds no run for the asked
   * sha, answers null — the same answer the real connectors give for a
   * branch that has no runs at all, or none for this commit.
   */
  shaRuns?: Readonly<Record<string, readonly ShaRun[]>>;
  /**
   * The runs `runsForSha` reports, by branch then sha.
   *
   * A pair with no entry answers `[]`: asked, and CI has not reached it.
   */
  workflowRuns?: Readonly<Record<string, Readonly<Record<string, readonly WorkflowShaRun[]>>>>;
  /**
   * The runs `blockingRuns` reports, by branch. A branch with no entry answers `[]`.
   */
  blocking?: Readonly<Record<string, readonly BlockingRun[]>>;
  /** Receives each `blockingRuns` call, for tests asserting how often it was asked. */
  onBlockingRuns?: (branch: string, headSha: string) => void;
  /** Counts the `runsForSha` calls the port receives, for tests asserting zero. */
  onRunsForSha?: (branch: string, sha: string) => void;
  /** Receives each `rerunFailed` call, so a test asserts the write happened and how often. */
  onRerunFailed?: (branch: string, sha: string) => void;
  /** Receives each `rerunAll` call, so a test asserts the write happened and how often. */
  onRerunAll?: (branch: string, sha: string) => void;
  /**
   * The limit readings `limit` reports.
   *
   * Empty by default, and that is an ANSWER: a fixture told nothing about
   * limits stands for a connector that meters nothing.
   */
  limits?: readonly LimitReading[];
  /** Whether every read fails outright. */
  fails?: boolean;
}

/**
 * A `BuildPort` that answers from values, reaching nothing.
 *
 * The connectors beside it spawn `plot-host.sh`, so a test asserting what a
 * board renders from a run history needs one that reaches nothing — otherwise
 * the assertion is about whichever CI the machine running the test happens to
 * be configured for.
 *
 * IT IS NOT `buildNone`. That one stands for a repository with no CI and
 * answers `unaskable` everywhere; this one stands for a CI that is there, and
 * answers.
 *
 * @param fixture - the estate to answer from.
 * @returns a `BuildPort` backed by those values.
 */
export const buildFixture = (fixture: BuildFixture = {}): BuildPort => {
  const runs = fixture.runs ?? {};
  const shaRuns = fixture.shaRuns ?? {};
  const broken = fixture.fails === true;
  return {
    system: (): BuildSystem => fixture.system ?? 'fixture',

    runs: async (branch, limit): Promise<PortResult<readonly BuildRun[]>> => {
      if (broken) return failed();
      const history = runs[branch] ?? [];
      return answered(limit === undefined ? history : history.slice(0, limit));
    },

    runForSha: async (branch, sha): Promise<PortResult<ShaRun | null>> => {
      if (broken) return failed();
      const history = shaRuns[branch] ?? [];
      // ONLY THE ASKED-FOR SHA, matching the real connectors: a run for any
      // other commit is not evidence about this one.
      return answered(history.find((run) => run.sha === sha) ?? null);
    },

    runsForSha: async (branch, sha): Promise<PortResult<readonly WorkflowShaRun[]>> => {
      fixture.onRunsForSha?.(branch, sha);
      if (broken) return failed();
      return answered(fixture.workflowRuns?.[branch]?.[sha] ?? []);
    },

    blockingRuns: async (branch, headSha): Promise<PortResult<readonly BlockingRun[]>> => {
      fixture.onBlockingRuns?.(branch, headSha);
      if (broken) return failed();
      return answered(fixture.blocking?.[branch] ?? []);
    },

    rerunFailed: async (branch, sha): Promise<PortResult<null>> => {
      fixture.onRerunFailed?.(branch, sha);
      return broken ? failed() : answered(null);
    },

    rerunAll: async (branch, sha): Promise<PortResult<null>> => {
      fixture.onRerunAll?.(branch, sha);
      return broken ? failed() : answered(null);
    },

    limit: async (): Promise<PortResult<readonly LimitReading[]>> => {
      if (broken) return failed();
      return answered(fixture.limits ?? []);
    },

    // NULL WHERE NOTHING REFUSED, and the fixture's own sentence where a read
    // was told to break. A fixture that reported no refusal after failing would
    // let a test assert a silence the real connector never produces.
    lastRefusal: (): string | null => (broken ? 'build fixture: told to fail' : null),
  };
};
