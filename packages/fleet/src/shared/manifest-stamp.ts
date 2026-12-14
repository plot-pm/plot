import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { resolveManifestDir } from './registry.ts';
import {
  deskManifest,
  type DeskManifest,
  type ManifestReading,
} from '@plot-pm/domain/rules/desk-manifest';

/**
 * The launch stamp, the one implementation.
 *
 * A worker's pid is written into its manifest by whichever path started it.
 * `/api/continue` calls {@link writeManifestStamp} directly, and the
 * dispatcher's `start_worker` reaches it through `plot-worker-wrapper.mjs`.
 *
 * ## The defect this exists to fix
 *
 * The old stamp matched only the empty placeholder line `  "pid": "",` and so
 * fired exactly once per manifest. A relaunch in an existing worktree — the
 * board's *Continue with an answer* button, or a re-dispatch — found a filled
 * `"pid": "91471",`, matched nothing, and left the previous run's dead pid on
 * the row. The registry then named a process that had already exited.
 *
 * So the stamp must UPDATE a filled pid, not only fill an empty one. And a
 * relaunch is a signal worth keeping: `previousPid` names the corpse it replaced
 * (a fact `/api/continue` already computed to show *replacing pid Y* and then
 * discarded), and `relaunches` counts the restarts — a branch restarted three
 * times is struggling, and nothing else on the board can say so.
 *
 * ## Why a line rewriter and not JSON round-tripping
 *
 * The manifest is pretty-printed, one field per line, and the dispatcher writes
 * it with `printf`, not a JSON serializer. This stamp rewrites lines: it never
 * `JSON.parse`s the manifest and re-serializes it, so key order and whitespace
 * stay as the dispatcher wrote them. It touches exactly the lines it must and
 * inserts the two new lines in a fixed place.
 */
export interface Stamp {
  /** The AGENT's pid for the run being stamped, as a decimal string. */
  pid: string;
  /** ISO-8601 launch time of THIS run — rewritten on a relaunch. */
  startedAt: string;
  /**
   * When the process now holding {@link Stamp.pid} started: `ps -o lstart`'s raw
   * text, unconverted. `''` when the caller could not read it. A reader
   * converts once, the way `plot_pid_is_current` and `Date.parse` both already
   * do for this exact format. Named beside `pid` rather than reusing
   * `startedAt`: that field is stamped at manifest-write time, before the
   * process exists, and a relaunch rewrites it while the pid it names may
   * still be the one from an earlier start.
   */
  pidStartedAt?: string;
  /**
   * The wrapper's pid — the process that owns the agent and outlives it to write
   * `.plot-worker.exit`. `''` when the caller does not know it.
   */
  wrapperPid?: string;
  /** When the process now holding {@link Stamp.wrapperPid} started, same shape as {@link Stamp.pidStartedAt}. */
  wrapperPidStartedAt?: string;
  /** The WorkerMonitor's pid, or `''` when none was attached. */
  workerMonitorPid?: string;
  /** The AgentMonitor's pid, or `''` when none was attached. */
  agentMonitorPid?: string;
  /**
   * The liveness token's path, or `none (<reason>)` where the wrapper could not
   * make one. Absent writes no line.
   */
  token?: string;
}

/** The `"pid": "…",` line, capturing whatever pid it already held. */
const PID_LINE = /^ {2}"pid": "([^"]*)",$/;
/** The `"startedAt": "…"` line — the last launch field, no trailing comma. */
const STARTED_LINE = /^ {2}"startedAt": "[^"]*"$/;
/** An existing `"relaunches": N,` line, captured so a relaunch increments it. */
const RELAUNCHES_LINE = /^ {2}"relaunches": (\d+),$/;
/**
 * The group lines, dropped wherever they already sit so a fresh set can be
 * emitted after `pid`.
 *
 * UNCONDITIONAL, unlike `previousPid`/`relaunches`: the group is re-emitted on
 * EVERY stamp, including a first dispatch, so a stale copy must go whether or
 * not this is a relaunch. Gating them on relaunch would duplicate the lines when
 * `/api/continue` stamps a manifest a first dispatch had already grouped.
 */
