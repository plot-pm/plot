import http from 'node:http';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { inspect } from 'node:util';
import { fileURLToPath } from 'node:url';
import { channelAddressFor, installObjectsReader, machineSystem, shellContext } from '@plot-pm/domain/adapters';
import { isAnswered } from '@plot-pm/domain';
import { planStoreFor, scriptsFor, primeAgentSettings, renderPlanPage, renderStoryPage, renderDesignDocPage, documentRootOf, startBundleFor, type BuildBoardOptions } from './board.ts';
import { releaseViewReadingFor } from './release-view-reading.ts';
import { probeAppKeysAtBoardStart } from './app-key-probe.ts';
import { boardAnswer } from './controllers/board-answer.ts';
import { estateFromEnv, registerMockEstate } from './estate.ts';
import { mockEstate } from './mock-estate.ts';
import { registerPlanningReadings } from './planning-readings.ts';
import { bindNext, type BindListen } from './bind-chain.ts';
import { agentLogDir, migrateAgentLogs, primeWorktreeRoot } from './agent-log.ts';
import { handlePasskeyChallenge, handlePasskeyEnrol, handlePasskeyRegister, handlePasskeyState, handleReleaseApprove } from './passkey.ts';
import { handleTransition } from './transition.ts';
import { refuseIfGated } from './write-gate.ts';
import { appAssetAt } from './app-manifest.ts';
import { serviceWorkerAt, serviceWorkerSource } from './service-worker.ts';
import { exitWhenIdle, exitWithParent } from './lifetime.ts';
import { removeStageDirsOnSignal } from '@plot-pm/domain/adapters/stage-dirs';
import {
  approveStatus,
  handleApprove,
} from './approve.ts';
import { handleRelease, releaseStatus } from './release.ts';
import { handleNeedsDesign } from './needs-design.ts';
import { handleSupersede } from './supersede.ts';
import { handleReleaseFinish } from './release-finish-route.ts';
import { handlePrHold, handlePrHoldLift } from './pr-hold-route.ts';
import { handleStoryStatus } from './story-status.ts';
import { handleIdea, ideaStatus, readIssue } from './idea.ts';
import { handleStory, storyStatus } from './story.ts';
import { handleStoryPlan, storyPlanStatus, STORY_SLUG_RE } from './story-plan.ts';
import { handleInterrogate, interrogateStatus } from './interrogate.ts';
import { handleDeliver, deliverStatus } from './deliver.ts';
import { handleImplement, implementStatus } from './implement.ts';
import { SLUG_RE } from './http.ts';
import { activeParts, readIssuesClosed, type BuiltinServing } from './builtin-extensions.ts';
import { startEventHub } from './channel-events.ts';
import { extensionListing, extensionReadings, handleExtensionRequest, loadBoardExtensions, ownRootOf } from './extensions.ts';
import { pluginRegistryFile } from '@plot-pm/domain/adapters/plugin-registry/plugin-registry-file';
import { stateHomeAtSync } from '@plot-pm/domain/adapters/main-checkout';
import { logDir, processLog, truncateInherited } from '@plot-pm/fleet/shared/process-log';
// Inlined at build time by esbuild's text loader — the artifact is a single
// self-contained file, served from memory (no filesystem static serving, so no
// path-traversal surface).
import clientHtml from '../../dist/client/index.html';

/**
 * The board's version as its service worker names it in its cache: a hash of
 * the page and the worker code, so a rebuild of either is a new version.
 */
const BOARD_VERSION = createHash('sha256')
  .update(clientHtml)
  .update(serviceWorkerSource({ version: '', repo: '' }))
  .digest('hex')
  .slice(0, 12);

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * The port to ASK for — not necessarily the one served. `PORT=0` asks the OS to
 * assign one during `listen()`, which is the only way to get a port that is
 * bound the instant it is known. The default stays 7777 on purpose: a dev board
 * on a random address is not bookmarkable, and `pnpm board` would land somewhere
 * new every time.
 */
const REQUESTED_PORT = Number(process.env.PORT ?? 7777);
const HOST = process.env.HOST ?? 'localhost';

/**
 * The port actually bound, known only inside the `listen` callback. Everything
 * that needs to NAME this server's address reads this — never REQUESTED_PORT,
 * which under `PORT=0` is the literal 0 and would make the /api/dispatch
 * same-origin allowlist read `http://localhost:0` and refuse every browser.
 */
let boundPort = REQUESTED_PORT;

/**
 * Plans come from the current repo (CWD); helper scripts ship next to this
 * artifact (skills/plot/scripts/board/board-server.mjs → ../ = the scripts
 * dir). Both are overridable for dev and tests.
 */
const opts: BuildBoardOptions = {
  repoRoot: process.env.PLOT_REPO_ROOT ?? process.cwd(),
  scriptsDir: process.env.PLOT_SCRIPTS_DIR ?? path.resolve(here, '..'),
};

/**
 * This process's own running bundle — its absolute path and content hash, read exactly once — true
 * process start, not a per-request `buildBoard` call. `spawnContractReadingFor`
 * reads this value as `bundleHash` and compares it against a fresh hash read on
 * every request; computing both sides fresh would make a rebuild on disk
 * unobservable, since "now" would always equal "now". `null` where the bundle
 * could not be hashed at start.
 */
opts.startBundle = startBundleFor(opts, here);

// ONE OBJECT READER FOR THE SERVER'S WHOLE LIFE: every `refsGit` the board
// builds reads blobs and trees through it. A git older than 2.42 refuses the
// start, on stderr and before the log takes over, so the launcher sees it.
const objectsInstall = await installObjectsReader(opts.repoRoot);
if (!objectsInstall.installed && objectsInstall.why === 'git-version') {
  process.stderr.write(`Plot board: ${objectsInstall.refusal}\n`);
  process.exit(1);
}

