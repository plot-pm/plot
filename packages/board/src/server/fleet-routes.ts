import type http from 'node:http';
import { logMissNotFound } from '@plot-pm/domain';
import { fleetSnapshotArrived, issuesClosedReading, watchFleet } from './fleet.ts';
import { fleetState } from './controllers/fleet-state.ts';
// THE ONE ENTRY THAT REGISTERS THE SDK CONNECTOR: board roles on `Agent runner:
// sdk` start from this process, so only `board-server.mjs` carries the SDK.
import './sdk-runner.ts';
// Registers the lift a refused release approval runs on the person release hold.
import './release-hold-lift.ts';
// Registers the fleet's readings that the kept board code asks for.
import './fleet-readings.ts';
import { buildAttention } from './attention.ts';
import { dispatchLog, dispatchLogPath, handleDispatch } from './dispatch.ts';
import { isUnderAgentLogDir } from './agent-log.ts';
import { handleContinue } from './continue.ts';
import { handleRestart } from './restart.ts';
import { handleLooseDelete } from './loose-delete.ts';
import { handleClaim } from './claim.ts';
import { handleFleetSettings } from './fleet-settings.ts';
import { agentPanel } from './agent-panel.ts';
import { workerLog } from './worker-log.ts';
import { handleReleaseHold, handleReleaseHoldLift } from './release-hold-route.ts';
import { handleRouteDecide } from './route-decide-route.ts';
import { handleTicketPlanRetry } from './ticket-plan-retry-route.ts';
import { handleEditHold, handleEditHoldLift } from './edit-hold-route.ts';
import { handleAmend } from './amend.ts';
import { handleReslice, resliceStatus } from './reslice.ts';
import { handleDrop } from './drop.ts';
import { handleReleaseClaim } from './release-claim.ts';
import { startEventHub } from './channel-events.ts';
import { SLUG_RE } from './http.ts';
import {
  registerBuiltinExtension,
  registerIssuesClosedReader,
  type BuiltinContext,
  type BuiltinServing,
  type BuiltinWriteRoute,
} from './builtin-extensions.ts';

/**
 * The server half of the Delivery extension: its write routes, its read
 * routes, the channel's event hub and the fleet watcher.
 *
 * Importing this module registers the part under the extension id `delivery`.
 * The board entry activates it only where the loader loaded an extension with
 * that id, so a board with no Delivery extension serves none of these routes.
 * The board bundle imports this module ahead of `index.ts`
 * (`fleet-board-server.ts`), and `index.ts` imports none of it.
 */

