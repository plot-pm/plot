// Bundles the fleet's eight entries to packages/fleet/dist/.
//
// `packages/board/build.ts` calls `buildFleetBundles` and copies each bundle
// to its shipped path under skills/plot/scripts/board/. The board's file keeps
// the `shipped*` declarations, because the gates derive the generated set from
// that file alone. `node build.ts` in this package builds `dist/` only.
import esbuild from 'esbuild';
import type { BuildOptions } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Where each entry's bundle lands — read by both this file's own run and packages/board/build.ts. */
export const fleetdArtifact = path.join(here, 'dist/plot-fleetd.mjs');
export const workerLoopArtifact = path.join(here, 'dist/plot-worker-loop.mjs');
export const fleetSizeArtifact = path.join(here, 'dist/plot-fleet-size.mjs');
export const fleetCapArtifact = path.join(here, 'dist/plot-fleet-cap.mjs');
export const fleetControlsArtifact = path.join(here, 'dist/plot-fleet-controls.mjs');
export const promptArtifact = path.join(here, 'dist/plot-prompt.mjs');
export const dispatchCommandArtifact = path.join(here, 'dist/plot-dispatch-command.mjs');
export const continueCommandArtifact = path.join(here, 'dist/plot-continue-command.mjs');
export const restartCommandArtifact = path.join(here, 'dist/plot-restart-command.mjs');
export const amendCommandArtifact = path.join(here, 'dist/plot-amend-command.mjs');
export const looseDeleteCommandArtifact = path.join(here, 'dist/plot-loose-delete-command.mjs');
export const restartStoppedCommandArtifact = path.join(here, 'dist/plot-restart-stopped-command.mjs');
export const deskLoopArtifact = path.join(here, 'dist/plot-desk-loop.mjs');
export const prReaderArtifact = path.join(here, 'dist/plot-pr-reader.mjs');
export const workerWrapperArtifact = path.join(here, 'dist/plot-worker-wrapper.mjs');
export const workerStartArtifact = path.join(here, 'dist/plot-worker-start.mjs');

const SHARED_OPTIONS: BuildOptions = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  minify: true,
  legalComments: 'none',
  banner: { js: '#!/usr/bin/env node' },
};

/**
 * Builds the eight fleet bundles into this package's `dist/`.
 *
 * Creates `dist/` when it is absent and writes nothing outside it.
 *
 * @returns a promise that resolves when all eight bundles are written, and
 *   rejects with esbuild's error when one fails to build.
 */
export const buildFleetBundles = async () => {
  fs.mkdirSync(path.join(here, 'dist'), { recursive: true });

  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/registryd-main.ts')],
    outfile: fleetdArtifact,
    // It imports the prompt entry's resolver for the write probe, whose own
    // run block would otherwise match this bundle's argv[1].
    define: { PLOT_EMBEDDED: 'true' },
  });

  // ONE OF TWO BUNDLES THAT CARRY `@anthropic-ai/claude-agent-sdk`, for the SDK
  // runner (`Agent runner: sdk`) — `board-server.mjs` is the other, for a
  // board role configured onto the same runner. Both exclude the SDK's
  // optional per-platform packages, which hold a 229-246 MB `claude` binary
  // each: the SDK runs the operator's `claude` from PATH instead. No other
  // bundle imports `agent-run-sdk.ts`, and
  // `test/worker-loop-bundle.test.ts` proves `plot-fleetd.mjs` and the
  // rest carry none of it.
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/worker-loop.ts')],
    outfile: workerLoopArtifact,
    external: ['@anthropic-ai/claude-agent-sdk-*'],
    define: { PLOT_EMBEDDED: 'true' },
  });

  // A BUNDLE BECAUSE A SOURCE IMPORT CANNOT REACH A PLUGIN INSTALL. --start
  // imported rules/fleet-size.ts and entities/machine.ts as file:// sources.
  // Node 22.18 and newer strip types, so the TypeScript was never the obstacle — the
  // SECOND import is: machine.ts opens with `import { z } from 'zod'`, which
  // an install with no node_modules cannot resolve. So this carries both
  // rules, zod bundled in; a bundle of fleetSize alone would import cleanly
  // and still fail, because headroomFor is the half that reaches zod.
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/fleet-size.ts')],
    outfile: fleetSizeArtifact,
  });

  // The parallel-agents cap raise `plot-dispatch.sh` runs after a dispatch
  // that exceeded the cap: it merges the cap onto the current settings through
  // the one store writer, so no switch is dropped.
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/fleet-cap.ts')],
    outfile: fleetCapArtifact,
  });

  // The controls line `plot-fleetctl.sh --start`, `--restart` and `--status`
  // print: the switches and the cap through the one store reader.
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/fleet-controls.ts')],
    outfile: fleetControlsArtifact,
  });

  // Which prompt an agent runs. `plot-worker-loop.sh` resolves it from its own
  // directory; packages/board/build.ts says why it is a bundle.
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/prompt.ts')],
    outfile: promptArtifact,
  });

  // The master agent's two controllers for the board's `dispatch` and
  // `continue` routes. Named `-command` so `plot-dispatch.mjs` stays free for
  // the launcher conversion of `plot-dispatch.sh`.
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/dispatch-command.ts')],
    outfile: dispatchCommandArtifact,
  });
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/continue-command.ts')],
    outfile: continueCommandArtifact,
  });
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/restart-command.ts')],
    outfile: restartCommandArtifact,
  });
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/amend-command.ts')],
    outfile: amendCommandArtifact,
  });
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/loose-delete-command.ts')],
    outfile: looseDeleteCommandArtifact,
  });
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/restart-stopped-command.ts')],
    outfile: restartStoppedCommandArtifact,
  });

  // Whether a desk holds a live loop, for `plot-dispatch.sh --start`, `--stop`
  // and `--restart`: `deskLoopAlive` over the three recorded pids.
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/desk-loop.ts')],
    outfile: deskLoopArtifact,
  });

  // The PR reader a board starts when no fleetd holds the lock: one `fleetPrs`
  // loop, driven by `startPulse` directly, with no scan and no issue read.
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/pr-reader.ts')],
    outfile: prReaderArtifact,
  });

  // The wrapper one agent launch runs under: it starts the `Worker command`,
  // outlives it, and writes the desk's pid, exit and WorkerMonitor records.
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/worker-wrapper.ts')],
    outfile: workerWrapperArtifact,
  });

  // The detached start of that wrapper: it checks the Node major against
  // `.nvmrc`, starts the wrapper through the `Detached` port, and exits.
  await esbuild.build({
    ...SHARED_OPTIONS,
    entryPoints: [path.join(here, 'src/server/entry/worker-start.ts')],
    outfile: workerStartArtifact,
  });
};

// Runs when invoked as `node build.ts`, and not when imported.
if (import.meta.url === `file://${process.argv[1]}`) {
  await buildFleetBundles();
  console.log('Built plot-fleetd.mjs, plot-worker-loop.mjs, plot-fleet-size.mjs, plot-fleet-cap.mjs, plot-fleet-controls.mjs, plot-prompt.mjs, plot-dispatch-command.mjs, plot-continue-command.mjs, plot-restart-command.mjs, plot-amend-command.mjs, plot-loose-delete-command.mjs, plot-restart-stopped-command.mjs, plot-desk-loop.mjs, plot-pr-reader.mjs, plot-worker-wrapper.mjs, plot-worker-start.mjs → dist/');
}
