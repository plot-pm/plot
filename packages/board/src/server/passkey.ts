import fs from 'node:fs';
import http from 'node:http';
import { passkeyFile } from '@plot-pm/domain/adapters/passkey/passkey-file';
import { COSE_ES256, LOCAL_RP_ID, type PasskeyCredential, type PasskeyStore } from '@plot-pm/domain/entities/passkey';
import type { Passkey, PasskeyAssertion } from '@plot-pm/domain/ports/passkey';
import { enrolmentFromLocal, passkeyOrigins, passkeySiteOf, type PasskeySite } from '@plot-pm/domain/rules/passkey-origin';
import { passkeyOriginReason } from '@plot-pm/domain/rules/passkey-settings';
import { callerOf, type Caller } from '@plot-pm/domain/workflows/decision';
import { agentLogPath } from './agent-log.ts';
import { recordActionReceipt } from './action-receipt.ts';
import type { BuildBoardOptions } from './board.ts';
import { declaredOrigins, isSameOrigin, readJsonBody } from './http.ts';
import { handMergePortsFor } from './entry/hand-merge-ports.ts';
import { finishContextFor } from './entry/release-finish-ports.ts';
import { finishRelease, recordedOutcome, type FinishContext } from './entry/release-finish.ts';
import { prRecordKey } from '@plot-pm/domain/entities/release-finish-record';
import { releaseApproveAt, type ReleaseApproveResult } from './entry/release-approve.ts';
import { boardChallenges, boardEnrolments, CHALLENGE_TTL_MS, type ChallengeStore } from './passkey-challenges.ts';
import { forgetReleaseView } from './release-view-reading.ts';

/** The relying party id of `http://localhost:<port>`. An IP address is not a valid one, so the board is opened as `localhost`. */
export const RP_ID = LOCAL_RP_ID;

/** The options every passkey route takes. */
export interface PasskeyRouteOptions extends BuildBoardOptions {
  host: string;
  port: number;
}

/** What a route takes from outside itself; a test replaces each. */
export interface PasskeyDeps {
  /** The credential store; the file under `.plot/state/` where absent. */
  passkey?: Passkey;
  /** The challenges issued; the board process's own where absent. */
  challenges?: ChallengeStore;
  /** The enrolment codes issued; the board process's own where absent. */
  enrolments?: ChallengeStore;
  /** The origins `PLOT_BOARD_ORIGINS` declares; read from the environment where absent. */
  declared?: readonly string[];
  /** The clock, in epoch milliseconds. */
  now?: () => number;
  /** Starts the finish after a merge; the real finish where absent. */
  finish?: (opts: BuildBoardOptions, pr: number) => void;
  /** Approves and merges; `releaseApproveAt` over the person's merge ports where absent. */
  approve?: (pr: number, sha: string, proof: { credentialId: string } | 'none') => Promise<ReleaseApproveResult>;
  /** Lifts the hold the click took on a refusal; the registered lift where absent. */
  liftHold?: ReleaseApproveLift;
}

/**
 * Lifts the person release hold on `sha` that the "Approve release" click took.
 *
 * @param opts - the board options of the route.
 * @param sha - the release PR head the click held.
 * @param caller - who is asking.
 */
export type ReleaseApproveLift = (opts: BuildBoardOptions, sha: string, caller: Caller) => Promise<void>;

let registeredLift: ReleaseApproveLift | null = null;

/**
 * Records the lift `POST /api/release-approve` runs on a refusal. The module
 * that serves the person release hold registers it; with none registered a
 * refusal lifts nothing.
 *
 * @param lift - the lift; null removes the registered one.
 */
export const registerReleaseApproveLift = (lift: ReleaseApproveLift | null): void => {
  registeredLift = lift;
};

/** Why a passkey step refused. */
export type PasskeyRefusal = 'passkey-unregistered' | 'passkey-refused' | 'challenge-expired';

/** The declared origins a route reads: the dependency's, else the environment's. */
const declaredOf = (deps: PasskeyDeps): readonly string[] => deps.declared ?? declaredOrigins();

/** The site of `http://localhost:<port>`, the one a request with no `Origin` header is verified on. */
export const localSite = (port: number): PasskeySite => ({ rpId: RP_ID, origin: `http://localhost:${port}` });

/** The binding an enrolment code carries: the one declared origin it lets register. */
export const enrolmentBinding = (origin: string): string => `passkey-enrol:${origin}`;

