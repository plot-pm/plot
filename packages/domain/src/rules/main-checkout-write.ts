/**
 * Whether a command writes git state, and in which directory each write runs,
 * so a gate can refuse an unattended agent's write to the repository's MAIN
 * checkout rather than its own desk worktree (#2311,
 * `docs/plans/2026-10-21-fleet-work-leaves-the-main-checkout.md`).
 *
 * This module reads the command text only, and {@link gatesMainCheckout} reads
 * the environment. The caller decides whether a directory is a linked worktree.
 */
import { programWords, withoutComments, withoutQuotes, wordBasename } from './ci-suite.js';
import { readShell } from './shell-reading.js';
import { SPAWN_CONTRACT, type SpawnContractReading } from './spawn-contract.js';

/**
 * The variable a spawn sets to `1` when its agent writes the main checkout by
 * design: the `Brief command` and the deliver, reslice, story and auto-deliver
 * runs, and the dispatch brief launch, which commit a brief, a `Started:`
 * record or a plan there. A desk worker's launch sets it empty, and the
 * implement run does not set it.
 */
export const MAIN_CHECKOUT_WRITER_ENV = 'PLOT_MAIN_CHECKOUT_WRITER';

/**
 * Whether the main-checkout gate applies to a process with this environment:
 * an unattended agent (`PLOT_UNATTENDED=1`) that its spawn did not mark as a
 * main-checkout writer ({@link MAIN_CHECKOUT_WRITER_ENV}`=1`).
 *
 * The gate reads its own process environment, which the agent's session sets
 * at spawn. A `VAR=1 git commit` prefix in the command text changes the
 * environment of the git call, not of the gate, so it cannot mark a caller.
 *
 * @param env - the environment of the gate's process.
 * @returns whether a mutating git call in the main checkout is refused.
 */
export const gatesMainCheckout = (env: Readonly<Record<string, string | undefined>>): boolean =>
  env.PLOT_UNATTENDED === '1' && env[MAIN_CHECKOUT_WRITER_ENV] !== '1';

/** A git subcommand that mutates `HEAD`, the index, or a ref. */
const MUTATING_GIT_SUBCOMMANDS: ReadonlySet<string> = new Set([
  'add',
  'commit',
  'reset',
  'checkout',
  'restore',
  'merge',
  'rebase',
  'pull',
  'cherry-pick',
  'revert',
  'am',
  'apply',
  'stash',
  'update-ref',
  'symbolic-ref',
  'branch',
  'switch',
  'rm',
  'mv',
  'tag',
  'notes',
  'clean',
  'fetch',
]);

/** The git global options whose value is the next word. */
const GLOBAL_VALUE_OPTIONS: ReadonlySet<string> = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--config-env',
  '--super-prefix',
]);

/** The `git branch` options that create, delete, move, copy or reconfigure a branch. */
const BRANCH_WRITE_OPTIONS: ReadonlySet<string> = new Set([
  '-d', '-D', '--delete', '-m', '-M', '--move', '-c', '-C', '--copy', '-f', '--force',
  '-u', '--set-upstream-to', '--unset-upstream', '--edit-description', '-t', '--track', '--no-track',
  '--create-reflog',
]);

/**
 * The `git branch` options that put it in list mode, where a further word is a
 * pattern. A list filter that takes a commit as its next word, given without
 * one of these, reads as a write: a refusal the agent can rephrase.
 */
const BRANCH_LIST_OPTIONS: ReadonlySet<string> = new Set(['-a', '--all', '-r', '--remotes', '-l', '--list', '--show-current']);

/**
 * Whether a short-option word (`-n`, `-fd`, `-fx`, …) carries the one-letter
 * flag `letter` among the letters it combines.
 */
const hasShortFlag = (word: string, letter: string): boolean =>
  /^-[a-zA-Z]+$/.test(word) && word.slice(1).includes(letter);

/**
 * The `git tag` filters that put it in list mode, where a further word is a
 * pattern. Each takes a value. The names are words this classifier reads in a
 * command, never a git call, so they are built from their bare words: the
 * ancestry gate (`scripts/check-ancestry-decisions.sh`) matches the literal
 * option text.
 */
const TAG_LIST_FILTERS: ReadonlySet<string> = new Set(
  ['contains', 'no-contains', 'points-at', 'merged', 'no-merged'].map((name) => `--${name}`),
);

/** The `git tag` options whose value is the next word, or follows `=`. */
const TAG_VALUE_OPTIONS: ReadonlySet<string> = new Set([...TAG_LIST_FILTERS, '--sort', '--format']);

/** The `git tag` options that create, delete or sign a tag. */
const TAG_WRITE_OPTIONS: ReadonlySet<string> = new Set([
  '-d', '--delete', '-a', '--annotate', '-s', '--sign', '-u', '--local-user', '-f', '--force',
  '-m', '--message', '-F', '--file', '-e', '--edit',
]);

/** The letters of the `git tag` write options, as they combine in one short-option word. */
const TAG_WRITE_LETTERS = 'dasufmFe';