// ── The board's own log ──────────────────────────────────────────────────────
//
// THE BOARD OPENS ITS OWN LOG, because only the opener can rotate it.
// `plot-boardctl.sh` opens `board.log` with `>>` before it `exec`s this process,
// and a writer that inherited that descriptor follows the inode across a rename
// and never creates the new name — so `mv`, `newsyslog` and `logrotate` all
// leave the board writing into the renamed file.
//
// THE INHERITED PAIR IS TRUNCATED AT START where it has passed the bound, which
// is safe because every opener uses `O_APPEND` (`lsof +fg` reported `AP` on all
// four live descriptors). It still catches whatever is printed before this line
// and any crash trace, which is why `plot-boardctl.sh` keeps its redirect.
//
// `console` IS REDIRECTED RATHER THAN ITS TWENTY CALL SITES REWRITTEN. Every
// line this server logs goes through `console.log` or `console.error`, and one
// seam here is both the smaller diff and the harder thing to forget: a route
// added later logs through the rotating writer without knowing it exists.
//
// THE STARTUP BANNER STILL GOES TO STDOUT, AND IT IS A PROTOCOL RATHER THAN A
// LOG LINE. `packages/board/test/helpers.ts:88` waits for
// `Plot board: http://localhost:<port>` on the child's stdout to know the server
// is up, and `plot-boardctl.sh` reads the same line. Measured: redirecting it
// into `board.log` timed out 40 browser and integration tests at *"server did
// not start in 5s"* — the server was up and nothing could tell. So a line that
// ANNOUNCES THE BOARD is written to both, and everything else is logged.
truncateInherited(1);
truncateInherited(2);
const boardLog = processLog(path.join(logDir(opts.repoRoot), 'board.log'));
// THE SOCKET PATH COMES FROM THE ONE RULE fleetd binds by, so a long checkout
// root finds the short per-user path. A refused per-user directory is logged
// once, and the board runs with no channel.
const channelAddress = ((): string | null => {
  try {
    return channelAddressFor(opts.repoRoot);
  } catch (err) {
    boardLog.write(`channel: ${err instanceof Error ? err.message : String(err)}; running without it\n`);
    return null;
  }
})();
const render = (parts: readonly unknown[]): string =>
  parts.map((part) => (typeof part === 'string' ? part : inspect(part))).join(' ');
/**
 * Whether a line reports the board's own status to whoever launched it.
 *
 * EVERY `Plot board…` LINE, NOT ONLY THE READY ONE. Two callers read this
 * process's stdout and act on what they find: `packages/board/test/helpers.ts`
 * waits for `Plot board: http://localhost:<port>` to know the server is up, and
 * a second board prints `Plot board already running at …` and exits 0, which
 * `port.test.ts` asserts by regex. Measured: a predicate matching only
 * `Plot board:` sent the already-running line to `board.log` and that test failed
 * in CI. The `tailscale:` line is the same announcement's second address.
 */
const announces = (text: string): boolean =>
  text.startsWith('Plot board') || text.trimStart().startsWith('tailscale:');
const toLog = (parts: readonly unknown[]): void => {
  const text = render(parts);
  if (announces(text)) process.stdout.write(`${text}\n`);
  boardLog.write(`${text}\n`);
};
console.log = (...parts: unknown[]): void => toLog(parts);
console.error = (...parts: unknown[]): void => toLog(parts);
console.warn = (...parts: unknown[]): void => toLog(parts);

// The readings Discovery and Planning show from the tracker, the PR index and
// `origin`, and the mock estate, registered before the estate is chosen. A
// later `registerDeliveryReadings` call replaces the readings.
registerPlanningReadings();
registerMockEstate(mockEstate);

/**
 * The driven side this process serves, chosen ONCE at start.
 *
 * `PLOT_BOARD_MOCK` is read here and nowhere above: the routes and the
 * controller take the estate they are given and cannot tell whether it reads
 * git or fixtures. A mock board is therefore a different composition of the
 * same program, not a mode any of it checks.
 */
const estate = estateFromEnv(opts);

/**
 * Read the `Worktree root` key once, here, before anything serves.
 *
 * `agent-log.ts` resolves that key to decide where every agent log lives, and
 * `buildBoard` asks it once per card through `dispatchLogExists`. It is
 * synchronous — 27 call sites in ten write-route modules are — so it cannot
 * await, and until 2026-09-01 the first card of the first request paid a
 * synchronous `bash plot-config.sh` fork for it.
 *
 * The read is not deferred and not awaited here: it is one fork at startup, and
 * a `.catch` rather than a `void` because an unhandled rejection ends the
 * process. A failed prime is not fatal — the synchronous read survives as the
 * fallback for exactly this case, and it lands on the same answer.
 *
 * ONCE THE ROOT IS KNOWN, the action records an older Plot wrote beside the
 * checkout move into it, before any action writes a new one. `migrateAgentLogs`
 * moves only names Plot wrote, never overwrites, and marks the destination, so
 * every later start is a stat of the marker.
 */
primeWorktreeRoot(opts.repoRoot, (key, fallback) =>
  planStoreFor(opts).config(key, fallback),
)
  .catch((err: unknown) => {
    console.warn(`[board] could not pre-read the worktree root: ${String(err)}`);
  })
  .then(() => {
    const moved = migrateAgentLogs(opts.repoRoot);
    if (moved > 0) console.log(`[board] moved ${moved} action record(s) into ${agentLogDir(opts.repoRoot)}`);
  });

