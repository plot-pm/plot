#!/usr/bin/env node
// THE DECISION BEHIND `scripts/check-planning-core.sh`.
//
//   node scripts/planning-core.ts check <base-rev> <base-desc>
//   node scripts/planning-core.ts measure <rev> [--files]
//
// `check` reads `scripts/planning-core-removals.txt` and the plan it names from
// HEAD, compares HEAD with <base-rev>, prints one line per rule and exits 1 on
// a refusal. `measure` prints, per manifest row, the files the row's globs
// match at <rev> minus the kept list, beside the count the row declares, and
// then, per group and counted directory, the number of files outside every set
// that import a file of the group.
//
// Exit 0: every rule passes or is not asked. Exit 1: a rule refuses, or the
// manifest or the plan is missing or malformed. Exit 2: a git call fails.
//
// THE MANIFEST, one directive per line, `#` starts a comment:
//
//   plan <path>                     the plan whose `### Move set` table the rows match
//   group <name> <present|removed>  opens a group; the state word is the only switch
//   row <count|-> <directory cell>  opens a table row of the group; the count is the
//                                   row's `Removed` cell, measured on the table's commit
//   glob <pattern>                  a pattern of the current row
//   add <path>                      a path that joined the group after the measured
//                                   commit; it belongs to the set and is not part of
//                                   any row's count, so its arrival is not growth
//   keep <pattern>                  a path no group holds, whatever glob matches it
//
// A PATTERN ending in `/**` matches every file under that directory. Any other
// pattern matches the files directly in its directory whose stem (the name
// without its last extension) matches its last segment, where `*` matches any
// characters; a last segment with an extension matches the whole file name.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const MANIFEST = 'scripts/planning-core-removals.txt';
const BUNDLE_INPUTS = 'packages/board/dist/bundle-inputs.json';
const STATES = ['present', 'removed'] as const;
type State = (typeof STATES)[number];

type Row = { count: number | null; directory: string; globs: string[] };
type Group = { name: string; state: State; rows: Row[]; adds: string[] };
type Manifest = { plan: string; groups: Group[]; keeps: string[] };

class Refusal extends Error {}
class GitFailure extends Error {}

const git = (args: string[], input?: string): Buffer => {
  const r = spawnSync('git', args, { input, maxBuffer: 1 << 30 });
  if (r.status !== 0) {
    throw new GitFailure(`git ${args.join(' ')} exited ${r.status}: ${String(r.stderr).trim()}`);
  }
  return r.stdout;
};

const showAt = (rev: string, file: string): string | null => {
  const r = spawnSync('git', ['cat-file', '-e', `${rev}:${file}`]);
  if (r.status !== 0) return null;
  return git(['show', `${rev}:${file}`]).toString('utf8');
};

const listTree = (rev: string): string[] =>
  git(['ls-tree', '-r', '-z', '--name-only', rev]).toString('utf8').split('\0').filter(Boolean);

/** Reads many blobs at one revision through one `git cat-file --batch`. */
const readBlobs = (rev: string, files: string[]): Map<string, string> => {
  const out = new Map<string, string>();
  if (files.length === 0) return out;
  const buf = git(['cat-file', '--batch'], files.map((f) => `${rev}:${f}`).join('\n') + '\n');
  let at = 0;
  for (const file of files) {
    const nl = buf.indexOf(10, at);
    const header = buf.subarray(at, nl).toString('utf8');
    at = nl + 1;
    if (header.endsWith(' missing')) continue;
    const size = Number(header.split(' ')[2]);
    out.set(file, buf.subarray(at, at + size).toString('utf8'));
    at += size + 1;
  }
  return out;
};

// ---------------------------------------------------------------- manifest

