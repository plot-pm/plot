/**
 * Which Plot plugin install applies to a repository, and which board artifact
 * the plugin route answers with.
 *
 * **THE INSTALLED PLUGIN IS THE ONE `installed_plugins.json` NAMES.** Claude
 * Code keeps two copies of a marketplace plugin on disk:
 * `~/.claude/plugins/marketplaces/<marketplace>/` is the git checkout of the
 * MARKETPLACE and tracks its default branch, unreleased commits included, while
 * the plugin a session loads is the copy at the entry's `installPath`,
 * `~/.claude/plugins/cache/<marketplace>/plot/<version>/`. Measured 2026-12-10
 * with plot@plot-marketplace 2.45.0 installed at user scope: the board probe
 * answered the marketplace checkout, so the board ran unreleased code and
 * warned that it "runs older code than" that checkout every time the checkout
 * moved.
 *
 * **THE SCOPE THAT APPLIES IS CLAUDE CODE'S.** A `local` entry, then a
 * `project` entry, whose `projectPath` is the repository's main checkout, then
 * the `user` entry. A `project` entry for ANOTHER repository does not apply —
 * that plugin is installed somewhere else, not here.
 *
 * **THE SEARCH STAYS AS THE FALLBACK**, for a machine with no registry (Cursor,
 * an npm install, a copied plugin) and for an install whose artifact is
 * missing. The reading says which of those happened, so a fallback is never
 * silent: `artifact_registry` in `plot-board-probe.sh`'s report.
 */

/** One install record, as `installed_plugins.json` stores it under a plugin key. */
export interface PluginInstallRecord {
  readonly scope?: unknown;
  readonly installPath?: unknown;
  readonly projectPath?: unknown;
  readonly version?: unknown;
}

/** The install that applies to a repository. */
export interface ApplicableInstall {
  readonly scope: 'local' | 'project' | 'user';
  readonly installPath: string;
}

/** The scopes Claude Code resolves, most specific first. */
const SCOPE_ORDER = ['local', 'project', 'user'] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Every install record of a Plot plugin in a parsed registry.
 *
 * The marketplace half of the key is not fixed — `plot@plot-marketplace` here,
 * but Plot may be served from a marketplace under any name — so every key
 * starting `plot@` is read, the way `plot-dispatch.sh`'s registry reader and
 * `gateContractFile` read it.
 *
 * @param registry - the parsed `installed_plugins.json`, of any shape.
 * @returns the records, in file order; empty for a registry of another shape.
 */
export const plotInstallRecords = (registry: unknown): PluginInstallRecord[] => {
  if (!isRecord(registry) || !isRecord(registry.plugins)) return [];
  return Object.entries(registry.plugins)
    .filter(([key]) => key.startsWith('plot@'))
    .flatMap(([, records]) => (Array.isArray(records) ? records.filter(isRecord) : []));
};

/**
 * The Plot install that applies to a repository.
 *
 * @param records - from {@link plotInstallRecords}.
 * @param repoRoot - the repository's MAIN checkout root, as a dispatch desk resolves it too.
 * @returns the install, or `null` where no record applies.
 */
export const applicablePlotInstall = (
  records: readonly PluginInstallRecord[],
  repoRoot: string,
): ApplicableInstall | null => {
  for (const scope of SCOPE_ORDER) {
    const found = records.find(
      (record) =>
        record.scope === scope &&
        typeof record.installPath === 'string' &&
        record.installPath !== '' &&
        (scope === 'user' || record.projectPath === repoRoot),
    );
    if (found !== undefined) return { scope, installPath: found.installPath as string };
  }
  return null;
};

/**
 * What the registry said about the plugin route.
 *
 * - `installed` — the applicable install's artifact is the answer.
 * - `unread` — no registry, or one that does not parse; the search answered.
 * - `no-install` — the registry names no Plot install for this repository; the search answered.
 * - `install-missing-artifact` — the applicable install carries no board artifact; the search answered.
 */
export type RegistryReading = 'installed' | 'unread' | 'no-install' | 'install-missing-artifact';

/** One `board-server.mjs` the search found under the plugin root. */
export interface FoundArtifact {
  readonly path: string;
  readonly mtimeMs: number;
  /** Whether it lies under the plugin root's `marketplaces/` directory. */
  readonly underMarketplaces: boolean;
}

/** Everything {@link pluginArtifact} decides from, read by its caller. */
export interface PluginArtifactReadings {
  /** The parsed registry, or `null` where it is absent or does not parse. */
  readonly registry: unknown;
  /** The repository's main checkout root. */
  readonly repoRoot: string;
  /** Whether a file exists at a path; asked only of the applicable install's artifact. */
  readonly exists: (path: string) => boolean;
  /** The search's findings, in the order the walk produced them. */
  readonly found: readonly FoundArtifact[];
}

/** The plugin route's answer. */
export interface PluginArtifact {
  /** The artifact's path, or `''` where the plugin route has none. */
  readonly artifact: string;
  readonly registry: RegistryReading;
  /** The applicable install's `installPath`, or `''` where none applies. */
  readonly installPath: string;
}

/** Where an install carries the board artifact, under its `installPath`. */
export const ARTIFACT_RELATIVE_PATH = 'skills/plot/scripts/board/board-server.mjs';

/**
 * The search, kept as it was before the registry was read: the first copy
 * under `marketplaces/`, else the newest by mtime anywhere under the plugin
 * root. Newest mtime, never a lexical sort: `2.10.0` < `2.5.0` as strings
 * (measured 2026-08-18).
 */
const searched = (found: readonly FoundArtifact[]): string => {
  const marketplace = found.find((f) => f.underMarketplaces);
  if (marketplace !== undefined) return marketplace.path;
  let best: FoundArtifact | undefined;
  for (const f of found) if (best === undefined || f.mtimeMs > best.mtimeMs) best = f;
  return best?.path ?? '';
};

/**
 * The board artifact the plugin route answers with.
 *
 * @param readings - the registry, the repository root, and the search's findings.
 * @returns the artifact, what the registry said, and the install it named.
 */
export const pluginArtifact = (readings: PluginArtifactReadings): PluginArtifact => {
  if (readings.registry === null) {
    return { artifact: searched(readings.found), registry: 'unread', installPath: '' };
  }
  const install = applicablePlotInstall(plotInstallRecords(readings.registry), readings.repoRoot);
  if (install === null) {
    return { artifact: searched(readings.found), registry: 'no-install', installPath: '' };
  }
  const own = `${install.installPath.replace(/\/+$/, '')}/${ARTIFACT_RELATIVE_PATH}`;
  if (readings.exists(own)) {
    return { artifact: own, registry: 'installed', installPath: install.installPath };
  }
  return {
    artifact: searched(readings.found),
    registry: 'install-missing-artifact',
    installPath: install.installPath,
  };
};
