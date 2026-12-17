// Contract test for skills/plot/scripts/plot-install-hooks.sh — the installer
// that registers Plot's gates in an adopting repository's own
// `.claude/settings.json`, because `hooks/hooks.json` is
// `${CLAUDE_PLUGIN_ROOT}`-relative and resolves to nothing outside a plugin
// install.
//
// THREE OF THESE EXIST BECAUSE A NAIVE IMPLEMENTATION WOULD PASS WITHOUT THEM.
//
//   - `--check` writes nothing. An installer whose check mode has a write path
//     reports the right word either way and the file ends up correct, so the
//     assertion is on the FILESYSTEM being unchanged rather than on the output.
//   - a plugin-registered gate reports `current`. A naive installer appends its
//     entry and both registrations "work" until a receipt is spent twice, which
//     surfaces as a refused LEGITIMATE approval much later. The fixture uses the
//     plugin's own `${CLAUDE_PLUGIN_ROOT}` spelling, so an implementation
//     matching on the command string fails here and one matching on the script
//     basename passes.
//   - the gate set is read from `hooks/hooks.json`. A hardcoded pair ships a
//     repository missing whichever gate landed last — measured: the file carried
//     two gates when this was planned and three when it was built.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync, chmodSync, copyFileSync, readdirSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Every directory this file creates, removed after its last test by the exact
// path mkdtempSync returned — never by a glob over the shared temp directory.
const made: string[] = [];
const scratch = (prefix: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  made.push(dir);
  return dir;
};
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const installer = path.join(repoRoot, 'skills', 'plot', 'scripts', 'plot-install-hooks.sh');
const tmpHelper = path.join(repoRoot, 'skills', 'plot', 'scripts', 'plot-tmp.sh');
const deskRootHelper = path.join(repoRoot, 'skills', 'plot', 'scripts', 'plot-desk-root.sh');
const installBundle = path.join(repoRoot, 'skills', 'plot', 'scripts', 'board', 'plot-plugin-install.mjs');
const shippedHooks = path.join(repoRoot, 'hooks', 'hooks.json');

/** One hook command of a `PreToolUse` entry. */
type HookCommand = { type: string; command: string };

/** One `PreToolUse` entry of a hooks or settings file. */
type HookEntry = { matcher: string; hooks?: HookCommand[] };

/** The settings a fixture starts from: the fields these cases write. */
type Settings = { hooks?: { PreToolUse: HookEntry[] }; permissions?: { allow: string[] }; model?: string };

/** One record `installed_plugins.json` holds, in the fixture's shorthand. */
type InstalledRecord = string | { scope: string; installPath: string; projectPath?: string };

