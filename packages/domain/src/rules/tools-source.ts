/**
 * Where a pinned verification run takes its tools from.
 *
 * `vendored`: the judged repository's default branch holds both bundles at the
 * running bundle's own path, and the run builds a tools tree there. `installed`:
 * it does not, and the run uses the installed Plot that is running.
 */
export type ToolsSource = 'vendored' | 'installed';

/** What the caller read in the tools tree at `origin/<default>`. */
export interface ToolsTreeReading {
  /** Whether `<scriptsRel>/board/plot-verify.mjs` exists in the tools tree. */
  readonly verifyBundle: boolean;
  /** Whether `<scriptsRel>/board/plot-local-checks.mjs` exists in the tools tree. */
  readonly localChecksBundle: boolean;
}

/**
 * Names the source of a run's tools.
 *
 * @param reading - which of the two bundles the tools tree holds.
 * @returns `vendored` where the tools tree holds both bundles, `installed` where either is absent.
 */
export const toolsSourceOf = (reading: ToolsTreeReading): ToolsSource =>
  reading.verifyBundle && reading.localChecksBundle ? 'vendored' : 'installed';
