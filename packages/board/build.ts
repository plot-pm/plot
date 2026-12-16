// Bundle the server + the built client into one self-contained artifact.
//
//   vite build   → dist/client/index.html   (single inlined HTML file)
//   node build.ts → dist/board-server.mjs   (server with that HTML embedded)
//
// The artifact is then copied to skills/plot/scripts/board/board-server.mjs so
// the plot plugin ships a runnable, dependency-free board with no install step.
// This copy is what the release pipeline commits and CI diffs for freshness.
import esbuildApi from 'esbuild';
import type { BuildOptions } from 'esbuild';
import nodeFs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pruneStaleVendoredHelpers } from './vendored-helpers.ts';
import {
  buildFleetBundles,
  fleetdArtifact,
  workerLoopArtifact,
  fleetSizeArtifact,
  fleetCapArtifact,
  fleetControlsArtifact,
  promptArtifact,
  dispatchCommandArtifact,
  continueCommandArtifact,
  restartCommandArtifact,
  amendCommandArtifact,
  looseDeleteCommandArtifact,
  restartStoppedCommandArtifact,
  deskLoopArtifact,
  prReaderArtifact,
  workerWrapperArtifact,
  workerStartArtifact,
} from '../fleet/build.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

// THE INPUTS OF EACH SHIPPED BUNDLE, read from esbuild's metafile. Every
// `esbuild.build` call below goes through `recordedBuild`, which asks for the
// metafile and keeps the repository-relative source files esbuild bundled for
// that `outfile`; every `fs.copyFileSync` records which output reached which
// shipped path. `writeBundleInputs` joins the two after the last build into
// `dist/bundle-inputs.json`, which the test selection in
// `packages/domain/src/rules/local-checks.ts` reads: a changed path selects the
// tests naming every bundle that holds it. A bundle this file only copies, such
// as a fleet artifact, has no build here and gets no row.
const builtInputs = new Map<string, string[]>();
const copiedFrom = new Map<string, string>();
const repoRelative = (file: string) => path.relative(repoRoot, file).split(path.sep).join('/');
const recordedBuild = async (options: BuildOptions) => {
  const result = await esbuildApi.build({ ...options, metafile: true });
  if (options.outfile) {
    const cwd = options.absWorkingDir ?? process.cwd();
    const inputs = Object.keys(result.metafile.inputs)
      .filter((key) => !/^[a-z-]+:/.test(key))
      .map((key) => repoRelative(path.resolve(cwd, key)))
      .filter((file) => !file.startsWith('../') && !file.split('/').includes('node_modules'));
    builtInputs.set(path.resolve(options.outfile), [...new Set(inputs)].sort());
  }
  return result;
};
const esbuild = { ...esbuildApi, build: recordedBuild };
const fs = {
  ...nodeFs,
  copyFileSync: (from: string, to: string, mode?: number) => {
    nodeFs.copyFileSync(from, to, mode);
    copiedFrom.set(path.resolve(to), path.resolve(from));
  },
};
const bundleInputsFile = path.join(here, 'dist/bundle-inputs.json');
const writeBundleInputs = () => {
  const rows = [...copiedFrom]
    .flatMap(([to, from]) => {
      const inputs = builtInputs.get(from);
      return inputs ? [{ shipped: repoRelative(to), inputs }] : [];
    })
    .sort((a, b) => (a.shipped < b.shipped ? -1 : a.shipped > b.shipped ? 1 : 0));
  const empty = rows.filter((row) => row.inputs.length === 0).map((row) => row.shipped);
  if (rows.length === 0 || empty.length > 0) {
    console.error(
      rows.length === 0
        ? 'No shipped bundle has a recorded build — the bundle input map is blind.'
        : `A built bundle lists no repository source in its metafile: ${empty.join(', ')}`,
    );
    console.error('The test selection reads dist/bundle-inputs.json; a row with no inputs selects nothing. Fix the build, not the map.');
    process.exit(1);
  }
  nodeFs.writeFileSync(bundleInputsFile, `${JSON.stringify(rows, null, 2)}\n`);
};
const clientHtml = path.join(here, 'dist/client/index.html');
if (!fs.existsSync(clientHtml)) {
  console.error('Missing dist/client/index.html — run `pnpm run build:client` first.');
  process.exit(1);
}

// `@plot-pm/fleet` builds these bundles among others: `plot-fleetd.mjs`,
// `plot-worker-loop.mjs`, `plot-fleet-size.mjs`, `plot-prompt.mjs`,
// `plot-dispatch-command.mjs`, `plot-continue-command.mjs`,
// `plot-restart-command.mjs`, `plot-amend-command.mjs`, `plot-desk-loop.mjs`
// and `plot-pr-reader.mjs`. This
// file keeps their `shipped*` declarations, because the gates and
// `bundles.generated.ts` derive the generated set from this file alone, and
// copies each bundle from `packages/fleet/dist/` to its shipped path.
await buildFleetBundles();

// The prose the generated module carries, held apart from the loop that fills
// it so the explanation a reader meets in `bundles.generated.ts` is readable
// here too. A generated file explaining itself is the only way its reader
// learns not to edit it.
const BUNDLES_HEADER = `/**
 * THE BUNDLES \`build.ts\` EMITS — GENERATED, NEVER EDITED BY HAND.
 *
 * Written by \`packages/board/build.ts\` from its own shipped-bundle
 * declarations, which are what an author writes when adding a bundle. Edit the
 * build; run \`pnpm build:board\`; this file follows.
 *
 * ## Why this file exists rather than a list in the contract
 *
 * The list was typed out in \`contract/schema.ts\` and drifted three times in one
 * evening — 9, then 10, then 11 entries against a build emitting one more each
 * time. Every drift surfaced as an UNRELATED branch's CI failing on a bundle it
 * never touched, which is the failure this removes: a bundle added in one PR
 * must not be able to fail another branch's CI.
 *
 * ## Why generated rather than derived at import time
 *
 * The contract is bundled INTO the artifacts it describes, and a bundle must not
 * read the repository to load. \`src/server/stuck.ts\` and \`src/server/resolver.ts\`
 * both consume this inside the served bundle, so the value has to be a
 * compile-time constant. Making the contract \`import('../../build.ts')\` would
 * drag esbuild's config into the served bundle, which is the one thing this
 * change may not do.
 *
 * ## Why committed rather than ignored
 *
 * \`pnpm run typecheck\` runs \`tsc --noEmit\` with no build, and CI runs it BEFORE
 * \`build:board\`. An ignored file would fail typecheck on a fresh clone. Being
 * committed, its freshness is asserted by
 * \`test/reconcile/bundle-attribute-gate.test.ts\`, which compares this file
 * and \`build.ts\` as SETS.
 *
 * ## It is a bundle INPUT, not a bundle output
 *
 * So it carries no \`-merge\` mark. \`.gitattributes\` marks the twelve \`.mjs\`
 * artifacts, whose licence is a deterministic rebuild that overwrites whichever
 * side a merge kept. This is TypeScript source holding one sorted array; a
 * conflict here is a real conflict about which bundles exist, and reading it is
 * the correct resolution.
 */
export const BOARD_ARTIFACT_PATHS: readonly string[] = [
`;

// The prose before the entry pairs in the generated module.
const ENTRIES_HEADER = `
/** One shipped bundle and the source file its esbuild call names as entry, both relative to the repository root. */
export interface BoardBundleEntry {
  readonly entry: string;
  readonly shipped: string;
}

/**
 * The entry source of each shipped bundle that \`build.ts\` builds, sorted by
 * the shipped path. A bundle the build only copies has no pair. The CI and
 * local test selection reads it: a changed entry source selects the tests that
 * name its bundle's basename.
 */
export const BOARD_BUNDLE_ENTRIES: readonly BoardBundleEntry[] = [
`;

