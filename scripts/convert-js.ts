/**
 * Converts hand-written JavaScript files to TypeScript that Node runs by type
 * stripping.
 *
 *   node scripts/convert-js.ts [--ext ts|mts|cts] [--no-infer] [<file>...]
 *   node scripts/convert-js.ts --list
 *
 * Three steps, run from the repository root:
 *
 * 1. Rename: `git mv x.mjs x.ts` for each named file, or with no file argument
 *    for every tracked `.js`, `.mjs` and `.cjs` file outside {@link BUNDLE_DIR} and {@link EXCLUDED}.
 * 2. Respell: a relative specifier that names a renamed file names its new
 *    path (`'./helpers.mjs'` becomes `'./helpers.ts'`) in every tracked source
 *    file outside {@link BUNDLE_DIR}. A `.mjs` or `.cjs` specifier whose file is
 *    gone and whose `.ts` sibling is tracked is respelled as well, so a run
 *    after a merge repairs an import that the default branch added.
 * 3. Infer: TypeScript's `inferFromUsage` fix over each renamed file that
 *    `scripts/tsconfig.node-ts.json` includes.
 *
 * `--list` prints the files that the tsconfig's `include` matches, one per
 * line, relative to the repository root and with its `exclude` ignored.
 * `scripts/check-js-allowlist.sh` reads the same list.
 *
 * A second run changes nothing. Exit 0 when every renamed file is in the
 * list, 1 when a renamed file is not (it is renamed and respelled, and not
 * inferred), 2 on a usage error.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/** The directory of the generated bundles, which stay JavaScript (E1). */
export const BUNDLE_DIR = 'skills/plot/scripts/board/';

/** The files that stay JavaScript outside {@link BUNDLE_DIR}: the CommonJS changesets plugin (E2). */
export const EXCLUDED: ReadonlySet<string> = new Set(['.changeset/changelog-functions.js']);

const JS = /\.(?:js|mjs|cjs)$/;
const SOURCE = /\.(?:js|mjs|cjs|ts|mts|cts|tsx)$/;
const TSCONFIG = 'scripts/tsconfig.node-ts.json';

/** A relative specifier in an import, an export, a dynamic import or a require. */
const SPECIFIER =
  /((?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*))(['"])(\.{1,2}\/[^'"\n]*?\.(?:js|mjs|cjs))\2/g;

const usage = (): never => {
  process.stderr.write('usage: node scripts/convert-js.ts [--ext ts|mts|cts] [--no-infer] [<file>...]\n       node scripts/convert-js.ts --list\n');
  process.exit(2);
};

const git = (root: string, args: readonly string[]): string =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const tracked = (root: string): string[] => git(root, ['ls-files', '-z']).split('\0').filter((file) => file !== '');

const isExcluded = (file: string): boolean => file.startsWith(BUNDLE_DIR) || EXCLUDED.has(file);

const toPosix = (file: string): string => file.split(path.sep).join('/');

/**
 * Reads the tsconfig with its `exclude` removed.
 *
 * @param root - the repository root.
 * @returns the files its `include` matches, relative to `root`, sorted.
 */
export const listedFiles = (root: string): string[] => {
  const configPath = path.join(root, TSCONFIG);
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  if (read.error) throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, '\n'));
  const raw = { ...(read.config as Record<string, unknown>) };
  delete raw['exclude'];
  const parsed = ts.parseJsonConfigFileContent(raw, ts.sys, path.dirname(configPath), undefined, configPath);
  return parsed.fileNames.map((file) => toPosix(path.relative(root, file))).sort();
};

const renamedPath = (file: string, ext: string): string => file.replace(JS, `.${ext}`);

/**
 * Respells the relative specifiers of one file's text.
 *
 * @param file - the file, relative to the root.
 * @param text - its content.
 * @param moved - each renamed file's old path mapped to its new path.
 * @param exists - whether a path relative to the root is a tracked file.
 * @returns the new text and the number of specifiers it respelled.
 */
export const respell = (
  file: string,
  text: string,
  moved: ReadonlyMap<string, string>,
  exists: (file: string) => boolean,
): { text: string; count: number } => {
  let count = 0;
  const dir = path.posix.dirname(file);
  const next = text.replace(SPECIFIER, (whole, lead: string, quote: string, spec: string) => {
    const target = path.posix.normalize(path.posix.join(dir, spec));
    let to = moved.get(target);
    if (to === undefined && /\.(?:mjs|cjs)$/.test(target) && !exists(target)) {
      const sibling = target.replace(JS, '.ts');
      if (exists(sibling)) to = sibling;
    }
    if (to === undefined) return whole;
    count++;
    const newExt = to.slice(to.lastIndexOf('.'));
    return `${lead}${quote}${spec.replace(JS, newExt)}${quote}`;
  });
  return { text: next, count };
};