/** The subject a challenge approves. */
export type PasskeyAction =
  | { action: 'release-approve'; pr: number; sha: string }
  | { action: 'release'; slug: string }
  | { action: 'restart'; branch: string }
  | { action: 'passkey-replace' };

/**
 * The string a challenge is bound to.
 *
 * @param what - the subject the assertion approves.
 * @returns a key; two subjects share one only where they are the same approval.
 */
export const bindingOf = (what: PasskeyAction): string => {
  switch (what.action) {
    case 'release-approve': return `release-approve:${what.pr}:${what.sha.toLowerCase()}`;
    case 'release': return `release:${what.slug}`;
    case 'restart': return `restart:${what.branch}`;
    case 'passkey-replace': return 'passkey-replace';
  }
};

/** What {@link verifyBound} answers. */
export type Verified =
  | { ok: true; credentialId: string }
  | { ok: false; reason: PasskeyRefusal; detail: string };

const field = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length < 8192;

/**
 * Reads an assertion off a request body.
 *
 * @param raw - the body's `assertion` member.
 * @returns the assertion, or null where a field is missing or not a string.
 */
export const assertionOf = (raw: unknown): PasskeyAssertion | null => {
  if (typeof raw !== 'object' || raw === null) return null;
  const a = raw as Record<string, unknown>;
  if (!field(a.credentialId) || !field(a.authenticatorData) || !field(a.clientDataJSON) || !field(a.signature)) return null;
  return { credentialId: a.credentialId, authenticatorData: a.authenticatorData, clientDataJSON: a.clientDataJSON, signature: a.signature };
};

/**
 * Spends the assertion's challenge for one subject and verifies the assertion.
 *
 * The challenge is spent first and whatever the verdict, so a replayed or
 * failed assertion cannot be tried again on the same challenge.
 *
 * @param assertion - the browser's assertion.
 * @param what - the subject the person approves.
 * @param opts - the board's options; `site` is the request's origin and RP id, `http://localhost:<port>`
 * where absent.
 * @param deps - the store, challenges and clock.
 * @returns the verified credential id, or the refusal naming why. A credential registered for
 * another RP id or origin than `site` refuses its `origin` check.
 */
export const verifyBound = async (
  assertion: PasskeyAssertion,
  what: PasskeyAction,
  opts: { port: number; repoRoot: string; site?: PasskeySite },
  deps: PasskeyDeps = {},
): Promise<Verified> => {
  const store = deps.passkey ?? passkeyFile(opts.repoRoot);
  let challenge = '';
  try {
    const client = JSON.parse(Buffer.from(assertion.clientDataJSON, 'base64url').toString('utf8')) as { challenge?: unknown };
    challenge = typeof client.challenge === 'string' ? client.challenge : '';
  } catch {
    return { ok: false, reason: 'passkey-refused', detail: 'the assertion failed the malformed check.' };
  }
  if ((deps.challenges ?? boardChallenges).consume(challenge, bindingOf(what)) !== 'ok') {
    return { ok: false, reason: 'challenge-expired', detail: `the challenge is unknown, spent, bound to another subject or older than ${CHALLENGE_TTL_MS / 1000} s. Ask for a new one.` };
  }
  const site = opts.site ?? localSite(opts.port);
  const out = await store.verify(assertion, { challenge, origin: site.origin, rpId: site.rpId });
  if (!out.ok) return { ok: false, reason: 'passkey-refused', detail: 'the credential store could not be read.' };
  if (out.value.kind === 'unregistered') {
    return { ok: false, reason: 'passkey-unregistered', detail: `no passkey is registered for ${site.origin}. Register one there first.` };
  }
  if (out.value.kind === 'refused') {
    return { ok: false, reason: 'passkey-refused', detail: `the assertion failed the ${out.value.check} check.` };
  }
  return { ok: true, credentialId: out.value.credentialId };
};