export const parseManifest = (text: string): Manifest => {
  let plan = '';
  const groups: Group[] = [];
  const keeps: string[] = [];
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/(^|\s)#.*$/, '').trim();
    if (!line) return;
    const [word, ...rest] = line.split(/\s+/);
    const fail = (why: string) => {
      throw new Refusal(`${MANIFEST}:${i + 1}: ${why}: ${raw.trim()}`);
    };
    const group = groups.at(-1);
    const row = group?.rows.at(-1);
    switch (word) {
      case 'plan':
        if (rest.length !== 1) fail('plan takes one path');
        plan = rest[0];
        break;
      case 'group':
        if (rest.length !== 2 || !STATES.includes(rest[1] as State)) fail('group takes a name and present or removed');
        if (groups.some((g) => g.name === rest[0])) fail('a group is declared once');
        groups.push({ name: rest[0], state: rest[1] as State, rows: [], adds: [] });
        break;
      case 'row': {
        if (!group) fail('a row needs a group above it');
        const count = rest[0] === '-' ? null : /^\d+$/.test(rest[0] ?? '') ? Number(rest[0]) : NaN;
        if (Number.isNaN(count) || rest.length < 2) fail('row takes a count or - and the directory cell');
        group!.rows.push({ count, directory: rest.slice(1).join(' '), globs: [] });
        break;
      }
      case 'glob':
        if (!row || rest.length !== 1) fail('glob takes one pattern under a row');
        row!.globs.push(rest[0]);
        break;
      case 'add':
        if (!group || rest.length !== 1) fail('add takes one path under a group');
        group!.adds.push(rest[0]);
        break;
      case 'keep':
        if (rest.length !== 1) fail('keep takes one pattern');
        keeps.push(rest[0]);
        break;
      default:
        fail(`unknown directive '${word}'`);
    }
  });
  if (!plan) throw new Refusal(`${MANIFEST} names no plan`);
  if (groups.length === 0) throw new Refusal(`${MANIFEST} declares no group`);
  return { plan, groups, keeps };
};

const segRegex = (seg: string, tail = ''): RegExp =>
  new RegExp(`^${seg.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}${tail}$`);

const stemOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
};

/** Compiles one manifest pattern to a path predicate. */
export const matcher = (pattern: string): ((file: string) => boolean) => {
  if (pattern.endsWith('/**')) {
    const prefix = pattern.slice(0, -2);
    return (file) => file.startsWith(prefix);
  }
  const dir = path.posix.dirname(pattern);
  const seg = path.posix.basename(pattern);
  const re = segRegex(seg);
  const whole = /\.[A-Za-z0-9]+$/.test(seg) && !seg.endsWith('*');
  return (file) => {
    if (path.posix.dirname(file) !== dir) return false;
    const name = path.posix.basename(file);
    return re.test(whole ? name : stemOf(name));
  };
};

type SetModel = {
  groupOf: (file: string) => string | null;
  rowFiles: (row: Row, tree: string[]) => string[];
};

const setModel = (m: Manifest): SetModel => {
  const keep = m.keeps.map(matcher);
  const kept = (f: string) => keep.some((k) => k(f));
  const rows = m.groups.flatMap((g) => g.rows.map((r) => ({ group: g.name, globs: r.globs.map(matcher) })));
  const adds = new Map(m.groups.flatMap((g) => g.adds.map((a) => [a, g.name] as const)));
  return {
    groupOf: (file) => {
      if (adds.has(file)) return adds.get(file)!;
      if (kept(file)) return null;
      return rows.find((r) => r.globs.some((g) => g(file)))?.group ?? null;
    },
    rowFiles: (row, tree) => {
      const globs = row.globs.map(matcher);
      return tree.filter((f) => !kept(f) && !adds.has(f) && globs.some((g) => g(f)));
    },
  };
};

// ---------------------------------------------------------------- the table

type TableRow = { group: string; directory: string; removed: number | null };

