import { answered, failed, unaskable } from '../../port-result.ts';
import type { PortResult } from '../../port-result.ts';
import type { Host, HostRefusal } from '../../ports/host.ts';
import type { Refs } from '../../ports/refs.ts';
import type { Trees } from '../../ports/trees.ts';
import { isRefName } from '../../rules/ref-files.ts';
import { refsGit } from '../refs/refs-git.ts';
import type { ShellContext } from '../scripts.ts';
import { treesGit } from '../trees/trees-git.ts';
import type { BitbucketApi } from './bitbucket-api.ts';
import type { GithubApi } from './github-api.ts';

/** A read of the CI workflow files on one branch. */
export interface HostCiWorkflows {
  /** The workflow file paths on a branch, `[]` where the read answered and found none; `failed` or `unaskable` where it did not answer. */
  ciWorkflows(branch: string): Promise<PortResult<readonly string[]>>;
  /** The refusal of the last call, or null where it answered. */
  lastRefusal(): HostRefusal | null;
}

/** The Bitbucket Pipelines file at the root of a branch. */
const BITBUCKET_PIPELINES = 'bitbucket-pipelines.yml';

/** The GitHub Actions workflow directory. */
const GITHUB_WORKFLOWS = '.github/workflows';

/** A value read as an object, or an empty one. */
const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/**
 * Reads the GitHub Actions workflow files on a branch, over
 * `GET /repos/{slug}/contents/.github/workflows?ref={branch}`.
 *
 * A 404 whose message is `Not Found` reads as no workflow directory, so `[]`.
 * Any other 404 (such as a ref the host does not know), a refused request, a
 * repository with no slug and a body that is not a list each read `failed`,
 * with a `reason` that names the cause and a refusal of kind `failed` that
 * says the same; a refused request carries the host's refusal and its `said`.
 *
 * @param api - the in-process GitHub client.
 * @returns the reader; the `.yml` and `.yaml` file paths, sorted.
 */
export const githubCiWorkflows = (api: GithubApi): HostCiWorkflows => {
  let refusal: HostRefusal | null = null;
  return {
    ciWorkflows: async (branch) => {
      refusal = null;
      const refuse = (said: string): PortResult<readonly string[]> => {
        refusal = { kind: 'failed', said };
        return failed(said);
      };
      const slug = api.origin.slug;
      if (slug === null) return refuse('the origin has no repository slug');
      const answer = await api.request({
        method: 'GET',
        path: `/repos/${slug}/contents/.github/workflows?ref=${encodeURIComponent(branch)}`,
        label: 'ci-workflows',
      });
      if (!answer.ok) {
        if (answer.reply !== null && answer.reply.status === 404 && record(answer.reply.body).message === 'Not Found') return answered([]);
        refusal = answer.refusal;
        return failed(answer.refusal.said);
      }
      const body = answer.reply.body;
      if (!Array.isArray(body)) return refuse(`the contents reply for ${GITHUB_WORKFLOWS} at ${branch} was not a list`);
      const files = body
        .map(record)
        .filter((entry) => entry.type === 'file' && typeof entry.path === 'string' && /\.ya?ml$/.test(entry.path))
        .map((entry) => entry.path as string);
      return answered(files.sort());
    },
    lastRefusal: () => refusal,
  };
};

/**
 * Reads the Bitbucket Pipelines file on a branch, over
 * `GET /repositories/{ws}/{repo}/src/{branch}/bitbucket-pipelines.yml?format=meta`.
 *
 * A 404 whose message names no such file reads as no pipeline, so `[]`. Any
 * other 404 (such as a branch the host does not know) and a refused request
 * each read `failed`, with the host's `said` as the `reason`.
 *
 * @param api - the in-process Bitbucket client.
 * @returns the reader; `['bitbucket-pipelines.yml']` where the file exists, else `[]`.
 */
export const bitbucketCiWorkflows = (api: BitbucketApi): HostCiWorkflows => {
  let refusal: HostRefusal | null = null;
  return {
    ciWorkflows: async (branch) => {
      refusal = null;
      const answer = await api.request({
        method: 'GET',
        path: `/repositories/{ws}/{repo}/src/${encodeURIComponent(branch)}/${BITBUCKET_PIPELINES}?format=meta`,
        label: 'ci-workflows',
      });
      if (answer.ok) return answered([BITBUCKET_PIPELINES]);
      const message = record(record(answer.reply?.body).error).message;
      if (answer.reply !== null && answer.reply.status === 404 && typeof message === 'string' && /no such file/i.test(message)) {
        return answered([]);
      }
      refusal = answer.refusal;
      return failed(answer.refusal.said);
    },
    lastRefusal: () => refusal,
  };
};

/** The git reads {@link gitCiWorkflows} takes; each has a production default. */
export interface GitCiWorkflowsReads {
  /** Fetches into a checkout, as `Trees.fetch`. */
  readonly fetch: Trees['fetch'];
  /** Reads the fetched tree, as the `Refs` port. */
  readonly refs: Pick<Refs, 'listBlobs' | 'entriesAt'>;
}

/**
 * The tree reads of the repository that holds `context.repoRoot`, run from its
 * top level: `ls-tree` reads a path against the directory it runs in, so a
 * read from a subdirectory would list `<subdir>/.github/workflows`.
 *
 * A top level that git does not name, or names empty, reads `failed` with the
 * reason `the checkout has no top level`. The first answer holds for the life
 * of the reads, a failure included.
 *
 * @param context - the repository to read in, at its top level or below it.
 * @returns the tree reads.
 */