const respond = (res: http.ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

const readBody = async (req: http.IncomingMessage, res: http.ServerResponse, port: number): Promise<Record<string, unknown> | null> => {
  if (!isSameOrigin(req, port)) {
    respond(res, 403, { error: 'cross-origin request refused' });
    return null;
  }
  try {
    const body = await readJsonBody(req, 16384);
    return typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  } catch (err) {
    respond(res, 400, { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
};

/**
 * The passkey site of a request, or `origin-not-local` where its origin carries no passkey.
 *
 * A request with no `Origin` header reads as `http://localhost:<port>`. Called after `readBody`'s
 * same-origin check and before any challenge is issued or spent.
 *
 * @returns the site; `null` where the route refused and answered.
 */
const siteOrRefuse = (req: http.IncomingMessage, res: http.ServerResponse, port: number, deps: PasskeyDeps): PasskeySite | null => {
  const origin = req.headers.origin;
  if (typeof origin !== 'string') return localSite(port);
  const declared = declaredOf(deps);
  const site = passkeySiteOf(origin, port, declared);
  if (site !== null) return site;
  const reason = passkeyOriginReason(origin, port, passkeyOrigins(declared)) ?? `${origin} carries no passkey`;
  respond(res, 403, { ok: false, approved: false, reason: 'origin-not-local', detail: reason });
  return null;
};

/**
 * Reads the optional assertion on `/api/release` and `/api/restart`.
 *
 * @param body - the request body.
 * @param what - the subject the route acts on.
 * @param opts - the board's options.
 * @param deps - the store, challenges and clock.
 * @returns `none` where the body carries no assertion; otherwise the verdict.
 */
export const optionalProof = async (
  body: unknown,
  what: PasskeyAction,
  opts: { port: number; repoRoot: string; site?: PasskeySite },
  deps: PasskeyDeps = {},
): Promise<{ kind: 'none' } | { kind: 'verified'; credentialId: string } | { kind: 'refused'; reason: PasskeyRefusal; detail: string }> => {
  const raw = (body as { assertion?: unknown } | null)?.assertion;
  if (raw === undefined) return { kind: 'none' };
  const assertion = assertionOf(raw);
  if (assertion === null) return { kind: 'refused', reason: 'passkey-refused', detail: 'the assertion failed the malformed check.' };
  const out = await verifyBound(assertion, what, opts, deps);
  return out.ok ? { kind: 'verified', credentialId: out.credentialId } : { kind: 'refused', reason: out.reason, detail: out.detail };
};

/**
 * The credential stored for one declared origin: the entry of its host, where that entry names this
 * origin or none.
 */
const storedFor = (store: PasskeyStore | null, origin: string): PasskeyCredential | undefined => {
  const entry = store?.credentials[new URL(origin).hostname];
  return entry !== undefined && (entry.origin === undefined || entry.origin === origin) ? entry : undefined;
};

/**
 * `GET /api/passkey?origin=<origin>` — the credential registered for that origin, the board's port and
 * the declared origins that carry a passkey, for the registration line and the origin reason.
 *
 * An absent `origin` parameter asks for `http://localhost:<port>`. An origin that carries no passkey
 * answers `rpId: null` and `registered: false`. `registeredOrigins` names the declared origins that hold
 * a stored credential. A store that does not read answers 500.
 */
export const handlePasskeyState = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: BuildBoardOptions & { port: number },
  deps: PasskeyDeps = {},
): Promise<void> => {
  const held = await (deps.passkey ?? passkeyFile(opts.repoRoot)).read();
  if (!held.ok) return respond(res, 500, { error: 'the credential store could not be read' });
  const declared = declaredOf(deps);
  const asked = new URL(req.url ?? '/', 'http://localhost').searchParams.get('origin');
  const site = asked === null ? localSite(opts.port) : passkeySiteOf(asked, opts.port, declared);
  const origins = passkeyOrigins(declared);
  const entry = site === null ? undefined : held.value?.credentials[site.rpId];
  const registeredOrigins = origins.filter((o) => storedFor(held.value, o) !== undefined);
  respond(res, 200, entry === undefined
    ? { registered: false, rpId: site?.rpId ?? null, port: opts.port, origins, registeredOrigins }
    : { registered: true, rpId: site!.rpId, port: opts.port, origins, registeredOrigins, credentialId: entry.credentialId, registeredAt: entry.registeredAt });
};

/** `POST /api/passkey/challenge` — issues a challenge bound to the subject in the body. */
export const handlePasskeyChallenge = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: PasskeyRouteOptions,
  deps: PasskeyDeps = {},
): Promise<void> => {
  const body = await readBody(req, res, opts.port);
  if (body === null) return;
  const site = siteOrRefuse(req, res, opts.port, deps);
  if (site === null) return;
  let what: PasskeyAction | null = null;
  if (body.action === 'release-approve' && typeof body.pr === 'number' && Number.isInteger(body.pr) && typeof body.sha === 'string' && /^[0-9a-f]{7,40}$/i.test(body.sha)) {
    what = { action: 'release-approve', pr: body.pr, sha: body.sha };
  } else if (body.action === 'release' && typeof body.slug === 'string' && body.slug !== '') {
    what = { action: 'release', slug: body.slug };
  } else if (body.action === 'restart' && typeof body.branch === 'string' && body.branch !== '') {
    what = { action: 'restart', branch: body.branch };
  } else if (body.action === 'passkey-replace') {
    what = { action: 'passkey-replace' };
  }
  if (what === null) return respond(res, 400, { error: 'action must be release-approve with pr and sha, release with slug, restart with branch, or passkey-replace' });
  const held = await (deps.passkey ?? passkeyFile(opts.repoRoot)).read();
  if (!held.ok) return respond(res, 500, { error: 'the credential store could not be read' });
  const entry = held.value?.credentials[site.rpId];
  if (entry === undefined) {
    return respond(res, 409, { ok: false, reason: 'passkey-unregistered', detail: `no passkey is registered for ${site.origin}. Register one there first.` });
  }
  const challenge = (deps.challenges ?? boardChallenges).issue(bindingOf(what));
  respond(res, 200, { challenge, rpId: site.rpId, origin: site.origin, credentialId: entry.credentialId, expiresInMs: CHALLENGE_TTL_MS });
};

/**
 * `POST /api/passkey/enrol` with `{ origin }` — issues the single-use enrolment code that lets one
 * declared `https://` origin register its own passkey, valid {@link CHALLENGE_TTL_MS}.
 *
 * Answers only a request from `http://localhost:<port>` on the board's machine (`enrolmentFromLocal`):
 * a request with no `Origin`, another `Origin` or `Host`, or a forwarding header refuses
 * `enrolment-not-local` and issues nothing.
 */
export const handlePasskeyEnrol = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: PasskeyRouteOptions,
  deps: PasskeyDeps = {},
): Promise<void> => {
  const body = await readBody(req, res, opts.port);
  if (body === null) return;
  const local = `http://localhost:${opts.port}`;
  if (!enrolmentFromLocal(req.headers, opts.port)) {
    return respond(res, 403, { ok: false, reason: 'enrolment-not-local', detail: `an enrolment code is issued only to ${local} on the board's machine, with no proxy between.` });
  }
  const site = typeof body.origin === 'string' ? passkeySiteOf(body.origin, opts.port, declaredOf(deps)) : null;
  if (site === null || site.rpId === RP_ID) {
    return respond(res, 400, { ok: false, reason: 'enrolment-origin', detail: `origin must be a declared https:// origin that carries a passkey; ${local} needs no code.` });
  }
  const code = (deps.enrolments ?? boardEnrolments).issue(enrolmentBinding(site.origin));
  respond(res, 200, { ok: true, code, origin: site.origin, expiresInMs: CHALLENGE_TTL_MS });
};

/**
 * `POST /api/passkey/register` — stores the credential a `navigator.credentials.create` made, for the
 * RP id of the request's origin.
 *
 * The first registration per RP id wins. On `http://localhost:<port>` a second needs an assertion from
 * the registered credential and answers 409 `passkey-exists` without one. A declared `https://` origin
 * needs a valid `enrolment` code from `POST /api/passkey/enrol`, spent before anything is stored, and
 * that code also replaces the origin's stored credential with no assertion; an assertion sent there is
 * still verified. Only ES256 is accepted.
 */
export const handlePasskeyRegister = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: PasskeyRouteOptions,
  deps: PasskeyDeps = {},
): Promise<void> => {
  const body = await readBody(req, res, opts.port);
  if (body === null) return;
  const site = siteOrRefuse(req, res, opts.port, deps);
  if (site === null) return;
  if (site.rpId !== RP_ID) {
    const code = body.enrolment;
    if (!field(code) || (deps.enrolments ?? boardEnrolments).consume(code, enrolmentBinding(site.origin)) !== 'ok') {
      return respond(res, 403, { ok: false, reason: 'enrolment-refused', detail: `a registration on ${site.origin} needs a valid enrolment code; issue one on http://localhost:${opts.port} of the board's machine. A code is single-use and valid ${CHALLENGE_TTL_MS / 1000} s.` });
    }
  }
  if (!field(body.credentialId) || !field(body.publicKey)) {
    return respond(res, 400, { error: 'credentialId and publicKey are required' });
  }
  if (body.alg !== COSE_ES256) {
    return respond(res, 400, { ok: false, reason: 'passkey-refused', detail: `only ES256 (${COSE_ES256}) registers; the authenticator reported ${String(body.alg)}.` });
  }
  const store = deps.passkey ?? passkeyFile(opts.repoRoot);
  const record: PasskeyCredential = {
    credentialId: body.credentialId,
    publicKey: body.publicKey,
    signCount: 0,
    registeredAt: new Date((deps.now ?? Date.now)()).toISOString(),
    ...(site.rpId === RP_ID ? {} : { origin: site.origin }),
  };
  const wrote = await store.register(site.rpId, record);
  if (!wrote.ok) return respond(res, 500, { error: 'the credential store could not be written' });
  if (wrote.value === 'registered') return respond(res, 200, { ok: true, credentialId: record.credentialId, registeredAt: record.registeredAt });
  const proof = await optionalProof(body, { action: 'passkey-replace' }, { ...opts, site }, deps);
  if (proof.kind === 'refused') return respond(res, 403, { ok: false, reason: proof.reason, detail: proof.detail });
  if (proof.kind === 'none') {
    if (site.rpId === RP_ID) {
      return respond(res, 409, { ok: false, reason: 'passkey-exists', detail: 'a passkey is already registered. Replacing it needs an assertion from the registered credential.' });
    }
    // The enrolment code spent above is the proof on a declared origin. `register` also answers
    // `exists` for a file that does not parse, so the stored entry is read before it is replaced.
    const held = await store.read();
    if (!held.ok || held.value === null) return respond(res, 500, { error: 'the credential store could not be read' });
    const stored = held.value.credentials[site.rpId];
    if (stored?.origin !== undefined && stored.origin !== site.origin) {
      return respond(res, 409, { ok: false, reason: 'passkey-exists', detail: `the passkey stored for ${site.rpId} belongs to ${stored.origin}; remove it on http://localhost:${opts.port} first.` });
    }
  }
  const replaced = await store.replace(site.rpId, record);
  if (!replaced.ok) return respond(res, 500, { error: 'the credential store could not be written' });
  respond(res, 200, { ok: true, credentialId: record.credentialId, registeredAt: record.registeredAt, replaced: true });
};