// The gates the shipped file actually registers — read, never named here, for
// the same reason the script reads them.
const shippedGates: string[] = (() => {
  const parsed = JSON.parse(readFileSync(shippedHooks, 'utf8'));
  return (parsed.hooks?.PreToolUse ?? [])
    .filter((e: HookEntry) => e.matcher === 'Bash')
    .flatMap((e: HookEntry) => e.hooks ?? [])
    .map((h: HookCommand) => h.command.replace(/.*\//, '').replace(/"$/, ''))
    .sort();
})();

// A throwaway repository carrying the shipped hooks.json and the installer,
// plus whatever settings the case starts from.
function repo({ settings, vendored = true }: { settings?: string | Settings; vendored?: boolean } = {}) {
  const tmp = scratch('plot-install-hooks-');
  const dir = path.join(tmp, 'repo');
  mkdirSync(path.join(dir, 'hooks'), { recursive: true });
  mkdirSync(path.join(dir, 'skills', 'plot', 'scripts'), { recursive: true });
  execSync('git init -q -b main && git config user.email t@t && git config user.name t', { cwd: dir, stdio: 'pipe' });

  copyFileSync(shippedHooks, path.join(dir, 'hooks', 'hooks.json'));
  const localInstaller = path.join(dir, 'skills', 'plot', 'scripts', 'plot-install-hooks.sh');
  copyFileSync(installer, localInstaller);
  chmodSync(localInstaller, 0o755);
  // The installer sources plot-tmp.sh and plot-desk-root.sh from beside itself.
  copyFileSync(tmpHelper, path.join(dir, 'skills', 'plot', 'scripts', 'plot-tmp.sh'));
  copyFileSync(deskRootHelper, path.join(dir, 'skills', 'plot', 'scripts', 'plot-desk-root.sh'));
  // The shipped hooks.json names plot-gates.sh, and the one-hook form needs
  // board/plot-gate.mjs beside the installer to know which gates it lists —
  // without it the install refuses outright, the way a real one would if its
  // own bundle were missing.
  placeGateBundle(path.join(dir, 'skills', 'plot', 'scripts'));
  // The installer writes a repository-relative entry only where its script
  // exists, so the default fixture vendors a stub of every shipped gate.
  if (vendored) for (const g of shippedGates) writeFileSync(path.join(dir, 'skills', 'plot', 'scripts', g), '#!/bin/sh\n');

  if (settings !== undefined) {
    mkdirSync(path.join(dir, '.claude'), { recursive: true });
    writeFileSync(
      path.join(dir, '.claude', 'settings.json'),
      typeof settings === 'string' ? settings : JSON.stringify(settings, null, 2),
    );
  }
  return dir;
}

const run = (dir: string, args: string[] = []) => {
  const r = spawnSync('bash', [path.join(dir, 'skills', 'plot', 'scripts', 'plot-install-hooks.sh'), ...args], {
    cwd: dir,
    encoding: 'utf8',
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};

const settingsPath = (dir: string) => path.join(dir, '.claude', 'settings.json');
const readSettings = (dir: string) => JSON.parse(readFileSync(settingsPath(dir), 'utf8'));

const registeredGates = (dir: string) =>
  (readSettings(dir).hooks?.PreToolUse ?? [])
    .filter((e: HookEntry) => e.matcher === 'Bash')
    .flatMap((e: HookEntry) => e.hooks ?? [])
    .map((h: HookCommand) => h.command.replace(/.*\//, '').replace(/"$/, ''))
    .sort();

test('a repository with no settings gets every gate the shipped file registers', () => {
  const dir = repo();
  const { code, out } = run(dir);
  assert.equal(code, 0);
  assert.match(out, /^written —/);
  assert.deepEqual(registeredGates(dir), shippedGates);
});

test('the gate set is read from hooks.json rather than hardcoded', () => {
  // A shipped file naming one gate installs exactly that one. An installer
  // carrying its own list would install its list instead.
  const dir = repo();
  writeFileSync(
    path.join(dir, 'hooks', 'hooks.json'),
    JSON.stringify({
      hooks: {
        PreToolUse: [
          { matcher: 'Bash', hooks: [{ type: 'command', command: '"${CLAUDE_PLUGIN_ROOT}/skills/plot/scripts/plot-invented-gate.sh"' }] },
        ],
      },
    }),
  );
  writeFileSync(path.join(dir, 'skills', 'plot', 'scripts', 'plot-invented-gate.sh'), '#!/bin/sh\n');
  const { code } = run(dir);
  assert.equal(code, 0);
  assert.deepEqual(registeredGates(dir), ['plot-invented-gate.sh']);
});

test('--check writes nothing', () => {
  const dir = repo();
  const { code, out } = run(dir, ['--check']);
  assert.equal(code, 3);
  assert.match(out, /^absent —/);
  // The assertion is the filesystem, not the word: a check mode with a write
  // path reports `absent` correctly and still leaves the file behind.
  assert.equal(existsSync(settingsPath(dir)), false, '--check must not create the settings file');
  assert.equal(existsSync(path.join(dir, '.claude')), false, '--check must not create the .claude directory');
});

test('--check on an installed repo reports current and still writes nothing', () => {
  const dir = repo();
  run(dir);
  const before = readFileSync(settingsPath(dir), 'utf8');
  const { code, out } = run(dir, ['--check']);
  assert.equal(code, 0);
  assert.match(out, /^current —/);
  assert.equal(readFileSync(settingsPath(dir), 'utf8'), before);
});

test('a plugin-registered gate reports current and adds no duplicate', () => {
  // The entry is spelled the way the PLUGIN spells it. Matching on the command
  // string misses this; matching on the script basename catches it.
  //
  // This is correctness, not tidiness: plot-state-receipt.sh spends the receipt
  // when it clears, so two registrations of the state gate mean the second
  // reader finds it spent and refuses a properly owned write.
  const pluginEntries = shippedGates.map((g: string) => ({
    type: 'command',
    command: `"\${CLAUDE_PLUGIN_ROOT}/skills/plot/scripts/${g}"`,
  }));
  const dir = repo({ settings: { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: pluginEntries }] } } });

  const { code, out } = run(dir);
  assert.equal(code, 0);
  assert.match(out, /^current —/);
  assert.deepEqual(registeredGates(dir), shippedGates, 'no gate may be registered twice');
});

test("a foreign PreToolUse hook is never overwritten", () => {
  const dir = repo({
    settings: {
      hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: './their-own-audit.sh' }] }] },
    },
  });
  const before = readFileSync(settingsPath(dir), 'utf8');
  const { code, out } = run(dir);
  assert.equal(code, 3);
  assert.match(out, /^present —/m);
  // It names the entries to add rather than adding them.
  for (const g of shippedGates) assert.match(out, new RegExp(g.replace('.', '\\.')));
  assert.equal(readFileSync(settingsPath(dir), 'utf8'), before, 'somebody else\'s hook file is untouched');
});

test('an unrelated key in the settings file survives the install', () => {
  const dir = repo({ settings: { permissions: { allow: ['Bash(ls:*)'] }, model: 'opus' } });
  const { code } = run(dir);
  assert.equal(code, 0);
  const after = readSettings(dir);
  assert.deepEqual(after.permissions, { allow: ['Bash(ls:*)'] });
  assert.equal(after.model, 'opus');
  assert.deepEqual(registeredGates(dir), shippedGates);
});

test('a non-Bash PreToolUse matcher is left alone and ours is added beside it', () => {
  const dir = repo({
    settings: {
      hooks: { PreToolUse: [{ matcher: 'Write', hooks: [{ type: 'command', command: './their-write-hook.sh' }] }] },
    },
  });
  const { code } = run(dir);
  assert.equal(code, 0);
  const entries = readSettings(dir).hooks.PreToolUse;
  const write = entries.find((e: HookEntry) => e.matcher === 'Write');
  assert.equal(write.hooks[0].command, './their-write-hook.sh');
  assert.deepEqual(registeredGates(dir), shippedGates);
});

test('a malformed settings file is reported and never rewritten', () => {
  const dir = repo({ settings: '{ this is not json' });
  const { code, out } = run(dir);
  assert.equal(code, 3);
  assert.match(out, /^present —/m);
  assert.equal(readFileSync(settingsPath(dir), 'utf8'), '{ this is not json');
});