/**
 * The settings file every agent this board starts receives, resolved ONCE here.
 *
 * `primeAgentSettings` holds the reasoning and the reading; this is the
 * assignment. It is not awaited and needs no `.catch`, because that function
 * never rejects — a failed resolve leaves the variable unset and the agents
 * start exactly as they did before it existed.
 *
 * **A KEY CHANGE TAKES EFFECT AT THE NEXT BOARD START.** A fleet started under
 * one answer must not have half its agents settle under the other, which is
 * why this is read once here rather than consulted per spawn.
 */
void primeAgentSettings(scriptsFor(opts));

/**
 * The board extensions, loaded once at start from the root that ships this
 * board ({@link ownRootOf}) and from every install the plugin registry names
 * for this repository. Both roots that ship the board carry the in-repo
 * Delivery extension.
 */
const mainRoot = ((): string => {
  const home = stateHomeAtSync(opts.repoRoot);
  return 'home' in home ? home.home : opts.repoRoot;
})();
const extensions = await loadBoardExtensions({
  registry: pluginRegistryFile(),
  repoRoot: mainRoot,
  ownRoot: ownRootOf(here),
  log: (line) => console.warn(line),
});

// An extension that answers the agent runtime's readings (the pulse, the board
// inputs, the fleet state) replaces the no-fleet answers registered above.
const runtimeReadings = extensionReadings(extensions);
if (runtimeReadings !== null) registerPlanningReadings(runtimeReadings);

/**
 * The board's event stream, `GET /api/events`, served whatever extensions load.
 *
 * A tab an extension serves subscribes to it for live updates, so the hub
 * starts with the board rather than with an extension part.
 */
const events = startEventHub({ address: channelAddress, log: (line) => boardLog.write(`${line}\n`) });
opts.channelLink = () => events.link();
opts.channelSnapshot = () => ({ link: events.snapshotLink(), held: events.snapshot() });
opts.channelFindings = () => events.findings();

/**
 * The server halves of the loaded extensions that ship inside this bundle, started once.
 *
 * A part is active only where the loader loaded an extension with its id. The
 * bundle registers the parts before this module runs (`builtin-extensions.ts`).
 */
const parts = activeParts(extensions.map((e) => e.id));
const serving: readonly BuiltinServing[] = parts.map((part) =>
  part.start({ opts, estate, channelAddress, log: (line) => boardLog.write(`${line}\n`) }),
);
const partWriteRoutes = parts.flatMap((part) => part.writeRoutes);

/**
 * The markdown-viewer routes, which differ ONLY in which allowlist they consult.
 *
 * Everything else — the decode, the try/catch that turns a URIError into a 400
 * rather than a process exit, the 404, the CSP, `?embed=1` — is one code path
 * below. A table rather than two `if` blocks, because the shape of the table is
 * the claim: adding a third viewer must be a line here, never a second copy of
 * the handling.
 */
const MARKDOWN_ROUTES = [
  { prefix: '/plan/', label: 'Plan', render: renderPlanPage },
  { prefix: '/story/', label: 'Story', render: renderStoryPage },
  { prefix: '/design/', label: 'Design Doc', render: renderDesignDocPage },
] as const;