const GROUP_LINE =
  /^ {2}"(pidStartedAt|wrapperPid|wrapperPidStartedAt|workerMonitorPid|agentMonitorPid|token)": "[^"]*",$/;

/**
 * Rewrite a manifest's launch stamp, returning the new text.
 *
 * FIRST DISPATCH (the pid line is empty): fill the pid, change nothing else. The
 * result is byte-for-byte what the dispatcher already produced before this
 * field carried any relaunch bookkeeping — no `previousPid`, no `relaunches`.
 *
 * RELAUNCH (the pid line is already filled): overwrite `pid` and `startedAt`
 * with the current run, record the displaced pid as `previousPid`, and increment
 * `relaunches` (starting from 0 when the manifest carries none). The two new
 * lines are inserted immediately after `pid`, in a fixed order.
 *
 * THE PROCESS GROUP is written on BOTH paths, immediately after `pid`, because
 * the registry must be able to name every process the dispatcher started — not
 * just the one doing the work. See the field docs on {@link Stamp}. A caller that
 * does not know a member passes `''`, which records *not attached* rather than
 * dropping the line: a reader distinguishes an absent field (an old manifest,
 * group unknown) from an empty one (this member was never started).
 *
 * The input text unchanged when there is no `pid` line to rewrite: a manifest
 * this shape is not one this stamp wrote, and it is left exactly as found rather
 * than corrupted.
 */
export function stampManifest(text: string, stamp: Stamp): string {
  const eol = text.endsWith('\n') ? '\n' : '';
  const lines = (eol ? text.slice(0, -1) : text).split('\n');

  let pidIdx = -1;
  let previousPid = '';
  for (let i = 0; i < lines.length; i++) {
    const m = PID_LINE.exec(lines[i]);
    if (m) {
      pidIdx = i;
      previousPid = m[1];
      break;
    }
  }
  if (pidIdx === -1) return text; // Not a manifest this stamp knows how to write.

  const group = [
    `  "pidStartedAt": "${stamp.pidStartedAt ?? ''}",`,
    `  "wrapperPid": "${stamp.wrapperPid ?? ''}",`,
    `  "wrapperPidStartedAt": "${stamp.wrapperPidStartedAt ?? ''}",`,
    `  "workerMonitorPid": "${stamp.workerMonitorPid ?? ''}",`,
    `  "agentMonitorPid": "${stamp.agentMonitorPid ?? ''}",`,
    // A quote or a backslash in a reason becomes `'`, so the line stays one `GROUP_LINE` can drop.
    ...(stamp.token === undefined ? [] : [`  "token": "${stamp.token.replace(/["\\]/g, "'")}",`]),
  ];

  // A FIRST dispatch: the placeholder was empty. Fill the pid and write the
  // group after it. No `previousPid`, no `relaunches` — those are relaunch
  // bookkeeping and a first dispatch has none.
  if (previousPid === '') {
    lines[pidIdx] = `  "pid": "${stamp.pid}",`;
    const kept = lines.filter((l, i) => i === pidIdx || !GROUP_LINE.test(l));
    const at = kept.indexOf(lines[pidIdx]);
    kept.splice(at + 1, 0, ...group);
    return kept.join('\n') + eol;
  }

  // A RELAUNCH. Overwrite the current-run fields, count the restart, and keep
  // the corpse. `relaunches` may already be present (this is at least the second
  // relaunch), in which case its line is rewritten in place rather than added
  // again; `previousPid` is likewise rewritten if present.
  lines[pidIdx] = `  "pid": "${stamp.pid}",`;

  let relaunches = 1;
  const filtered: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (i === pidIdx) {
      filtered.push(lines[i]);
      continue;
    }
    const rm = RELAUNCHES_LINE.exec(lines[i]);
    if (rm) {
      relaunches = Number(rm[1]) + 1;
      continue; // Drop the old line; a fresh one is inserted after pid below.
    }
    if (/^ {2}"previousPid": "[^"]*",$/.test(lines[i])) {
      continue; // Likewise: re-inserted after pid with the freshly displaced pid.
    }
    if (GROUP_LINE.test(lines[i])) {
      continue; // Re-emitted after pid with THIS run's group.
    }
    if (STARTED_LINE.test(lines[i])) {
      filtered.push(`  "startedAt": "${stamp.startedAt}"`);
      continue;
    }
    filtered.push(lines[i]);
  }

  // Insert the group and the two relaunch lines immediately after the pid line —
  // a fixed position and a fixed order both implementations honour.
  const newPidIdx = filtered.indexOf(lines[pidIdx]);
  filtered.splice(
    newPidIdx + 1,
    0,
    ...group,
    `  "previousPid": "${previousPid}",`,
    `  "relaunches": ${relaunches},`,
  );
  return filtered.join('\n') + eol;
}