export const parseTable = (plan: string): TableRow[] => {
  const start = plan.search(/^### Move set\s*$/m);
  if (start < 0) throw new Refusal('the plan has no ### Move set section');
  const body = plan.slice(start).split('\n').slice(1);
  const end = body.findIndex((l) => /^#{1,3} /.test(l));
  const rows: TableRow[] = [];
  for (const line of body.slice(0, end < 0 ? undefined : end)) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 3 || cells[0] === 'Group' || /^-+$/.test(cells[0])) continue;
    rows.push({ group: cells[0], directory: cells[1], removed: /^\d+$/.test(cells[2]) ? Number(cells[2]) : null });
  }
  if (rows.length === 0) throw new Refusal('the plan\'s ### Move set section holds no table row');
  return rows;
};

/** Rule (0): every manifest row carries the count of the table row it names. */
export const manifestAgainstTable = (m: Manifest, table: TableRow[]): string[] => {
  const problems: string[] = [];
  const key = (g: string, d: string) => `${g} ${d}`;
  const declared = new Map(m.groups.flatMap((g) => g.rows.map((r) => [key(g.name, r.directory), r.count] as const)));
  for (const t of table) {
    const k = key(t.group, t.directory);
    if (!declared.has(k)) {
      problems.push(`the table row ${t.group} ${t.directory} has no manifest row`);
    } else if (declared.get(k) !== t.removed) {
      problems.push(`${t.group} ${t.directory}: the manifest counts ${declared.get(k) ?? '-'}, the table ${t.removed ?? '-'}`);
    }
  }
  const tabled = new Set(table.map((t) => key(t.group, t.directory)));
  for (const k of declared.keys()) if (!tabled.has(k)) problems.push(`the manifest row ${k} is not in the table`);
  return problems;
};

// ---------------------------------------------------------------- references

export const COUNTED = [
  'packages/domain/src/adapters',
  'packages/domain/src',
  'packages/board/src',
  'skills/plot/scripts',
  '.github/workflows',
] as const;

/** The counted directory a file belongs to, or null. Generated bundles are not sources. */
export const countedDir = (file: string): string | null => {
  if (file.startsWith('skills/plot/scripts/board/')) return null;
  return COUNTED.find((d) => file.startsWith(`${d}/`)) ?? null;
};

type Tree = { has: (f: string) => boolean; read: (f: string) => string | null };

const norm = (p: string): string | null => {
  const n = path.posix.normalize(p);
  return n.startsWith('../') || n === '..' ? null : n.replace(/^\.\//, '');
};

const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|mjs|jsx)$/;

const resolveRelative = (from: string, spec: string, tree: Tree): string[] => {
  const p = norm(path.posix.join(path.posix.dirname(from), spec));
  if (!p) return [];
  const base = p.replace(/\.(js|jsx|mjs|cjs)$/, '');
  const cands = /\.(js|jsx)$/.test(p)
    ? [`${base}.ts`, `${base}.tsx`, p]
    : /\.mjs$/.test(p)
      ? [`${base}.mts`, p]
      : /\.[A-Za-z0-9]+$/.test(path.posix.basename(p))
        ? [p]
        : [`${p}.ts`, `${p}.tsx`, `${p}/index.ts`, p];
  return cands.filter(tree.has).slice(0, 1).concat(cands.some(tree.has) ? [] : cands);
};

const resolvePackage = (spec: string, tree: Tree): string[] => {
  const m = /^@plot-pm\/([^/]+)(?:\/(.*))?$/.exec(spec);
  if (!m) return [];
  const [, pkg, sub] = m;
  const root = `packages/${pkg}`;
  const fallback = [sub ? `${root}/src/${sub}.ts` : `${root}/src/index.ts`];
  const json = tree.read(`${root}/package.json`);
  if (!json) return fallback;
  let exports: Record<string, string> = {};
  try {
    const parsed = JSON.parse(json) as { exports?: unknown };
    if (parsed.exports && typeof parsed.exports === 'object') exports = parsed.exports as Record<string, string>;
  } catch {
    return fallback;
  }
  const want = sub ? `./${sub}` : '.';
  for (const [k, v] of Object.entries(exports)) {
    if (typeof v !== 'string') continue;
    if (k === want) return [norm(path.posix.join(root, v))!];
    if (k.includes('*')) {
      const [pre, post] = k.split('*');
      if (want.startsWith(pre) && want.endsWith(post) && want.length >= pre.length + post.length) {
        const star = want.slice(pre.length, want.length - post.length);
        return [norm(path.posix.join(root, v.replace('*', star)))!];
      }
    }
  }
  return fallback;
};