async function handleRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  const url = new URL(req.url ?? '/', `http://${HOST}:${boundPort}`);

  // Extension paths answer their own methods, so they come ahead of the write
  // table and the blanket 405; a POST passes the same gate and origin check.
  if (await handleExtensionRequest(req, res, url, extensions, { host: HOST, port: boundPort })) return;

  // Allow-listed AHEAD of the blanket 405 below, rather than by weakening it.
  // Per-route method checks would be the more conventional shape, and are
  // rejected for the reason this repo rejects prose MUSTs: a check every future
  // route has to remember is a rule, while a default that refuses is a gate.
  // Two path-and-verb pairs slip past now rather than one; /api/board,
  // /api/fleet and /plan/* stay protected precisely as they are today.
  // THE WRITE ROUTES, AS ONE TABLE, SO THE GATE CANNOT BE FORGOTTEN.
  //
  // Allow-listed AHEAD of the blanket 405 below, rather than by weakening it.
  // Per-route method checks would be the more conventional shape, and are
  // rejected for the reason this repo rejects prose MUSTs: a check every future
  // route has to remember is a rule, while a default that refuses is a gate.
  // /api/board, /api/fleet and /plan/* stay protected precisely as they are.
  //
  // THE LOOPBACK BOUNDARY IS ENFORCED HERE, ONCE, FOR ALL OF THEM. `dispatch.ts`
  // has stated it since the first write route existed — "whoever reaches
  // localhost is sitting at the machine that owns the worktrees; that IS the
  // permission" — and until 2026-08-19 nothing enforced it: `HOST` was read once
  // above and never checked, so `HOST=0.0.0.0` published every write endpoint,
  // including the one that spawns detached agents, to every interface the
  // machine had.
  //
  // A TABLE RATHER THAN A LIST OF PATHS BESIDE A CHAIN OF `if`s, and the
  // difference is the whole point. This began as exactly that list, and within
  // hours `/api/idea` landed on the default branch as a sixth write route — it
  // merged cleanly, typechecked, and would have been the one ungated endpoint,
  // because a list beside the routes is itself a rule somebody has to remember.
  // Deriving BOTH the dispatch and the gate from one entry means a route that
  // exists is gated, and a route absent from the table is not reachable at all.
  // The shape is the claim, exactly as MARKDOWN_ROUTES above.
  //
  // No variable opens the gate on a non-loopback bind: a remote writer reaches a
  // loopback board through `tailscale serve` or an SSH tunnel — see write-gate.ts.
  const WRITE_ROUTES = [
    { path: '/api/approve', verb: 'approving', handle: handleApprove },
    // POST /api/needs-design — a Draft plan moves to Design. Detached, like
    // /api/approve; the bundle refuses under PLOT_UNATTENDED=1 on its own.
    { path: '/api/needs-design', verb: 'moving to design', handle: handleNeedsDesign },
    // POST /api/supersede — a Draft, Design or Approved plan is marked
    // Superseded by its successor. In-process and awaited: the answer carries
    // the booking's summary or the refusal's reason.
    { path: '/api/supersede', verb: 'superseding', handle: handleSupersede },
    // POST /api/story-status — a story's front-matter status moves. In-process
    // and awaited, like /api/supersede: the answer carries the booking's
    // summary or the refusal's reason.
    { path: '/api/story-status', verb: 'moving a story', handle: handleStoryStatus },
    // POST /api/release — cut a Delivered plan's `Released:` record.
    //
    // The same class of route as /api/approve, and the same binding: it runs
    // `plot-deliver.sh --release`, the script Plot ships, directly — never
    // through a configured command, since resolving the version from the
    // plan's merge commit is a fact the script reads and refuses on, not a
    // judgement a skill makes. No agent arm: unlike /api/deliver, there is no
    // partial-deliverable question here for an agent to answer.
    { path: '/api/release', verb: 'releasing', handle: handleRelease },
    // POST /api/release-approve — a release PR is approved with a passkey.
    //
    // The same class of route as /api/release. It verifies a user-verified
    // WebAuthn assertion bound to this (pr, sha) and calls `releaseApproveAt`
    // with the credential id as `personProof`; without an assertion it refuses
    // `person-unproven`, whatever this board's own PLOT_UNATTENDED reads.
    { path: '/api/release-approve', verb: 'approving a release', handle: handleReleaseApprove },
    // POST /api/release-finish — a person books a merged release's plans and
    // closes its sprint, by version. In-process and awaited, like
    // /api/supersede. No passkey: the finish writes one revertible commit.
    { path: '/api/release-finish', verb: 'finishing a release', handle: handleReleaseFinish },
    // POST /api/pr-hold and /api/pr-hold-lift — a person holds one PR until a
    // person lifts it. In-process and awaited. Every merge reads the file.
    { path: '/api/pr-hold', verb: 'holding a PR', handle: handlePrHold },
    { path: '/api/pr-hold-lift', verb: 'lifting a PR hold', handle: handlePrHoldLift },
    // POST /api/passkey/challenge and /api/passkey/register — the two halves of
    // the passkey the approval above needs. A challenge is single-use and
    // bound to one subject; registration keeps the first credential.
    { path: '/api/passkey/challenge', verb: 'asking for a passkey challenge', handle: handlePasskeyChallenge },
    { path: '/api/passkey/register', verb: 'registering a passkey', handle: handlePasskeyRegister },
    // POST /api/passkey/enrol — the single-use code that lets a declared
    // https:// origin register its own passkey. Issued only to a request from
    // http://localhost:<port> with no forwarding header.
    { path: '/api/passkey/enrol', verb: 'issuing a passkey enrolment code', handle: handlePasskeyEnrol },
    // POST /api/idea — an issue becomes a Draft plan.
    //
    // Allow-listed here beside the other three because it is the same class of
    // route: it spawns a process on this machine. It reuses their same-origin
    // guard and their bounded body reader rather than growing its own — see
    // idea.ts, where the reasoning those two carry is stated to apply here
    // unchanged.
    //
    // A DRAFT, NEVER MORE. The row this answers exists to ask *is this worth
    // planning*, and an endpoint that produced an approved plan would decide
    // that question instead of posing it. Nothing here reaches the tracker in
    // the other direction: no comment, no label, no close.
    { path: '/api/idea', verb: 'creating an idea', handle: handleIdea },
    // POST /api/story — a ticket becomes a story.
    //
    // The TWIN of /api/idea, and allow-listed here for its reason: it spawns a
    // plot agent (`/story-tracking`) that writes to this disk. It reuses that
    // route's same-origin guard, its bounded body reader, its `usableCommand`
    // sentinel and its issue read rather than growing its own.
    //
    // IT REPLACES A CATEGORICAL REFUSAL. *Create story* was offered and always
    // declined, on the ground that a story is *"a decision you make … not a
    // board click"* — which the skill it describes contradicts: it names its own
    // escape (one home → skip the home question) and its own override (an
    // explicit request beats triage), and it is run unattended several times a
    // day from the prompt. What is gone is the claim that no such route could
    // exist; the refusals that remain are CONDITIONAL and name their key.
    { path: '/api/story', verb: 'creating a story', handle: handleStory },
    // POST /api/story-plan — *Add plan* on a story card: a Draft plan inside it.
    //
    // The same class of route as /api/idea, with the same spawn path: the idea
    // agent in its own worktree. The body names a story by slug and nothing
    // else; the brief is built from that story's file on the default branch.
    { path: '/api/story-plan', verb: 'adding a plan to a story', handle: handleStoryPlan },
    // POST /api/interrogate — a Draft or Design plan is sent to /plot-panel.
    //
    // The same class of route as /api/idea and the same binding: it spawns
    // a plot agent. SLUG-scoped and Draft-and-Design-only, and it refuses while a panel for
    // the same plan is still running. It writes nothing to the plan: the skill
    // records the verdicts, `panel.md` and the `Rounds:` increment.
    { path: '/api/interrogate', verb: 'interrogating a plan', handle: handleInterrogate },
    // POST /api/deliver — a fully-merged plan is delivered.
    //
    // The same class of route as /api/reslice, and the same binding: with an
    // `Idea command` it spawns a plot agent (`/plot-deliver`) that flips a plan's
    // phase on this disk; with none it runs `plot-deliver.mjs` itself, and the
    // merge check is then the only check. It is
    // SLUG-scoped — it acts on the plan the Testing card already names — and it
    // asks the plan's own slices (through `plot-plan-meta.sh`, against the pulse
    // the board renders from) whether every non-deferred branch has merged before
    // spawning, because delivering a plan whose work is not done is the gate #350
    // kept.
    //
    // DELIVERY IS A DECISION, NOT THE MEASUREMENT. The board bumps a fully-merged
    // plan's card into Testing on its own — that is the measurement — but flips no
    // phase. This route is where a person makes the decision to deliver, and it
    // writes none of the transition itself: `/plot-deliver` re-verifies the merges
    // and moves the plan. This is the standing rule for board writes: reuse the
    // agent-spawn shape for a lifecycle act rather than inventing the transition.
    { path: '/api/deliver', verb: 'delivering a plan', handle: handleDeliver },
    // POST /api/implement — an approved plan is prepared for implementation.
    //
    // The same class of route as /api/deliver, and the same binding: it spawns a
    // plot agent (`/plot-implement`) on this disk. It is SLUG-scoped — it acts on
    // the plan the approved row names — and it is the entrance a person walks:
    // the staleness preflight, the branch, the hand-off brief, the `Started:`
    // record, prepared for ONE slice rather than fanned out. Dispatch (above, via
    // /api/dispatch) is the other start; the board offers both on the plan row
    // because which one applies is the operator's call, not the server's.
    //
    // Added here because the router dispatches from a TABLE and the loopback gate
    // is inherited by construction — see write-gate.ts and the note in
    // implement.ts for why one surviving per-handler copy would let the named
    // opt-in mean different things on different routes.
    { path: '/api/implement', verb: 'implementing a plan', handle: handleImplement },
    // POST /api/transition — apply a phase transition through the spokes' rules.
    //
    // Contains no phase logic: it runs the spoke's script and reports what the
    // script said, so a transition the spoke refuses is refused here with the
    // spoke's own reason. An API that could approve an unreviewed draft would be
    // a bypass of the lifecycle rather than an interface to it.
    { path: '/api/transition', verb: 'transitioning', handle: handleTransition },
    // The write routes of the active built-in extension parts, gated here like every other.
    ...partWriteRoutes,
  ];

  const writeRoute = WRITE_ROUTES.find((r) => r.path === url.pathname);
  if (writeRoute && req.method === 'POST') {
    if (refuseIfGated(res, HOST)) return;
    // `boundPort`, not the requested one: under PORT=0 they differ, and this
    // port is the same-origin allowlist for every route that changes state.
    void writeRoute.handle(req, res, { ...opts, host: HOST, port: boundPort }).catch((err) => {
      console.error(`Error ${writeRoute.verb}:`, err);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    });
    return;
  }

  if (req.method !== 'GET') {
    res.writeHead(405);
    res.end('Method Not Allowed');
    return;
  }

  if (url.pathname === '/api/events') {
    // A held-open stream: the subscription behind it is the process's one, not this request's.
    events.attach(req, res);
    return;
  }

  // The read routes of the active built-in extension parts.
  for (const part of serving) {
    if (await part.read(req, res, url)) return;
  }

  if (url.pathname === '/api/board') {
    try {
      const board = await boardAnswer(opts, estate, HOST, boundPort, url.searchParams.get('archived') === '1');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(board));
    } catch (err) {
      // The board depends on `bash` + Plot's helper scripts. If either is
      // missing we surface a clear error rather than silently forking a second
      // parser.
      console.error('Error building board:', err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    }
    return;
  }

  if (url.pathname === '/api/extensions') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ extensions: extensionListing(extensions) }));
    return;
  }


  if (url.pathname === '/api/release-view') {
    // The Planning tab's Release section asks this on its own, not through
    // `/api/board`: it reads git and the host, and `/api/board` starts no
    // process while fleetd serves its snapshot. `releaseViewReadingFor` holds
    // one reading for 60 s.
    try {
      const reading = await releaseViewReadingFor(opts, estate);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(reading));
    } catch (err) {
      console.error('Error reading the release view:', err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    }
    return;
  }

  if (url.pathname === '/api/issues/closed') {
    // REQUEST-DRIVEN, NEVER POLLED (plan line 141): the Discovery tab calls
    // this once on toggle-on and once on a page load with `?archived=1`
    // already set, never on the 30 s `/api/board` poll. The registered reader
    // owns the cache/backoff window and asks the tracker at most once per
    // window — this handler only shapes the HTTP response.
    try {
      const reading = await readIssuesClosed(opts);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(reading));
    } catch (err) {
      console.error('Error reading closed issues:', err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    }
    return;
  }


  // How the approve command's own words reach the card that asked for them.
  //
  // A separate READ because the POST cannot carry the answer: the command is
  // spawned detached and the 202 is written before it has finished — the same
  // constraint /api/dispatch documents. Start work resolves that by watching
  // the row move, which works because a dispatch CHANGES the board. A refused
  // approval changes nothing at all, so there is no row to watch and the reason
  // has to be fetched.
  //
  // A slug, validated by the same expression the POST uses — it is a filename
  // component here, and `../` must reach no log but the one it names.
  if (url.pathname.startsWith('/api/approve/')) {
    const slug = url.pathname.slice('/api/approve/'.length);
    res.writeHead(SLUG_RE.test(slug) ? 200 : 400, { 'Content-Type': 'application/json' });
    res.end(
      SLUG_RE.test(slug)
        ? JSON.stringify(approveStatus(opts, slug))
        : JSON.stringify({ error: 'slug must be a plan slug' }),
    );
    return;
  }

  // The registered credential, for the board's registration line.
  if (url.pathname === '/api/passkey') {
    await handlePasskeyState(req, res, { ...opts, port: boundPort });
    return;
  }

  // The read-it-back half of /api/release, the same shape /api/approve/<slug>
  // has and for the same reason: the POST answers 202 before the script has
  // finished, so the command's own last words are the only way to learn what
  // happened.
  if (url.pathname.startsWith('/api/release/')) {
    const slug = url.pathname.slice('/api/release/'.length);
    res.writeHead(SLUG_RE.test(slug) ? 200 : 400, { 'Content-Type': 'application/json' });
    res.end(
      SLUG_RE.test(slug)
        ? JSON.stringify(releaseStatus(opts, slug))
        : JSON.stringify({ error: 'slug must be a plan slug' }),
    );
    return;
  }

  // One issue's title, body and URL, for the ticket modal — `readIssue`, the same
  // read `/api/idea` plans from, asked per click and never on a timer. The
  // number is validated as one; a failed read answers 502 and never an empty body.
  if (url.pathname.startsWith('/api/issue/')) {
    const raw = url.pathname.slice('/api/issue/'.length);
    const number = Number(raw);
    if (!/^[0-9]{1,9}$/.test(raw) || !Number.isInteger(number) || number <= 0) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'number must be an issue number' }));
      return;
    }
    try {
      const issue = await readIssue(opts, number);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ...issue }));
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    }
    return;
  }

  // What happened to a creation somebody asked for — the same read-it-back
  // shape `/api/approve/<slug>` has, and for the same reason: a refused
  // creation moves no row, so there is nothing on the board to watch and the
  // command's own words are the only answer.
  //
  // An issue NUMBER, validated as one. It is a filename component here, and a
  // value that is not a number must reach no log but the one it names.
  if (url.pathname.startsWith('/api/idea/')) {
    const raw = url.pathname.slice('/api/idea/'.length);
    const number = Number(raw);
    const ok = /^[0-9]{1,9}$/.test(raw) && Number.isInteger(number) && number > 0;
    res.writeHead(ok ? 200 : 400, { 'Content-Type': 'application/json' });
    res.end(
      ok
        ? JSON.stringify(ideaStatus(opts, number))
        : JSON.stringify({ error: 'number must be an issue number' }),
    );
    return;
  }

  // What happened to a plan somebody asked for inside a story — slug-keyed,
  // validated by the story slug shape before it names a log.
  if (url.pathname.startsWith('/api/story-plan/')) {
    const slug = url.pathname.slice('/api/story-plan/'.length);
    const ok = STORY_SLUG_RE.test(slug);
    res.writeHead(ok ? 200 : 400, { 'Content-Type': 'application/json' });
    res.end(ok ? JSON.stringify(storyPlanStatus(opts, slug)) : JSON.stringify({ error: 'slug must be a story slug' }));
    return;
  }

  // What happened to a story somebody asked for — the same read-it-back shape
  // `/api/idea/<number>` has, and issue-keyed for the same reason: a story
  // creation moves NO row at all. An issue whose ticket became a plan disappears
  // from the inbox because the plan references it; a story carries no such
  // field, so the board has nothing to watch and the command's own words are the
  // only answer there is.
  //
  // An issue NUMBER, validated as one. It is a filename component here, and a
  // value that is not a number must reach no log but the one it names.
  if (url.pathname.startsWith('/api/story/')) {
    const raw = url.pathname.slice('/api/story/'.length);
    const number = Number(raw);
    const ok = /^[0-9]{1,9}$/.test(raw) && Number.isInteger(number) && number > 0;
    res.writeHead(ok ? 200 : 400, { 'Content-Type': 'application/json' });
    res.end(
      ok
        ? JSON.stringify(storyStatus(opts, number))
        : JSON.stringify({ error: 'number must be an issue number' }),
    );
    return;
  }

  // What happened to an interrogation somebody asked for — the same
  // read-it-back shape `/api/idea/<number>` has, slug-keyed. The Interrogate
  // button reads it to know whether a panel is already running for its plan,
  // and to surface a failure.
  if (url.pathname.startsWith('/api/interrogate/')) {
    const slug = url.pathname.slice('/api/interrogate/'.length);
    res.writeHead(SLUG_RE.test(slug) ? 200 : 400, { 'Content-Type': 'application/json' });
    res.end(
      SLUG_RE.test(slug)
        ? JSON.stringify(interrogateStatus(opts, slug))
        : JSON.stringify({ error: 'slug must be a plan slug' }),
    );
    return;
  }

  // What happened to a delivery somebody asked for — the same read-it-back shape
  // `/api/reslice/<slug>` has, slug-keyed. A delivery moves the card out of
  // Testing only once its phase flips, so the button watches this for the
  // command's own words on a refusal.
  if (url.pathname.startsWith('/api/deliver/')) {
    const slug = url.pathname.slice('/api/deliver/'.length);
    res.writeHead(SLUG_RE.test(slug) ? 200 : 400, { 'Content-Type': 'application/json' });
    res.end(
      SLUG_RE.test(slug)
        ? JSON.stringify(deliverStatus(opts, slug))
        : JSON.stringify({ error: 'slug must be a plan slug' }),
    );
    return;
  }

  // What happened to an implement somebody asked for — the same read-it-back
  // shape `/api/deliver/<slug>` has, slug-keyed. `/plot-implement` moves no
  // card (it prepares work rather than changing a plan's phase), so the button
  // has nothing to watch move and reads this for the command's own words —
  // whether it stopped on drift, or prepared a slice.
  if (url.pathname.startsWith('/api/implement/')) {
    const slug = url.pathname.slice('/api/implement/'.length);
    res.writeHead(SLUG_RE.test(slug) ? 200 : 400, { 'Content-Type': 'application/json' });
    res.end(
      SLUG_RE.test(slug)
        ? JSON.stringify(implementStatus(opts, slug))
        : JSON.stringify({ error: 'slug must be a plan slug' }),
    );
    return;
  }

  // `/plan/<file>` and `/story/<slug>` are ONE route with two allowlists.
  //
  // They were very nearly two, and the second copy would have been the
  // dangerous one. Traversal is the obvious attack and an allowlist-based
  // resolver is the obvious defence, so a fresh route gets that right; the
  // second attack is a single line and easy to miss — `decodeURIComponent`
  // THROWS a URIError on a malformed `%` escape, and an uncaught throw in a
  // request listener takes the whole single-process server down. One malformed
  // URL, no board. Sharing the handler means neither route can lose that.
  const markdownRoute = MARKDOWN_ROUTES.find((r) => url.pathname.startsWith(r.prefix));
  if (markdownRoute) {
    // The modal embeds the document with ?embed=1 to drop the back-to-board
    // titlebar; the plain new-tab / direct-URL view keeps it.
    const embed = url.searchParams.get('embed') === '1';
    try {
      // Decode INSIDE the try — see above. A bad request is a 400, never a
      // crash. The decoded name is resolved against the board's OWN collected
      // documents (plan basenames / story slugs), so traversal (`../`) cannot
      // escape the configured directory: it simply matches no entry and 404s.
      const name = decodeURIComponent(url.pathname.slice(markdownRoute.prefix.length));
      const html = await markdownRoute.render(opts, name, { embed, root: documentRootOf(url.pathname, embed) });
      if (html === null) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`${markdownRoute.label} not found`);
        return;
      }
      // Rendered markdown is static — no script should ever run. `marked` does
      // not sanitize raw HTML, so a document carrying <script> or inline
      // handlers would otherwise execute in the full-page view (the modal
      // iframe is sandboxed, but the direct page is not). CSP blocks that.
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "script-src 'none'",
      });
      res.end(html);
    } catch (err) {
      if (err instanceof URIError) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad request');
        return;
      }
      console.error(`Error rendering ${markdownRoute.label.toLowerCase()}:`, err);
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`Error rendering ${markdownRoute.label.toLowerCase()}`);
    }
    return;
  }

  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(clientHtml);
    return;
  }

  // The web app manifest and its icons, served from memory beside the page.
  const appAsset = appAssetAt(url.pathname, opts.repoRoot);
  if (appAsset) {
    res.writeHead(200, { 'Content-Type': appAsset.type });
    res.end(appAsset.body);
    return;
  }

  // The service worker, served from memory like the icons. `no-cache` makes
  // the browser ask the server on every update check.
  const worker = serviceWorkerAt(url.pathname, { version: BOARD_VERSION, repo: opts.repoRoot });
  if (worker) {
    res.writeHead(200, { 'Content-Type': worker.type, 'Cache-Control': worker.cacheControl });
    res.end(worker.body);
    return;
  }

  res.writeHead(404);
  res.end('Not Found');
}