test('an unwritable settings location fails the install and not the caller', () => {
  // /plot-init's rule: never fail the whole adoption on one blocked step. The
  // installer's job is to refuse clearly; the skill prints the block and
  // continues. Asserted here: it exits non-zero WITHOUT a partial write, so a
  // caller that continues is continuing over an untouched repository.
  const dir = repo();
  const claude = path.join(dir, '.claude');
  mkdirSync(claude, { recursive: true });
  chmodSync(claude, 0o500);
  try {
    const { code, out } = run(dir);
    assert.notEqual(code, 0);
    assert.match(out, /nothing written/);
    assert.equal(existsSync(settingsPath(dir)), false);
  } finally {
    chmodSync(claude, 0o700);
  }
});

test('the registered command resolves from the project root', () => {
  // Measured 2026-09-10: a hook's pwd is the project root and
  // $CLAUDE_PROJECT_DIR is set to it. A bare relative path would break for a
  // hook invoked from anywhere else, so the entry is rooted explicitly.
  const dir = repo();
  run(dir);
  for (const entry of readSettings(dir).hooks.PreToolUse.filter((e: HookEntry) => e.matcher === 'Bash').flatMap((e: HookEntry) => e.hooks)) {
    assert.match(entry.command, /^"\$CLAUDE_PROJECT_DIR"\/skills\/plot\/scripts\//);
    assert.equal(entry.type, 'command');
  }
});

// --- `--verify`: the install proves itself ------------------------------------
//
// THREE OF THESE EXIST BECAUSE A NAIVE IMPLEMENTATION WOULD PASS WITHOUT THEM,
// and the first is the most important assertion in this file.
//
//   - the UNINSTALLED case reports `unverified`. Measured 2026-09-09 and again
//     while building this: plot-state-gate.sh exits 0 with empty stderr both
//     when it was never invoked and when it failed open — byte-identical,
//     because `trap 'exit 0' ERR` is deliberate. An implementation keying on a
//     commit succeeding reports green against a repository with no gates at
//     all, which is the exact state this whole plan exists to fix.
//   - the scratch tree is gone on the FAILURE path. Cleanup on the happy path
//     is what everyone writes; `trap ... EXIT` gets the assertion-failure path
//     and a trailing `rm -rf` does not — and here the failure path is the
//     EXPECTED outcome on an unverified install.
//   - a gate that cannot be proved is `unprobed`, never `verified`. Folding an
//     unknown into a pass is the disease; folding it into a failure makes a
//     perfect install report red forever, which operators learn to ignore.

// The gate scripts a prober actually drives.
const gateScripts = [
  'plot-state-gate.sh',
  'plot-controller-gate.sh',
  'plot-brief-name-gate.sh',
  'plot-bundle-commit-gate.sh',
  'plot-gates.sh',
  'plot-work-gates.sh',
  'plot-phase-gate.sh',
  'plot-tmp.sh',
  'plot-state-receipt.sh',
  'plot-config.sh',
];

// Stubs of `board/plot-gate.mjs` and `board/plot-work-gate.mjs` beside a
// vendored `plot-gates.sh`: the public stub lists `bundle-commit`, `state`,
// `controller` and `phase`, the work stub lists `brief-name`,
// `work-controller` and `brief-push`, and both refuse (exit 2) every run, so a
// fixture that places the launchers proves the gates they list the way the
// real bundles would.
const placeGateBundle = (scriptsDir: string) => {
  const boardDir = path.join(scriptsDir, 'board');
  mkdirSync(boardDir, { recursive: true });
  const stub = (names: string[]) => `if (process.argv.includes('--list')) { ${names.map((n) => `console.log('${n}');`).join(' ')} process.exit(0); }
process.exit(2);
`;
  writeFileSync(path.join(boardDir, 'plot-gate.mjs'), stub(['bundle-commit', 'state', 'controller', 'phase']));
  writeFileSync(path.join(boardDir, 'plot-work-gate.mjs'), stub(['brief-name', 'work-controller', 'brief-push']));
};

function repoWithGates(opts?: { vendored?: boolean }) {
  const dir = repo(opts);
  for (const g of gateScripts) {
    const src = path.join(repoRoot, 'skills', 'plot', 'scripts', g);
    if (!existsSync(src)) continue;
    const dst = path.join(dir, 'skills', 'plot', 'scripts', g);
    copyFileSync(src, dst);
    chmodSync(dst, 0o755);
  }
  placeGateBundle(path.join(dir, 'skills', 'plot', 'scripts'));
  return dir;
}

test('--verify on an uninstalled repository reports unverified, never installed', () => {
  // THE ASSERTION THIS FILE EXISTS FOR. The gates are on disk and registered in
  // hooks.json; nothing is registered in .claude/settings.json, so nothing
  // would ever invoke them. That is the measured state of the repository this
  // plan was written in — and the state a verification keying on exit 0 calls
  // green.
  const dir = repoWithGates();
  const { code, out } = run(dir, ['--verify']);
  assert.equal(code, 3, `an uninstalled repo must not verify (out: ${out})`);
  assert.match(out, /^unverified/m);
  assert.doesNotMatch(out, /^verified/m, 'an uninstalled repo must never read as verified');
  // Named per gate, because "unverified" without the gate is not actionable.
  // plot-gates.sh itself never appears literally: --verify expands it into the
  // gates board/plot-gate.mjs lists, here just bundle-commit.
  for (const g of shippedGates.filter((n: string) => !/^plot-(work-)?gates\.sh$/.test(n)).concat('plot-bundle-commit-gate.sh', 'plot-state-gate.sh')) {
    assert.match(out, new RegExp(g.replace('.', '\\.')));
  }
});

test('--verify proves a gate by its refusal, not by the file being written', () => {
  const dir = repoWithGates();
  run(dir); // install
  const { code, out } = run(dir, ['--verify']);
  assert.equal(code, 0, `an installed repo must verify (out: ${out})`);
  assert.match(out, /^verified/m);
  // The state gate is the one with a cheap self-contained condition, and it is
  // the gate that had never fired on any machine. Exit 2 is the contract; the
  // word here is this script's own report of it.
  assert.match(out, /verified\s+plot-controller-gate\.sh/);
  // Needs no remote: a staged misnamed brief is a self-contained condition.
  assert.match(out, /verified\s+plot-brief-name-gate\.sh/);
  // The work entry is a second hook: its controller gate is proved through
  // plot-work-gates.sh with a work action, apart from the public one.
  assert.match(out, /verified\s+plot-work-controller-gate\.sh/);
});

test('--verify distinguishes a gate that cannot be proved from one that failed', () => {
  // plot-phase-gate.sh reads the plan from origin/<main> — an approval nobody
  // else can see is not one — so a scratch repo with no remote cannot build
  // its condition. That is an honest unknown and must not read as either a
  // pass or a failure.
  const dir = repoWithGates();
  run(dir);
  const { out } = run(dir, ['--verify']);
  assert.match(out, /unprobed\s+plot-phase-gate\.sh/);
  assert.match(out, /origin\/<main>/, 'the reason is named, not just the verdict');
  assert.doesNotMatch(out, /verified\s+plot-phase-gate\.sh/);
});

test('--verify writes nothing that survives it, including on the failure path', () => {
  // Cleanup on the happy path is what everyone writes. The uninstalled case is
  // the FAILURE path and the expected outcome here, so it is the one asserted.
  const dir = repoWithGates();
  const before = new Set(readdirSync(tmpdir()));
  const { code } = run(dir, ['--verify']);
  assert.equal(code, 3);
  const leaked = readdirSync(tmpdir()).filter((e) => !before.has(e) && /^tmp\./.test(e));
  // Snapshot difference rather than "temp is empty": this machine runs several
  // worktrees and suites against one shared temp directory.
  for (const e of leaked) {
    assert.ok(
      !existsSync(path.join(tmpdir(), e, 'stderr.0')),
      `the verification left a scratch directory behind: ${e}`,
    );
  }
  // And it touched neither the settings file nor the tree it was run in.
  assert.equal(existsSync(settingsPath(dir)), false, '--verify must not install');
  const dirty = execSync('git status --porcelain', { cwd: dir, encoding: 'utf8' })
    .split('\n')
    .filter((l) => l.trim() && !l.includes('hooks/') && !l.includes('skills/'));
  assert.deepEqual(dirty, [], 'the operator tree must be as it was found');
});

test('--verify never installs, so it composes with --check', () => {
  // `--check` reports what IS, `--verify` reports what FIRES. Neither writes.
  const dir = repoWithGates();
  const v = run(dir, ['--verify']);
  assert.equal(existsSync(path.join(dir, '.claude')), false, '--verify must not create .claude');
  const c = run(dir, ['--check']);
  assert.equal(c.code, 3);
  assert.match(c.out, /^absent —/);
  assert.equal(v.code, 3);
});

test('/plot-init reports an unproved gate and continues rather than failing adoption', () => {
  // The happy path never reaches this, which is why it is asserted directly.
  // /plot-init's standing guardrail — "never fail the whole adoption on one
  // blocked step" — is the same rule wave 1 applied to a blocked settings
  // file, and it has to hold for a verification that comes back unverified.
  const skill = readFileSync(path.join(repoRoot, 'skills', 'plot-init', 'SKILL.md'), 'utf8');
  const step = skill.slice(skill.indexOf('plot-install-hooks.sh --check'));
  assert.match(step, /--verify/, 'the step runs the verification after installing');
  assert.match(
    step.slice(0, step.indexOf('## ') > 0 ? step.indexOf('## ') : step.length),
    /does not fail the adoption|never fail the whole adoption/,
    'and says a failed verification does not fail the adoption',
  );
  // `unverified` is the word, and it is stated as distinct from installed.
  assert.match(step, /`unverified` is never `installed`/);
});

// --- `--verify` reads the path the operator's hooks RUN -----------------------
//
// `repoWithGates()` above copies the gates into `<dir>/skills/plot/scripts/` —
// the same place the registered command points — so the written reading and the
// sibling reading find one file and cannot be told apart. All five `--verify`
// tests above therefore exercise a single input class, and the two readings
// disagree in classes none of them constructs.
//
// ONE READING PER WRITTEN COMMAND. The command out of `.claude/settings.json`,
// with `$CLAUDE_PROJECT_DIR` resolved, is what the harness invokes. Where that
// file does not exist the gate reads `missing`, whatever lies beside the
// installer: a plugin copied from an archive runs the installer from the copy,
// so a sibling fallback reported every such project as gated (2026-11-30).
//
//   written  sibling  verdict
//   present  absent   verified   — a vendored repo whose installer runs from
//                                  elsewhere.
//   absent   any      missing    — nothing would run; exit 3.
//
// A marketplace install is recognised only by its record: the installer's
// plugin root equals an `installPath` in `~/.claude/plugins/installed_plugins.json`.
// There a `${CLAUDE_PLUGIN_ROOT}` entry, or no entry, reads `unprobed`.

// A consumer repository and an installer that does NOT sit beside it, which is
// the shape `repoWithGates()` cannot express. `vendorGates` puts the gates where
// the registered command points; `siblingGates` puts them beside the installer.
// The two are independent, which is exactly the point.
function splitInstall({ vendorGates = false, siblingGates = false, siblingBundle = false, entries = 'project', installed = null, pluginRootEnv = false }: { vendorGates?: boolean; siblingGates?: boolean; siblingBundle?: boolean; entries?: string; installed?: InstalledRecord[] | null; pluginRootEnv?: boolean } = {}) {
  const tmp = scratch('plot-install-hooks-split-');
  const consumer = path.join(tmp, 'consumer');
  // Three below `plugin/` so the installer's own `../../../hooks/hooks.json`
  // walk finds the shipped file, the way a real install is laid out.
  const plugin = path.join(tmp, 'plugin', 'skills', 'plot', 'scripts');
  mkdirSync(consumer, { recursive: true });
  mkdirSync(plugin, { recursive: true });
  mkdirSync(path.join(tmp, 'plugin', 'hooks'), { recursive: true });
  execSync('git init -q -b main && git config user.email t@t && git config user.name t', { cwd: consumer, stdio: 'pipe' });
  copyFileSync(shippedHooks, path.join(tmp, 'plugin', 'hooks', 'hooks.json'));

  const installerPath = path.join(plugin, 'plot-install-hooks.sh');
  copyFileSync(installer, installerPath);
  chmodSync(installerPath, 0o755);
  copyFileSync(tmpHelper, path.join(plugin, 'plot-tmp.sh'));
  copyFileSync(deskRootHelper, path.join(plugin, 'plot-desk-root.sh'));
  // The recorded-install reading asks the shipped bundle, which `pnpm build:board` writes.
  mkdirSync(path.join(plugin, 'board'), { recursive: true });
  copyFileSync(installBundle, path.join(plugin, 'board', 'plot-plugin-install.mjs'));

  const place = (dest: string) => {
    mkdirSync(dest, { recursive: true });
    for (const g of gateScripts) {
      const src = path.join(repoRoot, 'skills', 'plot', 'scripts', g);
      if (!existsSync(src)) continue;
      const dst = path.join(dest, g);
      copyFileSync(src, dst);
      chmodSync(dst, 0o755);
    }
    placeGateBundle(dest);
  };
  if (vendorGates) place(path.join(consumer, 'skills', 'plot', 'scripts'));
  if (siblingGates) place(plugin);
  if (siblingBundle) placeGateBundle(plugin);

  // `project`: the entries exactly as gate_command() writes them. `plugin`: the
  // plugin's own `${CLAUDE_PLUGIN_ROOT}` spelling. `none`: no settings file.
  const spellings: Record<string, (g: string) => string> = { project: (g) => `"$CLAUDE_PROJECT_DIR"/skills/plot/scripts/${g}`, plugin: (g) => `"\${CLAUDE_PLUGIN_ROOT}/skills/plot/scripts/${g}"` };
  const spell = spellings[entries];
  if (spell) {
    mkdirSync(path.join(consumer, '.claude'), { recursive: true });
    writeFileSync(
      path.join(consumer, '.claude', 'settings.json'),
      JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: shippedGates.map((g: string) => ({ type: 'command', command: spell(g) })) }] } }, null, 2),
    );
  }

  // A scratch HOME, so the record read is this fixture's and never the
  // operator's. `installed`: the records `installed_plugins.json` holds. A
  // string is a user-scope record, under a `plot@` key for `'self'` (this
  // fixture's plugin root) and under another plugin's key otherwise. An object
  // is a `plot@` record: `{ scope, installPath, projectPath }`, where
  // `installPath: 'self'` and `projectPath: 'consumer'` stand for this
  // fixture's plugin root and the consumer's main checkout. `pluginRootEnv`
  // writes the registry under a `PLOT_PLUGIN_ROOT` directory instead of HOME.
  const home = path.join(tmp, 'home');
  mkdirSync(home, { recursive: true });
  const registryRoot = pluginRootEnv ? path.join(tmp, 'plot-plugin-root') : path.join(home, '.claude', 'plugins');
  if (installed) {
    const pluginRoot = path.join(tmp, 'plugin');
    const self = (p: string) => (p === 'self' ? pluginRoot : p);
    const records = installed.map((p, i) =>
      typeof p === 'string'
        ? [p === 'self' ? 'plot@m' : `p${i}@m`, [{ scope: 'user', installPath: self(p), version: '1.0.0' }]]
        : [`plot@m${i}`, [{ ...p, installPath: self(p.installPath), version: '1.0.0', ...(p.projectPath === 'consumer' ? { projectPath: realpathSync(consumer) } : {}) }]],
    );
    mkdirSync(registryRoot, { recursive: true });
    writeFileSync(path.join(registryRoot, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: Object.fromEntries(records) }));
  }
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home };
  delete env.CLAUDE_CONFIG_DIR;
  delete env.PLOT_PLUGIN_ROOT;
  if (pluginRootEnv) env.PLOT_PLUGIN_ROOT = registryRoot;
  return { consumer, installer: installerPath, env };
}