const SCRIPT_TAIL = /(?<![\w$.-])((?:[\w.-]+\/)*[\w.-]+\.(?:sh|mjs))(?![\w-])/g;

/** Candidates for a script or bundle named in a file: beside it, from the root, or under the shipped scripts. */
const resolveScript = (from: string, tail: string, tree: Tree): string[] => {
  const cands = [
    norm(path.posix.join(path.posix.dirname(from), tail)),
    norm(tail),
    norm(`skills/plot/scripts/${tail}`),
    tail.endsWith('.mjs') ? norm(`skills/plot/scripts/board/${tail}`) : null,
  ].filter((c): c is string => c !== null);
  const found = cands.find(tree.has);
  return found ? [found] : cands;
};

/** String literals of a JavaScript-family source with the code that precedes each. */
export const literals = (src: string): { text: string; before: string }[] => {
  const out: { text: string; before: string }[] = [];
  let i = 0;
  let code = '';
  const braces: number[] = [];
  const regexOk = () => /(^|[(,=:[!&|?{};+\-*%<>~^]|\breturn|\btypeof|\bcase)\s*$/.test(code.slice(-12));
  const readTemplate = () => {
    let text = '';
    i++;
    while (i < src.length) {
      const c = src[i];
      if (c === '\\') { text += src.slice(i, i + 2); i += 2; continue; }
      if (c === '`') { i++; out.push({ text, before: code.slice(-40) }); return; }
      if (c === '$' && src[i + 1] === '{') {
        out.push({ text, before: code.slice(-40) });
        text = '';
        braces.push(0);
        i += 2;
        return;
      }
      text += c;
      i++;
    }
  };
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 2; continue; }
    if (c === '\'' || c === '"') {
      let j = i + 1;
      let text = '';
      while (j < src.length && src[j] !== c && src[j] !== '\n') {
        if (src[j] === '\\') { text += src.slice(j, j + 2); j += 2; continue; }
        text += src[j++];
      }
      out.push({ text, before: code.slice(-40) });
      code += '""';
      i = j + 1;
      continue;
    }
    if (c === '`') { readTemplate(); code += '""'; continue; }
    if (c === '/' && regexOk()) {
      let j = i + 1;
      let cls = false;
      while (j < src.length && src[j] !== '\n') {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '[') cls = true;
        else if (src[j] === ']') cls = false;
        else if (src[j] === '/' && !cls) break;
        j++;
      }
      if (src[j] === '/') { i = j + 1; code += '/r/'; continue; }
    }
    if (braces.length) {
      if (c === '{') braces[braces.length - 1]++;
      if (c === '}') {
        if (braces[braces.length - 1] === 0) {
          braces.pop();
          readTemplate(); // `i` is at the closing `}`; the template continues after it
          code += '""';
          continue;
        }
        braces[braces.length - 1]--;
      }
    }
    code += c;
    i++;
  }
  return out;
};