/**
 * Which manifest names a desk — `unnamed`, `named`, or `several` — read off
 * this board's registry directory.
 *
 * THE COLLECTION LOOP LIVES HERE ONCE. `manifestForWorktree` is built on this
 * and collapses `unnamed` and `several` to the same `''`, which served every
 * caller until `/api/continue` needed the two apart to word two different
 * refusals — a `several` desk is an estate defect worth naming, an `unnamed`
 * one is simply unregistered. Copying the loop a second time would be the
 * defect `deskManifest` itself was built to stop: four readers disagreeing on
 * how to find a manifest.
 *
 * THE DIRECTORY IS THE `Agent registry` KEY'S ANSWER, resolved by
 * {@link resolveManifestDir}. `opts` defaults to `{}`, the same relative
 * default as before.
 *
 * `unnamed` on any read failure — no agents directory, an unreadable file —
 * because a missing manifest is not an error: a caller may run the worker
 * regardless and treat the stamp as best-effort.
 *
 * @param repoRoot - the board's own checkout, for resolving a relative registry.
 * @param worktree - the desk to ask about.
 * @param opts - `manifestDir`/`scriptsDir` overrides, as {@link resolveManifestDir} takes them.
 * @returns which manifest names the desk, or that none or several do.
 */
export function deskManifestFor(
  repoRoot: string,
  worktree: string,
  opts: { manifestDir?: string; scriptsDir?: string } = {},
): DeskManifest {
  if (!worktree) return { kind: 'unnamed' };
  const dir = resolveManifestDir(repoRoot, opts);
  let real = worktree;
  try {
    real = fs.realpathSync(worktree);
  } catch {
    /* the worktree may be gone; match on the given path alone */
  }
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return { kind: 'unnamed' };
  }
  const manifests: ManifestReading[] = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const full = path.join(dir, name);
    try {
      const wt = JSON.parse(fs.readFileSync(full, 'utf8'))?.worktree;
      if (typeof wt !== 'string' || wt === '') continue;
      let wtReal: string | undefined;
      try {
        wtReal = fs.realpathSync(wt);
      } catch {
        /* the manifest may name a desk that is gone; its text is still a form */
      }
      manifests.push({ path: full, worktree: wt, worktreeReal: wtReal });
    } catch {
      continue; // Not a manifest this reader recognises; skip it.
    }
  }
  return deskManifest({ desk: worktree, deskReal: real, manifests });
}

/**
 * The manifest file that names this worktree, or `''` when none or several do.
 *
 * `/api/continue` knows the WORKTREE it is relaunching in but not the session id
 * the manifest is named for, so the file is found by matching the `worktree`
 * field rather than by rebuilding a path. The dispatcher records the RESOLVED
 * worktree path (`realpathSync`), while a pulse may hand back either form, so the
 * match is tried against both the path as given and its realpath.
 *
 * `''` on any failure — no agents directory, an unreadable file — because a
 * missing manifest is not an error: the worker runs regardless and the stamp is
 * a best-effort display fact. The caller treats `''` as *nothing to stamp*.
 *
 * Built on {@link deskManifestFor} — see there for the directory resolution and
 * the collection loop. `unnamed` and `several` collapse to `''` here, because
 * this reader's only callers want a single path to stamp or nothing; a caller
 * that needs the two apart asks {@link deskManifestFor} directly.
 */
