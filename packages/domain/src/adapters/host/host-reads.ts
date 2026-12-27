import { answered, failed, unaskable } from '../../port-result.ts';
import type { Host, HostRefusal, PrListingState } from '../../ports/host.ts';
import { HOST_TRANSPORT_ENV, hostTransportOf, shellReasonOf, type HostTransportChoice } from '../../rules/host-transport.ts';
import { refsGit } from '../refs/refs-git.ts';
import type { ShellContext } from '../scripts.ts';
import {
  BITBUCKET_NO_CREDENTIAL,
  bitbucketApi,
  type BitbucketApi,
  type BitbucketApiOptions,
} from './bitbucket-api.ts';
import { bitbucketPrListing, type BitbucketPrListing } from './bitbucket-pr-listing.ts';
import { githubApi, type GithubApi, type GithubApiOptions } from './github-api.ts';
import { githubPrListing, type GithubPrListing } from './github-pr-listing.ts';
import { hostShell, prOf } from './host-shell.ts';
import { bitbucketPrConversation, githubPrConversation, hostWithConversation } from './pr-conversation.ts';
import { bitbucketPrsOfCommit, githubPrsOfCommit, hostWithPrsOfCommit } from './prs-of-commit.ts';
import { bitbucketCiWorkflows, gitCiWorkflows, githubCiWorkflows, hostWithCiWorkflows } from './host-ci-workflows.ts';
import { bitbucketProtection, githubProtection, type HostProtection } from './host-protection.ts';
import { recordHostReads } from './process-host-reads.ts';

/** The backends whose reads the in-process client answers. */
export const IN_PROCESS_BACKENDS: readonly string[] = ['github', 'bitbucket'];

/** The composition of a process's GitHub reads. */
export interface HostReads {
  /** The transport, its reason and its token source. */
  readonly choice: HostTransportChoice;
  /** The in-process client; null on the shell. */
  readonly api: GithubApi | null;
  /** The `Host` the reads go through: the shell's, with `prListing` in-process on the in-process transport. */
  readonly host: Host;
}

/** What {@link hostReadsFor} reads, besides the context. */
export interface HostReadsBasis {
  /** The git host backend word, or null where the probe did not answer. */
  readonly backend: string | null;
  /** The `CI` config key's value. */
  readonly ci: string;
}

/** The seams {@link hostReadsFor} reads; each has a production default. */
export interface HostReadsOptions {
  /** Reads the switch and the client's variables; defaults to `process.env`. */
  readonly env?: Record<string, string | undefined>;
  /** The shell `Host`; defaults to `hostShell(context)`. */
  readonly shell?: Host;
  /** The `origin` remote's URL; defaults to `git remote get-url origin`. */
  readonly origin?: () => Promise<string | null>;
  /** Builds the GitHub client; defaults to {@link githubApi}. */
  readonly client?: (options: GithubApiOptions) => GithubApi;
  /** Builds the Bitbucket client; defaults to {@link bitbucketApi}. */
  readonly bitbucketClient?: (options: BitbucketApiOptions) => BitbucketApi;
}

/** The `pr-list` states the in-process GitHub listing answers; `settled` reads as `all` on GitHub, as the shell's GitHub arm reads it. */
const LISTED_STATES: Readonly<Record<string, PrListingState>> = { open: 'open', all: 'all', merged: 'merged', settled: 'all' };

/** The `pr-list` states the in-process Bitbucket listing answers; `settled` is merged and declined there. */
const BITBUCKET_LISTED_STATES: Readonly<Record<string, PrListingState>> = { open: 'open', all: 'all', merged: 'merged', settled: 'settled' };

/** How {@link hostWithListing} divides the reads between the listing and the shell. */
export interface ListingSplit {
  /** The `pr-list` states the listing answers; any other state calls the shell. */
  readonly states?: Readonly<Record<string, PrListingState>>;
}

/**
 * The shell `Host` with `prListing` and `prList` answered in-process.
 *
 * `prList` answers in-process for the states of `split.states` (GitHub's
 * `open`, `all`, `merged` and `settled` by default), with `rich` read as the
 * shell's `--rich-open`; a partial listing answers its rows, as the shell's
 * exit 7 does. Any other state, and every other operation, calls the shell. `lastRefusal` reports the listing's refusal after an
 * in-process call and the shell's after any other call.
 *
 * @param shell - the shell `Host`.
 * @param listing - the in-process listing.
 * @param split - which states the listing answers.
 * @returns the composed `Host`.
 */