// THE BUNDLE SET, DERIVED FROM THIS FILE AND WRITTEN FOR THE CONTRACT TO IMPORT.
//
// FIRST, before any esbuild call, because the contract it feeds is bundled INTO
// every artifact below. Generating afterwards would ship the previous run's set.
//
// The declarations below are the source — each binds a `shipped<Name>` const to
// a `path.join` of `here` and a repo-relative path — and that is what an author
// readers now derive from it rather than restating it — this generator and
// `scripts/check-bundle-attributes.sh`. The contract used to be a second
// DEFINITION, typed out by hand, and it drifted three times in one evening: 9,
// then 10, then 11 entries against a build emitting one more each time. Each
// drift surfaced as an unrelated branch's CI failing on a bundle it never
// touched.
//
// It reads its own source rather than a list of the `shippedX` bindings. That
// is deliberate and is what makes the derivation total: a binding this file
// forgot to append to such a list would be invisible, which is the same defect
// one level down. The regex reads the same declarations as
// `read_shipped_bundles` in `scripts/lib-declared-bundles.sh`, including one
// whose `path.join(` arguments wrap over several lines, so a build that
// changes shape breaks both together rather than silently blinding one — and
// finding nothing is a hard failure here for that reason.
const generatedBundles = path.join(here, 'src/contract/bundles.generated.ts');
{
  const source = fs.readFileSync(path.join(here, 'build.ts'), 'utf8');
  const emitted = [
    ...new Set(
      [...source.matchAll(/shipped[A-Za-z]* = path\.join\(\s*here,\s*'\.\.\/\.\.\/([^']*)',?\s*\)/g)]
        .map((m) => m[1]),
    ),
  ].sort();
  if (emitted.length === 0) {
    console.error('No shipped bundles found in build.ts — the derivation is blind.');
    // The shape is described in PIECES rather than spelled out. A complete
    // A complete declaration written anywhere in this file — including in a
    // comment ABOUT the derivation — is matched BY the derivation and lands
    // in the set as a bundle nothing emits. The pattern spans newlines, so a
    // wrapped comment matches too. Measured while writing this: two such
    // comments put `<path>` and an ellipsis into the derived set.
    console.error("It reads `const shipped<Name>` bound to a `path.join` of here and a repo-relative path.");
    console.error('Finding none means the build changed shape. Fix the derivation, not this file.');
    process.exit(1);
  }
  // THE ENTRY EACH BUNDLE IS BUILT FROM, read from the same text. An esbuild
  // call names its entry source and an `outfile` variable; a copy names that
  // variable and a shipped binding; the binding names the shipped path. A
  // shipped bundle this build only copies, such as a fleet artifact, has no
  // esbuild call here and gets no pair. The selection in
  // `packages/domain/src/rules/local-checks.ts` reads the pairs, so a change to
  // an entry source selects the tests that name its bundle.
  const shippedBy = new Map(
    [...source.matchAll(/const (shipped[A-Za-z]*) = path\.join\(\s*here,\s*'\.\.\/\.\.\/([^']*)',?\s*\)/g)].map((m) => [m[1], m[2]]),
  );
  const entryBy = new Map(
    [...source.matchAll(/entryPoints:\s*\[\s*path\.join\(\s*here,\s*'(src\/[^']*)'\s*\)\s*\],(?:(?!entryPoints)[^])*?outfile:\s*([A-Za-z]\w*)/g)]
      .map((m) => [m[2], `packages/board/${m[1]}`]),
  );
  const pairs = [
    ...new Map(
      [...source.matchAll(/fs\.copyFileSync\(\s*([A-Za-z]\w*),\s*(shipped[A-Za-z]*)\s*\)/g)]
        .flatMap((m) => {
          const entry = entryBy.get(m[1]);
          const shipped = shippedBy.get(m[2]);
          return entry !== undefined && shipped !== undefined ? [[shipped, { entry, shipped }] as const] : [];
        }),
    ).values(),
  ].sort((a, b) => (a.shipped < b.shipped ? -1 : a.shipped > b.shipped ? 1 : 0));
  if (pairs.length === 0) {
    console.error('No bundle entry found in build.ts — the entry derivation is blind.');
    console.error('It pairs an esbuild entry source with the shipped binding its `outfile` is copied to.');
    console.error('Finding none means the build changed shape. Fix the derivation, not this file.');
    process.exit(1);
  }
  const generated =
    `${BUNDLES_HEADER}${emitted.map((b) => `  '${b}',\n`).join('')}];\n` +
    ENTRIES_HEADER +
    pairs.map((p) => `  { entry: '${p.entry}', shipped: '${p.shipped}' },\n`).join('') +
    '];\n';
  // Written only when it would CHANGE. `node --watch` serves the board during
  // development and restarts on any write under `src/`, so an unconditional
  // rewrite of a file inside the watched tree makes every build restart the
  // running board for a byte-identical result.
  if (!fs.existsSync(generatedBundles) || fs.readFileSync(generatedBundles, 'utf8') !== generated) {
    fs.writeFileSync(generatedBundles, generated);
  }
}

const distArtifact = path.join(here, 'dist/board-server.mjs');
const shippedArtifact = path.join(here, '../../skills/plot/scripts/board/board-server.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/fleet-board-server.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: distArtifact,
  loader: { '.html': 'text' },
  // A board role can run `Agent runner: sdk` too, through the same
  // agentRunFor/agentRunSdk path the worker loop uses — see the worker loop's
  // own `external` below for why its platform binaries stay out.
  external: ['@anthropic-ai/claude-agent-sdk-*'],
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.mkdirSync(path.dirname(shippedArtifact), { recursive: true });
fs.copyFileSync(distArtifact, shippedArtifact);
fs.chmodSync(shippedArtifact, 0o755);

// The in-repo Delivery extension as JavaScript, which the npm package's own
// `board-extension.json` names: Node strips no types under `node_modules`, so
// the installed package cannot load `src/extensions/delivery.ts`. The plugin
// loads the `.ts` source through the repository root's `board-extension.json`.
const deliveryExtensionArtifact = path.join(here, 'dist/extensions/delivery.mjs');
await esbuild.build({
  entryPoints: [path.join(here, 'src/extensions/delivery.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: deliveryExtensionArtifact,
});

// The master agent's entry point: the same controller, reached without HTTP.
//
// A SECOND artifact rather than a flag on the first. `src/server/index.ts`
// binds a port at import time, so a skill asking a question through it would
// also start a server and have to be told to stop. Both bundles share every
// line below the controller and differ only in who calls it.
//
// No `.html` loader and no client build: this entry point serves no page, and
// bundling the inlined client into it would carry ~1 MB of markup into an
// artifact that prints JSON.
const askArtifact = path.join(here, 'dist/plot-ask.mjs');
const shippedAsk = path.join(here, '../../skills/plot/scripts/board/plot-ask.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/main.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: askArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(askArtifact, shippedAsk);
fs.chmodSync(shippedAsk, 0o755);

// The eligibility rule, reachable from the scan that needs it.
//
// A THIRD artifact rather than a verb on plot-ask.mjs, because plot-ask.mjs
// answers `board` and `fleet` by RUNNING plot-fleet-scan.sh — the script that
// would be asking. Separated, the scan calls a bundle that spawns nothing.
//
// It is also ~40x per scan on the 5 s pulse path, so the import cost is paid
// per plan; this entry pulls in the rule and its schema rather than the board.
const verdictsArtifact = path.join(here, 'dist/plot-verdicts.mjs');
const shippedVerdicts = path.join(here, '../../skills/plot/scripts/board/plot-verdicts.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/verdicts.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: verdictsArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(verdictsArtifact, shippedVerdicts);
fs.chmodSync(shippedVerdicts, 0o755);

// The move refusals, reachable from the migration that needs them.
//
// A FOURTH artifact, for the reason the third one gives: plot-ask.mjs answers
// by RUNNING plot-fleet-scan.sh, so a dispatcher asking it would be an artifact
// calling a script that calls the dispatcher.
//
// A BUNDLE rather than plot-reap.sh's inline heredoc, and the difference is the
// npm layout. The reaper imports packages/domain/src/rules/reapable.ts through
// a path derived from its own checkout; plot-dispatch.sh is vendored into the
// published package, where `packages/` does not exist, so that shape would make
// every migration report "the rule could not be asked" and keep every worktree.
const movableArtifact = path.join(here, 'dist/plot-movable.mjs');
const shippedMovable = path.join(here, '../../skills/plot/scripts/board/plot-movable.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/movable.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: movableArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(movableArtifact, shippedMovable);
fs.chmodSync(shippedMovable, 0o755);

// The old-label migration decision, reachable from plot-fleetctl.sh.
//
// A bundle for the reason the fourth one gives: plot-fleetctl.sh ships in the
// plugin, where `packages/` does not exist, so it cannot import the rule.
const oldLabelArtifact = path.join(here, 'dist/plot-old-label.mjs');
const shippedOldLabel = path.join(here, '../../skills/plot/scripts/board/plot-old-label.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/old-label.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: oldLabelArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(oldLabelArtifact, shippedOldLabel);
fs.chmodSync(shippedOldLabel, 0o755);

// The shared `--start`/`--restart` arm's harness and init-system probes, and
// `--restart`'s plan, reload command and report, reachable from plot-fleetctl.sh.
const fleetctlStartArtifact = path.join(here, 'dist/plot-fleetctl-start.mjs');
const shippedFleetctlStart = path.join(here, '../../skills/plot/scripts/board/plot-fleetctl-start.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/fleetctl-start.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: fleetctlStartArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(fleetctlStartArtifact, shippedFleetctlStart);
fs.chmodSync(shippedFleetctlStart, 0o755);

// One PR's state through `Host.prState`, reachable from plot-impl-status.sh. A
// cross-repo `owner/repo#N` reference resolves the host it lives on in the host
// adapter (`rules/cross-repo-probe.ts`), so the shell keeps no copy of the probe.
// It runs once per annotated slice line of one operator command.
const prStateArtifact = path.join(here, 'dist/plot-pr-state.mjs');
const shippedPrState = path.join(here, '../../skills/plot/scripts/board/plot-pr-state.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/pr-state.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: prStateArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(prStateArtifact, shippedPrState);
fs.chmodSync(shippedPrState, 0o755);

// The (reference, branch) rows a plan claims, through `branchClaims`, for
// plot-impl-status.sh. Once per plan of one operator command; reads stdin only,
// so the shell keeps no copy of the claim and reference reading.
const sliceClaimsArtifact = path.join(here, 'dist/plot-slice-claims.mjs');
const shippedSliceClaims = path.join(here, '../../skills/plot/scripts/board/plot-slice-claims.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/slice-claims.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: sliceClaimsArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(sliceClaimsArtifact, shippedSliceClaims);
fs.chmodSync(shippedSliceClaims, 0o755);

// The lifecycle transition, reachable from the two scripts that write it.
//
// A FIFTH artifact, for the reason the third and fourth ones give: plot-ask.mjs
// answers by RUNNING plot-fleet-scan.sh, and the board's approve route SPAWNS
// plot-approve.sh — so a script asking it would be a script calling an artifact
// that calls the script.
//
// Vendored beside plot-approve.sh and plot-deliver.sh, which resolve it from
// their own $script_dir. Both are shipped in the published npm package, where
// `packages/` does not exist, so an inline import of the domain source would
// resolve only in the plot checkout.
const transitionArtifact = path.join(here, 'dist/plot-transition.mjs');
const shippedTransition = path.join(here, '../../skills/plot/scripts/board/plot-transition.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/transition.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: transitionArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(transitionArtifact, shippedTransition);
fs.chmodSync(shippedTransition, 0o755);

// Which prompt an agent runs, reachable from the loop that launches it.
//
// A SIXTH artifact, for the reason the third, fourth and fifth ones give:
// plot-ask.mjs answers by RUNNING plot-fleet-scan.sh, so a worker loop asking
// it which prompt to source would start a whole scan on its launch path.
//
// Vendored beside plot-worker-loop.sh, which resolves it from its own
// $script_dir. The loop is shipped in the published npm package, where
// `packages/` does not exist, so an inline import of the domain source would
// resolve only in the plot checkout — and every worker elsewhere would take the
// fallback prompt without anything saying it had.
const shippedPrompt = path.join(here, '../../skills/plot/scripts/board/plot-prompt.mjs');

fs.copyFileSync(promptArtifact, shippedPrompt);
fs.chmodSync(shippedPrompt, 0o755);

// The master agent's `dispatch` and `continue` controllers, callable with no
// board running. They hold what `POST /api/dispatch` and `POST /api/continue`
// decide, and the routes call the same code. Neither name is in the controller
// gate's GATED set: these are the callers that gate admits.
const shippedDispatchCommand = path.join(here, '../../skills/plot/scripts/board/plot-dispatch-command.mjs');
const shippedContinueCommand = path.join(here, '../../skills/plot/scripts/board/plot-continue-command.mjs');
const shippedRestartCommand = path.join(here, '../../skills/plot/scripts/board/plot-restart-command.mjs');
const shippedAmendCommand = path.join(here, '../../skills/plot/scripts/board/plot-amend-command.mjs');
const shippedLooseDeleteCommand = path.join(here, '../../skills/plot/scripts/board/plot-loose-delete-command.mjs');
const shippedRestartStoppedCommand = path.join(
  here,
  '../../skills/plot/scripts/board/plot-restart-stopped-command.mjs',
);

fs.copyFileSync(dispatchCommandArtifact, shippedDispatchCommand);
fs.chmodSync(shippedDispatchCommand, 0o755);
fs.copyFileSync(continueCommandArtifact, shippedContinueCommand);
fs.chmodSync(shippedContinueCommand, 0o755);
fs.copyFileSync(restartCommandArtifact, shippedRestartCommand);
fs.chmodSync(shippedRestartCommand, 0o755);
fs.copyFileSync(amendCommandArtifact, shippedAmendCommand);
fs.chmodSync(shippedAmendCommand, 0o755);
fs.copyFileSync(looseDeleteCommandArtifact, shippedLooseDeleteCommand);
fs.chmodSync(shippedLooseDeleteCommand, 0o755);
fs.copyFileSync(restartStoppedCommandArtifact, shippedRestartStoppedCommand);
fs.chmodSync(shippedRestartStoppedCommand, 0o755);

// Whether a desk holds a live loop: `deskLoopAlive` over the desk's three
// recorded pids, and `deskWaitsFree`. `plot-dispatch.sh` asks it once per
// `--start`, `--stop` and `--restart`; the fleet scan's per-desk reading stays
// in `plot-worker-state.sh` and a corpus test holds the pair.
const shippedDeskLoop = path.join(here, '../../skills/plot/scripts/board/plot-desk-loop.mjs');

fs.copyFileSync(deskLoopArtifact, shippedDeskLoop);
fs.chmodSync(shippedDeskLoop, 0o755);

// The shared PR reader, one per machine per repository+connector, started by
// whichever board first reads `electReader` as `elect` with no live `fleetd`
// heartbeat. Vendored beside the board rather than given a verb on
// plot-ask.mjs: the board starts it through the `Detached` port directly, with
// no fleet scan and no HTTP round trip.
const shippedPrReader = path.join(here, '../../skills/plot/scripts/board/plot-pr-reader.mjs');

fs.copyFileSync(prReaderArtifact, shippedPrReader);
fs.chmodSync(shippedPrReader, 0o755);

// The wrapper one agent launch runs under. It writes the desk's pid, exit and
// WorkerMonitor records, and is started detached, so it is vendored beside the
// scripts that launch agents rather than reached through plot-ask.mjs.
const shippedWorkerWrapper = path.join(here, '../../skills/plot/scripts/board/plot-worker-wrapper.mjs');

fs.copyFileSync(workerWrapperArtifact, shippedWorkerWrapper);
fs.chmodSync(shippedWorkerWrapper, 0o755);

// The detached start of that wrapper, which `start_worker` calls once per launch.
const shippedWorkerStart = path.join(here, '../../skills/plot/scripts/board/plot-worker-start.mjs');

fs.copyFileSync(workerStartArtifact, shippedWorkerStart);
fs.chmodSync(shippedWorkerStart, 0o755);

// The task state, reachable from the classifier that answers it.
//
// A SEVENTH artifact, for the reason the third, fourth, fifth and sixth ones
// give: plot-ask.mjs answers by RUNNING plot-fleet-scan.sh, and that scan
// SOURCES plot-worker-state.sh — so the classifier asking it would be a script
// calling an artifact that calls the script.
//
// It is also once per branch on the 5 s pulse path, so the import cost is paid
// per branch; this entry pulls in one rule and no schema.
const taskArtifact = path.join(here, 'dist/plot-task.mjs');
const shippedTask = path.join(here, '../../skills/plot/scripts/board/plot-task.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/task.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: taskArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(taskArtifact, shippedTask);
fs.chmodSync(shippedTask, 0o755);

// The panel's commitment gate, for the skill that runs the panel.
//
// AN EIGHTH artifact, for the reason the third through seventh give:
// plot-ask.mjs answers by RUNNING plot-fleet-scan.sh — 18.3 s — so a skill
// asking it whether one juror committed would start a whole fleet scan to read
// one file. This entry reads stdin, spawns nothing and opens nothing.
const panelArtifact = path.join(here, 'dist/plot-panel.mjs');
const shippedPanel = path.join(here, '../../skills/plot/scripts/board/plot-panel.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/panel.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: panelArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(panelArtifact, shippedPanel);
fs.chmodSync(shippedPanel, 0o755);

// Reads of one plan's text, for the shape tally and the panel's lens. The plan
// arrives on stdin; the entry spawns nothing and opens nothing, so it imports
// the narrow `@plot-pm/domain/rules/plan-shape` path and never the package root.
const planChecksArtifact = path.join(here, 'dist/plot-plan-checks.mjs');
const shippedPlanChecks = path.join(here, '../../skills/plot/scripts/board/plot-plan-checks.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/plan-checks.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: planChecksArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(planChecksArtifact, shippedPlanChecks);
fs.chmodSync(shippedPlanChecks, 0o755);

// A finished plan's issue status, for plot-deliver.sh and /plot-release.
//
// Its own artifact: plot-transition.mjs spawns nothing, and this spawns
// plot-host.sh through the tracker connector; plot-ask.mjs runs the fleet scan
// to answer anything at all.
const issueStatusArtifact = path.join(here, 'dist/plot-issue-status.mjs');
const shippedIssueStatus = path.join(here, '../../skills/plot/scripts/board/plot-issue-status.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/issue-status.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: issueStatusArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(issueStatusArtifact, shippedIssueStatus);
fs.chmodSync(shippedIssueStatus, 0o755);

// A plan's phase, reflected on the issues it answers, for plot-idea,
// plot-approve, plot-deliver and plot-release.
//
// Its own artifact for the reason the issue-status one is: it spawns
// plot-host.sh through the tracker connector.
const planStateArtifact = path.join(here, 'dist/plot-plan-state.mjs');
const shippedPlanState = path.join(here, '../../skills/plot/scripts/board/plot-plan-state.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/plan-state.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: planStateArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(planStateArtifact, shippedPlanState);
fs.chmodSync(shippedPlanState, 0o755);

// A pinned verification run: prepare, claims, fold and record.
//
// Its own artifact for the reason the issue-status one is: it spawns git, pnpm
// and plot-host.sh, which plot-transition.mjs does not.
const verifyArtifact = path.join(here, 'dist/plot-verify.mjs');
const shippedVerify = path.join(here, '../../skills/plot/scripts/board/plot-verify.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/verify.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: verifyArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(verifyArtifact, shippedVerify);
fs.chmodSync(shippedVerify, 0o755);

// A pull request's review, run as `node board/plot-review.mjs`.
//
// Its own artifact for the reason the verify one is: it spawns git and
// plot-host.sh, and it runs an agent through the AgentRun port.
const reviewArtifact = path.join(here, 'dist/plot-review.mjs');
const shippedReview = path.join(here, '../../skills/plot/scripts/board/plot-review.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/review.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: reviewArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(reviewArtifact, shippedReview);
fs.chmodSync(shippedReview, 0o755);

// A person's spec-run control: restart, status.
//
// Its own artifact for the same reason verify's is: it spawns git and
// plot-host.sh.
const designArtifact = path.join(here, 'dist/plot-design.mjs');
const shippedDesign = path.join(here, '../../skills/plot/scripts/board/plot-design.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/design.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: designArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(designArtifact, shippedDesign);
fs.chmodSync(shippedDesign, 0o755);

// The agent state, for the callers already in node.
//
// The same reason the seventh gives, and it is NOT on the hot path the seventh
// is: `docs/shell-and-domain.md` puts a script running once per agent per pass
// on the duplicating side, and `plot-worker-state.sh` is sourced by the agent's
// own loop. The shell keeps deciding for its five callers; this artifact is for
// the registry, which is in node already, and for the corpus test that holds
// the two answers together.
//
// BATCHED — one line per desk, one word per line — because the registry
// classifies every desk on the machine per pulse.
const agentStateArtifact = path.join(here, 'dist/plot-agent-state.mjs');
// ONE LINE, because the bundle-set derivation at the top of this file matches
// `shipped<Name> = path.join(...)` with `[^)]*` — which does not cross a
// newline. Wrapped for width, this binding was invisible to it and the artifact
// shipped outside the set that three readers check.
const shippedAgentState = path.join(here, '../../skills/plot/scripts/board/plot-agent-state.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/agent-state.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: agentStateArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(agentStateArtifact, shippedAgentState);
fs.chmodSync(shippedAgentState, 0o755);

// The supervisor: `plot-fleetd`, one per repository.
//
// AN EIGHTH artifact rather than a flag on the board's, and the reason is
// lifetime rather than size. `index.ts` binds a port at import time, so a
// daemon flag on it would mean a supervisor that also serves a web page —
// two processes with different owners (launchd/systemd keeps this one alive,
// nothing keeps the board alive), different failure modes and different
// cadences, sharing one exit.
const shippedFleetd = path.join(here, '../../skills/plot/scripts/board/plot-fleetd.mjs');

// The agent's own loop: `plot-worker-loop.mjs`, one process for an agent's
// whole life. The launcher at the top of `plot-worker-loop.sh` `exec`s this
// bundle unconditionally — there is no shell loop body left to fall back to.
// See `entry/worker-loop.ts` for what it decides and what it does not.
// It carries the Agent SDK; `packages/fleet/build.ts` says why.
const shippedWorkerLoop = path.join(here, '../../skills/plot/scripts/board/plot-worker-loop.mjs');

fs.copyFileSync(fleetdArtifact, shippedFleetd);
fs.chmodSync(shippedFleetd, 0o755);
fs.copyFileSync(workerLoopArtifact, shippedWorkerLoop);
fs.chmodSync(shippedWorkerLoop, 0o755);

// Did this branch's work land, reachable from the four scripts that gate on it.
//
// A NINTH artifact, for the reason the third through eighth ones give:
// plot-ask.mjs answers by RUNNING plot-fleet-scan.sh, and that scan sources
// plot-pr-merged.sh — so the gate asking it would be a script calling an
// artifact that calls the script.
//
// Vendored beside plot-pr-merged.sh, which resolves it from its own
// ${BASH_SOURCE[0]} directory. Its callers are shipped in the published npm
// package, where `packages/` does not exist, so an inline import of the domain
// source would resolve only in the plot checkout — and every gate would then
// answer "not merged", which keeps every worktree and every ref forever.
const landedArtifact = path.join(here, 'dist/plot-landed.mjs');
const shippedLanded = path.join(here, '../../skills/plot/scripts/board/plot-landed.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/landed.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: landedArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(landedArtifact, shippedLanded);
fs.chmodSync(shippedLanded, 0o755);

// Section 20a of plot-reconcile-scan.sh asks this bundle which merged PRs
// carry no passing plot/review. It reaches the host through the Host port and
// decides through reviewBypasses.
const reviewBypassArtifact = path.join(here, 'dist/plot-review-bypass.mjs');
const shippedReviewBypass = path.join(here, '../../skills/plot/scripts/board/plot-review-bypass.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/review-bypass.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: reviewBypassArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(reviewBypassArtifact, shippedReviewBypass);
fs.chmodSync(shippedReviewBypass, 0o755);

// Section 7 of plot-reconcile-scan.sh asks this bundle whether a multi-branch
// heading's waits: annotations form one chain. It holds no copy of the
// decision — it answers through isChainedHeading.
const sliceChainArtifact = path.join(here, 'dist/plot-slice-chain.mjs');
const shippedSliceChain = path.join(here, '../../skills/plot/scripts/board/plot-slice-chain.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/slice-chain.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: sliceChainArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(sliceChainArtifact, shippedSliceChain);
fs.chmodSync(shippedSliceChain, 0o755);

// Section 3 of plot-reconcile-scan.sh asks this bundle which branches the
// plans gave up. It holds no copy of the decision — it answers through
// branchGivenUpBy, the rule the reaper asks.
const givenUpArtifact = path.join(here, 'dist/plot-given-up.mjs');
const shippedGivenUp = path.join(here, '../../skills/plot/scripts/board/plot-given-up.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/given-up.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: givenUpArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(givenUpArtifact, shippedGivenUp);
fs.chmodSync(shippedGivenUp, 0o755);

// THE DELTA, RENDERED WHERE THE RULE IS NOT. `pulseDelta` is a domain rule with
// its own tests; this artifact parses two readings, calls it, and composes
// sentences. Bundled for the same reason the ones above are: `plot-ask.mjs`
// answers by RUNNING plot-fleet-scan.sh, so the scan asking it for its own
// delta would be an artifact calling the script that called it.
//
// It needs the reading's schema — a previous pulse is a file another build may
// have written — so it is larger than the rule-only bundles beside it and still
// far short of the barrel, which re-exports every entity's validator.
const deltaArtifact = path.join(here, 'dist/plot-delta.mjs');
const shippedDelta = path.join(here, '../../skills/plot/scripts/board/plot-delta.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/delta.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: deltaArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(deltaArtifact, shippedDelta);
fs.chmodSync(shippedDelta, 0o755);

// What a story's plans say its standing is, reachable from the lint that reports it.
//
// A TENTH artifact, for the reason the third through ninth ones give:
// plot-ask.mjs answers by RUNNING plot-fleet-scan.sh, so a lint asking it would
// start a whole fleet scan per story to learn one story's standing.
//
// Vendored beside plot-story-lint.sh, which resolves it from its own
// $script_dir. That script is shipped in the published npm package, where
// `packages/` does not exist, so an inline import of the domain source would
// resolve only in the plot checkout — and the lint would go silent about drift
// everywhere else without saying it had.
const standingArtifact = path.join(here, 'dist/plot-standing.mjs');
const shippedStanding = path.join(here, '../../skills/plot/scripts/board/plot-standing.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/standing.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: standingArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(standingArtifact, shippedStanding);
fs.chmodSync(shippedStanding, 0o755);

// The eight branch states, reachable from the scan that reads them.
//
// AN ELEVENTH artifact, for the reason the third through tenth ones give:
// plot-ask.mjs answers by RUNNING plot-fleet-scan.sh, so the scan asking it for
// its own branch states would be an artifact calling the script that called it.
//
// ONCE PER PLAN on the 5 s pulse path — the same call site plot-verdicts.mjs
// already runs from — so the import cost is paid per plan and this entry pulls
// in one rule and no schema.
const branchStateArtifact = path.join(here, 'dist/plot-branch-state.mjs');
const shippedBranchState = path.join(here, '../../skills/plot/scripts/board/plot-branch-state.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/branch-state.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: branchStateArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(branchStateArtifact, shippedBranchState);
fs.chmodSync(shippedBranchState, 0o755);

// One sprint item's status, for plot-sprint-release.sh.
//
// ONCE PER OPERATOR COMMAND, which docs/shell-and-domain.md puts on the calling
// side: the script runs when /plot-release asks it, so 39 ms is free and the
// shell holds no copy of the rule. One invocation scores the whole sprint —
// stdin is one item per line — so the hop is paid once rather than 134 times.
const sprintScoreArtifact = path.join(here, 'dist/plot-sprint-score.mjs');
const shippedSprintScore = path.join(here, '../../skills/plot/scripts/board/plot-sprint-score.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/sprint-score.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: sprintScoreArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(sprintScoreArtifact, shippedSprintScore);
fs.chmodSync(shippedSprintScore, 0o755);

// What an adoption probe's readings propose, for /plot-init and
// /plot-board-setup.
//
// ONCE PER ADOPTION, which is the cheapest call this rule can have: a person
// runs the command and waits for it. Its own bundle rather than a verb on
// plot-ask.mjs — a caller asking what a repository proposes should not load the
// fleet controller — and tracked in git like the other fourteen, so an adopting
// repository that has the skills already has the bundle.
const proposeStackArtifact = path.join(here, 'dist/plot-propose-stack.mjs');
const shippedProposeStack = path.join(here, '../../skills/plot/scripts/board/plot-propose-stack.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/propose-stack.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: proposeStackArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(proposeStackArtifact, shippedProposeStack);
fs.chmodSync(shippedProposeStack, 0o755);

// Which board artifact the plugin route answers with, for plot-board-probe.sh.
//
// ONCE PER OPERATOR COMMAND, like plot-propose-stack.mjs, and its own bundle
// for the same reason: the probe asking which install applies to a repository
// should not load the fleet controller. The rule is `pluginArtifact`, which
// reads `installed_plugins.json` before it searches the plugin root.
const pluginArtifactArtifact = path.join(here, 'dist/plot-plugin-artifact.mjs');
const shippedPluginArtifact = path.join(here, '../../skills/plot/scripts/board/plot-plugin-artifact.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/plugin-artifact.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: pluginArtifactArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(pluginArtifactArtifact, shippedPluginArtifact);
fs.chmodSync(shippedPluginArtifact, 0o755);

// Which Plot install applies to a repository, for the shell callers that read
// `installed_plugins.json`. Its own bundle for the reason above. The rule is
// `pluginInstall`, which reads the registry through the `PluginRegistry` port.
const pluginInstallArtifact = path.join(here, 'dist/plot-plugin-install.mjs');
const shippedPluginInstall = path.join(here, '../../skills/plot/scripts/board/plot-plugin-install.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/plugin-install.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: pluginInstallArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(pluginInstallArtifact, shippedPluginInstall);
fs.chmodSync(shippedPluginInstall, 0o755);

// What to say about the `State branch` key, for /plot-init and /plot-board-setup.
//
// ONCE PER ADOPTION, like plot-propose-stack.mjs, and its own bundle for the
// same reason: it asks one host question and judges the answer, and loads
// nothing of the fleet controller.
const stateBranchArtifact = path.join(here, 'dist/plot-state-branch.mjs');
const shippedStateBranch = path.join(here, '../../skills/plot/scripts/board/plot-state-branch.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/state-branch.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: stateBranchArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(stateBranchArtifact, shippedStateBranch);
fs.chmodSync(shippedStateBranch, 0o755);

// How many agents to start, for plot-dispatch.sh --start.
//
// ONCE PER DISPATCH, which docs/shell-and-domain.md puts on the calling side: a
// person or a supervisor runs --start and waits for it, so node's 34 ms start is
// free.
//
// A BUNDLE BECAUSE A SOURCE IMPORT CANNOT REACH A PLUGIN INSTALL. --start
// imported rules/fleet-size.ts and entities/machine.ts as file:// sources. Node
// 24 strips types, so the TypeScript was never the obstacle — the SECOND import
// is: machine.ts opens with `import { z } from 'zod'`, which an install with no
// node_modules cannot resolve. So this carries both rules, zod bundled in; a
// bundle of fleetSize alone would import cleanly and still fail, because
// headroomFor is the half that reaches zod.
const shippedFleetSize = path.join(here, '../../skills/plot/scripts/board/plot-fleet-size.mjs');

fs.copyFileSync(fleetSizeArtifact, shippedFleetSize);
fs.chmodSync(shippedFleetSize, 0o755);

// The parallel-agents cap raise, for plot-dispatch.sh after a dispatch that
// exceeded the cap. It writes through the fleet settings store, so the cap
// raise keeps every switch the file holds and logs its write as `dispatch`.
const shippedFleetCap = path.join(here, '../../skills/plot/scripts/board/plot-fleet-cap.mjs');

fs.copyFileSync(fleetCapArtifact, shippedFleetCap);
fs.chmodSync(shippedFleetCap, 0o755);

// The controls line for plot-fleetctl.sh --start, --restart and --status, read
// through the fleet settings store so the shell holds no second reader.
const shippedFleetControls = path.join(here, '../../skills/plot/scripts/board/plot-fleet-controls.mjs');

fs.copyFileSync(fleetControlsArtifact, shippedFleetControls);
fs.chmodSync(shippedFleetControls, 0o755);

// The sprint lifecycle's write, for /plot-sprint's start, commit and close.
//
// ONCE PER TRANSITION, which is the cheapest call a rule can have: a person
// types `/plot-sprint <slug> start` and waits for it. Its own bundle rather
// than a verb on plot-ask.mjs, for the reason entry/transition.ts gives — that
// entry point answers `board` and `fleet` by RUNNING plot-fleet-scan.sh, so a
// script asking it for a transition would call an artifact that calls the
// script. This one spawns nothing: the sprint file arrives on stdin.
const sprintTransitionArtifact = path.join(here, 'dist/plot-sprint-transition.mjs');
const shippedSprintTransition = path.join(here, '../../skills/plot/scripts/board/plot-sprint-transition.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/sprint-transition.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: sprintTransitionArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(sprintTransitionArtifact, shippedSprintTransition);
fs.chmodSync(shippedSprintTransition, 0o755);

// The sprint's verdict on a release, for /plot-release's step 0.
//
// ONCE PER RELEASE, the cheapest call site a rule can have: a person types
// `/plot-release 2.16.0` and waits for it. Its own bundle rather than a verb on
// plot-ask.mjs, for the reason entry/sprint-transition.ts gives — that artifact
// answers `board` and `fleet` by RUNNING plot-fleet-scan.sh, so a script asking
// it for a verdict would call an artifact that calls a script. This one spawns
// nothing: plot-sprint-release.sh's JSON arrives on stdin.
const releaseGateArtifact = path.join(here, 'dist/plot-release-gate.mjs');
const shippedReleaseGate = path.join(here, '../../skills/plot/scripts/board/plot-release-gate.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/release-gate.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: releaseGateArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(releaseGateArtifact, shippedReleaseGate);
fs.chmodSync(shippedReleaseGate, 0o755);

// The sprint-owner refusal and the Jira Release comparison, for /plot-sprint
// status and /plot-release step 0.
//
// Its own artifact for the reason the issue-status one is: it spawns
// plot-host.sh through the tracker connector, where plot-release-gate.mjs and
// plot-sprint-score.mjs spawn nothing.
const sprintReleaseGateArtifact = path.join(here, 'dist/plot-sprint-release-gate.mjs');
const shippedSprintReleaseGate = path.join(here, '../../skills/plot/scripts/board/plot-sprint-release-gate.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/sprint-release-gate.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: sprintReleaseGateArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(sprintReleaseGateArtifact, shippedSprintReleaseGate);
fs.chmodSync(shippedSprintReleaseGate, 0o755);

// The one lifecycle move that runs backwards, for /plot-reject.
//
// ONCE PER REVERSAL, the same call site the sprint transition answers at. Its
// own bundle for the same reason: plot-ask.mjs answers `board` and `fleet` by
// RUNNING plot-fleet-scan.sh, so a script asking it for a transition would call
// an artifact that calls the script. This one spawns nothing — the plan file
// arrives on stdin.
//
// Returning a Delivered plan to Approved had NO script owning its write, where
// every forward move has one, so it was done by editing the `State:` line. That
// is the shortcut this slice closes.
const planUndeliverArtifact = path.join(here, 'dist/plot-plan-undeliver.mjs');
const shippedPlanUndeliver = path.join(here, '../../skills/plot/scripts/board/plot-plan-undeliver.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/plan-undeliver.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: planUndeliverArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(planUndeliverArtifact, shippedPlanUndeliver);
fs.chmodSync(shippedPlanUndeliver, 0o755);

// What adoption writes into a repository, for /plot-init.
//
// ONCE PER ADOPTION, the same call site plot-propose-stack.mjs answers at, and
// the CONTROLLER for the one command that writes into a repository Plot does not
// own. Its own bundle rather than a verb on plot-ask.mjs: an adopting repository
// has no board, no plans and no fleet to load, and this asks composeAdoption
// and spawns nothing.
const adoptArtifact = path.join(here, 'dist/plot-adopt.mjs');
const shippedAdopt = path.join(here, '../../skills/plot/scripts/board/plot-adopt.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/adopt.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: adoptArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(adoptArtifact, shippedAdopt);
fs.chmodSync(shippedAdopt, 0o755);

// What opening a slice's pull request writes, for the fleet and /plot-implement.
//
// ONCE PER SLICE PR, which is once per branch — the cheapest call site on the
// estate. Its own bundle for the reason the two above give: a shell asking
// plot-ask.mjs would call an artifact that runs plot-fleet-scan.sh, and opening
// a PR needs neither the fleet nor the board. This asks openSlicePr and spawns
// nothing; the readings arrive on stdin from the shell that took them.
const slicePrArtifact = path.join(here, 'dist/plot-slice-pr.mjs');
const shippedSlicePr = path.join(here, '../../skills/plot/scripts/board/plot-slice-pr.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/slice-pr.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: slicePrArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(slicePrArtifact, shippedSlicePr);
fs.chmodSync(shippedSlicePr, 0o755);

// What one finished slice spent, for `seal_declaration` and its readers.
//
// ONCE PER SLICE, at the one moment that knows which branch just finished. A
// worker does not exit between slices, so a sum taken at worker exit charges
// every slice the worker ever held to whichever branch it held last — 3 of the
// 12 largest worker transcripts already span two branches.
//
// IT READS THE DISK, WHICH THE BUNDLES ABOVE DELIBERATELY DO NOT. They take
// their readings on stdin from the shell that measured them, which is right
// where a reading is a handful of git answers. A transcript is not: median
// 6.9 KiB, largest 7.7 MiB, and handing those to a shell means bash parsing
// JSONL. The reading is taken by the adapter instead, which is where the
// layering rule puts anything that reaches the world — so this bundle carries
// a `child_process` path, for the ONE `git rev-parse --git-common-dir` the
// record's location needs, and reaches no host and no network.
//
// 329.3 KB RATHER THAN plot-slice-pr.mjs's 2.7, AND THE REASON IS THE SCHEMA
// rather than the adapter. Measured with `esbuild --analyze`: ~5 KB is this
// entry plus the rule and the adapter, and ~324 KB is zod — 31.1 KB of core
// schemas and the rest its locale table — reached because the record's format
// lives in `entities/slice-spend.ts` as a `z.object` that a VALUE import
// (`decodeSliceSpend`) runs at the top level. That is `plot-delta.mjs`'s case
// and `plot-reconcile.mjs`'s, stated above. The alternative is hand-rolling
// the record's validation, which is a second implementation of one format —
// the defect the corpus tier exists to catch.
const sliceSpendArtifact = path.join(here, 'dist/plot-slice-spend.mjs');
const shippedSliceSpend = path.join(here, '../../skills/plot/scripts/board/plot-slice-spend.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/slice-spend.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: sliceSpendArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(sliceSpendArtifact, shippedSliceSpend);
fs.chmodSync(shippedSliceSpend, 0o755);

// What the PR store already knows, for plot-impl-status.sh.
//
// ONCE PER PLAN, inside /plot-deliver — an operator command, which is the tier
// `docs/shell-and-domain.md` says calls the domain: a bundle answers in 39 ms
// and the alternative is `jq` re-implementing `decodePrIndex`, free to drift
// from it the first time PR_INDEX_VERSION moves.
//
// IT READS THE DISK, like plot-slice-spend.mjs and unlike the stdin bundles
// above. The store is 319 KB and 969 rows on this machine, so handing it to the
// shell would put the parse back in bash. The reading is `prIndexFile()`'s,
// which is also what buys `--git-common-dir` and `PLOT_PR_INDEX_HOME` without
// re-implementing either — `--show-toplevel` resolves a DESK, and plot-reap.sh
// removes those.
//
// It reads one local file and calls no host: the shell keeps every host call,
// so plot-host.sh stays the one place that talks to the host CLI.
//
// ITS SIZE IS THE SCHEMA, NOT THE ADAPTER — plot-slice-spend.mjs's case exactly.
// `decodePrIndex` is a value import that runs `entities/pr-index`'s `z.object`
// at the top level, so zod's locale table comes with it. Hand-rolling the
// store's validation is the second implementation the bundle exists to avoid.
const prIndexLookupArtifact = path.join(here, 'dist/plot-pr-index-lookup.mjs');
const shippedPrIndexLookup = path.join(here, '../../skills/plot/scripts/board/plot-pr-index-lookup.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/pr-index-lookup.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: prIndexLookupArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(prIndexLookupArtifact, shippedPrIndexLookup);
fs.chmodSync(shippedPrIndexLookup, 0o755);

// Which Jenkins build binds to a PR row's head commit, for plot-host.sh.
//
// ONCE PER `pr-list` PASS under `CI: jenkins`, which is the cost rule's
// operator-command tier. Reads stdin only and spawns nothing: the Jenkins calls
// stay in the shell that owns the transport and the credential.
const jenkinsPrChecksArtifact = path.join(here, 'dist/plot-jenkins-pr-checks.mjs');
const shippedJenkinsPrChecks = path.join(here, '../../skills/plot/scripts/board/plot-jenkins-pr-checks.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/jenkins-pr-checks.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: jenkinsPrChecksArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(jenkinsPrChecksArtifact, shippedJenkinsPrChecks);
fs.chmodSync(shippedJenkinsPrChecks, 0o755);

// The Bitbucket `pr-state`, `pr-review` and `pr-list --rich` folds, for
// plot-host.sh. Reads stdin only and spawns nothing.
const bitbucketReadingArtifact = path.join(here, 'dist/plot-bitbucket-reading.mjs');
const shippedBitbucketReading = path.join(here, '../../skills/plot/scripts/board/plot-bitbucket-reading.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/bitbucket-reading.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: bitbucketReadingArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(bitbucketReadingArtifact, shippedBitbucketReading);
fs.chmodSync(shippedBitbucketReading, 0o755);

// Whether a project's `Agent settings` file may reach a fleet agent, for
// plot-agent-settings.sh.
//
// Its own bundle for the reason the ones above give: plot-ask.mjs answers by
// RUNNING plot-fleet-scan.sh, so a script asking whether one settings file is
// safe would start an 18.3 s fleet scan to read one file. This asks
// agentSettingsRefusal, spawns nothing and opens nothing — the file arrives on
// stdin from the shell that owns the read.
//
// The cost rule permits it: this runs once per AGENT START, not once per agent
// per pass.
const agentSettingsArtifact = path.join(here, 'dist/plot-agent-settings.mjs');
// ONE LINE, like every declaration above it. The bundle-set derivation at the
// top of this file matches `shipped<Name> = path.join(…'../../<path>')`, and a
// line-wrapped form does not: measured while writing this, the wrapped version
// built the artifact and left it out of `bundles.generated.ts` — the drift the
// derivation exists to end, reproduced by a newline.
const shippedAgentSettings = path.join(here, '../../skills/plot/scripts/board/plot-agent-settings.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/agent-settings.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: agentSettingsArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(agentSettingsArtifact, shippedAgentSettings);
fs.chmodSync(shippedAgentSettings, 0o755);

// Which command starts an agent, for plot-dispatch.sh's start_worker (#1124):
// the loop for an absent `Worker command`, `none` declined, and a refusal for a
// free agent whose command does not run the loop.
//
// Its own bundle for the reason the ones above give: plot-ask.mjs runs the
// fleet scan to answer anything. This asks startCommand and spawns nothing;
// it reads the charter and the prompt file's existence, and the command
// arrives on stdin. It runs once per agent start,
// which the cost rule permits.
const startCommandArtifact = path.join(here, 'dist/plot-start-command.mjs');
// ONE LINE, for the bundle-set derivation's reason above.
const shippedStartCommand = path.join(here, '../../skills/plot/scripts/board/plot-start-command.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/start-command.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: startCommandArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
  // It imports the fleet's prompt entry for its charter reader, whose own run
  // block would otherwise match this bundle's argv[1].
  define: { PLOT_EMBEDDED: 'true' },
});

fs.copyFileSync(startCommandArtifact, shippedStartCommand);
fs.chmodSync(shippedStartCommand, 0o755);

// What one prompt exit was, for plot-worker-loop.sh (#1141): a usage limit the
// loop may wait out, a limit it must end on, or today's two paths.
//
// Its own bundle for the reason the ones above give: plot-ask.mjs answers by
// RUNNING plot-fleet-scan.sh, so a loop asking what one exit was would start an
// 18.3 s fleet scan to read 200 lines. This asks promptExit, spawns nothing and
// opens nothing — the prompt's output arrives on stdin from the shell that
// captured it.
//
// The cost rule permits it ON FREQUENCY, which is the whole argument.
// docs/shell-and-domain.md §1 names this loop as the script that DUPLICATES a
// rule, because a hop on its idle pass is paid by every agent on every pass. A
// prompt exit happens once per prompt and a prompt runs for minutes or hours,
// so one node start adds nothing measurable.
//
// SMALL, AND THE REASON IS THE IMPORT PATH. The harness table is imported as
// `adapters/harness/limit-lines` rather than through `adapters/index.js`: the
// barrel is what makes plot-issue-status.mjs 331 KB, and the table is a
// constant carrying no schema.
const promptExitArtifact = path.join(here, 'dist/plot-prompt-exit.mjs');
const shippedPromptExit = path.join(here, '../../skills/plot/scripts/board/plot-prompt-exit.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/prompt-exit.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: promptExitArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(promptExitArtifact, shippedPromptExit);
fs.chmodSync(shippedPromptExit, 0o755);

// plot-local-checks.mjs — the checks a branch's change needs, for an agent
// before it pushes. It reads git and the config through two adapters, so it
// carries `refs-git` and `scripts-shell` and their schemas; it runs once per
// push, so its size costs one load per push.
const localChecksArtifact = path.join(here, 'dist/plot-local-checks.mjs');
const shippedLocalChecks = path.join(here, '../../skills/plot/scripts/board/plot-local-checks.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/local-checks.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: localChecksArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(localChecksArtifact, shippedLocalChecks);
fs.chmodSync(shippedLocalChecks, 0o755);

// plot-checkout-yield.mjs — whether the worktree holding a branch may be
// removed so the agent handed that branch can take it, for
// `plot-worker-loop.sh`'s `reset_desk` (#1151). Its own bundle for the reason
// the checks-verdict block gives: `plot-ask.mjs` runs the fleet scan to answer
// anything, so a loop asking about one checkout would start an 18.3 s scan to
// read six words.
//
// The cost rule permits it ON FREQUENCY. The call fires only when `reset_desk`
// finds another worktree holding the branch — once per take-up, never per pass
// — on a path that already runs git four times. The entry reads stdin, spawns
// nothing and opens nothing: every reading arrives from the shell that took it.
const checkoutYieldArtifact = path.join(here, 'dist/plot-checkout-yield.mjs');
// ONE LINE, for the bundle-set derivation's reason above.
const shippedCheckoutYield = path.join(here, '../../skills/plot/scripts/board/plot-checkout-yield.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/checkout-yield.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: checkoutYieldArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(checkoutYieldArtifact, shippedCheckoutYield);
fs.chmodSync(shippedCheckoutYield, 0o755);

// plot-empty-claim.mjs — how many of a branch's commits are real work rather
// than empty claim markers, for `plot-worker-loop.sh`'s no-upstream reading and
// `plot-reap.sh`'s orphaned-claim sweep. One call carries every branch the
// caller asks about. It reads stdin, spawns nothing and opens nothing.
const emptyClaimArtifact = path.join(here, 'dist/plot-empty-claim.mjs');
// ONE LINE, for the bundle-set derivation's reason above.
const shippedEmptyClaim = path.join(here, '../../skills/plot/scripts/board/plot-empty-claim.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/empty-claim.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: emptyClaimArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(emptyClaimArtifact, shippedEmptyClaim);
fs.chmodSync(shippedEmptyClaim, 0o755);

// plot-claim-answer.mjs — what a branch's ref and its live holders say about a
// claim on it, for `plot-dispatch.sh --release`'s live-holder refusal and
// `plot-worker-loop.sh`'s rejected-push path. Reads stdin, spawns nothing and
// opens nothing.
const claimAnswerArtifact = path.join(here, 'dist/plot-claim-answer.mjs');
const shippedClaimAnswer = path.join(here, '../../skills/plot/scripts/board/plot-claim-answer.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/claim-answer.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: claimAnswerArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(claimAnswerArtifact, shippedClaimAnswer);
fs.chmodSync(shippedClaimAnswer, 0o755);

// plot-pinned-delete.mjs — pins a remote branch's tip at
// `refs/plot/reaped/<branch>/<sha>`, then deletes the remote branch with a
// lease on that tip, for `plot-dispatch.sh --release`. A launcher over
// `PinnedTips` and `Trees.deleteRemoteBranch`, with no decision of its own.
const pinnedDeleteArtifact = path.join(here, 'dist/plot-pinned-delete.mjs');
const shippedPinnedDelete = path.join(here, '../../skills/plot/scripts/board/plot-pinned-delete.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/pinned-delete.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: pinnedDeleteArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(pinnedDeleteArtifact, shippedPinnedDelete);
fs.chmodSync(shippedPinnedDelete, 0o755);

// What has drifted, at one scope, for /plot-reconcile.
//
// ONCE PER SWEEP, which an operator runs casually — that is the property the
// action must keep, so this decides and performs nothing and there is no --yes.
// Its own bundle for the reason the ones above give: a shell asking plot-ask.mjs
// would call an artifact that runs plot-fleet-scan.sh, and the sweep is the
// worst candidate for that — ~26 git call sites inside 31 loops over 253 plans.
// This asks reconcile() and spawns nothing; the readings arrive on stdin from
// the shell that took them.
//
// 327 KB RATHER THAN plot-slice-pr.mjs's 2.7, AND THE REASON IS THE SCHEMA
// rather than the controller. Measured with `esbuild --analyze`: 14 KB is this
// entry plus the rule, and 313 KB is zod's locale table, reached because
// `workflows/reap.ts` imports the FUNCTION `reapRefusals` from
// `entities/worktree.ts` and a value import runs that module's `z.enum` at the
// top level. That is `plot-delta.mjs`'s case, stated above — larger than the
// rule-only bundles and far short of the barrel.
//
// The property the plan asserted is separately verified and holds: the bundle
// carries no spawn path, no `child_process` and no fleet controller. Composing
// `reap()` is the design; the size is what reusing its conditions costs, and
// the alternative — a second copy of the five refusals — is the defect the plan
// exists to report.
const reconcileArtifact = path.join(here, 'dist/plot-reconcile.mjs');
const shippedReconcile = path.join(here, '../../skills/plot/scripts/board/plot-reconcile.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/reconcile.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: reconcileArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(reconcileArtifact, shippedReconcile);
fs.chmodSync(shippedReconcile, 0o755);

// Where Plot creates desks and writes its action records, for the nine shell
// sites that each resolved it privately and disagreed on the default.
//
// Its own bundle for the reason the ones above give: plot-ask.mjs runs the
// fleet scan to answer anything, so a script asking where one directory lives
// would start an 18 s scan. This asks deskRoot, spawns nothing and opens
// nothing — both readings arrive as arguments. It runs once per operator
// command, which the cost rule permits.
const deskRootArtifact = path.join(here, 'dist/plot-desk-root.mjs');
// ONE LINE, for the bundle-set derivation's reason above.
const shippedDeskRoot = path.join(here, '../../skills/plot/scripts/board/plot-desk-root.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/desk-root.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: deskRootArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(deskRootArtifact, shippedDeskRoot);
fs.chmodSync(shippedDeskRoot, 0o755);

// Who answers a repository's open-issue list, for `plot-host.sh`'s `issue-list`
// and `issue-view`, which sent every scheme but `jira` to the git host.
//
// Its own bundle for the reason the ones above give: plot-ask.mjs runs the
// fleet scan to answer anything, so a script asking who lists its issues would
// start an 18 s scan to read one config key. This asks issueSource, spawns
// nothing and opens nothing — the git host arrives as an argument and the
// `Tracker` value on stdin. It runs once per operator command, which the cost
// rule permits.
const issueSourceArtifact = path.join(here, 'dist/plot-issue-source.mjs');
// ONE LINE, for the bundle-set derivation's reason above.
const shippedIssueSource = path.join(here, '../../skills/plot/scripts/board/plot-issue-source.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/issue-source.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: issueSourceArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(issueSourceArtifact, shippedIssueSource);
fs.chmodSync(shippedIssueSource, 0o755);

// Which of a plan's refless branches a merge subject proves landed, for
// plot-fleet-scan.sh.
//
// ONCE PER SCAN, not once per plan, which is what puts it on the domain's side
// of the cost rule: the scan walks hundreds of plans on a 5-second pulse, and
// the batched walks this reads from cost 0.10 s against 5.23 s for the per-plan
// lookup they replace. Two process starts at ~39 ms each is the whole cost.
//
// ASKED TWICE, with one git reading between the calls. The age rule needs to
// know whether a merge is contained in the commit that added the plan file, and
// the domain may not ask git — so the first call names the pairs needing the
// test, the shell runs one `merge-base --is-ancestor` each, and the second call
// applies the rule. The decision stays in the bundle.
const mergeSubjectArtifact = path.join(here, 'dist/plot-merge-subject.mjs');
const shippedMergeSubject = path.join(here, '../../skills/plot/scripts/board/plot-merge-subject.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/merge-subject.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: mergeSubjectArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(mergeSubjectArtifact, shippedMergeSubject);
fs.chmodSync(shippedMergeSubject, 0o755);

// The plan walk for `plot-fleet-scan.sh` under `PLOT_SCAN_WALK=domain`: the
// estate, branch, desk and assembly stages run in process and print one caller
// mode's answer.
const scanWalkArtifact = path.join(here, 'dist/plot-scan-walk.mjs');
const shippedScanWalk = path.join(here, '../../skills/plot/scripts/board/plot-scan-walk.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/scan-walk.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: scanWalkArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(scanWalkArtifact, shippedScanWalk);
fs.chmodSync(shippedScanWalk, 0o755);

// Which tag shipped a delivered plan whose PR's merge commit is empty or
// absent from the clone, for `plot-reconcile-scan.sh` section 6. Where the PR
// merged into a non-default branch, it walks that branch's merged PRs onward
// through the host and refs ports and asks the domain's `releaseChainStep`.
//
// ONCE PER DELIVERED PLAN THAT REACHES THE CASE, not once per agent per pass —
// section 6 runs once per operator `/plot-reconcile` invocation, so it asks
// the domain rather than duplicating the walk in shell.
const releaseChainArtifact = path.join(here, 'dist/plot-release-chain.mjs');
const shippedReleaseChain = path.join(here, '../../skills/plot/scripts/board/plot-release-chain.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/release-chain.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: releaseChainArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(releaseChainArtifact, shippedReleaseChain);
fs.chmodSync(shippedReleaseChain, 0o755);

// The Bitbucket `<workspace>/<repo>` slug of a remote URL, for
// `plot-host.sh commit-status`. Once per operator command, so it asks the
// domain rather than duplicating the rule in sed.
const bitbucketSlugArtifact = path.join(here, 'dist/plot-bitbucket-slug.mjs');
const shippedBitbucketSlug = path.join(here, '../../skills/plot/scripts/board/plot-bitbucket-slug.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/bitbucket-slug.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: bitbucketSlugArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(bitbucketSlugArtifact, shippedBitbucketSlug);
fs.chmodSync(shippedBitbucketSlug, 0o755);

// plot-ci-reuse.mjs — which CI jobs a pull request run reuses, for `ci.yml`'s
// `select` job: `ciReuse` and `reuseDiff` through the narrow import path.
const ciReuseArtifact = path.join(here, 'dist/plot-ci-reuse.mjs');
const shippedCiReuse = path.join(here, '../../skills/plot/scripts/board/plot-ci-reuse.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/ci-reuse.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: ciReuseArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(ciReuseArtifact, shippedCiReuse);
fs.chmodSync(shippedCiReuse, 0o755);

// Whether `plot-host.sh`'s Bitbucket row-limit walk reads another page —
// `walkStep` asked once per page read, so the stop rule lives only in the
// domain.
const listingWalkArtifact = path.join(here, 'dist/plot-listing-walk.mjs');
const shippedListingWalk = path.join(here, '../../skills/plot/scripts/board/plot-listing-walk.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/listing-walk.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: listingWalkArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(listingWalkArtifact, shippedListingWalk);
fs.chmodSync(shippedListingWalk, 0o755);

// How many requests past the first a `gh` listing made, for `plot-host.sh`'s
// spend record. Once per `pr-list` or `issue-list`, which `gh` itself spends a
// request on, so the hop is the operator-command tier.
const listingPagesArtifact = path.join(here, 'dist/plot-listing-pages.mjs');
const shippedListingPages = path.join(here, '../../skills/plot/scripts/board/plot-listing-pages.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/listing-pages.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: listingPagesArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(listingPagesArtifact, shippedListingPages);
fs.chmodSync(shippedListingPages, 0o755);

// The Bitbucket `mergeable` reading from a local `git merge-tree` check, for
// `plot-host.sh pr-state` and `pr-list --rich`. Once per Bitbucket PR row, the
// operator-command tier `docs/shell-and-domain.md` puts on the calling side.
// Reads stdin only and spawns nothing: the shell keeps `git fetch`, `git
// --version` and `git merge-tree` itself, the one place reaching the process.
const bitbucketMergeableArtifact = path.join(here, 'dist/plot-bitbucket-mergeable.mjs');
const shippedBitbucketMergeable = path.join(here, '../../skills/plot/scripts/board/plot-bitbucket-mergeable.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/bitbucket-mergeable.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: bitbucketMergeableArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(bitbucketMergeableArtifact, shippedBitbucketMergeable);
fs.chmodSync(shippedBitbucketMergeable, 0o755);

// Which plan names a branch, and under which slice heading — asked by
// `plot-open-pr.sh`; `record-pr.ts` runs the same lookup (`entry/plan-lookup.ts`).
const planForBranchArtifact = path.join(here, 'dist/plot-plan-for-branch.mjs');
const shippedPlanForBranch = path.join(here, '../../skills/plot/scripts/board/plot-plan-for-branch.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/plan-for-branch.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: planForBranchArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(planForBranchArtifact, shippedPlanForBranch);
fs.chmodSync(shippedPlanForBranch, 0o755);

// `plot-record-pr.sh`'s mechanical half: appends `→ #<number>` to a slice's
// line in the plan that names it, and writes, commits and pushes that edit in
// one disposable worktree. `plot-record-pr.sh` is a launcher over this.
const recordPrArtifact = path.join(here, 'dist/plot-record-pr.mjs');
const shippedRecordPr = path.join(here, '../../skills/plot/scripts/board/plot-record-pr.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/record-pr.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: recordPrArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(recordPrArtifact, shippedRecordPr);
fs.chmodSync(shippedRecordPr, 0o755);

// `plot-brief-book.sh`'s mechanical half: writes a branch's hand-off brief
// and its plan's `Started:` record in one disposable worktree cut from
// `origin/<default>`, commits, pushes and removes the worktree — the main
// checkout is never opened. `plot-brief-book.sh` is a launcher over this.
const briefBookArtifact = path.join(here, 'dist/plot-brief-book.mjs');
const shippedBriefBook = path.join(here, '../../skills/plot/scripts/board/plot-brief-book.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/brief-book.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: briefBookArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(briefBookArtifact, shippedBriefBook);
fs.chmodSync(shippedBriefBook, 0o755);
// `plot-dispatch.sh`'s booking cut: a worktree for the plan's `Started:` record,
// cut from the declared `State branch` (else `origin/<default>`), with the
// ref to push at on stdout.
const stateCutArtifact = path.join(here, 'dist/plot-state-cut.mjs');
const shippedStateCut = path.join(here, '../../skills/plot/scripts/board/plot-state-cut.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/state-cut.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: stateCutArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(stateCutArtifact, shippedStateCut);
fs.chmodSync(shippedStateCut, 0o755);
// The state ref's sync with the default branch: `--forward` merges the default
// branch into the state ref under the push lock, `--pr` opens or refreshes the
// sync PR. fleetd's tick and `plot-deliver` call it.
const stateSyncArtifact = path.join(here, 'dist/plot-state-sync.mjs');
const shippedStateSync = path.join(here, '../../skills/plot/scripts/board/plot-state-sync.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/state-sync.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: stateSyncArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(stateSyncArtifact, shippedStateSync);
fs.chmodSync(shippedStateSync, 0o755);
// The ref a plan path's records are read at, for `plot-dispatch.sh` and
// `plot-reconcile-scan.sh`: the declared `State branch` where it holds the
// path, else `origin/<default>`. Asked only where a key is declared.
const recordRefArtifact = path.join(here, 'dist/plot-record-ref.mjs');
const shippedRecordRef = path.join(here, '../../skills/plot/scripts/board/plot-record-ref.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/record-ref.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: recordRefArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(recordRefArtifact, shippedRecordRef);
fs.chmodSync(shippedRecordRef, 0o755);
// The write probe: one `-p` run of the project's prompt file in a scratch
// desk, reachable from `plot-fleetctl.sh --start` and from `registryd-main.ts`
// before `--once` hands a slice to an agent. Reads no plan and writes no ref —
// `writeProbeShell` cuts and removes its own scratch directory.
const writeProbeArtifact = path.join(here, 'dist/plot-write-probe.mjs');
const shippedWriteProbe = path.join(here, '../../skills/plot/scripts/board/plot-write-probe.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/write-probe.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: writeProbeArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
  // It imports the fleet's prompt entry for its resolver, whose own run block
  // would otherwise match this bundle's argv[1].
  define: { PLOT_EMBEDDED: 'true' },
});

fs.copyFileSync(writeProbeArtifact, shippedWriteProbe);
fs.chmodSync(shippedWriteProbe, 0o755);

// `plot-deliver.sh`'s mechanical half — the ranking's confirmed first
// operator-command script (the-shell-shrinks-into-the-domain, slice 4). Not a
// readings-in/decision-out bundle like the others above: this one creates the
// booking worktree, writes the plan, commits and pushes, through the refs,
// host, plan-store, scripts and trees adapters directly. `plot-deliver.sh`
// keeps its name as a launcher, because the skills, hooks and tests below name
// its `.sh` path.
const deliverArtifact = path.join(here, 'dist/plot-deliver.mjs');
const shippedDeliver = path.join(here, '../../skills/plot/scripts/board/plot-deliver.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/deliver.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: deliverArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(deliverArtifact, shippedDeliver);
fs.chmodSync(shippedDeliver, 0o755);

// `plot-approve.sh`'s mechanical half — the second operator-command entry that
// performs its writes rather than printing a reading, through the same adapters
// as plot-deliver.mjs above. `plot-approve.sh` keeps its name as a launcher
// because the skills, hooks and tests name its `.sh` path.
const approveArtifact = path.join(here, 'dist/plot-approve.mjs');
const shippedApprove = path.join(here, '../../skills/plot/scripts/board/plot-approve.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/approve.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: approveArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(approveArtifact, shippedApprove);
fs.chmodSync(shippedApprove, 0o755);

// A person's `approve` and `deliver`, callable with no board running. Neither
// name is in the controller gate's GATED set: they refuse PLOT_UNATTENDED=1
// themselves and then run the entries above in the same process.
const approveCommandArtifact = path.join(here, 'dist/plot-approve-command.mjs');
const shippedApproveCommand = path.join(here, '../../skills/plot/scripts/board/plot-approve-command.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/approve-command.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: approveCommandArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
  define: { PLOT_EMBEDDED: 'true' },
});

fs.copyFileSync(approveCommandArtifact, shippedApproveCommand);
fs.chmodSync(shippedApproveCommand, 0o755);

const deliverCommandArtifact = path.join(here, 'dist/plot-deliver-command.mjs');
const shippedDeliverCommand = path.join(here, '../../skills/plot/scripts/board/plot-deliver-command.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/deliver-command.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: deliverCommandArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
  define: { PLOT_EMBEDDED: 'true' },
});

fs.copyFileSync(deliverCommandArtifact, shippedDeliverCommand);
fs.chmodSync(shippedDeliverCommand, 0o755);

// The Draft → Design move — the same operator-command entry shape as
// plot-approve.mjs above, with no `.sh` launcher: a person starts it from the
// board or by hand, and no skill names a script path for it.
const needsDesignArtifact = path.join(here, 'dist/plot-needs-design.mjs');
const shippedNeedsDesign = path.join(here, '../../skills/plot/scripts/board/plot-needs-design.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/needs-design.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: needsDesignArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(needsDesignArtifact, shippedNeedsDesign);
fs.chmodSync(shippedNeedsDesign, 0o755);

// The supersession of a plan by its successor — the same person-only entry
// shape as plot-needs-design.mjs above, with no `.sh` launcher.
const supersedeArtifact = path.join(here, 'dist/plot-supersede.mjs');
const shippedSupersede = path.join(here, '../../skills/plot/scripts/board/plot-supersede.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/supersede.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: supersedeArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(supersedeArtifact, shippedSupersede);
fs.chmodSync(shippedSupersede, 0o755);

// A story's front-matter status — the same person-only entry shape as
// plot-supersede.mjs above, with no `.sh` launcher.
const storyStatusArtifact = path.join(here, 'dist/plot-story-status.mjs');
const shippedStoryStatus = path.join(here, '../../skills/plot/scripts/board/plot-story-status.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/story-status.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: storyStatusArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(storyStatusArtifact, shippedStoryStatus);
fs.chmodSync(shippedStoryStatus, 0o755);

// The released-label backfill — an operator-command entry like
// plot-needs-design.mjs above; the reconcile sweep also calls its dry run.
const releasedLabelsArtifact = path.join(here, 'dist/plot-released-labels.mjs');
const shippedReleasedLabels = path.join(here, '../../skills/plot/scripts/board/plot-released-labels.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/released-labels.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: releasedLabelsArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(releasedLabelsArtifact, shippedReleasedLabels);
fs.chmodSync(shippedReleasedLabels, 0o755);

// The release-unbooked reading — reconcile section 6's docs/infra arm, an
// operator-command entry like plot-released-labels.mjs above.
const releaseUnbookedArtifact = path.join(here, 'dist/plot-release-unbooked.mjs');
const shippedReleaseUnbooked = path.join(here, '../../skills/plot/scripts/board/plot-release-unbooked.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/release-unbooked.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: releaseUnbookedArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(releaseUnbookedArtifact, shippedReleaseUnbooked);
fs.chmodSync(shippedReleaseUnbooked, 0o755);

// The review-finding ticket triage — an operator-command entry like
// plot-released-labels.mjs above, with no `.sh` launcher.
const findingTicketsArtifact = path.join(here, 'dist/plot-finding-tickets.mjs');
const shippedFindingTickets = path.join(here, '../../skills/plot/scripts/board/plot-finding-tickets.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/finding-tickets.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: findingTicketsArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(findingTicketsArtifact, shippedFindingTickets);
fs.chmodSync(shippedFindingTickets, 0o755);

// A plan's sprint membership — the same `caller-checkout` shape as
// needs-design.ts above, with no `.sh` launcher: a skill calls it with
// `node` directly (plan §73), so the shell-line ratchet does not see it.
const sprintMemberArtifact = path.join(here, 'dist/plot-sprint-member.mjs');
const shippedSprintMember = path.join(here, '../../skills/plot/scripts/board/plot-sprint-member.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/sprint-member.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: sprintMemberArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(sprintMemberArtifact, shippedSprintMember);
fs.chmodSync(shippedSprintMember, 0o755);

// The estate sweep's mechanical half — same reason as plot-deliver.mjs above:
// `plot-reap.sh` gathered its readings and asked `rules/reapable.ts` through a
// path derived from its own checkout, which resolves only inside the plot
// checkout and not the published npm layout. `plot-reap.sh` keeps its name as
// a launcher, because the skills, hooks and tests below name its `.sh` path.
const reapArtifact = path.join(here, 'dist/plot-reap.mjs');
const shippedReap = path.join(here, '../../skills/plot/scripts/board/plot-reap.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/reap.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: reapArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(reapArtifact, shippedReap);
fs.chmodSync(shippedReap, 0o755);

// The one PreToolUse entry. `plot-gates.sh` launches it and answers every
// gate in a single `node` start; the per-gate `.sh` scripts keep their names.
// Its source loads no adapter until a gate wants a reading.
const gateArtifact = path.join(here, 'dist/plot-gate.mjs');
const shippedGate = path.join(here, '../../skills/plot/scripts/board/plot-gate.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/gate.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: gateArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
});

fs.copyFileSync(gateArtifact, shippedGate);
fs.chmodSync(shippedGate, 0o755);

// The second PreToolUse entry. `plot-work-gates.sh` launches it: the gates
// that guard fleet work, and `role-deny` by name. It embeds `gate.ts` for the
// shared runner, so `PLOT_EMBEDDED` keeps that module's launch guard off.
const workGateArtifact = path.join(here, 'dist/plot-work-gate.mjs');
const shippedWorkGate = path.join(here, '../../skills/plot/scripts/board/plot-work-gate.mjs');

await esbuild.build({
  entryPoints: [path.join(here, 'src/server/entry/work-gate.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: workGateArtifact,
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
  define: { PLOT_EMBEDDED: 'true' },
});

fs.copyFileSync(workGateArtifact, shippedWorkGate);
fs.chmodSync(shippedWorkGate, 0o755);

// Vendor Plot's plan-format helpers so the PUBLISHED npm package is standalone.
// board-server.mjs shells out (bash) to plot-config.sh + plot-plan-meta.sh,
// resolved at `resolve(dirname(artifact), '..')`. In the npm layout that is the
// package root (dist/..), where these scripts must live. Copied from their
// canonical home (skills/plot/scripts/) on every build, so the vendored copies
// cannot drift from source. Shipped via `files` in package.json; gitignored.
// (In the plot checkout layout the artifact sits in skills/plot/scripts/board/,
// so `../` already resolves to the real scripts — this copy is npm-only.)
// EVERY script the server spawns, not just the plan-format two. The list
// stood at two from 2026-07-14 (when the board spawned exactly those) until
// nine more spawns accumulated over six weeks — each commit correct in
// itself, none with reason to touch a package manifest. Nine releases
// shipped a board that answered `bash exited 127` and never became ready.
// A list nobody is prompted to update is one that falls behind, so a gate
// derives this from the server sources and fails on any difference.
const vendoredScripts = [
  'plot-approve.sh',
  // Sourced BY plot-host.sh as a `$here` sibling — the same shape as
  // `plot-pr-merged.sh` below, and the same failure. Missing, the source
  // prints one line to stderr and every budget function is then undefined:
  // `graphql_budget_spent` calls `budget_rate`, so in the npm layout every
  // `pr-state` would route on a `command not found`. The gate that derives this
  // list from the server's own spawns cannot see a SOURCED file, so it is
  // listed by hand and this comment says why.
  'plot-budget.sh',
  'plot-config.sh',
  // Sourced BY plot-dispatch.sh, plot-fleet-scan.sh and plot-reconcile-scan.sh
  // as a `$script_dir` sibling — three files already on this list, and the same
  // shape as `plot-budget.sh` and `plot-pr-merged.sh` above and below. Missing,
  // the source prints one line to stderr and `default_branch` is then undefined,
  // so `MAIN` is empty and every `origin/<main>` becomes `origin/` — the scan
  // reads no branch and the dispatcher refuses every slice. A gate derived from
  // the server's own spawns cannot see a SOURCED file, so it is listed by hand
  // and this comment says why.
  'plot-default-branch.sh',
  'plot-deliver.sh',
  'plot-dispatch.sh',
  'plot-fleet-scan.sh',
  'plot-host.sh',
  'plot-plan-meta.sh',
  // Sourced BY plot-reap.sh, plot-release-refs.sh and plot-dispatch.sh as a
  // `$script_dir` sibling — three files already on this list. It was NOT on it,
  // measured 2026-09-05, so the npm layout has shipped without it: the source
  // prints one line to stderr and `pr_merged` is then undefined, which every
  // caller reads through `||` as "not merged" — the safe direction, and a
  // reaper that keeps every worktree while saying nothing. A gate derived from
  // the server's own spawns cannot see a SOURCED file, so it is listed by hand
  // and this comment says why, exactly as `plot-budget.sh` above does.
  'plot-pr-merged.sh',
  'plot-reap.sh',
  'plot-release-refs.sh',
  'plot-worker-state.sh',
  // Sourced BY plot-approve.sh, plot-deliver.sh and plot-dispatch.sh as a
  // `$script_dir` sibling — they spend their controller receipt through it on
  // their own exit 0. Missing, all three ABORT: the source line is
  // unconditional and `set -u` is on, so unlike the monitors above this is a
  // crash rather than a silent degradation. Listed by hand for the same reason
  // the monitors are — the server never spawns it, so no gate derived from the
  // server's own spawns can see it.
  'plot-state-receipt.sh',
  // Sourced BY plot-dispatch.sh and plot-worker-loop.sh as a `$script_dir`
  // sibling: it holds `clear_manifest_branch`, the one writer of a manifest's
  // empty `branch`. Missing, the source prints one line to stderr and
  // `plot-dispatch.sh --release` then calls an undefined function, so no
  // abandoned claim can be released in the npm layout. Listed by hand for the
  // reason every sourced file above is.
  'plot-agent-manifest.sh',
  // Sourced BY plot-approve.sh, plot-deliver.sh, plot-dispatch.sh,
  // plot-fleet-scan.sh and plot-host.sh as a `$script_dir` sibling: it creates
  // their temp paths and owns their EXIT, INT and TERM traps. Missing, the
  // source prints one line to stderr and the first
  // `plot_tmpdir`/`plot_tmpfile` call is an undefined function. Listed by
  // hand for the reason every sourced file above is.
  'plot-tmp.sh',
  // Sourced BY plot-approve.sh, plot-deliver.sh, plot-dispatch.sh and
  // plot-reap.sh as a `$script_dir` sibling: it answers where desks and
  // action records go. Missing, the source prints one line to stderr and
  // `plot_desk_root` is then undefined, so each caller stops with its "cannot
  // resolve" refusal. Listed by hand for the reason every
  // sourced file above is.
  'plot-desk-root.sh',
  // Sourced BY plot-reap.sh's own entry (`reap.ts`, `trees-git.ts`'s
  // `dirtyPathsWithStatus`) as a `$script_dir` sibling: it holds `desk_dirt`,
  // the reaper's own uncommitted-paths reading, status code kept. Missing,
  // the source prints one line to stderr and `desk_dirt` is then undefined,
  // so the refusal this reading drives sees every desk as clean. Listed by
  // hand for the reason every sourced file above is.
  'plot-desk-dirt.sh',
];
for (const removed of pruneStaleVendoredHelpers(here, vendoredScripts)) {
  console.log(`Removed stale vendored helper ${removed}`);
}
for (const name of vendoredScripts) {
  const src = path.join(here, '../../skills/plot/scripts', name);
  const dest = path.join(here, name); // package root — matches scriptsDir resolution
  fs.copyFileSync(src, dest);
  fs.chmodSync(dest, 0o755);
}

const kb = (fs.statSync(shippedArtifact).size / 1024).toFixed(1);
const askKb = (fs.statSync(shippedAsk).size / 1024).toFixed(1);
const verdictsKb = (fs.statSync(shippedVerdicts).size / 1024).toFixed(1);
const movableKb = (fs.statSync(shippedMovable).size / 1024).toFixed(1);
const oldLabelKb = (fs.statSync(shippedOldLabel).size / 1024).toFixed(1);
const transitionKb = (fs.statSync(shippedTransition).size / 1024).toFixed(1);
const promptKb = (fs.statSync(shippedPrompt).size / 1024).toFixed(1);
const taskKb = (fs.statSync(shippedTask).size / 1024).toFixed(1);
const agentStateKb = (fs.statSync(shippedAgentState).size / 1024).toFixed(1);
const fleetdKb = (fs.statSync(shippedFleetd).size / 1024).toFixed(1);
const landedKb = (fs.statSync(shippedLanded).size / 1024).toFixed(1);
const deltaKb = (fs.statSync(shippedDelta).size / 1024).toFixed(1);
const standingKb = (fs.statSync(shippedStanding).size / 1024).toFixed(1);
const branchStateKb = (fs.statSync(shippedBranchState).size / 1024).toFixed(1);
const sprintScoreKb = (fs.statSync(shippedSprintScore).size / 1024).toFixed(1);
const proposeStackKb = (fs.statSync(shippedProposeStack).size / 1024).toFixed(1);
const stateBranchKb = (fs.statSync(shippedStateBranch).size / 1024).toFixed(1);
const sprintTransitionKb = (fs.statSync(shippedSprintTransition).size / 1024).toFixed(1);
const fleetSizeKb = (fs.statSync(shippedFleetSize).size / 1024).toFixed(1);
const releaseGateKb = (fs.statSync(shippedReleaseGate).size / 1024).toFixed(1);
const sprintReleaseGateKb = (fs.statSync(shippedSprintReleaseGate).size / 1024).toFixed(1);
const planUndeliverKb = (fs.statSync(shippedPlanUndeliver).size / 1024).toFixed(1);
const adoptKb = (fs.statSync(shippedAdopt).size / 1024).toFixed(1);
const slicePrKb = (fs.statSync(shippedSlicePr).size / 1024).toFixed(1);
const sliceSpendKb = (fs.statSync(shippedSliceSpend).size / 1024).toFixed(1);
const reconcileKb = (fs.statSync(shippedReconcile).size / 1024).toFixed(1);
const deskRootKb = (fs.statSync(shippedDeskRoot).size / 1024).toFixed(1);
const issueSourceKb = (fs.statSync(shippedIssueSource).size / 1024).toFixed(1);
const issueStatusKb = (fs.statSync(shippedIssueStatus).size / 1024).toFixed(1);
const planStateKb = (fs.statSync(shippedPlanState).size / 1024).toFixed(1);
const verifyKb = (fs.statSync(shippedVerify).size / 1024).toFixed(1);
const prIndexLookupKb = (fs.statSync(shippedPrIndexLookup).size / 1024).toFixed(1);
const agentSettingsKb = (fs.statSync(shippedAgentSettings).size / 1024).toFixed(1);
const startCommandKb = (fs.statSync(shippedStartCommand).size / 1024).toFixed(1);
const promptExitKb = (fs.statSync(shippedPromptExit).size / 1024).toFixed(1);
const localChecksKb = (fs.statSync(shippedLocalChecks).size / 1024).toFixed(1);
const checkoutYieldKb = (fs.statSync(shippedCheckoutYield).size / 1024).toFixed(1);
const emptyClaimKb = (fs.statSync(shippedEmptyClaim).size / 1024).toFixed(1);
const deliverKb = (fs.statSync(shippedDeliver).size / 1024).toFixed(1);
const approveKb = (fs.statSync(shippedApprove).size / 1024).toFixed(1);
const findingTicketsKb = (fs.statSync(shippedFindingTickets).size / 1024).toFixed(1);
const releasedLabelsKb = (fs.statSync(shippedReleasedLabels).size / 1024).toFixed(1);
const needsDesignKb = (fs.statSync(shippedNeedsDesign).size / 1024).toFixed(1);
const supersedeKb = (fs.statSync(shippedSupersede).size / 1024).toFixed(1);
const storyStatusKb = (fs.statSync(shippedStoryStatus).size / 1024).toFixed(1);
const sprintMemberKb = (fs.statSync(shippedSprintMember).size / 1024).toFixed(1);
const claimAnswerKb = (fs.statSync(shippedClaimAnswer).size / 1024).toFixed(1);
const pinnedDeleteKb = (fs.statSync(shippedPinnedDelete).size / 1024).toFixed(1);
const reapKb = (fs.statSync(shippedReap).size / 1024).toFixed(1);
const gateKb = (fs.statSync(shippedGate).size / 1024).toFixed(1);
const workGateKb = (fs.statSync(shippedWorkGate).size / 1024).toFixed(1);
const bitbucketMergeableKb = (fs.statSync(shippedBitbucketMergeable).size / 1024).toFixed(1);
const planForBranchKb = (fs.statSync(shippedPlanForBranch).size / 1024).toFixed(1);
const recordPrKb = (fs.statSync(shippedRecordPr).size / 1024).toFixed(1);
const briefBookKb = (fs.statSync(shippedBriefBook).size / 1024).toFixed(1);
const stateCutKb = (fs.statSync(shippedStateCut).size / 1024).toFixed(1);
const stateSyncKb = (fs.statSync(shippedStateSync).size / 1024).toFixed(1);
const recordRefKb = (fs.statSync(shippedRecordRef).size / 1024).toFixed(1);
const writeProbeKb = (fs.statSync(shippedWriteProbe).size / 1024).toFixed(1);
console.log(`Built board-server.mjs (${kb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-ask.mjs (${askKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-verdicts.mjs (${verdictsKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-movable.mjs (${movableKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-old-label.mjs (${oldLabelKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-transition.mjs (${transitionKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-prompt.mjs (${promptKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-task.mjs (${taskKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-agent-state.mjs (${agentStateKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-fleetd.mjs (${fleetdKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-landed.mjs (${landedKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-delta.mjs (${deltaKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-standing.mjs (${standingKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-branch-state.mjs (${branchStateKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-sprint-score.mjs (${sprintScoreKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-propose-stack.mjs (${proposeStackKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-state-branch.mjs (${stateBranchKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-sprint-transition.mjs (${sprintTransitionKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-fleet-size.mjs (${fleetSizeKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-release-gate.mjs (${releaseGateKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-sprint-release-gate.mjs (${sprintReleaseGateKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-plan-undeliver.mjs (${planUndeliverKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-adopt.mjs (${adoptKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-slice-pr.mjs (${slicePrKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-slice-spend.mjs (${sliceSpendKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-reconcile.mjs (${reconcileKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-desk-root.mjs (${deskRootKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-issue-source.mjs (${issueSourceKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-issue-status.mjs (${issueStatusKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-plan-state.mjs (${planStateKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-verify.mjs (${verifyKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-pr-index-lookup.mjs (${prIndexLookupKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-agent-settings.mjs (${agentSettingsKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-start-command.mjs (${startCommandKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-prompt-exit.mjs (${promptExitKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-local-checks.mjs (${localChecksKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-checkout-yield.mjs (${checkoutYieldKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-empty-claim.mjs (${emptyClaimKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-deliver.mjs (${deliverKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-approve.mjs (${approveKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-finding-tickets.mjs (${findingTicketsKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-released-labels.mjs (${releasedLabelsKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-needs-design.mjs (${needsDesignKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-supersede.mjs (${supersedeKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-story-status.mjs (${storyStatusKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-sprint-member.mjs (${sprintMemberKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-claim-answer.mjs (${claimAnswerKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-pinned-delete.mjs (${pinnedDeleteKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-reap.mjs (${reapKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-gate.mjs (${gateKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-work-gate.mjs (${workGateKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-bitbucket-mergeable.mjs (${bitbucketMergeableKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-plan-for-branch.mjs (${planForBranchKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-record-pr.mjs (${recordPrKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-brief-book.mjs (${briefBookKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-state-cut.mjs (${stateCutKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-state-sync.mjs (${stateSyncKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-record-ref.mjs (${recordRefKb} KB) → skills/plot/scripts/board/`);
console.log(`Built plot-write-probe.mjs (${writeProbeKb} KB) → skills/plot/scripts/board/`);
console.log(`Vendored ${vendoredScripts.join(', ')} → package root (npm standalone)`);

writeBundleInputs();
console.log(`Wrote ${path.relative(here, bundleInputsFile)} (the inputs of each shipped bundle)`);