export function manifestForWorktree(
  repoRoot: string,
  worktree: string,
  opts: { manifestDir?: string; scriptsDir?: string } = {},
): string {
  const answer = deskManifestFor(repoRoot, worktree, opts);
  return answer.kind === 'named' ? answer.path : '';
}

/**
 * Stamp a manifest ON DISK, atomically.
 *
 * Read, rewrite via {@link stampManifest}, write through a temp file in the same
 * directory and `rename` into place — the discipline the dispatcher already uses,
 * so a scan reading the directory never sees a half-written manifest.
 *
 * A NO-OP on any failure, never a throw. The worker is already running when this
 * is called; a manifest that cannot be read or written costs an inaccurate row,
 * not the run, and the registry already reads an absent pid as `unknown`. The
 * caller has nothing to recover, so nothing is raised at it.
 *
 * Returns true when the stamp landed, false otherwise — for a test that wants to
 * assert the write happened, never for control flow the caller must branch on.
 */
export function writeManifestStamp(manifestPath: string, stamp: Stamp): boolean {
  let text: string;
  try {
    text = fs.readFileSync(manifestPath, 'utf8');
  } catch {
    return false;
  }
  const out = stampManifest(text, stamp);
  const tmp = `${manifestPath}.plot-pid-tmp`;
  try {
    fs.writeFileSync(tmp, out, 'utf8');
    fs.renameSync(tmp, manifestPath);
    return true;
  } catch {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* nothing to clean up */
    }
    return false;
  }
}

/**
 * Replaces a manifest's `resumeId` on disk, atomically.
 *
 * The loop reads the conversation to resume from this field. A new id names no
 * transcript, so the next run creates a session. The rewrite parses and
 * re-serialises the manifest the way the loop's own hop does
 * (`update_manifest_on_hop`), and every other field is kept.
 *
 * @param manifestPath - the manifest file.
 * @param resumeId - the new, non-empty id.
 * @returns true when the new id landed, false where the manifest could not be
 *   read, parsed or written, or where `resumeId` is empty.
 */
export const writeResumeId = (manifestPath: string, resumeId: string): boolean => {
  if (resumeId === '') return false;
  const tmp = `${manifestPath}.plot-resume-tmp`;
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
    if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) return false;
    manifest.resumeId = resumeId;
    fs.writeFileSync(tmp, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, manifestPath);
    return true;
  } catch {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* nothing to clean up */
    }
    return false;
  }
};

/**
 * Writes `branch` into a manifest whose `branch` is empty or absent,
 * atomically. A free loop's manifest holds `branch: ''`, and a loop started on
 * it reads no assignment. A non-empty `base` is written as `base`, and an
 * empty one removes the field; every other field is kept. A manifest that
 * already names `branch` takes only a given `base`, and a manifest naming
 * another branch is left as it is.
 *
 * @param manifestPath - the manifest file.
 * @param branch - the branch the desk holds, non-empty.
 * @param base - the slice's base without `origin/`; `''` for the default
 *   branch; absent leaves a manifest that already names `branch` as it is
 *   and removes the field from one that names no branch.
 * @returns true when the manifest names a branch afterwards, false where it
 *   could not be read, parsed or written, or where `branch` is empty.
 */