const IMPORT_BEFORE = /(\bfrom|\bimport|\bimport\s*\(|\brequire\s*\(|\bvi\.mock\s*\(|\bimportActual(?:<[^>]*>)?\s*\(|\bvi\.doMock\s*\()\s*$/;

/** `named` marks a reference by script or bundle name rather than by an import. */
type Ref = { importer: string; target: string; key: string; named?: boolean };
type Found = { target: string[]; via: string; named?: boolean };

const sourceRefs = (file: string, src: string, tree: Tree): Found[] => {
  const out: Found[] = [];
  for (const { text, before } of literals(src)) {
    if (IMPORT_BEFORE.test(before)) {
      if (text.startsWith('.')) out.push({ target: resolveRelative(file, text, tree), via: text });
      else if (text.startsWith('@plot-pm/')) out.push({ target: resolvePackage(text, tree), via: text });
      continue;
    }
    for (const m of text.matchAll(SCRIPT_TAIL)) out.push({ target: resolveScript(file, m[1], tree), via: m[1], named: true });
  }
  return out;
};

const shellRefs = (file: string, src: string, tree: Tree): Found[] => {
  const out: Found[] = [];
  for (const raw of src.split('\n')) {
    const line = raw.replace(/(^|\s)#.*$/, '');
    for (const m of line.matchAll(SCRIPT_TAIL)) out.push({ target: resolveScript(file, m[1], tree), via: m[1], named: true });
  }
  return out;
};

const PATHISH = /(?<![\w$./-])((?:[\w.@-]+\/)+[\w.*-]+)/g;

/** A workflow names a path per line; a line is the unit, so the key carries its text. */
const workflowRefs = (file: string, src: string, inSet: (f: string) => boolean): Ref[] => {
  const out: Ref[] = [];
  for (const raw of src.split('\n')) {
    const line = raw.trim();
    const targets = new Set<string>();
    if (/@plot-pm\/fleet\b|packages\/fleet\b/.test(line)) targets.add('packages/fleet');
    for (const m of line.matchAll(PATHISH)) {
      const p = norm(m[1]);
      if (p && !p.startsWith('packages/fleet') && inSet(p)) targets.add(p);
    }
    for (const t of targets) out.push({ importer: file, target: t, key: `${file}\t${t}\t${line}`, named: true });
  }
  return out;
};

const CSS_IMPORT = /@import\s+(?:url\()?['"]([^'"]+)['"]/g;

/** Every reference from a file outside the set to a path in it, per counted directory. */
export const crossings = (rev: string, m: Manifest): Map<string, Ref[]> => {
  const model = setModel(m);
  const files = listTree(rev);
  const has = new Set(files);
  const cache = new Map<string, string | null>();
  const tree: Tree = {
    has: (f) => has.has(f),
    read: (f) => {
      if (!cache.has(f)) cache.set(f, has.has(f) ? showAt(rev, f) : null);
      return cache.get(f) ?? null;
    },
  };
  const inSet = (f: string) => model.groupOf(f) !== null;
  const importers = files.filter((f) => countedDir(f) !== null && !inSet(f));
  const scanned = importers.filter((f) => SOURCE_EXT.test(f) || f.endsWith('.sh') || f.endsWith('.css') || /\.ya?ml$/.test(f) || !path.posix.basename(f).includes('.'));
  const blobs = readBlobs(rev, scanned);
  const out = new Map<string, Ref[]>(COUNTED.map((d) => [d, []]));
  for (const file of scanned) {
    const src = blobs.get(file);
    if (src === undefined) continue;
    const dir = countedDir(file)!;
    const push = (refs: Found[]) => {
      const seen = new Map<string, Ref>();
      for (const r of refs) {
        const t = r.target.find(inSet);
        if (!t) continue;
        const had = seen.get(t);
        if (had) {
          if (!r.named) delete had.named;
          continue;
        }
        const ref: Ref = { importer: file, target: t, key: `${file}\t${t}`, ...(r.named ? { named: true } : {}) };
        seen.set(t, ref);
        out.get(dir)!.push(ref);
      }
    };
    if (/\.ya?ml$/.test(file)) out.get(dir)!.push(...workflowRefs(file, src, inSet));
    else if (SOURCE_EXT.test(file)) push(sourceRefs(file, src, tree));
    else if (file.endsWith('.css')) push([...src.matchAll(CSS_IMPORT)].map((x) => ({ target: resolveRelative(file, x[1], tree), via: x[1] })));
    else if (file.endsWith('.sh') || src.startsWith('#!')) push(shellRefs(file, src, tree));
  }
  return out;
};

// ---------------------------------------------------------------- names (rule 3)

const PUBLIC_DOC = /(^|\/)(SKILL\.md|README\.md|CLAUDE\.md|AGENTS\.md)$|(^|\/)hooks\/hooks\.json$/;

/** The skill, script and bundle names a group's patterns declare, as word patterns. */
export const groupNames = (g: Group): RegExp[] => {
  const names: string[] = [];
  for (const glob of [...g.rows.flatMap((r) => r.globs), ...g.adds]) {
    const skill = /^skills\/([^/*]+)\/\*\*$/.exec(glob);
    if (skill && skill[1] !== 'plot') { names.push(skill[1]); continue; }
    if (/^skills\/plot\/scripts(\/board)?\/[^/]+$/.test(glob)) names.push(stemOf(path.posix.basename(glob)).replace(/\.\*$/, ''));
  }
  return [...new Set(names)].map(
    (n) => new RegExp(`(?<![\\w-])${n.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[\\w-]*')}(?![\\w-])`, 'g'),
  );
};

const keptName = (token: string, keeps: string[]): boolean =>
  keeps.some((k) => k.startsWith('skills/') && !k.endsWith('/**') && segRegex(stemOf(path.posix.basename(k))).test(token));

// ---------------------------------------------------------------- check

const count = (refs: Map<string, Ref[]>, dir: string) => new Set(refs.get(dir)!.map((r) => r.key)).size;

const check = (baseRev: string, baseDesc: string): number => {
  const text = showAt('HEAD', MANIFEST);
  if (text === null) throw new Refusal(`${MANIFEST} is missing at HEAD, so there is no move set to hold. A missing manifest fails; restore it.`);
  const m = parseManifest(text);
  const planText = showAt('HEAD', m.plan);
  if (planText === null) throw new Refusal(`the plan ${m.plan} that ${MANIFEST} names is missing at HEAD`);
  let refused = false;
  const say = (line: string) => console.log(`check-planning-core: ${line}`);
  const refuse = (line: string) => { refused = true; console.error(`check-planning-core: ${line}`); };

  // (0) the manifest matches the table
  const problems = manifestAgainstTable(m, parseTable(planText));
  if (problems.length) {
    refuse(`manifest: ${problems.length} row(s) differ from the ### Move set table of ${m.plan}:`);
    for (const p of problems) console.error(`  ${p}`);
  } else say(`manifest: every row matches the ### Move set table of ${m.plan}`);

  // (1) crossings per counted directory: an import into a removed group holds at zero;
  //     every other reference, a script or bundle named in a string included, may only fall
  const model = setModel(m);
  const removedNames = new Set(m.groups.filter((g) => g.state === 'removed').map((g) => g.name));
  const intoRemoved = (r: Ref) => !r.named && removedNames.has(model.groupOf(r.target) ?? '');
  const before = crossings(baseRev, m);
  const after = crossings('HEAD', m);
  for (const dir of COUNTED) {
    const b = count(before, dir);
    const a = count(after, dir);
    say(`rule 1: ${dir}: ${a} reference(s) into the set now, ${b} at ${baseDesc}`);
    const absolute = [...new Map(after.get(dir)!.filter(intoRemoved).map((r) => [r.key, r] as const)).values()];
    if (absolute.length) {
      refuse(`rule 1: ${dir} holds ${absolute.length} import(s) of a removed group:`);
      for (const r of absolute) console.error(`  ${r.importer} -> ${r.target} (${model.groupOf(r.target)})`);
      console.error('  A removed group holds at zero imports. Cut the import.');
    }
    const present = (refs: Ref[]) => refs.filter((r) => !intoRemoved(r));
    const pb = new Set(present(before.get(dir)!).map((r) => r.key));
    const pa = new Set(present(after.get(dir)!).map((r) => r.key));
    if (pa.size > pb.size) {
      refuse(`rule 1: ${dir} gained ${pa.size - pb.size} reference(s) into the set:`);
      const shown = new Set<string>();
      for (const r of after.get(dir)!) {
        if (pb.has(r.key) || shown.has(r.key) || intoRemoved(r)) continue;
        shown.add(r.key);
        console.error(`  ${r.importer} -> ${r.target}`);
      }
      console.error('  A file outside the move set may not import, source or spawn a path in it. Cut the reference; each directory may only fall.');
    }
  }

  // (2) a removed group holds no tracked file; the rest of the set does not grow
  const headTree = listTree('HEAD');
  const removedFiles = headTree.filter((f) => removedNames.has(model.groupOf(f) ?? ''));
  if (removedFiles.length) {
    refuse(`rule 2: ${removedFiles.length} tracked file(s) of a removed group:`);
    for (const f of removedFiles) console.error(`  ${f} (${model.groupOf(f)})`);
    console.error(`  A removed group holds zero tracked files. Delete the file, or name it on a keep line in ${MANIFEST} if a kept file needs it.`);
  }
  const rowSet = (rev: string, groups: Group[]) => {
    const files = rev === 'HEAD' ? headTree : listTree(rev);
    return new Set(groups.flatMap((g) => g.rows.flatMap((r) => model.rowFiles(r, files))));
  };
  const presentGroups = m.groups.filter((g) => g.state === 'present');
  const setBefore = rowSet(baseRev, m.groups);
  const setAfter = rowSet('HEAD', m.groups);
  say(`rule 2: ${setAfter.size} tracked file(s) in the set now, ${setBefore.size} at ${baseDesc}`);
  const presentBefore = rowSet(baseRev, presentGroups);
  const presentAfter = rowSet('HEAD', presentGroups);
  if (presentAfter.size > presentBefore.size) {
    refuse(`rule 2: the set grew by ${presentAfter.size - presentBefore.size} file(s); new paths inside a set glob:`);
    for (const f of presentAfter) if (!presentBefore.has(f)) console.error(`  ${f}`);
    console.error(`  The move set may only shrink. Put new code outside its globs, or name a file that joins it on an add line in ${MANIFEST}.`);
  }

  // (5) every keep line names a tracked file
  const staleKeeps = m.keeps.filter((k) => !headTree.some(matcher(k)));
  if (staleKeeps.length) {
    refuse(`rule 5: ${staleKeeps.length} keep line(s) of ${MANIFEST} name no tracked file:`);
    for (const k of staleKeeps) console.error(`  keep ${k}`);
    console.error('  A keep line exists because a kept file needs the path. Restore the file, or remove the line if nothing needs it.');
  } else say(`rule 5: every keep line names a tracked file (${m.keeps.length})`);

  // (3) public docs of a removed group
  const removed = m.groups.filter((g) => g.state === 'removed');
  if (removed.length === 0) say('rule 3: no group reads removed');
  else {
    const docs = headTree.filter((f) => PUBLIC_DOC.test(f) && !f.includes('node_modules/') && model.groupOf(f) === null);
    const blobs = readBlobs('HEAD', docs);
    let hits = 0;
    for (const g of removed) {
      const names = groupNames(g);
      for (const doc of docs) {
        const lines = (blobs.get(doc) ?? '').split('\n');
        lines.forEach((l, i) => {
          for (const re of names) {
            for (const hit of l.matchAll(re)) {
              if (keptName(hit[0], m.keeps)) continue;
              hits++;
              refuse(`rule 3: ${doc}:${i + 1} names ${hit[0]}, which the removed group ${g.name} took out`);
            }
          }
        });
      }
    }
    if (hits === 0) say(`rule 3: no public doc names a removed group's skill, script or bundle (${removed.map((g) => g.name).join(', ')})`);
  }

  // (4) shipped bundles of a removed group
  if (!existsSync(BUNDLE_INPUTS)) {
    say(`rule 4: not asked: ${BUNDLE_INPUTS} is missing; run pnpm build:board to ask it`);
  } else if (removed.length === 0) {
    say('rule 4: no group reads removed');
  } else {
    const rows = JSON.parse(readFileSync(BUNDLE_INPUTS, 'utf8')) as { shipped: string; inputs: string[] }[];
    const names = new Set(removed.map((g) => g.name));
    let hits = 0;
    for (const row of rows) {
      for (const input of row.inputs) {
        const g = model.groupOf(input);
        if (g && names.has(g)) {
          hits++;
          refuse(`rule 4: ${row.shipped} is built from ${input}, a source of the removed group ${g}`);
        }
      }
    }
    if (hits === 0) say(`rule 4: no shipped bundle is built from a removed group's source`);
  }
  return refused ? 1 : 0;
};

const measure = (rev: string, files_: boolean): number => {
  const text = showAt('HEAD', MANIFEST) ?? (existsSync(MANIFEST) ? readFileSync(MANIFEST, 'utf8') : null);
  if (text === null) throw new Refusal(`${MANIFEST} is missing`);
  const m = parseManifest(text);
  const model = setModel(m);
  const files = listTree(rev);
  let total = 0;
  for (const g of m.groups) {
    for (const r of g.rows) {
      const n = model.rowFiles(r, files).length;
      total += n;
      const flag = r.count === null || r.count === n ? '' : `  <- the row declares ${r.count}`;
      console.log(`${g.name}\t${n}\t${r.directory}${flag}`);
      if (files_) for (const f of model.rowFiles(r, files)) console.log(`\t\t${f}`);
    }
  }
  console.log(`total\t${total}`);
  for (const line of keptImporters(rev, m, files_)) console.log(line);
  return 0;
};

/**
 * Per group and counted directory, the files outside every set that import a
 * file of the group (a source import or a CSS `@import`; a script or bundle
 * named in a string is not an import): `importers <group> <directory> <n>`, followed by one
 * `<importer> -> <target>` line per reference with `--files`. A group with no
 * importer in a directory prints no line for it.
 */
export const keptImporters = (rev: string, m: Manifest, files_: boolean): string[] => {
  const model = setModel(m);
  const out: string[] = [];
  const refs = crossings(rev, m);
  for (const g of m.groups) {
    for (const dir of COUNTED) {
      const mine = (refs.get(dir) ?? []).filter((r) => !r.named && model.groupOf(r.target) === g.name);
      const importers = new Set(mine.map((r) => r.importer));
      if (importers.size === 0) continue;
      out.push(`importers\t${g.name}\t${dir}\t${importers.size}`);
      if (files_) for (const r of mine) out.push(`\t\t${r.importer} -> ${r.target}`);
    }
  }
  return out;
};

const main = (argv: string[]): number => {
  try {
    if (argv[0] === 'check' && argv.length === 3) return check(argv[1], argv[2]);
    if (argv[0] === 'measure' && (argv.length === 2 || argv[2] === '--files')) return measure(argv[1], argv[2] === '--files');
    console.error('usage: planning-core.ts check <base-rev> <base-desc> | measure <rev> [--files]');
    return 2;
  } catch (e) {
    if (e instanceof Refusal) { console.error(`check-planning-core: ${e.message}`); return 1; }
    if (e instanceof GitFailure) { console.error(`check-planning-core: ${e.message}`); return 2; }
    throw e;
  }
};

if (import.meta.url === `file://${process.argv[1]}`) process.exit(main(process.argv.slice(2)));
