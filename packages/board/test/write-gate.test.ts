// The loopback boundary, as a gate rather than a sentence.
//
// The boundary was stated from the first write route and never enforced:
// `HOST` was read once in index.ts and never checked, so a board started with
// `HOST=0.0.0.0` published every write route — including ones that spawn
// detached agents — to every interface the machine had. The plan that licensed this wave
// asserted "loopback is the boundary and already in force", which held only
// while nobody set it.
//
// THE LOAD-BEARING ASSERTION IS THAT A REFUSED REQUEST RAN NOTHING. A 403 that
// arrives after the script already spawned is not a gate; it is a slow apology.
// Every other assertion here can pass while the side effect still happened.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ARTIFACT,
  startServer,
  makeRepo,
  makeStubScripts,
  writeApproveCommand,
  request,
  rmTree,
  type RunningServer,
} from './helpers.ts';

const DRAFT = `# Ship the widget
## Status
- **Phase:** Draft
- **Type:** feature
`;

/**
 * Every route that changes state. The gate is asserted over the WHOLE set, and
 * that is the point of the test rather than thoroughness for its own sake: the
 * brief's rule is that a gate covering two of five is not a boundary, and a
 * per-endpoint test would pass for the two somebody remembered.
 */
const WRITE_ROUTES = [
  { path: '/api/approve', body: { slug: 'ship-the-widget' } },
  // Landed on the default branch while this gate was being written, and is the
  // reason the router dispatches from a TABLE rather than from a list of paths
  // beside a chain of `if`s: as a list, this route merged cleanly, typechecked,
  // and was the one ungated write endpoint. A test that enumerates the routes
  // by hand has the same weakness, so the assertion below that this list
  // matches the server's own table is not a formality.
  { path: '/api/idea', body: { number: 1 } },
  // Create story spawns a plot agent (`/story-tracking`) that writes a story
  // directory to this disk — the same class of write as /api/idea, and gated by
  // the same loopback boundary. Added here because the router dispatches from a
  // TABLE and this test reads that table back out of the artifact: a write route
  // absent from this list fails the coverage assertion below.
  { path: '/api/story', body: { number: 1 } },
  // Add plan spawns the idea agent inside a story — the same class of write as
  // /api/idea, and gated by the same loopback boundary.
  { path: '/api/story-plan', body: { slug: 'a-story' } },
  // Interrogate spawns a plot agent (/plot-panel) on a Draft plan — the same
  // class of write as /api/idea, and gated by the same loopback boundary.
  { path: '/api/interrogate', body: { slug: 'ship-the-widget' } },
  // Deliver spawns a plot agent that flips a fully-merged plan's phase on this
  // disk — the same class of write as /api/interrogate, and gated by the same
  // loopback boundary. Added here because the router dispatches from a TABLE and
  // this test reads that table back out of the artifact: a write route absent
  // from this list fails the coverage assertion below.
  { path: '/api/deliver', body: { slug: 'ship-the-widget' } },
  // Release runs plot-deliver.sh --release directly — the mechanical half of
  // cutting a Delivered plan's `Released:` record, gated by the same loopback
  // boundary. Added here for the same reason /api/deliver is: the router
  // dispatches from a TABLE and this test reads that table back out of the
  // artifact.
  { path: '/api/release', body: { slug: 'ship-the-widget', version: '1.2.3' } },
  // Implement spawns a plot agent that prepares an approved plan on this disk —
  // the same class of write as /api/deliver, and gated by the same loopback
  // boundary. Added here because the router dispatches from a TABLE and this
  // test reads that table back out of the artifact: a write route absent from
  // this list fails the coverage assertion below.
  { path: '/api/implement', body: { slug: 'ship-the-widget' } },
  { path: '/api/transition', body: { slug: 'ship-the-widget', transition: 'approve' } },
  // Needs design moves a Draft plan to Design: it writes `State:` and pushes, so it
  // is gated by the same loopback boundary as /api/approve.
  { path: '/api/needs-design', body: { slug: 'ship-the-widget' } },
  // Supersede marks a plan Superseded and pushes, so it is gated by the same
  // loopback boundary as /api/needs-design.
  { path: '/api/supersede', body: { slug: 'ship-the-widget', by: 'another-plan' } },
  // Story-status moves a story's front-matter status and pushes, so it is
  // gated by the same loopback boundary as /api/supersede.
  { path: '/api/story-status', body: { slug: 'a-story', status: 'active' } },
  // Release-finish books a merged release's plans, closes its sprint, and
  // pushes one commit, so it is gated by the same loopback boundary as
  // /api/supersede.
  { path: '/api/release-finish', body: { version: '1.2.3' } },
  // Release-approve approves a release PR on a verified passkey assertion, and
  // the two passkey routes issue its challenge and register its credential. A
  // passkey binds to `localhost`, so none of the three may answer a request
  // that arrives off loopback.
  { path: '/api/release-approve', body: { pr: 1, sha: 'abcdef1' } },
  { path: '/api/passkey/challenge', body: { action: 'release-approve', pr: 1, sha: 'abcdef1' } },
  { path: '/api/passkey/register', body: { credentialId: 'x', publicKey: 'y', alg: -7 } },
  // The enrolment route issues the code a declared https:// origin needs to
  // register its own passkey, so it may answer only the board's own machine.
  { path: '/api/passkey/enrol', body: { origin: 'https://zio.taile33394.ts.net' } },
  // The remove route deletes a declared origin's stored passkey, so it may
  // answer only the board's own machine.
  { path: '/api/passkey/remove', body: { origin: 'https://zio.taile33394.ts.net' } },
  // A PR hold and its lift write a person's act to one PR's hold record,
  // which every merge of that PR reads.
  { path: '/api/pr-hold', body: { pr: 1, reason: 'x' } },
  { path: '/api/pr-hold-lift', body: { pr: 1 } },
];