/**
 * Whether `git tag` with these arguments only lists tags.
 *
 * A write option (`-d`, `-a`, `-s`, `-u`, `-f`, `-m`, `-F`, `-e` and their long
 * forms) makes it a write. A list filter (`--contains`, `--no-contains`,
 * `--points-at`, `--merged`, `--no-merged`), `-n`, `-n<num>`, `-l` or `--list`
 * makes it a read, and a further word is a pattern. Otherwise it is a read only
 * where no positional word remains: `--sort` and `--format` take a value and do
 * not list, so `git tag --sort=x v1` creates `v1`. Each value option skips its
 * value word in both the `--opt v` and the `--opt=v` form.
 *
 * @param args - the words after `tag`.
 * @returns true where the call lists, false where it may write.
 */
const tagReadsOnly = (args: readonly string[]): boolean => {
  let listing = false;
  let positional = false;
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i];
    if (!word.startsWith('-') || word === '-') {
      positional = true;
      continue;
    }
    const option = word.split('=')[0];
    if (TAG_WRITE_OPTIONS.has(option)) return false;
    if (/^-[a-zA-Z]+$/.test(word) && [...TAG_WRITE_LETTERS].some((letter) => hasShortFlag(word, letter))) return false;
    if (TAG_VALUE_OPTIONS.has(option) && !word.includes('=')) i += 1;
    if (TAG_LIST_FILTERS.has(option) || option === '--list' || /^-n\d*$/.test(word) || hasShortFlag(word, 'l')) listing = true;
  }
  return listing || !positional;
};

/**
 * Whether `git notes` with these arguments only reads notes: `list` or `show`
 * is the first word after `--ref <value>` or `--ref=<value>`. Any other option
 * before the subcommand makes it a write.
 *
 * @param args - the words after `notes`.
 * @returns true where the subcommand is `list` or `show`.
 */
const notesReadsOnly = (args: readonly string[]): boolean => {
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) {
    if (args[i] === '--ref') i += 2;
    else if (args[i].startsWith('--ref=')) i += 1;
    else return false;
  }
  return args[i] === 'list' || args[i] === 'show';
};

/**
 * Whether a mutating subcommand's arguments ask only for a read:
 * `git stash list|show`; `git branch` with no write option that has no
 * argument, a list option, or `--show-current`; `git tag` that lists
 * ({@link tagReadsOnly}); `git notes list|show` ({@link notesReadsOnly});
 * `git clean -n`/`--dry-run` (a dry run mutates nothing, even combined with
 * `-f` as `-nf`); and `git fetch` whose refspec arguments hold no `:` (no
 * local ref is named to update).
 */
const readsOnly = (sub: string, args: readonly string[]): boolean => {
  if (sub === 'stash') return args[0] === 'list' || args[0] === 'show';
  if (sub === 'notes') return notesReadsOnly(args);
  if (sub === 'tag') return tagReadsOnly(args);
  if (sub === 'clean') {
    if (args.some((word) => word === '-n' || word === '--dry-run' || hasShortFlag(word, 'n'))) return true;
    return !args.some((word) => word === '-f' || word === '--force' || hasShortFlag(word, 'f'));
  }
  if (sub === 'fetch') return !args.some((word) => !word.startsWith('-') && word.includes(':'));
  if (sub !== 'branch') return false;
  const options = args.filter((word) => word.startsWith('-')).map((word) => word.split('=')[0]);
  if (options.some((option) => BRANCH_WRITE_OPTIONS.has(option))) return false;
  return options.some((option) => BRANCH_LIST_OPTIONS.has(option)) || options.length === args.length;
};

