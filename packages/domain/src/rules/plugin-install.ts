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
 * **THE OWN INSTALL ANSWERS BEFORE THE REGISTRY.** The board that ships beside
 * the asking script is the tree the running session loaded: the cache copy for
 * an installed plugin, the checkout for `claude --plugin-dir <checkout>`. The
 * registry names the installed version whatever the session loaded, so it is
 * asked only where that board is missing. Measured 2026-12-21 (#4355): with
 * Plot loaded from a checkout of `main` and the installed 3.1.0 turned off for
 * the project, the registry route started 3.1.0's board.
 *
 * **THE SEARCH STAYS AS THE FALLBACK**, for a machine with no registry (Cursor,
 * an npm install, a copied plugin) and for an install whose artifact is
 * missing. It takes the newest copy under `cache/` and the `marketplaces/`
 * checkout only where no other copy exists. The reading says which of those happened, so a fallback is never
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
  /** The record's `version`, or `''` where the record holds no string version. */
  readonly version: string;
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
 * @returns the install with its scope, `installPath` and `version`, or `null`
 *   where no record applies.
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
    if (found !== undefined) {
      return {
        scope,
        installPath: found.installPath as string,
        version: typeof found.version === 'string' ? found.version : '',
      };
    }
  }
  return null;
};

/**
 * What the registry said about the plugin route.
 *
 * - `own-install` — the board beside the asking script is the answer; the registry was not asked.
 * - `installed` — the applicable install's artifact is the answer.
 * - `unread` — no registry, or one that does not parse; the search answered.
 * - `no-install` — the registry names no Plot install for this repository; the search answered.
 * - `install-missing-artifact` — the applicable install carries no board artifact; the search answered.
 */
export type RegistryReading =
  | 'own-install'
  | 'installed' | 'unread' | 'no-install' | 'install-missing-artifact';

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
  /** Whether a file exists at a path; asked of the own install's artifact and the applicable install's. */
  readonly exists: (path: string) => boolean;
  /**
   * The board that ships beside the asking script, or `''` where the caller
   * names none. Where it exists it is the answer and the registry is not asked.
   */
  readonly ownInstall?: string;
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
  /** The applicable install's `version`, or `''` where none applies or its record holds none. */
  readonly version: string;
}

/** Where an install carries the board artifact, under its `installPath`. */
export const ARTIFACT_RELATIVE_PATH = 'skills/plot/scripts/board/board-server.mjs';

/**
 * The search: the newest copy by mtime outside `marketplaces/`, else the
 * newest copy under `marketplaces/`. Newest mtime, never a lexical sort:
 * `2.10.0` < `2.5.0` as strings (measured 2026-08-18).
 *
 * @returns the path, or `''` where the search found nothing.
 */
const searched = (found: readonly FoundArtifact[]): string => {
  const newest = (copies: readonly FoundArtifact[]): FoundArtifact | undefined => {
    let best: FoundArtifact | undefined;
    for (const f of copies) if (best === undefined || f.mtimeMs > best.mtimeMs) best = f;
    return best;
  };
  return (newest(found.filter((f) => !f.underMarketplaces)) ?? newest(found.filter((f) => f.underMarketplaces)))?.path ?? '';
};

/**
 * The board artifact the plugin route answers with.
 *
 * @param readings - the own install's artifact, the registry, the repository
 *   root, and the search's findings.
 * @returns the own install's artifact with `own-install` where it exists;
 *   otherwise the artifact, what the registry said, and the install it named.
 */
export const pluginArtifact = (readings: PluginArtifactReadings): PluginArtifact => {
  const ownInstall = readings.ownInstall ?? '';
  if (ownInstall !== '' && readings.exists(ownInstall)) {
    return { artifact: ownInstall, registry: 'own-install', installPath: '', version: '' };
  }
  if (readings.registry === null) {
    return { artifact: searched(readings.found), registry: 'unread', installPath: '', version: '' };
  }
  const install = applicablePlotInstall(plotInstallRecords(readings.registry), readings.repoRoot);
  if (install === null) {
    return { artifact: searched(readings.found), registry: 'no-install', installPath: '', version: '' };
  }
  const own = `${install.installPath.replace(/\/+$/, '')}/${ARTIFACT_RELATIVE_PATH}`;
  if (readings.exists(own)) {
    return { artifact: own, registry: 'installed', installPath: install.installPath, version: install.version };
  }
  return {
    artifact: searched(readings.found),
    registry: 'install-missing-artifact',
    installPath: install.installPath,
    version: install.version,
  };
};