/** The Delivery write routes. Each passes the board's loopback gate in `index.ts`. */
export const DELIVERY_WRITE_ROUTES: readonly BuiltinWriteRoute[] = [
  // POST /api/release-hold and /api/release-hold-lift — a person holds every
  // merge into the default branch while approving a release, or lifts it.
  // In-process and awaited. fleetd reads the file and never writes it.
  { path: '/api/release-hold', verb: 'holding merges for a release', handle: handleReleaseHold },
  { path: '/api/release-hold-lift', verb: 'lifting a release hold', handle: handleReleaseHoldLift },
  // POST /api/route-decide — a person accepts the ticket or sends the fixer
  // for a HIGH held as route-next-sprint. In-process and awaited. fleetd
  // reads the decision file and never writes it.
  { path: '/api/route-decide', verb: 'deciding a route', handle: handleRouteDecide },
  // POST /api/ticket-plan-retry — a person allows one more plan run for a
  // ticket whose run wrote no plan. In-process and awaited. fleetd's
  // ticket-plan pass reads the mark and spends it.
  { path: '/api/ticket-plan-retry', verb: 'retrying a ticket plan', handle: handleTicketPlanRetry },
  // POST /api/edit-hold and /api/edit-hold-lift — a person holds one branch
  // for a hand edit until a person lifts it; a lift also removes the
  // branch's amendment record. In-process and awaited.
  { path: '/api/edit-hold', verb: 'holding a branch for an edit', handle: handleEditHold },
  { path: '/api/edit-hold-lift', verb: 'lifting an edit hold', handle: handleEditHoldLift },
  // POST /api/continue — a NEW worker in an answered branch's worktree.
  //
  // Allow-listed here beside /api/dispatch and /api/approve because it is the
  // same class of route: it spawns a process on this machine. It reuses that
  // endpoint's same-origin guard and its bounded body reader rather than
  // growing its own — see continue.ts, where the reasoning those two carry is
  // stated to apply here unchanged.
  //
  // A CONTINUATION, NOT A REPLY. `claude -p` has no stdin after launch, so the
  // agent that asked the question is gone; this starts a new run in the same
  // worktree with the brief, the answer and what already landed. The route is
  // named for what it does rather than for what a reader might wish it did.
  { path: '/api/continue', verb: 'continuing', handle: handleContinue },
  // POST /api/restart — a NEW worker on a claimed branch whose worker is dead.
  // The same class of route as /api/continue, and the same guards; the rule is
  // `restartWorker`, asked in restart.ts through `restartBranch`.
  { path: '/api/restart', verb: 'restarting', handle: handleRestart },
  // POST /api/amend — a NEW agent on a slice whose PR is open, with a
  // person's instruction. The same class of route as /api/restart; the rule
  // is `amendTarget`, asked in amend.ts through `amendSlice`.
  { path: '/api/amend', verb: 'amending', handle: handleAmend },
  // POST /api/loose-delete — the remote ref of a branch no plan names and nobody works on,
  // pinned at refs/plot/reaped first. The rule is `looseDelete`, asked in loose-delete.ts.
  { path: '/api/loose-delete', verb: 'deleting a loose branch', handle: handleLooseDelete },
  { path: '/api/dispatch', verb: 'dispatching', handle: handleDispatch },
  // POST /api/reslice — a plan's tangled slice is sliced into one slice per branch.
  //
  // The same class of route as /api/interrogate, and the same binding: it
  // spawns a plot agent that writes to this disk. It is SLUG-scoped — it acts
  // on the plan the `unsliced-wave` row already names — and it asks the plan's
  // own slices (through `plot-plan-meta.sh`) whether one holds more than one
  // live branch before spawning, because reslicing is a repair for exactly the
  // shape the row reports.
  //
  // IT WRITES NONE OF THE SLICE ITSELF. `/plot-reslice` reads the branches,
  // proposes an order, and ASKS a person before rewriting `## Branches` — the
  // order is judgement the board cannot make. This is the standing rule for
  // board writes: reuse the agent-spawn shape for a judgement act rather than
  // inventing a lifecycle transition.
  { path: '/api/reslice', verb: 'slicing a plan', handle: handleReslice },
  // POST /api/claim — reserve one branch of a plan, and return what resulted.
  //
  // Wraps `plot-dispatch.sh --no-start`, which already claims by pushing a ref
  // whose tip is an empty commit: two claims diverge, the loser's push is
  // rejected as non-fast-forward, and git is the lock. The endpoint must not
  // replace that with server-side state, which would put a second source of
  // truth beside the repository.
  //
  // CLAIMING IS NOT DISPATCHING. `--no-start` reserves the branch and starts no
  // worker, which is what a caller that means to do the work itself wants;
  // a caller that wants a detached agent posts to /api/dispatch. The same split
  // /api/attention documents from the other side.
  { path: '/api/claim', verb: 'claiming', handle: handleClaim },
  // POST /api/fleet-controls — set the shared switch and cap, return the result.
  //
  // The ODD ONE OUT among these routes: it spawns no process and touches no
  // git. It writes one small JSON file under `.plot/state/`, the shared home
  // for the two section-header controls (auto-dispatch, parallel-agent cap).
  // It is allow-listed here anyway, and that is the point of the table rather
  // than an exception to it: every state-changing route inherits the loopback
  // gate by construction, so a control that decides whether a fleet runs is
  // gated exactly as the fleet's dispatch is — the binding is the permission
  // for both. It reuses /api/dispatch's same-origin guard and bounded body
  // reader rather than growing its own, the same discipline /api/claim keeps.
  //
  // A PARTIAL WRITE, returning STATE. The switch and the stepper post
  // independently; the body names only the field it changes, and the response
  // is the resulting controls — never a bare acknowledgement, the /api/claim
  // contract. This slice dispatches NOTHING: the switch records an intention
  // slice 3 reads, and turning it on here starts no agent.
  { path: '/api/fleet-controls', verb: 'setting fleet controls', handle: handleFleetSettings },
  // POST /api/registry/drop — remove a registry entry that is no longer running.
  //
  // The board's manual reconciliation: an agent whose manifest outlives its
  // process, or whose worktree was removed manually, can be dropped from the
  // registry so the WORKING section stops showing a row for it. It REFUSES to
  // drop a live worker — the registry is a record, not a killswitch.
  //
  // Added here because the router dispatches from a TABLE and the loopback gate
  // is inherited by construction — see write-gate.ts and the note in drop.ts
  // for why a surviving per-handler copy would let the named opt-in mean
  // different things on different routes.
  { path: '/api/registry/drop', verb: 'dropping agent', handle: handleDrop },
  // POST /api/release-claim — release a branch's claim: clear the manifests
  // naming it, delete its remote ref, detach its desk.
  //
  // A DIFFERENT ACT FROM /api/release above, which cuts a versioned release
  // through `plot-deliver.sh --release`. This runs `plot-dispatch.sh
  // --release`, the dispatcher's own claim-abandonment verb — unrelated
  // code, sharing only a word. It refuses a live agent or an open/merged PR
  // from the same readings `releaseClaim` (the domain decision) reads; the
  // script's other four refusals stay enforced in the shell it still calls.
  //
  // Synchronous, unlike the agent-spawning routes above: the adapter's
  // script call blocks rather than polling a log, so this answers once,
  // with no 202 and no background process.
  { path: '/api/release-claim', verb: 'releasing a claim', handle: handleReleaseClaim },
];