/** Give a spawn that should NOT have happened time to leave its mark. */
const settle = async (ms = 400) => {
  await new Promise((r) => setTimeout(r, ms));
};

/** POST /api/approve for the fixture plan, with the given extra headers. */
const approve = (port: number, headers: Record<string, string> = {}) =>
  request(port, {
    method: 'POST',
    path: '/api/approve',
    headers: { 'sec-fetch-site': 'same-origin', ...headers },
    body: JSON.stringify({ slug: 'ship-the-widget' }),
  });

describe('the write gate: bound off loopback, the write endpoints refuse', () => {
  let tmp: string, server: RunningServer, stub: { dir: any; cleanup: any; }, ran: { runs: () => string[]; };

  before(async () => {
    tmp = makeRepo({ plans: [{ name: '2026-08-16-ship-the-widget.md', content: DRAFT }] });
    // Configured so that a request the gate let through would spawn: the
    // assertion below that nothing ran is then a statement about the gate.
    ran = writeApproveCommand(tmp);
    stub = makeStubScripts();
    // 0.0.0.0 is the case this gate exists for: the wildcard bind is what the
    // fleet user test uses to read the board over Tailscale, and it is exactly
    // what makes "sitting at this machine" stop being true.
    server = await startServer(tmp, { HOST: '0.0.0.0', PLOT_SCRIPTS_DIR: stub.dir });
  });

  after(async () => {
    await server?.stop();
    stub?.cleanup();
    if (tmp) rmTree(tmp);
  });

  for (const route of WRITE_ROUTES) {
    it(`refuses POST ${route.path} with 403`, async () => {
      const res = await request(server.port, {
        method: 'POST',
        path: route.path,
        headers: { 'sec-fetch-site': 'same-origin' },
        body: JSON.stringify(route.body),
      });
      assert.equal(res.status, 403, `${route.path} should refuse off loopback`);
    });
  }

  it('says WHY it refused and WHAT to pass — a bare 403 sends the reader to the source', async () => {
    const res = await approve(server.port);
    const { error } = JSON.parse(res.body);
    // The things a developer who bound to 0.0.0.0 on purpose needs: what the
    // server is bound to, that the binding is the cause, and the two routes
    // that keep the board on loopback. No variable opens the gate, so none is
    // named. Asserted as content rather than as an exact sentence so the
    // wording can improve without breaking the test.
    assert.match(error, /0\.0\.0\.0/, 'names the binding it refused for');
    assert.match(error, /loopback/, 'names the boundary');
    assert.match(error, /tailscale serve/, 'names the tailscale route');
    assert.match(error, /PLOT_BOARD_ORIGINS/, 'names the variable that admits the served origin');
    assert.match(error, /ssh -L <port>:localhost:<port> <machine>/, 'names the SSH tunnel');
    assert.doesNotMatch(error, /PLOT_BOARD_ALLOW_REMOTE_WRITES/, 'names no removed variable that is not set');
  });

  it('ran NOTHING — the refusal precedes the spawn, which is what makes it a gate', async () => {
    await settle();
    assert.deepEqual(ran.runs(), [], 'a refused request must not have spawned the approve command');
  });

  it('covers EVERY write route the server has — this list cannot silently drift', async () => {
    // THE ASSERTION THAT KEEPS THE OTHERS HONEST. Each case above proves one
    // named route refuses; none of them notices a SEVENTH route added later.
    // The artifact carries the router's own table, so the routes are read back
    // out of it and compared with what this file exercises. A new write
    // endpoint fails here until it is covered, which is the only version of
    // "the gate covers all of them" that survives someone else's merge.
    const artifact = fs.readFileSync(ARTIFACT, 'utf8');
    const declared = [...artifact.matchAll(/path:\s*"(\/api\/[a-z/-]+)",\s*verb:/g)].map((m) => m[1]);
    assert.ok(declared.length > 0, 'the router table should be readable in the artifact');
    assert.deepEqual(
      [...declared].sort(),
      WRITE_ROUTES.map((r) => r.path).sort(),
      'every route in the server\'s write table must be exercised by this file',
    );
  });

  it('still serves the READ endpoints — the gate covers writes, not the board', async () => {
    // A phone reading this board over Tailscale is the workflow the gate must
    // not break. Refusing reads too would be a bigger change than the boundary
    // asks for, and would make the board useless for the case it was bound
    // wide FOR.
    const res = await request(server.port, { path: '/api/board' });
    assert.equal(res.status, 200, '/api/board must still be served');
  });
});