/** The install that applies to a repository, as the plugin-install bundle reports it. */
export interface PluginInstall {
  /**
   * `installed` where an install applies; `unread` and `no-install` as
   * {@link RegistryReading} defines them, with `no-install` limited to a
   * registry that holds no Plot record at all; `other-install` where the
   * registry holds Plot records and none applies to this repository.
   */
  readonly registry: Extract<RegistryReading, 'installed' | 'unread' | 'no-install'> | 'other-install';
  /** The install's scope, or `''` where none applies. */
  readonly scope: ApplicableInstall['scope'] | '';
  /** The install's `installPath`, or `''` where none applies. */
  readonly installPath: string;
  /** The install's `version`, or `''` where none applies or its record holds none. */
  readonly version: string;
}

/**
 * The Plot install that applies to a repository, with what the registry said.
 *
 * @param registry - the parsed registry, or `null` where it is absent or does not parse.
 * @param repoRoot - the repository's MAIN checkout root.
 * @returns `installed` with the install's fields; `unread` for a `null`
 *   registry, `no-install` for a registry with no Plot record, and
 *   `other-install` for a registry whose Plot records all belong to other
 *   repositories, each with empty fields. An unread registry never answers
 *   `no-install` or `other-install`.
 */
export const pluginInstall = (registry: unknown, repoRoot: string): PluginInstall => {
  if (registry === null) return { registry: 'unread', scope: '', installPath: '', version: '' };
  const records = plotInstallRecords(registry);
  const install = applicablePlotInstall(records, repoRoot);
  if (install === null) {
    return { registry: records.length === 0 ? 'no-install' : 'other-install', scope: '', installPath: '', version: '' };
  }
  return { registry: 'installed', ...install };
};

/** The directory under the plugin root that holds Claude Code's marketplace checkouts. */
const MARKETPLACES_DIR = 'marketplaces';

/**
 * The marketplace checkout a script directory lies in.
 *
 * @param scriptDir - the absolute directory of the running script.
 * @param pluginRoot - the plugin root, `<CLAUDE_CONFIG_DIR or ~/.claude>/plugins` by default.
 * @returns the checkout's root, `<pluginRoot>/marketplaces/<marketplace>`, or
 *   `''` where the directory lies in no checkout.
 */
const marketplaceCheckoutOf = (scriptDir: string, pluginRoot: string): string => {
  const prefix = `${pluginRoot.replace(/\/+$/, '')}/${MARKETPLACES_DIR}/`;
  if (pluginRoot === '' || !scriptDir.startsWith(prefix)) return '';
  const rest = `${scriptDir.slice(prefix.length)}/`;
  const name = rest.slice(0, rest.indexOf('/'));
  return name === '' ? '' : `${prefix}${name}`;
};

/**
 * Whether a script runs from a marketplace checkout rather than from an install.
 *
 * @param scriptDir - the absolute directory of the running script.
 * @param pluginRoot - the plugin root.
 * @returns `true` where `scriptDir` lies under `<pluginRoot>/marketplaces/<marketplace>/`;
 *   `false` under `<pluginRoot>/cache/` and outside the plugin root.
 */
export const runningFromMarketplace = (scriptDir: string, pluginRoot: string): boolean =>
  marketplaceCheckoutOf(scriptDir, pluginRoot) !== '';

/**
 * The refusal a Plot script prints when it runs from a marketplace checkout
 * while an install applies.
 *
 * @param scriptPath - the absolute path of the running script.
 * @param pluginRoot - the plugin root.
 * @param install - from {@link pluginInstall}.
 * @returns the one-line refusal, or `''` where the script may run: outside a
 *   marketplace checkout, and for every registry word but `installed`.
 */
export const marketplaceRefusal = (scriptPath: string, pluginRoot: string, install: PluginInstall): string => {
  const slash = scriptPath.lastIndexOf('/');
  const checkout = marketplaceCheckoutOf(scriptPath.slice(0, slash), pluginRoot);
  if (checkout === '' || install.registry !== 'installed') return '';
  const marketplace = checkout.slice(checkout.lastIndexOf('/') + 1);
  const name = scriptPath.slice(slash + 1);
  return (
    `plot: running from the marketplace checkout ${checkout}; ` +
    `run ${install.installPath.replace(/\/+$/, '')}/skills/plot/scripts/${name} ` +
    `(plot@${marketplace} ${install.version || 'unknown'}, ${install.scope} scope)`
  );
};