/**
 * `POST /api/passkey/remove` with `{ origin }` — deletes the stored credential of one declared
 * `https://` origin and keeps every other, the `localhost` one included.
 *
 * Answers only a request from `http://localhost:<port>` on the board's machine (`enrolmentFromLocal`),
 * the proof `POST /api/passkey/enrol` takes, and refuses `remove-not-local` otherwise. `localhost` and an
 * origin that is not declared refuse `remove-origin`. An origin with no stored credential answers 404
 * `passkey-unregistered`; a store that does not read or write answers 500.
 */
export const handlePasskeyRemove = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: PasskeyRouteOptions,
  deps: PasskeyDeps = {},
): Promise<void> => {
  const body = await readBody(req, res, opts.port);
  if (body === null) return;
  const local = `http://localhost:${opts.port}`;
  if (!enrolmentFromLocal(req.headers, opts.port)) {
    return respond(res, 403, { ok: false, reason: 'remove-not-local', detail: `a passkey is removed only from ${local} on the board's machine, with no proxy between.` });
  }
  const site = typeof body.origin === 'string' ? passkeySiteOf(body.origin, opts.port, declaredOf(deps)) : null;
  if (site === null || site.rpId === RP_ID) {
    return respond(res, 400, { ok: false, reason: 'remove-origin', detail: `origin must be a declared https:// origin that carries a passkey; the passkey of ${local} is replaced, not removed.` });
  }
  const store = deps.passkey ?? passkeyFile(opts.repoRoot);
  const held = await store.read();
  if (!held.ok) return respond(res, 500, { error: 'the credential store could not be read' });
  if (storedFor(held.value, site.origin) === undefined) {
    return respond(res, 404, { ok: false, reason: 'passkey-unregistered', detail: `no passkey is stored for ${site.origin}.` });
  }
  const removed = await store.remove(site.rpId);
  if (!removed.ok) return respond(res, 500, { error: 'the credential store could not be written' });
  if (removed.value === 'absent') {
    return respond(res, 404, { ok: false, reason: 'passkey-unregistered', detail: `no passkey is stored for ${site.origin}.` });
  }
  respond(res, 200, { ok: true, origin: site.origin, removed: true });
};