describe('the write gate: the removed opt-in opens nothing', () => {
  let tmp: string, server: RunningServer, stub: { dir: any; cleanup: any; }, ran: { runs: () => string[]; };

  before(async () => {
    tmp = makeRepo({ plans: [{ name: '2026-08-16-ship-the-widget.md', content: DRAFT }] });
    // Configured so that a request the gate let through would spawn: the
    // assertion below that nothing ran is then a statement about the gate.
    ran = writeApproveCommand(tmp);
    stub = makeStubScripts();
    // Until issue #3311 this variable opened every write route on any bind,
    // and `curl` from any machine that reached the address could start agents.
    server = await startServer(tmp, {
      HOST: '0.0.0.0',
      PLOT_SCRIPTS_DIR: stub.dir,
      PLOT_BOARD_ALLOW_REMOTE_WRITES: 'i-understand',
    });
  });

  after(async () => {
    await server?.stop();
    stub?.cleanup();
    if (tmp) rmTree(tmp);
  });

  it('refuses POST /api/approve with 403, says the variable no longer opens it, and runs nothing', async () => {
    const res = await request(server.port, {
      method: 'POST',
      path: '/api/approve',
      body: JSON.stringify({ slug: 'ship-the-widget' }),
    });
    assert.equal(res.status, 403, 'the removed opt-in must not open the gate');
    const { error } = JSON.parse(res.body);
    assert.match(error, /PLOT_BOARD_ALLOW_REMOTE_WRITES is set, and it no longer opens/);
    await settle();
    assert.deepEqual(ran.runs(), [], 'a refused request must not have spawned the approve command');
  });
});

describe('the write gate: a loopback board admits the origin PLOT_BOARD_ORIGINS declares', () => {
  const SERVED = 'https://machine.tailnet.ts.net';
  let tmp: string, server: RunningServer, stub: { dir: any; cleanup: any; };

  before(async () => {
    tmp = makeRepo({ plans: [{ name: '2026-08-16-ship-the-widget.md', content: DRAFT }] });
    writeApproveCommand(tmp);
    stub = makeStubScripts();
    // The operator's setup: the board stays on loopback, `tailscale serve`
    // proxies to it, and PLOT_BOARD_ORIGINS admits the served origin. It
    // needs no opt-in.
    server = await startServer(tmp, { PLOT_SCRIPTS_DIR: stub.dir, PLOT_BOARD_ORIGINS: SERVED });
  });

  after(async () => {
    await server?.stop();
    stub?.cleanup();
    if (tmp) rmTree(tmp);
  });

  it('refuses POST /api/approve from an undeclared origin', async () => {
    const res = await approve(server.port, { origin: 'https://other.tailnet.ts.net' });
    assert.equal(res.status, 403);
  });

  it('serves POST /api/approve from the declared origin', async () => {
    const res = await approve(server.port, { origin: SERVED });
    assert.equal(res.status, 202, 'the tailscale serve route must still write');
  });
});

describe('the write gate: loopback serves, as it always did', () => {
  let tmp: string, server: RunningServer, stub: { dir: any; cleanup: any; };

  before(async () => {
    tmp = makeRepo({ plans: [{ name: '2026-08-16-ship-the-widget.md', content: DRAFT }] });
    writeApproveCommand(tmp);
    stub = makeStubScripts();
    // The default binding. This suite is the regression guard for the gate
    // itself: a boundary that also refused the normal case would be caught
    // here rather than by a person whose board stopped working.
    server = await startServer(tmp, { PLOT_SCRIPTS_DIR: stub.dir });
  });

  after(async () => {
    await server?.stop();
    stub?.cleanup();
    if (tmp) rmTree(tmp);
  });

  it('serves /api/approve on the default loopback binding', async () => {
    const res = await approve(server.port);
    assert.equal(res.status, 202);
  });

  it('the transition path is not readable, and the blanket 405 is not weakened', async () => {
    // THE VERB IS WHAT IS ALLOW-LISTED, and this route must behave exactly as
    // /api/approve already does — the contract approve.test.ts pins. A GET is
    // not a 405: it passes the method check by BEING a GET and then matches no
    // read route, so it falls through to the 404 default. Every other verb
    // meets the blanket 405.
    //
    // Both halves are asserted because the risk is that a new route weakens the
    // default rather than sitting ahead of it. Neither answers 200, which is
    // the property that actually matters: transitioning is never reachable by
    // a read.
    const p = '/api/transition';
    const get = await request(server.port, { path: p });
    assert.equal(get.status, 404, `GET ${p} falls through to the 404 default`);
    for (const method of ['PUT', 'DELETE', 'PATCH']) {
      const res = await request(server.port, { method, path: p });
      assert.equal(res.status, 405, `${method} ${p} meets the blanket 405`);
    }
  });
});