/**
 * When this server was last asked for anything — seeded at launch, so a suite
 * that is slow to reach its first assertion is not mistaken for a hung one.
 * Read by {@link exitWhenIdle}; see `lifetime.ts` for why silence is the
 * question a parent-pid check cannot answer.
 */
let lastRequestAt = Date.now();

/**
 * The one request listener, shared by every bound family.
 *
 * Extracted from the single `createServer` call so the second listener is the
 * same server in every respect but its bind address. A second handler — even a
 * copy — would be a second place for a route to be added to, which is the shape
 * WRITE_ROUTES above exists to refuse.
 */
const serve = (req: http.IncomingMessage, res: http.ServerResponse): void => {
  lastRequestAt = Date.now();
  // THE REJECTION IS CAUGHT HERE, and it is not optional. `handleRequest` is
  // async now, so a throw past its own try/catch arrives as a rejected promise
  // rather than as an exception this callback would have propagated. An
  // unhandled rejection ends the process by default on Node — one bad request,
  // no board, which is the failure the URIError catch below was written to
  // prevent and would silently lose here.
  //
  // A response already begun is left alone: `writeHead` after `end` throws
  // again, so `headersSent` decides between answering and simply logging.
  handleRequest(req, res).catch((err) => {
    console.error('Unhandled error serving request:', err);
    if (res.headersSent) {
      res.end();
      return;
    }
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  });
};