/** Where an install carries the fleet supervisor, under its `installPath`. */
export const FLEETD_RELATIVE_PATH = 'skills/plot/scripts/board/plot-fleetd.mjs';

/** The supervisor bundle a fleetd unit names, and what the registry said. */
export interface UnitFleetd {
  readonly registry: PluginInstall['registry'] | 'install-missing-artifact';
  /** The bundle's absolute path. */
  readonly fleetd: string;
}

/**
 * The supervisor bundle `plot-fleetctl.sh --start` fills into the unit.
 *
 * @param install - from {@link pluginInstall}.
 * @param scriptDir - the scripts directory of the running `plot-fleetctl.sh`.
 * @param exists - whether a file exists at a path; asked only of the install's bundle.
 * @returns the applicable install's bundle where the registry answers
 *   `installed` and the bundle exists; otherwise the running copy's bundle,
 *   with the registry word, or `install-missing-artifact` for an install
 *   without the bundle.
 */
export const unitFleetd = (install: PluginInstall, scriptDir: string, exists: (path: string) => boolean): UnitFleetd => {
  const own = `${scriptDir.replace(/\/+$/, '')}/board/plot-fleetd.mjs`;
  if (install.registry !== 'installed') return { registry: install.registry, fleetd: own };
  const installed = `${install.installPath.replace(/\/+$/, '')}/${FLEETD_RELATIVE_PATH}`;
  return exists(installed) ? { registry: 'installed', fleetd: installed } : { registry: 'install-missing-artifact', fleetd: own };
};

/**
 * The `--status` line for a loaded unit that names another bundle than the
 * applicable install's.
 *
 * @param loaded - the bundle path the loaded unit's arguments name.
 * @param install - from {@link pluginInstall}.
 * @param exists - whether a file exists at a path; asked only of the install's bundle.
 * @returns the line, or `''` where the unit names the install's bundle, where
 *   no bundle path was read, and where no install with the bundle applies.
 */
export const staleUnitLine = (loaded: string, install: PluginInstall, exists: (path: string) => boolean): string => {
  const wanted = unitFleetd(install, '', exists);
  if (loaded === '' || wanted.registry !== 'installed' || wanted.fleetd === loaded) return '';
  return (
    `  STALE UNIT: it runs ${loaded}, not the applicable install ${wanted.fleetd} ` +
    `(plot ${install.version || 'unknown'}, ${install.scope} scope)\n    Reload it: /plot-fleet --start (it refuses while agents run; then /plot-fleet --stop, then /plot-fleet --start)`
  );
};

/** What `plot-fleetctl.sh --start` does with a loaded unit, and the text it prints. */
export interface UnitReload {
  /** `keep` leaves the unit; `reload` unloads it after every other refusal; `refuse` ends the start. */
  readonly verdict: 'keep' | 'reload' | 'refuse';
  /** The notice for `reload`, the refusal for `refuse`, `''` for `keep`. */
  readonly text: string;
}

/**
 * Whether `--start` reloads a loaded unit that names another bundle than the
 * applicable install's.
 *
 * @param loaded - the bundle path the loaded unit's arguments name, `''` where none was read.
 * @param install - from {@link pluginInstall}.
 * @param exists - whether a file exists at a path; asked only of the install's bundle.
 * @param label - the unit's label.
 * @param agents - one line per running agent, `  <desk> (pid <pid>)`; blank where none runs.
 * @returns `keep` where the registry answers anything but `installed`, the
 *   install has no bundle, no bundle path was read, or the unit names the
 *   install's bundle; `refuse` naming each agent where an agent runs, because
 *   the unload stops every agent the supervisor started; otherwise `reload`.
 */
export const unitReload = (
  loaded: string,
  install: PluginInstall,
  exists: (path: string) => boolean,
  label: string,
  agents: string,
): UnitReload => {
  const wanted = unitFleetd(install, '', exists);
  if (loaded === '' || wanted.registry !== 'installed' || wanted.fleetd === loaded) return { verdict: 'keep', text: '' };
  const notice = `reloading '${label}': it runs ${loaded}`;
  const running = agents.replace(/\s+$/, '');
  if (running.trim() === '') return { verdict: 'reload', text: notice };
  return {
    verdict: 'refuse',
    text:
      `${notice}\nplot-fleetctl: reloading '${label}' would stop these running agents:\n${running}\n` +
      '  Stop the fleet first: /plot-fleet --stop, then /plot-fleet --start',
  };
};