/**
 * Applies TypeScript's `inferFromUsage` fix to each target file.
 *
 * @param root - the repository root.
 * @param listed - the files the tsconfig includes, relative to `root`.
 * @param targets - the files to fix, relative to `root`; each is in `listed`.
 * @returns the files the fix changed, relative to `root`.
 */
export const infer = (root: string, listed: readonly string[], targets: readonly string[]): string[] => {
  const configPath = path.join(root, TSCONFIG);
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  const options = ts.parseJsonConfigFileContent(read.config, ts.sys, path.dirname(configPath)).options;
  const absolute = listed.map((file) => path.join(root, file));
  const texts = new Map<string, { text: string; version: number }>();
  const textOf = (file: string): string | undefined => texts.get(file)?.text ?? ts.sys.readFile(file);
  const host: ts.LanguageServiceHost = {
    getScriptFileNames: () => absolute,
    getScriptVersion: (file) => String(texts.get(file)?.version ?? 0),
    getScriptSnapshot: (file) => {
      const text = textOf(file);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => root,
    getCompilationSettings: () => options,
    getDefaultLibFileName: (settings) => ts.getDefaultLibFilePath(settings),
    fileExists: (file) => texts.has(file) || ts.sys.fileExists(file),
    readFile: (file) => textOf(file),
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  };
  const service = ts.createLanguageService(host, ts.createDocumentRegistry());
  const inList = new Set(absolute);
  const changed = new Set<string>();
  for (const target of targets) {
    const fileName = path.join(root, target);
    const fix = service.getCombinedCodeFix({ type: 'file', fileName }, 'inferFromUsage', {}, {});
    for (const edit of fix.changes) {
      if (!inList.has(edit.fileName) || edit.textChanges.length === 0) continue;
      const before = textOf(edit.fileName) ?? '';
      const sorted = [...edit.textChanges].sort((a, b) => b.span.start - a.span.start);
      const after = sorted.reduce(
        (text, change) => text.slice(0, change.span.start) + change.newText + text.slice(change.span.start + change.span.length),
        before,
      );
      if (after === before) continue;
      texts.set(edit.fileName, { text: after, version: (texts.get(edit.fileName)?.version ?? 0) + 1 });
      changed.add(edit.fileName);
    }
  }
  for (const file of changed) writeFileSync(file, texts.get(file)?.text ?? '');
  return [...changed].map((file) => toPosix(path.relative(root, file))).sort();
};

const main = (): void => {
  const args = process.argv.slice(2);
  let ext = 'ts';
  let inferring = true;
  let listing = false;
  const named: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--ext') {
      const value = args[++i];
      if (value !== 'ts' && value !== 'mts' && value !== 'cts') usage();
      ext = value ?? 'ts';
    } else if (arg === '--no-infer') inferring = false;
    else if (arg === '--list') listing = true;
    else if (arg !== undefined && arg.startsWith('-')) usage();
    else if (arg !== undefined) named.push(arg);
  }
  const root = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
  if (listing) {
    if (named.length > 0 || args.length > 1) usage();
    const list = listedFiles(root);
    process.stdout.write(list.length > 0 ? `${list.join('\n')}\n` : '');
    return;
  }

  const all = tracked(root);
  const candidates = (named.length > 0 ? named.map((file) => toPosix(path.relative(root, path.resolve(file)))) : all)
    .filter((file) => JS.test(file) && !isExcluded(file));
  const moved = new Map<string, string>();
  for (const file of candidates) {
    const to = renamedPath(file, ext);
    git(root, ['mv', '--', file, to]);
    moved.set(file, to);
  }

  const now = new Set(tracked(root));
  const exists = (file: string): boolean => now.has(file) && existsSync(path.join(root, file));
  let respelled = 0;
  for (const file of now) {
    if (!SOURCE.test(file) || isExcluded(file) || !existsSync(path.join(root, file))) continue;
    const text = readFileSync(path.join(root, file), 'utf8');
    const answer = respell(file, text, moved, exists);
    if (answer.count === 0) continue;
    writeFileSync(path.join(root, file), answer.text);
    respelled += answer.count;
  }

  const listed = listedFiles(root);
  const inList = new Set(listed);
  const renamed = [...moved.values()];
  const outside = renamed.filter((file) => !inList.has(file));
  const inferred = inferring ? infer(root, listed, renamed.filter((file) => inList.has(file))) : [];
  for (const [from, to] of moved) process.stdout.write(`renamed ${from} -> ${to}\n`);
  for (const file of inferred) process.stdout.write(`inferred ${file}\n`);
  process.stdout.write(
    `convert-js: renamed ${moved.size} files, respelled ${respelled} specifiers, inferred types in ${inferred.length} files\n`,
  );
  if (outside.length > 0) {
    process.stderr.write(
      `convert-js: ${outside.length} renamed files are not in ${TSCONFIG}'s include, so they were not inferred and check-js-allowlist.sh does not read them:\n${outside.map((file) => `  ${file}\n`).join('')}`,
    );
    process.exitCode = 1;
  }
};

if (import.meta.main) main();
