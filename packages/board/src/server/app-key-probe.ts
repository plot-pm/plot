import { probeAppKeysAtStart, type AppKeyReading } from '@plot-pm/domain/workflows/app-key-start-probe';

/**
 * Checks every declared App key once through `read` and logs one line per key
 * that is missing or unreadable. Holds nothing; a reader that throws is logged
 * as a failed probe and the board goes on serving. Call it after the ready
 * line prints.
 *
 * @param log - receives each line.
 * @param read - reads one config key.
 */
export const probeAppKeysAtBoardStart = (
  log: (line: string) => void,
  read: (configKey: string) => AppKeyReading,
): void => {
  try {
    probeAppKeysAtStart(read, (line) => log(`board: ${line}`));
  } catch (error) {
    log(`board: the App key probe failed — ${error instanceof Error ? error.message : String(error)}`);
  }
};