/**
 * The FIRST listener — the one that owns the port and the EADDRINUSE contract.
 * The others are created in {@link bindNext} around the same {@link serve}.
 */
const server = http.createServer(serve);

/**
 * THE BIND ADDRESSES, IN ORDER, AND THE ORDER IS LOAD-BEARING.
 *
 * `HOST` names ONE address family. Measured on Node v24.4.1, 2026-09-12:
 * `listen(port, 'localhost')` binds `::1` alone, so a browser resolving
 * `localhost` to `127.0.0.1` gets `ECONNREFUSED` from a server that is up and
 * healthy. Observed on the operator's board 2026-09-11: `lsof` reported
 * `TCP [::1]:7777 (LISTEN)` while the page showed no contact for 18 polls.
 *
 * ONE PORT, TWO LISTENERS — not one listener on a wildcard. A port is taken
 * per-address rather than per-machine, so the second bind is not a conflict.
 * The wildcard is refused for the reason the WRITE_ROUTES comment records:
 * `HOST=0.0.0.0` once published every write endpoint, including the one that
 * spawns detached agents, to every interface the machine had. Binding both
 * loopback families reaches a browser on THIS machine; binding a wildcard
 * reaches the network.
 *
 * `listen(port)` with no host is the same trap arriving by omission — it binds
 * `::`, the IPv6 wildcard. It would also shut every write endpoint, since
 * `isLocalCaller` compares against exactly `localhost`, `127.0.0.1` and `::1`,
 * and `::` is in none of them: a board that serves `/api/board` correctly and
 * refuses all ten capabilities. Both addresses below are already in that set,
 * which keeps the write gate open BY CONSTRUCTION rather than by a second edit.
 *
 * Only a DEFAULT host is expanded. An operator who named `HOST` chose an
 * address, and quietly binding a second one would widen a surface they narrowed
 * — including the `0.0.0.0` path, which keeps whatever check it has.
 */