/** Whether a `-C` or `cd` value is missing, a parameter, a substitution, or quoted text the reader removed. */
const unknowable = (value: string): boolean => /^$|[$`'"]/.test(value);

/**
 * A directory relative to `base`, the way git joins `-C` paths and `cd`
 * resolves one: `undefined` where `base` is unknown and `value` is relative.
 */
const joined = (base: string | null | undefined, value: string): string | undefined => {
  if (base === null || value.startsWith('/')) return value;
  return base === undefined ? undefined : `${base}/${value}`;
};

/**
 * The directory a simple command moves the shell to, read from its text.
 *
 * @param words - one simple command, split on whitespace, quotes already removed.
 * @param base - the directory before it: `null` for the working directory,
 *   `undefined` where an earlier command made it unknown.
 * @returns `base` for a command that is no `cd` or `pushd`, the joined path for
 *   a literal argument, and `undefined` for `popd` or an argument the text does
 *   not give (none, `-`, `~…`, a parameter, a substitution or quoted text).
 */
const cdOf = (words: readonly string[], base: string | null | undefined): string | null | undefined => {
  const program = programWords(words);
  if (program[0] === 'popd') return undefined;
  if (program[0] !== 'cd' && program[0] !== 'pushd') return base;
  const args = program.slice(1).filter((word) => !/^-[LPe@]+$|^--$/.test(word));
  const value = args[0] ?? '';
  return unknowable(value) || value === '-' || value.startsWith('~') ? undefined : joined(base, value);
};

/**
 * The subcommand and arguments of one simple command, with git's global
 * options (and successive `-C` values, joined the way git joins them)
 * skipped first — `undefined` where the words are not a `git` call. Shared by
 * {@link writeDirOf} and {@link gitCallsWhere} so both skip options the same
 * way.
 *
 * @param words - one simple command, split on whitespace, quotes already removed.
 * @param base - the directory a `-C` is relative to; carried through to `dir`.
 */
const subAndArgsOf = (
  words: readonly string[],
  base: string | null | undefined,
): { readonly sub: string; readonly args: readonly string[]; readonly dir: string | null | undefined } | undefined => {
  const program = programWords(words);
  if (program.length === 0 || wordBasename(program[0]) !== 'git') return undefined;
  let i = 1;
  let dir = base;
  while (i < program.length && program[i].startsWith('-')) {
    const option = program[i];
    if (!GLOBAL_VALUE_OPTIONS.has(option)) {
      i += 1;
      continue;
    }
    const value = program[i + 1] ?? '';
    if (option === '-C') dir = unknowable(value) ? undefined : joined(dir, value);
    i += 2;
  }
  const sub = program[i];
  if (sub === undefined) return undefined;
  return { sub, args: program.slice(i + 1), dir };
};

/**
 * The directory a mutating git call in one simple command runs in.
 *
 * @param words - one simple command, split on whitespace, quotes already removed.
 * @param base - the directory an earlier `cd` moved to: `null` for the working
 *   directory, `undefined` where the text does not give it.
 * @param accepts - narrows which mutating calls count; receives the subcommand and its arguments.
 * @returns `base` joined with the path the `-C` options name, or `undefined`
 *   where the command is no mutating git call, `accepts` refuses it, or its directory cannot be read
 *   from the text. An absolute `-C` path places the call whatever came before it.
 */
const writeDirOf = (
  words: readonly string[],
  base: string | null | undefined,
  accepts: (sub: string, args: readonly string[]) => boolean = () => true,
): string | null | undefined => {
  const found = subAndArgsOf(words, base);
  if (found === undefined || !MUTATING_GIT_SUBCOMMANDS.has(found.sub) || readsOnly(found.sub, found.args)) return undefined;
  return accepts(found.sub, found.args) ? found.dir : undefined;
};

/**
 * `text` with every character outside a command substitution replaced by a
 * space, new lines kept. A substitution is `$( … )`, matched with its nested
 * parentheses and with quotes inside it skipped, or a backtick pair. A
 * backslash before `$`, a backtick or a backslash escapes it, as bash reads an
 * unquoted heredoc body. A substitution with no close keeps the rest of `text`.
 *
 * @param text - the body of an unquoted heredoc.
 * @returns `text` with the same length, holding only its substitutions.
 */
const onlySubstitutions = (text: string): string => {
  const out: string[] = text.split('').map((char) => (char === '\n' ? '\n' : ' '));
  const keep = (start: number, end: number): void => {
    for (let k = start; k < end; k += 1) out[k] = text[k];
  };
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (char === '\\') {
      i += 2;
    } else if (char === '`') {
      let end = i + 1;
      while (end < text.length && text[end] !== '`') end += text[end] === '\\' ? 2 : 1;
      end = Math.min(end + 1, text.length);
      keep(i, end);
      i = end;
    } else if (char === '$' && text[i + 1] === '(') {
      let end = i + 2;
      let depth = 1;
      while (end < text.length && depth > 0) {
        const at = text[end];
        if (at === '\\') end += 1;
        else if (at === "'" || at === '"') {
          const close = text.indexOf(at, end + 1);
          end = close === -1 ? text.length - 1 : close;
        } else if (at === '(') depth += 1;
        else if (at === ')') depth -= 1;
        end += 1;
      }
      end = Math.min(end, text.length);
      keep(i, end);
      i = end;
    } else {
      i += 1;
    }
  }
  return out.join('');
};

/**
 * The heredoc bodies of `command`, found line by line where {@link readShell}
 * cannot read the command. A `<<` or `<<-` operator, never a `<<<`
 * here-string, opens a body on the next line; the first line equal to the
 * delimiter ends it. A `<<-` opener allows the delimiter line to carry
 * leading tabs or spaces. A body with no terminator runs to the end.
 *
 * @param command - the command line.
 * @returns the `[start, end)` offsets of each body.
 */