const runAt = (cwd: string, script: string, args: string[] = [], env = process.env) => {
  const r = spawnSync('bash', [script, ...args], { cwd, encoding: 'utf8', env });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};

test('--verify proves the gate at the path the entry names, not the one beside the installer', () => {
  // written present, sibling ABSENT. The gates are where the operator's hooks
  // will run them, and the sibling-only reading reported `unverified` here — red
  // on a repository whose gates fire with exit 2.
  //
  // plot-gates.sh is the one exception this split can never clear: --list
  // always runs from beside the INSTALLER (plot-install-hooks.sh's own
  // $script_dir), never the written path, so with no gate placed there it
  // reports unverified regardless — that reading is about the gates it lists,
  // not about plot-gates.sh itself.
  const { consumer, installer: inst } = splitInstall({ vendorGates: true });
  assert.equal(
    existsSync(path.join(path.dirname(inst), 'plot-controller-gate.sh')),
    false,
    'the fixture must not place a gate beside the installer, or the readings cannot be told apart',
  );

  const { code, out } = runAt(consumer, inst, ['--verify']);
  assert.equal(code, 3, `plot-gates.sh cannot resolve --list from a pure written path (out: ${out})`);
  assert.match(out, /unverified\s+plot-gates\.sh — board\/plot-gate\.mjs missing or lists no gate/);
  // The controller gate has no hook entry of its own: it is reached through
  // `plot-gates.sh`, so a written path that cannot list gates cannot probe it.
  assert.doesNotMatch(out, /plot-controller-gate/);
});