/**
 * Starts the channel's event hub and the fleet watcher, and returns the read
 * handler for the Delivery read routes.
 *
 * @param ctx - the board's options, estate, bound port, channel address and log.
 * @returns the read handler.
 */
export const startDelivery = (ctx: BuiltinContext): BuiltinServing => {
  const { opts, estate } = ctx;
  const events = startEventHub({
    address: ctx.channelAddress,
    log: ctx.log,
    // THE PULSE RUNS WHILE A STREAM IS ATTACHED. A shown tab is an attached
    // stream; with none, the board starts no process on its own, and a plain
    // request gets one cold read through `ensureCache`.
    onClients: (count) => watchFleet(opts, count),
    // A NEW SNAPSHOT GENERATION re-derives the view where the board serves from
    // it, and the hub then sends one event.
    onSnapshot: () => fleetSnapshotArrived(opts),
  });
  opts.channelLink = () => events.link();
  opts.channelSnapshot = () => ({ link: events.snapshotLink(), held: events.snapshot() });
  opts.channelFindings = () => events.findings();

  const read = async (req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> => {
    if (url.pathname === '/api/events') {
      // A held-open stream: `lastRequestAt` is touched at connect only, and the
      // subscription behind it is the process's one, not this request's.
      events.attach(req, res);
      return true;
    }

    if (url.pathname === '/api/fleet') {
      // Reads a cache the server refreshes on its pulse while a stream is
      // attached, or once per cold read otherwise — never runs the
      // scan inline. A 1.05 s synchronous scan on a 4 s poll would block this
      // single-threaded server roughly a quarter of the time.
      try {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        // MOCK, when explicitly asked: one row per kind, for looking at. It
        // REPLACES the payload rather than adding to it — a mock beside real rows
        // is indistinguishable from a real estate behaving oddly, and the first
        // confused reading would cost more than the aid saves.
        res.end(JSON.stringify({ ...(await fleetState({ opts, estate: estate.source })), snapshotChannel: events.snapshotLink() }));
      } catch (err) {
        console.error('Error building fleet:', err);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return true;
    }

    if (url.pathname === '/api/attention') {
      // Reads the same cache `/api/fleet` does, through `buildFleet` — never its
      // own scan, and never the raw pulse. Both halves of that matter: the cache
      // is what keeps a 1.05 s scan off this single-threaded server, and building
      // on the ROWS is what lets a caller audit these verdicts against
      // `/api/fleet` without running anything.
      //
      // A GET beside the other two reads, above the blanket 405 by virtue of
      // being one: this endpoint names candidates and reserves nothing. Claiming
      // is `/api/claim` and starting is `/api/dispatch`, both deliberately
      // separate — an agent asking what is available has not yet committed to
      // doing it, and conflating the two would make a survey a mutation.
      try {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(await buildAttention(opts)));
      } catch (err) {
        console.error('Error building attention:', err);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return true;
    }

    // A running worker's own console output, on demand.
    //
    // **Served here and pushed nowhere.** The pulse carries not one byte of this,
    // and that is the point of the slice rather than an optimisation: a 4 s poll
    // shipping every agent's console output to every open tab is a different
    // product, and one nobody asked for. The row offers the log; this answers when
    // a person asks.
    //
    // THE BRANCH IS THE PARAMETER, AND THE PATH IS NEVER ONE. A request naming a
    // file would be a read primitive aimed at the whole filesystem, dressed as a
    // board feature. `workerLog` resolves the branch against the worktrees the
    // PULSE reported and reads a constant filename inside the answer — so a branch
    // this machine does not hold is a 404 rather than a read attempt, and no
    // request text ever becomes a path segment.
    //
    // A QUERY parameter rather than a path segment, unlike `/api/approve/<slug>`
    // one route down. Branch names contain slashes — `feature/x` is the normal
    // case — so a path segment would either need encoding every caller must
    // remember or a greedy suffix match that cannot say where the branch ends.
    // `?branch=` carries the name whole and `URLSearchParams` has already decoded
    // it. The slug route stays as it is: a slug has no slashes to lose.
    if (url.pathname === '/api/worker-log') {
      const branch = url.searchParams.get('branch');
      if (!branch) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'branch is required' }));
        return true;
      }
      try {
        const log = workerLog(opts, branch);
        // 404 for `no-worktree`, `pulse-partial` and `no-pulse`, 200 for everything else the read can say.
        //
        // The split is between *this machine cannot answer for that branch* and
        // *here is the answer*, NOT between good and bad news. A worktree with no
        // log is a successful observation — the branch is here and no worker has
        // written — and a 404 would tell the client to stop asking about a row it
        // should keep offering. `reason` carries the three-way distinction in the
        // body, where a client can render each differently; the status code only
        // says whether this server had anything to look at.
        const status = !log.ok && logMissNotFound(log.reason) ? 404 : 200;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(log));
      } catch (err) {
        console.error('Error reading worker log:', err);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return true;
    }

    // GET /api/dispatch-log?slug=… — what the DISPATCHER did, on demand.
    //
    // The sibling of /api/worker-log, one file over: that reads the AGENT's
    // console (`.plot-worker.log` in the worktree), this reads the dispatcher's
    // own record (`plot-dispatch-<slug>.log` under the configured worktree root —
    // `agentLogDir` decides where, and this route asserts the answer rather than
    // naming it). The button used to hand this path back as a transient string in
    // a *no change — see log* message that expired the moment the row moved; the
    // durable home for it is the `Status` entry in the row's menu, which fetches
    // here.
    //
    // A SLUG, not a branch — the dispatcher log belongs to a plan, and its path is
    // knowable from the slug alone (`dispatchLogPath`), with no worktree to
    // resolve. Validated by the same `SLUG_RE` the POST uses, because the slug is
    // a filename component and `../` must reach no log but the one it names.
    //
    // TWO GUARDS, AND THEY ANSWER DIFFERENT QUESTIONS. The slug guard is
    // unchanged and directory-independent — it already excludes `../`, so moving
    // the logs did not weaken it. The path guard added beside it asserts the
    // RESOLVED path sits under `agentLogDir`, which is the invariant the resolver
    // now owns: a future caller could put a log outside that directory without
    // touching the slug at all, and this route serves these files to a browser.
    //
    // Always 200 for a well-formed slug: unlike /api/worker-log there is no
    // `no-worktree` answer here — the path exists to be read whether or not any
    // machine holds the branch — so `no-log` and `unreadable` both ride the body,
    // never the status code.
    if (url.pathname === '/api/dispatch-log') {
      const slug = url.searchParams.get('slug');
      if (!slug || !SLUG_RE.test(slug)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'slug must be a plan slug' }));
        return true;
      }
      if (!isUnderAgentLogDir(opts.repoRoot, dispatchLogPath(opts.repoRoot, slug))) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'resolved log path is outside the agent log directory' }));
        return true;
      }
      try {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(dispatchLog(opts, slug)));
      } catch (err) {
        console.error('Error reading dispatch log:', err);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return true;
    }

    // GET /api/agent-panel?branch=… — what one WORKING row can say about its agent.
    //
    // A SECOND on-demand route rather than new fields on the row, and the choice
    // is the slice's central one. The panel wants pid, uptime, worktree, command
    // and the transcript's model and context — per-agent facts that would
    // otherwise ride the 4 s pulse to every open tab whether or not anyone had a
    // panel open. `/api/worker-log` established the pattern for exactly this
    // reason and this follows it: the row asks, the server assembles.
    //
    // The branch is resolved against the worktrees the PULSE reported — the same
    // lookup-not-validator boundary `/api/worker-log` documents — so no request
    // text ever becomes a path segment, and a branch this machine does not hold
    // is an answer rather than a read attempt.
    if (url.pathname === '/api/agent-panel') {
      const branch = url.searchParams.get('branch');
      if (!branch) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'branch is required' }));
        return true;
      }
      try {
        const panel = await agentPanel(opts, branch);
        // 404 only for a branch this server cannot answer for, matching
        // /api/worker-log: the status says whether there was anything to look at,
        // and `reason` carries the distinction the client renders.
        res.writeHead(panel.ok ? 200 : 404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(panel));
      } catch (err) {
        console.error('Error building agent panel:', err);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return true;
    }

    // What happened to a reslice somebody asked for — the same read-it-back shape
    // `/api/interrogate/<slug>` has, slug-keyed. Because `/plot-reslice` asks
    // before it writes, a reslice may move no row at all, so the button watches
    // this for the command's own words on a refusal.
    if (url.pathname.startsWith('/api/reslice/')) {
      const slug = url.pathname.slice('/api/reslice/'.length);
      res.writeHead(SLUG_RE.test(slug) ? 200 : 400, { 'Content-Type': 'application/json' });
      res.end(
        SLUG_RE.test(slug)
          ? JSON.stringify(resliceStatus(opts, slug))
          : JSON.stringify({ error: 'slug must be a plan slug' }),
      );
      return true;
    }

    return false;
  };
  return { read };
};

registerBuiltinExtension('delivery', { writeRoutes: DELIVERY_WRITE_ROUTES, start: startDelivery });
registerIssuesClosedReader(issuesClosedReading);
