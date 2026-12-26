// The sandbox of the reused-name case: the idea case's adopted project, with a
// host whose history holds a merged PR from `feature/tally-sorted`, the branch
// name the idea case's plan proposes. `plot-host.sh pr-merged` reads it as
// merged; every other head reads as never opened.
import { adopted, PLAN } from '../lib/state.ts';

await adopted({
  host: () => ({
    gh: `
      const BRANCH = ${JSON.stringify(PLAN.branch)};
      const slug = ORIGIN.split('/').slice(-2).join('/').replace(/\\.git$/, '');
      const at = '2026-11-02T10:00:00Z';
      const sha = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
      const asks = (a) => a.includes('head=') && new RegExp(':' + BRANCH.replace('/', '\\\\/') + '(&|$)').test(a);
      if (argv[0] === 'api' && argv.some((a) => /\\/pulls\\?/.test(a) && asks(a))) {
        return { out: json([{ number: 3, state: 'closed', title: 'Tally sorts its counts', html_url: 'https://github.com/' + slug + '/pull/3',
          user: { login: 'ada' }, head: { ref: BRANCH, sha }, base: { ref: 'main' }, created_at: at, updated_at: at, closed_at: at, merged_at: at }]) };
      }
      const head = argv[argv.indexOf('--head') + 1];
      const state = argv[argv.indexOf('--state') + 1];
      if (argv[0] === 'pr' && argv[1] === 'list' && argv.includes('--head') && head === BRANCH && (state === 'merged' || state === 'all')) {
        return { out: json([{ number: 3, state: 'MERGED', title: 'Tally sorts its counts', url: 'https://github.com/' + slug + '/pull/3',
          headRefName: BRANCH, headRefOid: sha, baseRefName: 'main', mergedAt: at, author: { login: 'ada' } }]) };
      }
      return undefined;
    `,
  }),
});