export const assignEmptyManifestBranch = (manifestPath: string, branch: string, base?: string): boolean => {
  if (branch === '') return false;
  const tmp = `${manifestPath}.plot-branch-tmp`;
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
    if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) return false;
    const named = typeof manifest.branch === 'string' && manifest.branch !== '';
    if (named && (manifest.branch !== branch || base === undefined)) return true;
    manifest.branch = branch;
    // A BASE AN EARLIER SLICE OR AN OLDER WRITER LEFT DOES NOT NAME THIS
    // BRANCH'S BASE, so the slice's own base replaces it, and an empty one
    // removes it.
    if (base !== undefined && base.trim() !== '') manifest.base = base.trim();
    else delete manifest.base;
    fs.writeFileSync(tmp, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, manifestPath);
    return true;
  } catch {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* nothing to clean up */
    }
    return false;
  }
};

/** What {@link writeDeskManifest} needs to name a desk that no manifest names yet. */
export interface DeskManifestFields {
  /** The desk, absolute — written as `worktree` and matched by {@link deskManifestFor} afterwards. */
  worktree: string;
  /** The branch the desk holds. */
  branch: string;
  /** The configured `Worker command`. */
  command: string;
  /**
   * The conversation to resume, or `''` to mint a fresh one.
   *
   * Never the manifest's own `session` — that field is this write's registry
   * key, unrelated to which transcript the loop resumes. A blocked desk's
   * conversation outlives its manifest, so the caller recovers it from the
   * desk's transcript directory before calling this, and passes `''` only
   * when none exists or a fresh session was asked for.
   */
  resumeId: string;
  /**
   * The runs already started on `branch`. Absent writes no `sliceRuns` record,
   * which `sliceRunsOf` and `sliceRunsFromManifest` read as `0`. The loop
   * counts every run it starts through `raiseSliceRuns`, so a continuation's
   * write leaves the count absent.
   */
  sliceRuns?: number;
  /**
   * The slice's base branch without `origin/`, such as `sprint/<slug>`;
   * absent or `''` writes no `base` field, which reads as the default branch.
   */
  base?: string;
}

/**
 * Write a manifest naming a desk that none names yet — the write
 * {@link continueTarget}'s `write` verdict asks for.
 *
 * Mirrors `write_agent_manifest`'s field shape (`session`, `resumeId`,
 * `branch`, `worktree`, `command`, `pid`, `attempts`, `startedAt`), with two
 * differences from that shell writer and from {@link Agents.register}: the
 * `resumeId` is the caller's, not forced to equal `session`, and `loop` /
 * `slug` are written alongside — `loop` to match what every running loop
 * stamps onto its own manifest after launch (`stampManifestLoopJs`), `slug`
 * empty because nothing at registration time knows one.
 *
 * `session` is minted here (a fresh `randomUUID`) because this write has no
 * dispatcher-assigned session to reuse — it only has the desk and the
 * conversation to resume, which are different things. The filename is
 * `<session>.json`, so two writes for the same desk never collide.
 *
 * Atomic: a temp file in the same directory, then `rename` — the discipline
 * every manifest writer here shares, so a reader never sees a half-written
 * file.
 *
 * @param dir - the registry directory, as {@link resolveManifestDir} answers.
 * @param fields - the desk, its branch, its command, and the resumeId to carry.
 * @returns the new manifest's path, or `null` where the directory could not be
 *   created or the file could not be written.
 */
export const writeDeskManifest = (dir: string, fields: DeskManifestFields): string | null => {
  const session = randomUUID();
  const file = path.join(dir, `${session}.json`);
  const tmp = `${file}.plot-tmp`;
  const manifest = {
    session,
    resumeId: fields.resumeId,
    branch: fields.branch,
    worktree: fields.worktree,
    command: fields.command,
    loop: 'js',
    slug: '',
    pid: '',
    attempts: 0,
    startedAt: new Date().toISOString(),
    ...(fields.sliceRuns !== undefined ? { sliceRuns: { branch: fields.branch, runs: fields.sliceRuns } } : {}),
    ...(fields.base !== undefined && fields.base !== '' ? { base: fields.base } : {}),
  };
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tmp, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, file);
    return file;
  } catch {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* nothing to clean up */
    }
    return null;
  }
};