export const hostWithListing = (
  shell: Host,
  listing: GithubPrListing | BitbucketPrListing,
  split: ListingSplit = {},
  protection: HostProtection | null = null,
): Host => {
  const states = split.states ?? LISTED_STATES;
  let listed = false;
  let protectedRead = false;
  const composed: Record<string, unknown> = {};
  for (const [name, member] of Object.entries(shell)) {
    composed[name] =
      typeof member === 'function'
        ? (...args: unknown[]): unknown => {
            listed = false;
            protectedRead = false;
            return (member as (...a: unknown[]) => unknown)(...args);
          }
        : member;
  }
  return {
    ...(composed as unknown as Host),
    prListing: (query) => {
      listed = true;
      protectedRead = false;
      return listing.prListing(query);
    },
    prList: async (state, limit, since, rich) => {
      const asked = states[state];
      if (asked === undefined) {
        listed = false;
        protectedRead = false;
        return shell.prList(state, limit, since, rich);
      }
      listed = true;
      protectedRead = false;
      const read = await listing.prListing({
        state: asked,
        ...(limit === undefined ? {} : { limit }),
        ...(since === undefined ? {} : { since }),
        ...(rich === true ? { richOpen: true } : {}),
      });
      if (read.answer === 'answered' || read.answer === 'partial') return answered(read.rows.map((row) => prOf(row as Parameters<typeof prOf>[0])));
      return read.answer === 'unaskable' ? unaskable(read.refusal?.said) : failed();
    },
    ...(protection === null
      ? {}
      : {
          branchRestrictions: async (branch: string) => {
            listed = false;
            protectedRead = true;
            return protection.branchRestrictions(branch);
          },
        }),
    lastRefusal: (): HostRefusal | null =>
      protectedRead && protection !== null ? protection.lastRefusal() : listed ? listing.lastRefusal() : shell.lastRefusal(),
  };
};

/**
 * Composes a process's git host reads: the in-process client or the shell.
 *
 * It reads the switch {@link HOST_TRANSPORT_ENV}, the backend and the `CI`
 * key first, and resolves a credential only where none of them keeps the
 * shell. On `bitbucket` the credential is `BB_ACCESS_TOKEN`, else `BB_EMAIL`
 * and `BB_TOKEN`, from the environment or `.env`, never the keychain; with
 * none, the shell reads and
 * the reason says so. `api` is the GitHub client and is null on Bitbucket.
 * The client reports its rate-limit observations to the shell `Host`'s
 * `observe`. An in-process composition is recorded for the repository, so
 * `hostForReads` answers it to an adapter that builds its own `Host`. Where
 * the shell is kept, `ciWorkflows` fetches the branch it is asked for and reads it from git
 * through {@link gitCiWorkflows}. It never
 * rejects: an `origin` that cannot be read builds a client with no slug.
 *
 * @param context - where the scripts and the repository are.
 * @param basis - the backend and the `CI` key.
 * @param options - the seams.
 * @returns the choice, the client and the `Host`.
 */
export const hostReadsFor = async (
  context: ShellContext,
  basis: HostReadsBasis,
  options: HostReadsOptions = {},
): Promise<HostReads> => {
  const env = options.env ?? process.env;
  const shell = options.shell ?? hostShell(context);
  const kept = hostWithCiWorkflows(shell, gitCiWorkflows(context, basis.backend));
  const reading = { ...basis, override: env[HOST_TRANSPORT_ENV], inProcessBackends: IN_PROCESS_BACKENDS, shellCi: [] };
  const early = shellReasonOf(reading);
  if (early !== null) return { choice: { transport: 'shell', reason: early, tokenSource: null }, api: null, host: kept };
  const originOf =
    options.origin ??
    (async (): Promise<string | null> => {
      const said = await refsGit(context).remoteUrl('origin');
      return said.ok ? said.value.trim() : null;
    });
  if (basis.backend === 'bitbucket') {
    const bitbucket = (options.bitbucketClient ?? bitbucketApi)({
      origin: await originOf(),
      env,
      observe: (observed) => shell.observe(observed),
    });
    const source = await bitbucket.credentialSource();
    const picked = hostTransportOf({ ...reading, tokenSource: source, noCredential: BITBUCKET_NO_CREDENTIAL });
    if (picked.transport === 'shell') return { choice: picked, api: null, host: kept };
    const host = hostWithCiWorkflows(
      hostWithPrsOfCommit(
        hostWithConversation(
          hostWithListing(shell, bitbucketPrListing(bitbucket), { states: BITBUCKET_LISTED_STATES }, bitbucketProtection(bitbucket)),
          bitbucketPrConversation(bitbucket),
        ),
        bitbucketPrsOfCommit(bitbucket),
      ),
      bitbucketCiWorkflows(bitbucket),
    );
    recordHostReads(context.repoRoot, host);
    return { choice: picked, api: null, host };
  }
  const api = (options.client ?? githubApi)({ origin: await originOf(), env, observe: (observed) => shell.observe(observed) });
  const choice = hostTransportOf({ ...reading, tokenSource: await api.tokenSource() });
  if (choice.transport === 'shell') return { choice, api: null, host: kept };
  const host = hostWithCiWorkflows(
    hostWithPrsOfCommit(
      hostWithConversation(hostWithListing(shell, githubPrListing(api), {}, githubProtection(api)), githubPrConversation(api)),
      githubPrsOfCommit(api),
    ),
    githubCiWorkflows(api),
  );
  recordHostReads(context.repoRoot, host, api);
  return { choice, api, host };
};