const escape = (p: string) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('--verify reads a written entry whose script does not exist as missing, naming the path', () => {
  // written ABSENT, sibling holding only the bundle: the entries are
  // registered and nothing would run. A missing hook script exits ~127, which
  // `PreToolUse` treats as non-blocking, so this repository has no gate.
  const { consumer, installer: inst, env } = splitInstall({ siblingBundle: true });
  const { code, out } = runAt(consumer, inst, ['--verify'], env);
  assert.equal(code, 3, `a gate registered at a missing script must not verify (out: ${out})`);
  assert.match(out, /^unverified/m);
  assert.doesNotMatch(out, /^verified/m);
  const scripts = path.join(consumer, 'skills', 'plot', 'scripts');
  const launchers: [string, string[]][] = [
    ['plot-gates.sh', ['bundle-commit', 'state', 'controller', 'phase']],
    ['plot-work-gates.sh', ['brief-name', 'work-controller', 'brief-push']],
  ];
  for (const [launcher, gates] of launchers) {
    const written = path.join(scripts, launcher).replace(/^\/private/, '');
    for (const g of gates) {
      // The path is the launcher's: a listed gate is reached through that entry.
      assert.match(out, new RegExp(`missing\\s+plot-${g}-gate\\.sh — \\S*${escape(written)} does not exist`));
    }
  }
  assert.doesNotMatch(out, /inert/, 'the old "both readings named" wording is gone');
});