const heredocBodiesByLine = (command: string): readonly (readonly [number, number])[] => {
  const lines = command.split('\n');
  const spans: (readonly [number, number])[] = [];
  let offset = 0;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    offset += line.length + 1;
    i += 1;
    const opener = line.match(/(?<!<)<<(-?)(?!<)\s*\\?(['"]?)([A-Za-z_][A-Za-z0-9_]*)\2/);
    if (!opener) continue;
    const indented = opener[1] === '-';
    const start = Math.min(offset, command.length);
    let end = command.length;
    while (i < lines.length) {
      const body = lines[i];
      if ((indented ? body.replace(/^[\t ]+/, '') : body) === opener[3]) {
        end = offset;
        offset += body.length + 1;
        i += 1;
        break;
      }
      offset += body.length + 1;
      i += 1;
    }
    spans.push([start, Math.min(end, command.length)]);
  }
  return spans;
};

/**
 * `command` with each heredoc body reduced to what bash runs in it, so a git
 * call is read from a body only where bash would run it. The body of a
 * quoted heredoc (`<<'EOF'`, `<<"EOF"`, `<<\EOF`: `readShell`'s
 * `quoted`) is data and is blanked. The body of an unquoted heredoc (`<<EOF`,
 * `<<-EOF`) keeps only its `$( … )` and backtick substitutions
 * ({@link onlySubstitutions}), and every other character becomes a space. The
 * opener line and the terminator line are kept, and a `<<<` here-string opens
 * no body. Where {@link readShell} cannot read the command, every body found
 * line by line ({@link heredocBodiesByLine}) is read as unquoted, so an
 * unreadable command never hides a substitution.
 *
 * @param command - the command line.
 * @returns `command`, the same length, with each heredoc body reduced.
 */
const withoutHeredocBodies = (command: string): string => {
  const reading = readShell(command);
  const bodies =
    reading === null
      ? heredocBodiesByLine(command).map(([start, end]) => ({ start, end, quoted: false }))
      : reading.heredocs.map((doc) => ({ start: doc.bodyStart, end: doc.bodyEnd, quoted: doc.quoted }));
  let out = command;
  for (const { start, end, quoted } of bodies) {
    const body = command.slice(start, end);
    const reduced = quoted ? body.replace(/[^\n]/g, ' ') : onlySubstitutions(body);
    out = out.slice(0, start) + reduced + out.slice(end);
  }
  return out;
};

/**
 * The separators between simple commands; the capture keeps them in the
 * split. `&&` is tried before the single-`&` alternative, so a backgrounding
 * `&` never splits a `&&` it is part of.
 */
const SEPARATORS = /(&&|\|\||\$\(|[;|\n`()]|&)/;

/**
 * The subcommands {@link makesCommitCall} judges by their `--continue` (or
 * `am`'s `--resolved`/`-r`) synonym rather than by `commit` itself.
 */
const CONTINUABLE_SUBCOMMANDS: ReadonlySet<string> = new Set(['merge', 'rebase', 'cherry-pick', 'revert', 'am']);

/**
 * Whether a git subcommand and its arguments make a commit whose content is
 * already in the index when a PreToolUse hook runs: `commit` (with or
 * without `--amend`), and `merge`, `rebase`, `cherry-pick`, `revert` and `am`
 * only when resuming with `--continue` (`am` also with `--resolved` or
 * `-r`, git's two synonyms for `am --continue`).
 *
 * Never `commit`'s absence of a message (git still commits, so this reads no
 * argument of `commit` itself), `--abort`, `--skip` or `--quit`, a `merge`
 * with no `--continue` (`--squash` and `--no-commit` included), `pull`, or a
 * `cherry-pick`, `revert` or `am` that names a commit or patch: each commits
 * content that is not yet in the index when the hook runs, so no gate can
 * judge it from the index.
 *
 * @param sub - the git subcommand.
 * @param args - its arguments.
 */
const makesCommitCall = (sub: string, args: readonly string[]): boolean => {
  if (sub === 'commit') return true;
  if (!CONTINUABLE_SUBCOMMANDS.has(sub)) return false;
  if (args.some((word) => word === '--abort' || word === '--skip' || word === '--quit')) return false;
  if (sub === 'am') return args.some((word) => word === '--continue' || word === '--resolved' || word === '-r');
  return args.includes('--continue');
};

/** One git call a {@link gitCallsWhere} walk found: placed in a directory, or not, with its arguments. */
export type GitCallEntry =
  | { readonly placed: true; readonly dir: string | null; readonly args: readonly string[] }
  | { readonly placed: false; readonly args: readonly string[] };

/**
 * One entry per git call `accepts` keeps, in the shape {@link writeDirsWhere}
 * uses for `cd`/`pushd`/`-C` placement, but keeping a call whose directory
 * the text does not give as `{ placed: false }` rather than dropping it —
 * {@link writeDirOf} collapses "not accepted" and "accepted with an
 * unknowable directory" into the same `undefined`, so the walk reads
 * {@link subAndArgsOf} directly: acceptance from its `sub` and `args`, and
 * placement from its `dir`.
 *
 * @param command - the command line.
 * @param accepts - the subcommand predicate.
 */
export const gitCallsWhere = (
  command: string,
  accepts: (sub: string, args: readonly string[]) => boolean,
): readonly GitCallEntry[] =>
  gitCallsAny(command, (sub, args) => MUTATING_GIT_SUBCOMMANDS.has(sub) && !readsOnly(sub, args) && accepts(sub, args));

/**
 * One entry per git call `accepts` keeps, placed as {@link gitCallsWhere}
 * places it, for any subcommand: a call need not mutate `HEAD`, the index or
 * a local ref to be kept. `git push` writes only a remote ref, so the
 * brief-push gate reads its calls here.
 *
 * @param command - the command line.
 * @param accepts - the subcommand predicate.
 */
export const gitCallsAny = (
  command: string,
  accepts: (sub: string, args: readonly string[]) => boolean,
): readonly GitCallEntry[] => {
  const parts = withoutQuotes(withoutComments(withoutHeredocBodies(command))).split(SEPARATORS);
  const outer: (string | null | undefined)[] = [];
  const entries: GitCallEntry[] = [];
  let here: string | null | undefined = null;
  let inBacktick = false;
  for (const [index, part] of parts.entries()) {
    if (index % 2 === 1) {
      const opens = part === '(' || part === '$(' || (part === '`' && !inBacktick);
      const closes = part === ')' || (part === '`' && inBacktick);
      if (part === '`') inBacktick = !inBacktick;
      if (opens) outer.push(here);
      else if (closes && outer.length > 0) here = outer.pop();
      continue;
    }
    const next = parts[index + 1];
    const runsOn = (next === '$(' || (next === '`' && !inBacktick)) && /\S$/.test(part);
    const words = `${part}${runsOn ? '$' : ''}`.trim().split(/\s+/).filter((word) => word !== '');
    const found = subAndArgsOf(words, here);
    if (found !== undefined && accepts(found.sub, found.args)) {
      entries.push(found.dir === undefined ? { placed: false, args: found.args } : { placed: true, dir: found.dir, args: found.args });
    }
    here = cdOf(words, here);
  }
  return entries;
};

/**
 * The directory of each committing call in a command — `commit` (with or
 * without `--amend`), and `merge`, `rebase`, `cherry-pick`, `revert` and `am`
 * only with `--continue` (`am` also with `--resolved` or `-r`) — over the
 * same walk {@link gitWriteDirs} uses. One entry per call: `null` for the
 * working directory, the path its `cd` and `-C` arguments name, or
 * `'unplaced'` for a call whose directory the text does not give (a
 * parameter, a substitution or quoted text), which {@link gitWriteDirs} would
 * leave out.
 *
 * @param command - the command line.
 * @returns one entry per committing call.
 */
export const commitDirs = (command: string): readonly (string | null | 'unplaced')[] =>
  gitCallsWhere(command, makesCommitCall).map((entry) => (entry.placed ? entry.dir : 'unplaced'));

/**
 * Whether a command makes at least one commit whose content is already in
 * the index when a PreToolUse hook runs. See {@link commitDirs}.
 *
 * @param command - the command line.
 */
export const makesCommit = (command: string): boolean => commitDirs(command).length > 0;

/**
 * Each committing call in a command, with its own arguments, over the same
 * walk {@link commitDirs} uses. A caller scoping a reading to one placed call
 * — {@link takesModifiedOf}, {@link effectivePaths} — needs the call's own
 * `args`, which {@link commitDirs} drops.
 *
 * @param command - the command line.
 * @returns one entry per committing call.
 */
export const commitCallsOf = (command: string): readonly GitCallEntry[] => gitCallsWhere(command, makesCommitCall);

/**
 * The directory of each git call in a command that mutates `HEAD`, the index,
 * or a ref. A heredoc body is read only for the substitutions bash runs in
 * it ({@link withoutHeredocBodies}), and quoted text and `#` comments are not read. Each simple
 * command, split on `&&`, `||`, `;`, `|`, a single `&`, new lines, `$(`,
 * backticks and parentheses, is tested on its own, with a leading shell
 * keyword (`LEADING_KEYWORDS` in `ci-suite.ts`) stripped first. Git global options
 * before the subcommand are skipped, and successive `-C` paths are joined
 * the way git joins them.
 *
 * A `cd` or `pushd` with a literal argument moves the directory every later
 * call is judged in, and `-C` paths join onto it. Its effect ends at the `)`
 * or backtick that closes the `(`, `$(` or backtick it was given in. A `|`
 * does not end it, although bash runs each side of a pipe in a subshell.
 *
 * Calls the text cannot place are left out, so the gate allows them: a `-C`
 * path or `cd` argument that is a parameter, a substitution or quoted text
 * (`cd "$desk"`, the form `plot_desk_root` produces), and every call after a
 * `popd`, a bare `cd`, `cd -` or `cd ~`, until an absolute `cd` or `-C` path
 * places them again. Refusing them would refuse the desk-root form the
 * refusal text recommends.
 *
 * `--git-dir` and `--work-tree` are skipped, not judged: such a call is
 * placed by its `-C` paths and `cd`, not by the repository those options name.
 *
 * @param command - the command line.
 * @returns one entry per mutating git call: `null` for the working directory,
 *   otherwise the path its `cd` and `-C` arguments name (absolute, or relative
 *   to the working directory).
 */
export const gitWriteDirs = (command: string): readonly (string | null)[] => writeDirsWhere(command);

/** {@link gitWriteDirs} over the mutating calls `accepts` keeps. */
const writeDirsWhere = (
  command: string,
  accepts?: (sub: string, args: readonly string[]) => boolean,
): readonly (string | null)[] => {
  const parts = withoutQuotes(withoutComments(withoutHeredocBodies(command))).split(SEPARATORS);
  const outer: (string | null | undefined)[] = [];
  const dirs: (string | null)[] = [];
  let here: string | null | undefined = null;
  let inBacktick = false;
  for (const [index, part] of parts.entries()) {
    if (index % 2 === 1) {
      const opens = part === '(' || part === '$(' || (part === '`' && !inBacktick);
      const closes = part === ')' || (part === '`' && inBacktick);
      if (part === '`') inBacktick = !inBacktick;
      if (opens) outer.push(here);
      else if (closes && outer.length > 0) here = outer.pop();
      continue;
    }
    // A word that runs on into `$(` or a backtick is a substitution the text does not give.
    const next = parts[index + 1];
    const opensSubstitution = next === '$(' || (next === '`' && !inBacktick);
    const runsOn = opensSubstitution && /\S$/.test(part);
    const words = `${part}${runsOn ? '$' : ''}`.trim().split(/\s+/).filter((word) => word !== '');
    // A substitution after a space is an argument of its own, which `accepts` reads as `$`.
    const judge =
      accepts && opensSubstitution && !runsOn
        ? (sub: string, args: readonly string[]) => accepts(sub, [...args, SUBSTITUTION])
        : accepts;
    const dir = writeDirOf(words, here, judge);
    if (dir !== undefined) dirs.push(dir);
    here = cdOf(words, here);
  }
  return dirs;
};

/** The `git reset` modes that update the working tree with the index and `HEAD`. */
const TREE_CONSISTENT_RESET_FLAGS: ReadonlySet<string> = new Set(['--hard', '--keep', '--merge']);

/** The word {@link writeDirsWhere} gives `accepts` for a command substitution that stands as an argument of its own. */
const SUBSTITUTION = '$';

/**
 * Whether `git reset` arguments, each word taken as written, move `HEAD`: they
 * hold no path list and name one commit. A path list is a word after `--`, a
 * `--pathspec-from-file` option, or a second non-option word before `--`; git
 * reads a reset with one as an index-only reset from the commit it names. A
 * reset with no operand moves no `HEAD`. Redirections such as `2>&1` and
 * `> /dev/null` are no operands ({@link withoutRedirections}).
 */
/** A redirection word: an optional fd number or `&`, then `>`, `>>`, `>|`, `<` or `<<<`, with or without its target. */
const REDIRECTION = /^(\d*|&)(>>?|>\||<<<|<>?)/;

/** A redirection operator that stands alone, so the next word is its target. */
const BARE_REDIRECTION = /^(\d*|&)(>>?|>\||<<<|<>?)$/;

/**
 * `git reset` arguments without their redirections, which the shell takes off
 * before git sees the arguments. A bare operator takes the word after it as its
 * target. The command splitter cuts `2>&1` at `&`, which leaves `2>` as the
 * last word of the reset, with no target after it.
 */
const withoutRedirections = (args: readonly string[]): readonly string[] => {
  const kept: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (!REDIRECTION.test(word)) kept.push(word);
    else if (BARE_REDIRECTION.test(word)) index++;
  }
  return kept;
};

const movesHeadAsWritten = (rawArgs: readonly string[]): boolean => {
  const args = withoutRedirections(rawArgs);
  if (args.some((word) => word === '--pathspec-from-file' || word.startsWith('--pathspec-from-file='))) return false;
  const end = args.indexOf('--');
  if (end !== -1 && end < args.length - 1) return false;
  return (end === -1 ? args : args.slice(0, end)).filter((word) => !word.startsWith('-')).length === 1;
};

/**
 * Whether `git reset` arguments can move `HEAD` ({@link movesHeadAsWritten}).
 * A {@link SUBSTITUTION} word can expand to no word or to one, so the
 * arguments are read both ways, and either reading that moves `HEAD` answers
 * true. An operand without `--` reads as a commit, as git reads it when a
 * revision of that name exists, and a quoted word reads as an operand.
 */
const movesHead = (args: readonly string[]): boolean =>
  movesHeadAsWritten(args) || movesHeadAsWritten(args.filter((word) => word !== SUBSTITUTION));

/**
 * Whether `git reset` arguments leave the working tree out of step with `HEAD`:
 * the reset moves `HEAD` ({@link movesHead}) and names none of `--hard`,
 * `--keep` and `--merge`. `--mixed`, `--soft` and git's default mode with one
 * commit operand strand the tree, as does a commit a command substitution
 * gives; `git reset`, `git reset -q`, `git reset --soft`,
 * `git reset [<commit>] -- <path>` and `git reset <commit> <path>` do not.
 */
const stranding = (sub: string, args: readonly string[]): boolean =>
  sub === 'reset' && movesHead(args) && !args.some((word) => TREE_CONSISTENT_RESET_FLAGS.has(word));

/**
 * The directory of each `git reset` in a command that moves `HEAD` without
 * `--hard`, `--keep` or `--merge`, `--soft` included. A reset with no operand,
 * or with a path list, moves no `HEAD` and is left out. A command substitution
 * counts as a commit operand where reading it as no word or as one word
 * moves `HEAD`. Reads the command the
 * way {@link gitWriteDirs} does.
 *
 * @param command - the command line.
 * @returns one entry per such call: `null` for the working directory, else the
 *   path its `cd` and `-C` arguments name.
 */
export const treeStrandingResetDirs = (command: string): readonly (string | null)[] => writeDirsWhere(command, stranding);

/**
 * Whether a command line runs a `git reset` that moves `HEAD` without
 * `--hard`, `--keep` or `--merge`. See {@link treeStrandingResetDirs}.
 *
 * @param command - the command line.
 * @returns whether any simple command is such a call.
 */
export const strandsTree = (command: string): boolean => treeStrandingResetDirs(command).length > 0;

/**
 * Whether the tree-stranding reset check applies to a process with this
 * environment: any unattended agent (`PLOT_UNATTENDED=1`), including one its
 * spawn marked as a main-checkout writer. The marker lets that agent commit
 * there; it does not let it leave the working tree behind `HEAD`.
 *
 * @param env - the environment of the gate's process.
 * @returns whether a `git reset` in the main checkout that moves `HEAD`
 *   without `--hard`, `--keep` or `--merge` is refused.
 */
export const gatesStrandingReset = (env: Readonly<Record<string, string | undefined>>): boolean => env.PLOT_UNATTENDED === '1';

/**
 * Whether a command line runs a git call that mutates `HEAD`, the index, or a
 * ref in a directory its text names. See {@link gitWriteDirs}.
 *
 * @param command - the command line.
 * @returns whether any simple command is such a call.
 */
export const mutatesGitState = (command: string): boolean => gitWriteDirs(command).length > 0;

/**
 * The arguments of every `git push` in a command, after the word `push`. The
 * command is split the way {@link gitWriteDirs} splits it: a heredoc body is
 * read only for its substitutions, quoted text and comments are not read, and a leading shell keyword is
 * stripped.
 *
 * @param command - the command line.
 * @returns one entry per `git push` call, options and operands in order.
 */
export const gitPushCalls = (command: string): readonly (readonly string[])[] => {
  const calls: string[][] = [];
  for (const part of withoutQuotes(withoutComments(withoutHeredocBodies(command))).split(SEPARATORS)) {
    const program = programWords(part.trim().split(/\s+/).filter((word) => word !== ''));
    if (program.length === 0 || wordBasename(program[0]) !== 'git') continue;
    let i = 1;
    while (i < program.length && program[i].startsWith('-')) i += GLOBAL_VALUE_OPTIONS.has(program[i]) ? 2 : 1;
    if (program[i] === 'push') calls.push(program.slice(i + 1));
  }
  return calls;
};

/**
 * The desk-worktree instruction a main-checkout refusal gives.
 *
 * @param scriptDir - the absolute directory holding the plot scripts, so the
 *   refusal names the desk helper by path.
 * @returns the instruction's lines.
 */
const deskLines = (scriptDir: string): readonly string[] => [
  `  Resolve the desk worktree first: . "${scriptDir}/plot-desk-root.sh"; plot_desk_root`,
  '  then run this command with that path as the working directory (or `git -C <desk> ...`).',
];

/**
 * The explanation of a `git reset` that moves `HEAD`, which both arms of
 * {@link mainCheckoutGateOf} can trigger: every refusal carries it.
 */
const RESET_EXPLANATION_LINES: readonly string[] = [
  '  A `git reset` that moves HEAD without --hard, --keep or --merge, `--soft` included, leaves the working',
  '  tree behind HEAD, so a later commit records the reverse of the commits it skipped.',
];

/**
 * The resets a main-checkout writer may run. Only {@link strandingResetRefusal}
 * carries it: an unmarked agent's gate refuses every `git reset` in the main
 * checkout, so {@link commonRefusalLines} offers none.
 */
const RESET_ALLOWANCE_LINES: readonly string[] = [
  '  Allowed: `git reset -- <path>` to unstage a file, `git reset --hard <ref>` on files you own, or a re-cut',
  '  in a disposable worktree.',
];

/**
 * The opening, desk-worktree instruction and reset explanation of the refusal
 * for an agent that is not a main-checkout writer. It offers no `git reset`.
 *
 * @param scriptDir - the absolute directory holding the plot scripts, so the
 *   refusal names the desk helper by path.
 * @returns the lines common to every {@link mainCheckoutWriteRefusal}.
 */
const commonRefusalLines = (scriptDir: string): readonly string[] => [
  'plot-main-checkout-gate: this command mutates git state in the MAIN checkout, not a desk worktree,',
  '  and PLOT_UNATTENDED=1 marks the caller as an unattended agent. An unattended agent writes to its own',
  '  worktree, never to the checkout the board reads.',
  '',
  ...deskLines(scriptDir),
  '',
  ...RESET_EXPLANATION_LINES,
];

/** A {@link SpawnContractReading} that proves a skew: see {@link provenSkew}. */
type SkewedReading = { readonly number: number };

/**
 * Whether `reading` proves this process's spawner carried a different
 * {@link SPAWN_CONTRACT} number than this gate: a number that differs.
 * `absent`, `empty` and `unreadable` carry no number and prove nothing.
 *
 * Narrows to {@link SkewedReading} so {@link spawnerSkewLines} handles only a
 * number.
 *
 * @param reading - the gate's reading of its own spawn contract.
 * @returns true for a number other than {@link SPAWN_CONTRACT}, false otherwise.
 */
const provenSkew = (reading: SpawnContractReading): reading is SkewedReading =>
  typeof reading === 'object' && reading.number !== SPAWN_CONTRACT;

/**
 * The paragraph naming a proven spawn-contract skew: the spawner's number
 * against this gate's, the direction of the skew, and the instruction to a
 * by-design writer to stop and report rather than route around the refusal.
 *
 * @param reading - a reading {@link provenSkew} has already proven skewed.
 * @returns the paragraph's lines.
 */
const spawnerSkewLines = (reading: SkewedReading): readonly string[] => {
  const direction = reading.number < SPAWN_CONTRACT ? 'older' : 'newer';
  return [
    '',
    `  The process that spawned this agent carried spawn contract ${reading.number}, against this gate's ${SPAWN_CONTRACT} — it`,
    `  loaded ${direction} gate-reading code than this gate. If this run writes the main checkout BY DESIGN`,
    '  (deliver, reslice, story, auto-deliver or brief), stop and report this refusal rather than working',
    '  around it: a stale spawner is the likely cause, not a mistake in this command.',
  ];
};

/**
 * The paragraph for an `absent` reading: the run carries no spawn contract,
 * and the two callers that leave the variable unset. It names neither as the
 * cause and gives no instruction.
 */
const absentContractLines: readonly string[] = [
  '',
  '  This run carries no spawn contract (PLOT_SPAWN_CONTRACT is unset), so its spawner is older than spawn',
  '  contract 1 or it runs outside Plot\'s spawn code (for example ralph-sprint.sh, a CI job, or a shell that',
  '  exports PLOT_UNATTENDED=1).',
];

/**
 * The refusal text for a mutating git call an unattended agent
 * (`PLOT_UNATTENDED=1`) ran against the main checkout.
 *
 * A proven spawn-contract skew ({@link provenSkew}) adds a paragraph naming
 * both numbers and telling a by-design writer to stop and report, and drops
 * the "disposable worktree" sentence. An `absent` reading adds a paragraph
 * saying the run carries no spawn contract and keeps that sentence. `empty`,
 * `unreadable` or an equal number add no paragraph and keep the sentence.
 *
 * @param scriptDir - the absolute directory holding the plot scripts, so the
 *   refusal names the desk helper by path.
 * @param reading - the gate's reading of its own spawn contract.
 * @returns the text for stderr.
 */
export const mainCheckoutWriteRefusal = (scriptDir: string, reading: SpawnContractReading): string => {
  const skewed = provenSkew(reading);
  const lines = [
    ...commonRefusalLines(scriptDir),
    ...(skewed ? spawnerSkewLines(reading) : []),
    ...(reading === 'absent' ? absentContractLines : []),
  ];
  if (!skewed) {
    lines.push(
      '',
      '  If this really is bookkeeping that belongs on the main checkout (e.g. advancing a shared ref), route it',
      '  through a disposable worktree the way plot-dispatch.sh books its Started record, rather than writing here.',
    );
  }
  lines.push('');
  return lines.join('\n');
};

/**
 * The refusal text for a `git reset` that moves `HEAD` ({@link strandsTree}) an
 * unattended agent ran against the main checkout — the arm {@link
 * gatesStrandingReset} fires regardless of {@link MAIN_CHECKOUT_WRITER_ENV},
 * so a marked writer must never read a sentence about a missing marker when
 * only this arm fired. It opens with the reset and with what a main-checkout
 * writer may do, not with the claim that the caller is in the wrong checkout,
 * and it gives the desk-worktree instruction last.
 *
 * @param scriptDir - the absolute directory holding the plot scripts, so the
 *   refusal names the desk helper by path.
 * @returns the text for stderr.
 */
export const strandingResetRefusal = (scriptDir: string): string =>
  [
    'plot-main-checkout-gate: this `git reset` moves HEAD in the MAIN checkout and leaves the working tree',
    '  behind it. A main-checkout writer may commit here; it may not strand the working tree the board reads.',
    '',
    ...RESET_EXPLANATION_LINES,
    ...RESET_ALLOWANCE_LINES,
    '',
    '  If this reset belongs to work outside the main checkout, run it in the desk worktree:',
    ...deskLines(scriptDir),
    '',
  ].join('\n');
