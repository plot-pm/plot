/** A warning sink that drops a line the previous pass already printed. */
export interface WarnOncePerPass {
  /** Prints `line` unless the previous pass or the current pass already held it, and records it in the current pass. */
  warn: (line: string) => void;
  /** Ends the current pass: its lines become the previous pass, and a new empty pass starts. */
  endPass: () => void;
}

/**
 * Builds a warning sink that prints each line once while it repeats in
 * consecutive passes.
 *
 * A line prints where the previous pass did not hold it. A pass that holds no
 * line clears every line, so a condition that stops and returns prints again.
 * Different lines in one pass each print once.
 *
 * @param warn - receives each line that prints.
 * @returns the sink's `warn` and the `endPass` the caller runs after each pass.
 */
export const warnOncePerPass = (warn: (line: string) => void): WarnOncePerPass => {
  let previous = new Set<string>();
  let current = new Set<string>();
  return {
    warn: (line) => {
      if (!previous.has(line) && !current.has(line)) warn(line);
      current.add(line);
    },
    endPass: () => {
      previous = current;
      current = new Set<string>();
    },
  };
};