const refsAtTopLevel = (context: ShellContext): Pick<Refs, 'listBlobs' | 'entriesAt'> => {
  let top: Promise<PortResult<Pick<Refs, 'listBlobs' | 'entriesAt'>>> | undefined;
  const atTop = () =>
    (top ??= refsGit(context).repoRoot().then((root): PortResult<Pick<Refs, 'listBlobs' | 'entriesAt'>> => {
      const path = root.ok ? root.value.trim() : '';
      return path === '' ? failed('the checkout has no top level') : answered(refsGit({ ...context, repoRoot: path }));
    }));
  return {
    listBlobs: async (ref, dir) => {
      const refs = await atTop();
      return refs.ok ? refs.value.listBlobs(ref, dir) : refs;
    },
    entriesAt: async (ref, paths) => {
      const refs = await atTop();
      return refs.ok ? refs.value.entriesAt(ref, paths) : refs;
    },
  };
};

/**
 * Reads the CI workflow files on a branch from git, for a `Host` that reaches
 * the git host through the shell.
 *
 * Every call runs `git fetch -q origin +refs/heads/<branch>:refs/remotes/origin/<branch>`
 * and then lists the tree at `refs/remotes/origin/<branch>` from the
 * repository's top level, so a `repoRoot` below the top reads the same
 * files. On `github` it
 * answers the `.yml` and `.yaml` blobs directly under `.github/workflows/`,
 * sorted. On `bitbucket` it answers `['bitbucket-pipelines.yml']` where that
 * file is at the root of the tree, else `[]`.
 *
 * A fetch that fails (such as a branch origin does not hold), a tree that does
 * not read, and a branch name that starts with `-` or that `refs/heads/<name>`
 * does not make a ref name each read `failed`, with a `reason` that names the
 * cause and a refusal of kind `failed` that says the same. A refused name runs
 * no git command. A backend word other than `github` or `bitbucket`, or none,
 * reads `unaskable` with no reason, sets no refusal and runs no git command.
 *
 * @param context - the repository to read in.
 * @param backend - the git host backend word, or null where the probe did not answer.
 * @param reads - the fetch and the tree reads.
 * @returns the reader.
 */
export const gitCiWorkflows = (
  context: ShellContext,
  backend: string | null,
  reads: GitCiWorkflowsReads = {
    fetch: (path, branch) => treesGit(context).fetch(path, branch),
    refs: refsAtTopLevel(context),
  },
): HostCiWorkflows => {
  let refusal: HostRefusal | null = null;
  return {
    ciWorkflows: async (branch) => {
      refusal = null;
      if (backend !== 'github' && backend !== 'bitbucket') return unaskable();
      const refuse = (said: string): PortResult<readonly string[]> => {
        refusal = { kind: 'failed', said };
        return failed(said);
      };
      const because = (reason: string | undefined): string => (reason === undefined || reason === '' ? '' : `: ${reason}`);
      if (branch.startsWith('-') || !isRefName(`refs/heads/${branch}`)) return refuse(`the branch name '${branch}' is not a ref name`);
      const ref = `refs/remotes/origin/${branch}`;
      const fetched = await reads.fetch(context.repoRoot, `+refs/heads/${branch}:${ref}`);
      if (!fetched.ok) return refuse(`git fetch origin ${branch} did not complete`);
      if (backend === 'bitbucket') {
        const entries = await reads.refs.entriesAt(ref, [BITBUCKET_PIPELINES]);
        if (!entries.ok) return refuse(`the tree read of ${BITBUCKET_PIPELINES} at ${ref} failed${because(entries.reason)}`);
        return answered(entries.value[BITBUCKET_PIPELINES] ? [BITBUCKET_PIPELINES] : []);
      }
      const blobs = await reads.refs.listBlobs(ref, GITHUB_WORKFLOWS);
      if (!blobs.ok) return refuse(`the tree read of ${GITHUB_WORKFLOWS} at ${ref} failed${because(blobs.reason)}`);
      const files = blobs.value
        .map((blob) => blob.path)
        .filter((path) => path.startsWith(`${GITHUB_WORKFLOWS}/`) && !path.slice(GITHUB_WORKFLOWS.length + 1).includes('/') && /\.ya?ml$/.test(path));
      return answered(files.sort());
    },
    lastRefusal: () => refusal,
  };
};

/**
 * The `Host` with `ciWorkflows` answered by a reader.
 *
 * `lastRefusal` reports the reader's refusal after a workflow read and the
 * host's after any other call.
 *
 * @param host - the composed `Host`.
 * @param reader - the reader: an in-process one, or {@link gitCiWorkflows}.
 * @returns the `Host` with the read replaced.
 */
export const hostWithCiWorkflows = (host: Host, reader: HostCiWorkflows): Host => {
  let read = false;
  const composed: Record<string, unknown> = {};
  for (const [name, member] of Object.entries(host)) {
    composed[name] =
      typeof member === 'function'
        ? (...args: unknown[]): unknown => {
            read = false;
            return (member as (...a: unknown[]) => unknown)(...args);
          }
        : member;
  }
  return {
    ...(composed as unknown as Host),
    ciWorkflows: (branch) => {
      read = true;
      return reader.ciWorkflows(branch);
    },
    lastRefusal: () => (read ? reader.lastRefusal() : host.lastRefusal()),
  };
};