/**
 * Runs the finish after a merge, logging to the release-approve log.
 *
 * A thrown error is logged as `finish failed: <message>` and recorded under
 * `.plot/state/release-finish/pr-<pr>.json` as `refused` with the reason
 * `finish-threw` and the message as detail. A failed record write is logged
 * and never throws out.
 *
 * @param opts - the board options.
 * @param pr - the merged release PR.
 * @param contextFor - builds the finish's context; the real ports where absent.
 * @returns a promise that settles when the finish ends; it never rejects.
 */
export const startFinish = (
  opts: BuildBoardOptions,
  pr: number,
  contextFor: (opts: BuildBoardOptions) => Promise<FinishContext> = async (o) => finishContextFor(o, await handMergePortsFor(o, 'person')),
): Promise<void> => {
  const log = agentLogPath(opts.repoRoot, 'release', `approve-${pr}`, 'log');
  const line = (s: string): void => {
    try { fs.appendFileSync(log, s, 'utf8'); } catch { /* the log is a convenience */ }
  };
  return (async () => {
    let ctx: FinishContext | null = null;
    try {
      ctx = await contextFor(opts);
      await finishRelease(ctx, pr, line, line);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      line(`finish failed: ${message}\n`);
      try {
        await recordedOutcome(
          ctx ?? { repoRoot: opts.repoRoot, caller: 'person' },
          prRecordKey(pr),
          { outcome: 'refused', reason: 'finish-threw', detail: message },
          line,
        );
      } catch {
        // The log line above names the throw; a record that cannot be built leaves only it.
      }
    }
  })();
};