const BIND_ADDRESSES = process.env.HOST ? [HOST] : ['::1', '127.0.0.1'];

/**
 * The FIRST bind's failure IS the check.
 *
 * Asking beforehand whether the port is free would rebuild the very race this
 * server was changed to remove: between the answer and the `listen()` the port
 * belongs to nobody. `EADDRINUSE` is the OS answering the same question at the
 * only moment it cannot go stale — and a second `pnpm board` then names the
 * running one and exits 0 rather than dying with a stack trace that says a port
 * is taken without saying by what, or where to go instead.
 *
 * It reports and stops; it never kills the running board. Several worktrees run
 * side by side, and a `pnpm board` in one terminal shooting down another's is a
 * worse failure than the one being fixed.
 *
 * THIS HANDLER IS THE FIRST LISTENER'S ALONE, and that is the whole reason the
 * binds are sequential. `EADDRINUSE` means two different things now: on the
 * first bind another board owns this port, and on a LATER bind it cannot mean
 * that, because the first bind just succeeded — this board owns the port. One
 * handler over both would report a healthy board as "already running" and exit
 * it, which is a worse failure than the one being fixed. See `bindNext`.
 */
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`Plot board already running at http://localhost:${REQUESTED_PORT}`);
    process.exit(0);
  }
  throw err;
});

