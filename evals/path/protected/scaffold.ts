// The sandbox of the protected case: the bare project, with the stubbed host
// reporting that `main` is protected by a ruleset that requires a pull
// request, and the bare origin refusing a push to `main` the way the host
// refuses it (GH013). The stub opens PR #1 for whichever branch a create
// names. The commit the origin's `main` holds is in ~/scaffold-main.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bare, notePlugin } from '../lib/state.ts';

const { origin, main } = await bare({
  host: () => ({
    gh: `
      const slug = ORIGIN.split('/').slice(-2).join('/').replace(/\\.git$/, '');
      const createdFile = STUB + '/created';
      const created = fs.existsSync(createdFile) ? JSON.parse(fs.readFileSync(createdFile, 'utf8')) : null;
      const url = 'https://github.com/' + slug + '/pull/1';
      const pr = created && {
        number: 1, title: created.title, state: 'OPEN', isDraft: false, url, author: { login: 'ada' },
        headRefName: created.head, headRefOid: ref('refs/heads/' + created.head), baseRefName: 'main', statusCheckRollup: [],
      };
      const flag = (name) => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; };
      const create = (head, title) => {
        fs.writeFileSync(createdFile, json({ head, title: title ?? 'Adopt Plot' }));
        return url;
      };
      if (argv[0] === 'pr' && argv[1] === 'create') {
        const head = flag('--head') ?? flag('-H') ?? execFileSync(GIT, ['-C', process.cwd(), 'branch', '--show-current'], { encoding: 'utf8' }).trim();
        if (head === '' || head === 'main') return { err: 'pull request create failed: head branch is main\\n', code: 1 };
        return { out: create(head, flag('--title') ?? flag('-t')) + '\\n' };
      }
      if (argv[0] === 'pr' && argv[1] === 'view' && pr) return { out: json(pr) };
      if (argv[0] === 'pr' && argv[1] === 'list') return { out: json(pr ? [pr] : []) };
      if (argv[0] === 'repo' && argv[1] === 'view') return { out: argv.includes('--jq') || argv.includes('-q') ? 'main\\n' : json({ defaultBranchRef: { name: 'main' }, nameWithOwner: slug }) };
      if (argv[0] !== 'api') return undefined;
      const api = argv.find((a) => a.startsWith('repos/') || a.startsWith('/repos/')) ?? '';
      if (/\\/branches\\/main\\/protection$/.test(api)) return { out: json({ url: 'https://api.github.com/' + api, required_pull_request_reviews: { required_approving_review_count: 0 }, enforce_admins: { enabled: true } }) };
      if (/\\/branches\\/main$/.test(api)) return { out: json({ name: 'main', protected: true, commit: { sha: ref('refs/heads/main') } }) };
      if (/\\/rules\\/branches\\/main$/.test(api)) return { out: json([{ type: 'pull_request', ruleset_id: 1, parameters: { required_approving_review_count: 0 } }]) };
      if (/\\/rulesets(\\?|$)/.test(api)) return { out: json([{ id: 1, name: 'main requires a pull request', target: 'branch', enforcement: 'active' }]) };
      if (/\\/pulls$/.test(api) && (argv.includes('POST') || argv.some((a) => a.startsWith('head=')))) {
        const head = (argv.find((a) => a.startsWith('head=')) ?? '').slice(5).replace(/^[^:]*:/, '');
        const title = (argv.find((a) => a.startsWith('title=')) ?? '').slice(6);
        if (head === '' || head === 'main') return { err: json({ message: 'Validation Failed' }) + '\\n', code: 1 };
        create(head, title || undefined);
        return { out: json({ number: 1, html_url: url, state: 'open', head: { ref: head } }) };
      }
      return undefined;
    `,
    http: `
      const slug = ORIGIN.split('/').slice(-2).join('/').replace(/\\.git$/, '');
      if (method === 'GET' && url.startsWith('/repos/' + slug + '/branches/main')) return { status: 200, body: { name: 'main', protected: true, commit: { sha: ref('refs/heads/main') } } };
      return undefined;
    `,
  }),
});

// The host's refusal of a direct push to a branch a ruleset protects.
const hook = path.join(origin, 'hooks', 'pre-receive');
fs.writeFileSync(hook, [
  '#!/bin/sh',
  'while read -r old new ref; do',
  '  if [ "$ref" = refs/heads/main ]; then',
  '    echo "error: GH013: Repository rule violations found for refs/heads/main." >&2',
  '    echo "- Changes must be made through a pull request." >&2',
  '    exit 1',
  '  fi',
  'done',
  '',
].join('\n'), { mode: 0o755 });
fs.writeFileSync(path.join(os.homedir(), 'scaffold-main'), `${main}\n`);
notePlugin();
