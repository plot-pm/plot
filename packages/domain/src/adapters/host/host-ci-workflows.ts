import { answered, failed } from '../../port-result.ts';
import type { PortResult } from '../../port-result.ts';
import type { Host, HostRefusal } from '../../ports/host.ts';
import type { BitbucketApi } from './bitbucket-api.ts';
import type { GithubApi } from './github-api.ts';

/** The in-process read of the CI workflow files on one branch. */
export interface HostCiWorkflows {
  /** The workflow file paths on a branch, `[]` where the host answered and holds none; `failed` where it did not answer. */
  ciWorkflows(branch: string): Promise<PortResult<readonly string[]>>;
  /** The refusal of the last call, or null where it answered. */
  lastRefusal(): HostRefusal | null;
}

/** The Bitbucket Pipelines file at the root of a branch. */
const BITBUCKET_PIPELINES = 'bitbucket-pipelines.yml';

/** A value read as an object, or an empty one. */
const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/**
 * Reads the GitHub Actions workflow files on a branch, over
 * `GET /repos/{slug}/contents/.github/workflows?ref={branch}`.
 *
 * A 404 whose message is `Not Found` reads as no workflow directory, so `[]`.
 * Any other 404 (such as a ref the host does not know), a refused request, a
 * repository with no slug and a body that is not a list each read `failed`.
 *
 * @param api - the in-process GitHub client.
 * @returns the reader; the `.yml` and `.yaml` file paths, sorted.
 */
export const githubCiWorkflows = (api: GithubApi): HostCiWorkflows => {
  let refusal: HostRefusal | null = null;
  return {
    ciWorkflows: async (branch) => {
      refusal = null;
      const slug = api.origin.slug;
      if (slug === null) return failed();
      const answer = await api.request({
        method: 'GET',
        path: `/repos/${slug}/contents/.github/workflows?ref=${encodeURIComponent(branch)}`,
        label: 'ci-workflows',
      });
      if (!answer.ok) {
        if (answer.reply !== null && answer.reply.status === 404 && record(answer.reply.body).message === 'Not Found') return answered([]);
        refusal = answer.refusal;
        return failed();
      }
      const body = answer.reply.body;
      if (!Array.isArray(body)) return failed();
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
 * each read `failed`.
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
      return failed();
    },
    lastRefusal: () => refusal,
  };
};

/**
 * The `Host` with `ciWorkflows` answered by an in-process reader.
 *
 * `lastRefusal` reports the reader's refusal after a workflow read and the
 * host's after any other call.
 *
 * @param host - the composed `Host`.
 * @param reader - the in-process reader.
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