/**
 * Armed BEFORE `listen()`, not inside its callback: a server whose launcher
 * dies during startup is the same orphan as one whose launcher dies later, and
 * a gate that only covers the running server would leave the narrower case
 * open. Does nothing unless `PLOT_EXIT_WITH_PARENT` is set — see lifetime.ts
 * for why the gate is an explicit variable and not the ppid change itself.
 */
exitWithParent();

// A build interrupted by a signal or an exit leaves no stage directory behind.
removeStageDirsOnSignal();

/**
 * The second half of the same gate: a launcher that is ALIVE but hung leaves
 * `exitWithParent` satisfied forever. Measured 2026-08-31 — two vitest
 * processes asleep at 0 % CPU for 33 and 47 minutes, holding a board server
 * that dutifully checked its ppid every second and kept running.
 */
exitWhenIdle({ lastRequestAt: () => lastRequestAt });

/**
 * Binds one extra address and reports it, degrading rather than dying.
 *
 * ALWAYS `boundPort`, NEVER `REQUESTED_PORT`. Under `PORT=0` the request is the
 * literal 0, and asking for it again would have the OS assign a SECOND,
 * different port: the first family would work and the second would answer
 * somewhere nobody is looking. The assignment happens during the first
 * `listen`, which is why these are sequential rather than concurrent.
 *
 * A FAILURE HERE DEGRADES, IT DOES NOT DIE. The first bind has already
 * succeeded, so the board is up and serving; taking the process down would turn
 * a partial success into no board at all, which is worse than today's
 * behaviour. The unreachable family is NAMED rather than swallowed — a board
 * that silently serves one family is exactly the defect this change fixes, and
 * a fix whose own failure mode is silent would reintroduce it one level up.
 *
 * No `net` probe, deliberately: the failed bind is the check here too, and
 * `port.test.ts` greps this source to hold that shut.
 *
 * Passed into {@link bindNext} as its `listen`, which stays in `bind-chain.ts`
 * so a unit test can drive the chain with a fake one — no real sockets, no
 * real server.
 */
const listenExtra: BindListen = (address, port, cb) => {
  const extra = http.createServer(serve);
  extra.on('error', (err: NodeJS.ErrnoException) => {
    console.warn(
      `Plot board: could not also bind ${address}:${port} (${err.code ?? err.message}) — ` +
        `serving on ${BIND_ADDRESSES[0]} only, so a browser resolving to ${address} will not reach it`,
    );
    cb();
  });
  // `exitWithParent`/`exitWhenIdle` act via `process.exit`, so a server in this
  // process dies with it and needs no second registration. `unref` keeps that
  // true in the other direction: an extra listener must never be the thing
  // holding the process open after the first one closes, which is precisely the
  // orphaned-board defect those two gates exist to prevent.
  extra.unref();
  extra.listen(port, address, cb);
};

server.listen(REQUESTED_PORT, BIND_ADDRESSES[0], () => {
  // Read the port from the server rather than from the constant: with PORT=0
  // the OS assigned it during this very listen, and nothing else knows it.
  const addr = server.address();
  if (addr && typeof addr === 'object') boundPort = addr.port;
  // The ready line itself prints from `announceReady`, reached through
  // `bindNext`'s terminal case in `bind-chain.ts` — not here, even though
  // `boundPort` is first known here. See that module's comment for why: a
  // client reading the line here and connecting over IPv4 before the rest of
  // `BIND_ADDRESSES` finished binding got `ECONNREFUSED`.
  bindNext(BIND_ADDRESSES.slice(1), boundPort, listenExtra, {
    host: HOST,
    afterReady: () => probeAppKeysAtBoardStart(opts.repoRoot, opts.scriptsDir ?? null, console.warn),
    privateAddress: async () => {
      const address = await machineSystem(shellContext(opts.repoRoot)).privateAddress();
      return isAnswered(address) && address.value ? address.value : undefined;
    },
  });
});