/**
 * `POST /api/release-approve` with `{ pr, sha, assertion }`.
 *
 * Verifies the assertion against a challenge issued for exactly this `(pr, sha)`,
 * then approves and merges through `releaseApproveAt` with the credential id as
 * the proof. Without an assertion it refuses `person-unproven`, whatever the
 * board's own `PLOT_UNATTENDED` reads.
 *
 * A body with `"hold": true` names the person hold the "Approve release" click
 * took on `sha`. On every refusal after the body parses — `person-unproven`,
 * `passkey-refused`, `challenge-expired`, `head-moved`, `review-missing` and the
 * rest — the handler runs the lift {@link registerReleaseApproveLift} recorded
 * before it answers, so a refused approval leaves no hold. With no lift
 * registered, a refusal lifts nothing.
 */
export const handleReleaseApprove = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: PasskeyRouteOptions,
  deps: PasskeyDeps = {},
): Promise<void> => {
  const body = await readBody(req, res, opts.port);
  if (body === null) return;
  const site = siteOrRefuse(req, res, opts.port, deps);
  if (site === null) return;
  const { pr, sha } = body;
  if (typeof pr !== 'number' || !Number.isInteger(pr) || pr < 1 || typeof sha !== 'string' || !/^[0-9a-f]{7,40}$/i.test(sha)) {
    return respond(res, 400, { error: 'pr must be a number and sha a hex commit of 7 to 40 characters' });
  }
  const lift = async (): Promise<void> => {
    if (body.hold !== true) return;
    const run = deps.liftHold ?? registeredLift;
    if (run === null) return;
    try {
      await run(opts, sha, callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }));
    } catch {
      // The refusal is the answer; a lift that cannot run leaves the hold to its bound.
    }
  };
  const proof = await optionalProof(body, { action: 'release-approve', pr, sha }, { ...opts, site }, deps);
  if (proof.kind === 'refused') {
    await lift();
    return respond(res, 403, { approved: false, reason: proof.reason, detail: proof.detail });
  }
  // Above the approval, because the controller's authorisation precedes the
  // write it authorises; the receipt names the credential that proved the person.
  if (proof.kind === 'verified') recordActionReceipt(opts.repoRoot, 'release-approve', `${pr} passkey:${proof.credentialId}`);
  const approve = deps.approve ?? (async (n: number, head: string, by: { credentialId: string } | 'none') => releaseApproveAt(await handMergePortsFor(opts, 'person'), n, head, by));
  const result = await approve(pr, sha, proof.kind === 'verified' ? { credentialId: proof.credentialId } : 'none');
  if (!result.approved) {
    await lift();
    return respond(res, 409, result);
  }
  forgetReleaseView();
  void (deps.finish ?? startFinish)(opts, result.pr);
  respond(res, 200, { ...result, credentialId: proof.kind === 'verified' ? proof.credentialId : undefined });
};
