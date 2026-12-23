/** One declared App key as the start probe reads it. */
export type AppKeyReading =
  | { read: 'usable' }
  | { read: 'absent' }
  | { read: 'invalid'; reason: string }
  | { read: 'unread' };

/** The `## Plot Config` keys that name a GitHub App. */
export const APP_KEY_CONFIG_KEYS = ['Review app', 'Merger app', 'Writer app'] as const;

/** One key and what the probe read for it, or why the read threw. */
export interface AppKeyProbed {
  configKey: string;
  reading: AppKeyReading | { read: 'failed'; reason: string };
}

/**
 * The log lines the start probe writes: one per key that is missing or
 * unreadable. A `usable` key and an `absent` key (not declared) produce none.
 * A line carries the config key, the reading and the reason, which names the
 * key path the resolver tried; it never carries key contents.
 *
 * @param probed - one entry per key, in the order to log.
 * @returns the lines, without a trailing newline.
 */
export const appKeyStartLines = (probed: readonly AppKeyProbed[]): string[] =>
  probed.flatMap(({ configKey, reading }) => {
    switch (reading.read) {
      case 'usable':
      case 'absent':
        return [];
      case 'invalid':
        return [`App key '${configKey}' is not usable: ${reading.reason}`];
      case 'unread':
        return [`App key '${configKey}': the check did not answer, so the key is not known to be usable`];
      case 'failed':
        return [`App key '${configKey}': the start probe failed (${reading.reason})`];
    }
  });

/**
 * Reads every declared App key once and writes one line per key that is
 * missing or unreadable. Holds nothing: a reader that throws is reported as a
 * failed probe for that key, and the caller goes on.
 *
 * @param read - reads one config key; may throw.
 * @param write - receives each line.
 * @returns the lines written.
 */
export const probeAppKeysAtStart = (
  read: (configKey: string) => AppKeyReading,
  write: (line: string) => void,
): string[] => {
  const probed: AppKeyProbed[] = APP_KEY_CONFIG_KEYS.map((configKey) => {
    try {
      return { configKey, reading: read(configKey) };
    } catch (error) {
      return { configKey, reading: { read: 'failed', reason: error instanceof Error ? error.message : String(error) } };
    }
  });
  const lines = appKeyStartLines(probed);
  for (const line of lines) write(line);
  return lines;
};
