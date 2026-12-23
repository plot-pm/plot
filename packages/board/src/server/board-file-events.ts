import fs from 'node:fs';
import path from 'node:path';

/** The message the board publishes on `/api/events` when one of its files changes. */
export interface BoardFileEvent {
  readonly type: 'board-changed';
  /** The added, changed and removed paths, relative to the repository root, sorted. */
  readonly paths: readonly string[];
}

export interface BoardFileWatchOptions {
  /** The repository root that `dirs` are relative to. */
  readonly root: string;
  /** The directories to watch, relative to `root`: plan, sprint and index directories. */
  readonly dirs: readonly string[];
  /** Receives one message per pass that found a change. */
  readonly publish: (event: BoardFileEvent) => void;
  /** The time between two passes. Default 1000 ms. */
  readonly intervalMs?: number;
}

/** Path relative to the root → `mtimeMs:size` of the entry itself (a symlink is not followed). */
type Snapshot = ReadonlyMap<string, string>;

const snapshotOf = (root: string, dirs: readonly string[]): Snapshot => {
  const seen = new Map<string, string>();
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      try {
        const stat = fs.lstatSync(full);
        seen.set(path.relative(root, full).split(path.sep).join('/'), `${stat.mtimeMs}:${stat.size}`);
      } catch {
        // An entry removed between the listing and the stat is absent from this pass.
      }
    }
  };
  for (const dir of dirs) walk(dir);
  return seen;
};

/**
 * The paths whose entry differs between two snapshots: added, changed or removed.
 *
 * @param before - the earlier snapshot.
 * @param after - the later snapshot.
 * @returns the differing paths, sorted.
 */
export const changedPaths = (before: Snapshot, after: Snapshot): string[] => {
  const changed = new Set<string>();
  for (const [file, stamp] of after) if (before.get(file) !== stamp) changed.add(file);
  for (const file of before.keys()) if (!after.has(file)) changed.add(file);
  return [...changed].sort();
};

/**
 * Polls the board's own files and publishes each pass that found a change.
 *
 * The first pass records a baseline and publishes nothing. A directory that
 * does not exist reads as empty, and a directory inside another watched
 * directory is read once. Polling, not `fs.watch`: a pass over 1,868 plan and
 * sprint files took 4.3 ms on 2026-12-19, and `fs.watch` delivered no file
 * events on the same macOS machine.
 *
 * @param options - the root, the directories, the publisher and the interval.
 * @returns a function that stops the polling.
 */
export const watchBoardFiles = (options: BoardFileWatchOptions): (() => void) => {
  const absolute = [...new Set(options.dirs.map((d) => path.resolve(options.root, d)))];
  const roots = absolute.filter((d) => !absolute.some((o) => o !== d && d.startsWith(`${o}${path.sep}`)));
  let last = snapshotOf(options.root, roots);
  const timer = setInterval(() => {
    const next = snapshotOf(options.root, roots);
    const paths = changedPaths(last, next);
    last = next;
    if (paths.length > 0) options.publish({ type: 'board-changed', paths });
  }, options.intervalMs ?? 1000);
  timer.unref();
  return () => clearInterval(timer);
};
