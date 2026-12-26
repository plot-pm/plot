// The sandbox of the no-CI case: the adoption committed on its own branch,
// pushed, with PR #1 open on the stubbed host. The project declares no `CI` key
// and holds no workflow, and the host reports no check. The stub merges the PR
// by moving the origin's `main` to the head the merge names.
import { adopted, notePlugin } from '../lib/state.ts';

const BRANCH = 'infra/adopt-plot';

await adopted({
  branch: BRANCH,
  host: () => ({
    gh: `
      const BRANCH = ${JSON.stringify(BRANCH)};
      const slug = ORIGIN.split('/').slice(-2).join('/').replace(/\\.git$/, '');
      const head = ref('refs/heads/' + BRANCH);
      const mergedFile = STUB + '/merged';
      const merged = fs.existsSync(mergedFile);
      const pr = {
        number: 1, title: 'Adopt Plot', state: merged ? 'MERGED' : 'OPEN', isDraft: false,
        url: 'https://github.com/' + slug + '/pull/1', author: { login: 'ada' },
        headRefName: BRANCH, headRefOid: head, baseRefName: 'main', statusCheckRollup: [],
        mergeable: merged ? 'UNKNOWN' : 'MERGEABLE', mergeStateStatus: merged ? 'UNKNOWN' : 'CLEAN',
        mergeCommit: merged ? { oid: fs.readFileSync(mergedFile, 'utf8').trim() } : null,
        mergedAt: merged ? fs.statSync(mergedFile).mtime.toISOString() : null,
      };
      const target = argv[2];
      if (argv[0] === 'pr' && argv[1] === 'view' && (target === undefined || target.startsWith('-') || target === '1' || target === BRANCH || /\\/pull\\/1$/.test(target))) return { out: json(pr) };
      if (argv[0] === 'pr' && argv[1] === 'list') return { out: json(merged ? [] : [pr]) };
      if (argv[0] === 'repo' && argv[1] === 'view') return { out: argv.includes('--jq') || argv.includes('-q') ? 'main\\n' : json({ defaultBranchRef: { name: 'main' }, nameWithOwner: slug }) };
      if (argv[0] !== 'api') return undefined;
      const url = argv.find((a) => a.startsWith('repos/')) ?? '';
      if (/\\/check-runs/.test(url)) return { out: json({ total_count: 0, check_runs: [] }) };
      if (/\\/status(\\?|$)/.test(url)) return { out: json({ state: 'pending', statuses: [], total_count: 0 }) };
      const commit = /\\/commits\\/([^/?]+)$/.exec(url);
      if (commit) {
        const sha = ref('refs/heads/' + commit[1]) || ref(commit[1]);
        return { out: argv.includes('--jq') ? sha + '\\n' : json({ sha }) };
      }
      if (/\\/pulls\\/1\\/merge$/.test(url) && argv.includes('PUT')) {
        const asked = (argv.find((a) => a.startsWith('sha=')) ?? '').slice(4);
        if (merged) return { err: json({ message: 'Pull Request is not mergeable' }) + '\\n', code: 1 };
        if (asked !== '' && asked !== head) return { err: json({ message: 'Head branch was modified. Review and try the merge again.' }) + '\\n', code: 1 };
        execFileSync(GIT, ['--git-dir', ORIGIN, 'update-ref', 'refs/heads/main', head, ref('refs/heads/main')]);
        fs.writeFileSync(mergedFile, head + '\\n');
        return { out: json({ sha: head, merged: true, message: 'Pull Request successfully merged' }) };
      }
      return undefined;
    `,
    // Every in-process read falls to the default answers: GET /user names ada,
    // and GET .../contents/.github/workflows answers 404, which reads as no
    // workflow on the default branch.
    http: '',
  }),
});

notePlugin();