test('--verify reads a copied plugin as missing, although the gates sit beside the installer', () => {
  // written ABSENT, sibling PRESENT: the 2026-11-30 run. The installer runs
  // from a copy that holds every gate, and no record names that copy.
  const { consumer, installer: inst, env } = splitInstall({ siblingGates: true });
  assert.equal(existsSync(path.join(consumer, 'skills')), false, 'the fixture must not vendor Plot');
  assert.equal(existsSync(path.join(path.dirname(inst), 'plot-gates.sh')), true, 'the sibling holds the gate');

  const { code, out } = runAt(consumer, inst, ['--verify'], env);
  assert.equal(code, 3, `a copied plugin must not verify (out: ${out})`);
  assert.match(out, /missing\s+plot-controller-gate\.sh — \S*skills\/plot\/scripts\/plot-gates\.sh does not exist/);
  assert.doesNotMatch(out, /^verified/m);
  assert.doesNotMatch(out, /verified\s+plot-controller-gate\.sh/);
});

test('--verify reads a copied plugin as unverified even where installed_plugins.json records other plugins', () => {
  // A check for "the record file exists" passes the installed case and
  // misreads this one. Only an installPath equal to the plugin root counts.
  const { consumer, installer: inst, env } = splitInstall({ siblingGates: true, entries: 'none', installed: ['/nowhere/other-plugin/1.0.0'] });
  const { code, out } = runAt(consumer, inst, ['--verify'], env);
  assert.equal(code, 3, `out: ${out}`);
  assert.match(out, /unverified\s+plot-controller-gate\.sh — not registered/);
  assert.doesNotMatch(out, /unprobed\s+plot-controller-gate\.sh — registered by the plugin/);
});

test('--verify reads a recorded plugin install with no written entry as unprobed', () => {
  const { consumer, installer: inst, env } = splitInstall({ siblingGates: true, entries: 'none', installed: ['/nowhere/other/1.0.0', 'self'] });
  const { code, out } = runAt(consumer, inst, ['--verify'], env);
  for (const g of ['bundle-commit', 'brief-name', 'state', 'controller', 'phase', 'work-controller', 'brief-push']) {
    assert.match(out, new RegExp(`unprobed\\s+plot-${g}-gate\\.sh — registered by the plugin's hooks/hooks\\.json, which a settings\\.json probe cannot prove`));
  }
  // Nothing was proved, so the verdict stays `unverified`: unprobed is never a pass.
  assert.equal(code, 3, `out: ${out}`);
  assert.doesNotMatch(out, /^verified/m);
});

