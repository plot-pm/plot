/** The project settings file that turned a plugin off. */
export type PluginSwitchSource = 'local' | 'project';

/** The project's two `enabledPlugins` objects, each as its settings file holds it. */
export interface ProjectEnabledPlugins {
  /** `enabledPlugins` of `.claude/settings.local.json`; `undefined` where the file or the key is absent. */
  readonly local?: unknown;
  /** `enabledPlugins` of `.claude/settings.json`; `undefined` where the file or the key is absent. */
  readonly project?: unknown;
}

/** The settings file each source names. */
export const PLUGIN_SWITCH_FILES: Readonly<Record<PluginSwitchSource, string>> = {
  local: '.claude/settings.local.json',
  project: '.claude/settings.json',
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Which of the project's settings files turns a plugin off.
 *
 * The local file takes precedence over the project file: the first of the two
 * whose `enabledPlugins` object names `key` decides, and the other is not read.
 * Only the value `false` turns the plugin off. An absent object, an object that
 * does not name `key`, the value `true` and any value that is not a boolean
 * leave the plugin on.
 *
 * @param key - the plugin's registry key, `<name>@<marketplace>`.
 * @param settings - the two parsed `enabledPlugins` objects.
 * @returns the source whose `false` turns the plugin off, or `null` where the
 *   plugin stays on.
 */
export const pluginTurnedOffBy = (key: string, settings: ProjectEnabledPlugins): PluginSwitchSource | null => {
  for (const source of ['local', 'project'] as const) {
    const plugins = settings[source];
    if (!isRecord(plugins) || !Object.prototype.hasOwnProperty.call(plugins, key)) continue;
    return plugins[key] === false ? source : null;
  }
  return null;
};