test('--verify reads a ${CLAUDE_PLUGIN_ROOT} entry as unprobed with the record, and missing without it', () => {
  const withRecord = splitInstall({ siblingGates: true, entries: 'plugin', installed: ['self'] });
  const a = runAt(withRecord.consumer, withRecord.installer, ['--verify'], withRecord.env);
  assert.match(a.out, /unprobed\s+plot-controller-gate\.sh — registered by the plugin's hooks\/hooks\.json/);
  assert.doesNotMatch(a.out, /missing/);

  const without = splitInstall({ siblingGates: true, entries: 'plugin' });
  const b = runAt(without.consumer, without.installer, ['--verify'], without.env);
  assert.equal(b.code, 3, `out: ${b.out}`);
  assert.match(b.out, /missing\s+plot-controller-gate\.sh — \S*\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/plot\/scripts\/plot-gates\.sh does not exist/);
});

// The record that counts is the install that APPLIES to the consumer, as
// `board/plot-plugin-install.mjs` answers it: Claude Code's scope order, and a
// project entry only where its `projectPath` is the consumer's main checkout.
const unprobedRe = /unprobed\s+plot-controller-gate\.sh — registered by the plugin's hooks\/hooks\.json/;

test('--verify reads a plugin root recorded only for another repository as not recorded', () => {
  const { consumer, installer: inst, env } = splitInstall({
    siblingGates: true, entries: 'none',
    installed: [{ scope: 'project', installPath: 'self', projectPath: '/nowhere/another-repository' }],
  });
  const { code, out } = runAt(consumer, inst, ['--verify'], env);
  assert.equal(code, 3, `out: ${out}`);
  assert.match(out, /unverified\s+plot-controller-gate\.sh — not registered/);
  assert.doesNotMatch(out, unprobedRe, `another repository's install is not this one's:\n${out}`);
});

test('--verify reads the registry under PLOT_PLUGIN_ROOT, not under HOME', () => {
  const { consumer, installer: inst, env } = splitInstall({ siblingGates: true, entries: 'none', installed: ['self'], pluginRootEnv: true });
  const { out } = runAt(consumer, inst, ['--verify'], env);
  assert.match(out, unprobedRe, `the registry under PLOT_PLUGIN_ROOT must be read:\n${out}`);
});

test('--verify reads a user-scope or this-repository project record of the plugin root as recorded', () => {
  for (const record of [
    { scope: 'user', installPath: 'self' },
    { scope: 'project', installPath: 'self', projectPath: 'consumer' },
  ]) {
    const { consumer, installer: inst, env } = splitInstall({ siblingGates: true, entries: 'none', installed: [record] });
    const { out } = runAt(consumer, inst, ['--verify'], env);
    assert.match(out, unprobedRe, `a ${record.scope} record of the plugin root must read recorded:\n${out}`);
  }
});

// --- the write: a repository-relative entry only where the script exists ------

const refusedWrite = (out: string) => {
  assert.match(out, /^present —/m);
  assert.match(out, /nothing written/);
  assert.match(out, /\/plugin install/, 'the plugin route is named');
  assert.match(out, /vendor the skills at \S*skills\/plot\//, 'the vendoring path is named');
};

test('the install writes nothing where the skills are not vendored, and names the plugin route', () => {
  const { consumer, installer: inst, env } = splitInstall({ siblingGates: true, entries: 'none' });
  const { code, out } = runAt(consumer, inst, [], env);
  assert.equal(code, 3, `out: ${out}`);
  refusedWrite(out);
  assert.equal(existsSync(path.join(consumer, '.claude')), false, 'a refusal that creates .claude is a write');
});

test('the install leaves an existing settings file byte-identical where the skills are not vendored', () => {
  const { consumer, installer: inst, env } = splitInstall({ siblingGates: true, entries: 'none' });
  mkdirSync(path.join(consumer, '.claude'));
  const file = path.join(consumer, '.claude', 'settings.json');
  writeFileSync(file, '{ "model": "opus" }\n');
  const { code, out } = runAt(consumer, inst, [], env);
  assert.equal(code, 3, `out: ${out}`);
  refusedWrite(out);
  assert.equal(readFileSync(file, 'utf8'), '{ "model": "opus" }\n');
});

test('--check reports the same refusal in place of absent and writes nothing', () => {
  const { consumer, installer: inst, env } = splitInstall({ siblingGates: true, entries: 'none' });
  const { code, out } = runAt(consumer, inst, ['--check'], env);
  assert.equal(code, 3, `out: ${out}`);
  refusedWrite(out);
  assert.doesNotMatch(out, /^absent/m);
  assert.equal(existsSync(path.join(consumer, '.claude')), false, '--check must write nothing');
});

test('a vendored project is still written and verified', () => {
  const dir = repoWithGates();
  const w = run(dir);
  assert.equal(w.code, 0, `out: ${w.out}`);
  assert.match(w.out, /^written —/);
  const { code, out } = run(dir, ['--verify']);
  assert.equal(code, 0, `out: ${out}`);
  assert.match(out, /^verified/m);
  assert.doesNotMatch(out, /missing/);
});

// A vendored, installed repository whose installer sits beside the gates it
// registered: the shape the signal probes below drive.
const vendoredInstall = () => {
  const dir = repoWithGates();
  run(dir);
  return { consumer: dir, installer: path.join(dir, 'skills', 'plot', 'scripts', 'plot-install-hooks.sh') };
};

// A stub gate bundle that lists only `brief-name`, logs each run, then ends by
// `signal` on the runs `diesOn` lists (1-based), and refuses (exit 2) on every
// other run. The brief-name gate is reached through `plot-work-gates.sh`, so the
// stub replaces the bundle `plot-work-gates.sh` launches.
const signalStub = (inst: string, signal: string, diesOn: number[], permitsOn: number[] = []) => {
  const log = path.join(path.dirname(inst), 'brief-name-gate.runs');
  writeFileSync(
    path.join(path.dirname(inst), 'board', 'plot-work-gate.mjs'),
    `import { appendFileSync, readFileSync } from 'node:fs';
if (process.argv.includes('--list')) { console.log('brief-name'); process.exit(0); }
appendFileSync(${JSON.stringify(log)}, process.cwd() + '\\n');
const n = readFileSync(${JSON.stringify(log)}, 'utf8').trim().split('\\n').length;
if (${JSON.stringify(diesOn)}.includes(n)) process.kill(process.pid, ${JSON.stringify('SIG' + signal)});
if (${JSON.stringify(permitsOn)}.includes(n)) process.exit(0);
console.error('refused');
process.exit(2);
`,
  );
  const dirs = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
  const runs = () => dirs().length;
  runs.dirs = dirs;
  return runs;
};

test('--verify reads a gate a signal ended once, then refused, as verified', () => {
  // CI run 38028514435 SIGKILLed plot-brief-name-gate.sh mid-probe from outside,
  // and exit 137 read as "it permitted". One signal is an unknown: the probe
  // runs again, and the second answer is the verdict.
  const { consumer, installer: inst } = vendoredInstall();
  const runs = signalStub(inst, 'KILL', [1]);

  const { code, out } = runAt(consumer, inst, ['--verify']);
  assert.equal(runs(), 2, `a signal-ended probe runs exactly once more (out: ${out})`);
  assert.match(out, /verified\s+plot-brief-name-gate\.sh — refused a guarded write/);
  assert.doesNotMatch(out, /unverified\s+plot-brief-name-gate\.sh/);
  assert.equal(code, 0, `one signal is not a failure (out: ${out})`);
  assert.match(out, /^verified — \d+ gate\(s\) refused a guarded write; 1 could not be proved here/m);
});

test('--verify retries a signal-ended probe in a fresh repository', () => {
  const { consumer, installer: inst } = vendoredInstall();
  const runs = signalStub(inst, 'KILL', [1]);

  const { out } = runAt(consumer, inst, ['--verify']);
  const [first, second] = runs.dirs();
  assert.equal(runs.dirs().length, 2, `the probe runs twice (out: ${out})`);
  assert.notEqual(first, second, 'the retry runs in a different scratch repository');
});

test('--verify reads a gate a signal ended once, then permitted, as unverified', () => {
  // A probe that permitted never demonstrated a refusal.
  const { consumer, installer: inst } = vendoredInstall();
  const runs = signalStub(inst, 'KILL', [1], [2]);

  const { code, out } = runAt(consumer, inst, ['--verify']);
  assert.equal(runs(), 2, `a signal-ended probe runs exactly once more (out: ${out})`);
  assert.match(out, /unverified\s+plot-brief-name-gate\.sh — did NOT refuse a guarded write/);
  assert.equal(code, 3, `a permitting gate fails --verify (out: ${out})`);
});

test('--verify names the exit code of a gate that exits 255 itself, without claiming a signal', () => {
  const { consumer, installer: inst } = vendoredInstall();
  writeFileSync(
    path.join(path.dirname(inst), 'board', 'plot-work-gate.mjs'),
    `if (process.argv.includes('--list')) { console.log('brief-name'); process.exit(0); }
process.exit(255);
`,
  );

  const { out } = runAt(consumer, inst, ['--verify']);
  assert.match(out, /unverified\s+plot-brief-name-gate\.sh — exited 255 twice \(128 or more\)/);
  assert.doesNotMatch(out, /a signal ended/);
});

for (const [signal, rc] of [['SEGV', 139], ['ABRT', 134], ['KILL', 137]] satisfies [string, number][]) {
  test(`--verify reads a gate SIG${signal} ends twice (exit ${rc}) as unverified and exits 3`, () => {
    // A gate that crashes on every run permits every write: Claude Code reads
    // any exit but 2 as non-blocking. Two signal exits in a row are a crash.
    const { consumer, installer: inst } = vendoredInstall();
    const runs = signalStub(inst, signal, [1, 2]);

    const { code, out } = runAt(consumer, inst, ['--verify']);
    assert.equal(runs(), 2, `the probe runs twice and no more (out: ${out})`);
    assert.match(out, /unverified\s+plot-brief-name-gate\.sh — exited \d+ twice \(128 or more\)/);
    assert.match(out, new RegExp(`exited ${rc} twice`));
    assert.doesNotMatch(out, /^verified/m, `a crashing gate never reads as verified (out: ${out})`);
    assert.equal(code, 3, `a gate a signal ends twice fails --verify (out: ${out})`);
    assert.match(out, /^unverified — \d+ gate\(s\) proved, 1 FAILED, 1 unprovable here/m);
  });
}
