import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync, chmodSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, describe, it, expect, vi } from 'vitest';

import { EXIT_PARTIAL } from '../src/adapters/host-exit.ts';
import { hostShell, refusalKindOfExit } from '../src/adapters/host/host-shell.ts';
import { handMerge } from '../src/workflows/hand-merge.ts';
import type { ShellContext } from '../src/adapters/scripts.ts';

/** This repository's own `skills/plot/scripts`, for the cases that run the real script. */
const realScriptDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'skills',
  'plot',
  'scripts',
);

/**
 * A MOCKED HOST FAILS ON DEMAND.
 *
 * What is faked here is the host CLI, and nothing else. Each case writes a real
 * `plot-host.sh` into a real directory and lets `hostShell` spawn it: the
 * adapter, `runProcess`, `execFile`, the pipe and the exit code are all
 * production's. Only the thing on the far side of the script — a `gh` under a
 * rate limit, a tracker that is not configured — is replaced, which is the seam
 * `plot-host.sh` exists to own.
 *
 * THAT DISTINCTION IS THE POINT. `vitest.config.ts` warns that a threshold
 * forcing these branches to be faked teaches people to fake them, and mocking
 * `run-script.js` would cover every line below while deleting the process
 * boundary the branches exist to interpret. A stub returning a shape no host
 * produces is a green number standing for nothing.
 *
 * SO EVERY EXIT CODE AND EVERY PAYLOAD BELOW IS ONE `plot-host.sh` DOCUMENTS:
 *
 * - exit 1, empty stdout — `die()`, and what `gh` gives under a rate limit
 *   (measured 2026-08-30 against a nonexistent repo: exit=1, stdout empty)
 * - exit 3 — `die3()`, the question failed: an unconfigured Jira base URL, a
 *   404 from a tracker that moved
 * - exit 4 — the tracker-DISABLED case, this backend structurally has no answer
 * - `{"state":"NONE"}` on exit 0 — a lookup miss, which the script is explicit
 *   is an ANSWER and not a failure
 * - an empty list on exit 0 — a healthy host holding nothing
 */

const shells: string[] = [];

/** Builds a context whose `plot-host.sh` is the given script body. */
const hostThat = (body: string): ShellContext => {
  const root = mkdtempSync(join(tmpdir(), 'plot-host-mock-'));
  shells.push(root);
  const scriptDir = join(root, 'scripts');
  mkdirSync(scriptDir);
  const file = join(scriptDir, 'plot-host.sh');
  writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(file, 0o755);
  return { repoRoot: root, scriptDir };
};

afterAll(() => {
  for (const dir of shells) rmSync(dir, { recursive: true, force: true });
});

describe('a host that refuses', () => {
  it('reads a non-zero exit with empty stdout as failed', async () => {
    // `gh` under a rate limit: exit 1, nothing on stdout. The adapter must not
    // read the empty string as a payload — an unparsed stdout beside a failed
    // exit is the shape that turns an outage into a confident empty answer.
    const answer = await hostShell(hostThat('exit 1')).prList('open');
    expect(answer).toEqual({ ok: false, why: 'failed' });
  });

  it('reads exit 3 as failed — asked, and the question broke', async () => {
    // `die3`: the question failed and is retryable once somebody fixes what
    // broke it.
    const answer = await hostShell(hostThat('exit 3')).prList('open');
    expect(answer).toEqual({ ok: false, why: 'failed' });
  });

  it('reads exit 4 as unaskable — this backend has no answer at all', async () => {
    // A capability this backend structurally lacks. Distinct from exit 3 on
    // purpose: a caller told to retry an unaskable source retries forever.
    const answer = await hostShell(hostThat('exit 4')).prList('open');
    expect(answer).toEqual({ ok: false, why: 'unaskable' });
  });

  it('keeps a broken host apart from a host with no answer', async () => {
    const broke = await hostShell(hostThat('exit 3')).prList('open');
    const cannot = await hostShell(hostThat('exit 4')).prList('open');
    expect(broke).not.toEqual(cannot);
  });

  it('reads malformed JSON on a zero exit as failed', async () => {
    // The host answered, and answered nonsense — a truncated page, an error
    // banner printed onto stdout. A break, not an empty result: `resultOf`
    // catches the parse and reports failed rather than letting it throw.
    const answer = await hostShell(hostThat('echo "<html>rate limited</html>"; exit 0')).prState(
      'main',
    );
    expect(answer).toEqual({ ok: false, why: 'failed' });
  });

  it('reads a malformed JSON line in a list as failed', async () => {
    const answer = await hostShell(hostThat('echo "{not json}"; exit 0')).prList('open');
    expect(answer).toEqual({ ok: false, why: 'failed' });
  });

  it('reports a backend it has never heard of, because the script drove it', async () => {
    // THE ADAPTER JUDGES NO VENDOR. It held `DRIVES = ['github', 'bitbucket']`
    // until 2026-09-08 and refused anything outside it — a second copy of a
    // fact `plot-host.sh` owns, and the copy that goes stale first: a host
    // taught to the script would have been refused here anyway.
    //
    // So a script that exits 0 with a word is believed. `quokka-forge` is not
    // a real host and that is the point — this file cannot tell, and no longer
    // pretends to.
    const answer = await hostShell(hostThat('echo quokka-forge')).backend();
    expect(answer).toEqual({ ok: true, value: 'quokka-forge' });
  });

  it('refuses a backend the SCRIPT cannot drive, and names the word it reported', async () => {
    // THE REFUSAL MOVED RATHER THAN DISAPPEARING, and it still has to say which
    // host. `plot-host.sh` exits 4 for a backend it has no arm for and names
    // the word on stderr; `unaskable` is the right result — no wait fixes a
    // host the script was never taught — and `PortResult` carries no sentence,
    // so `lastRefusal` is the only place the name can survive.
    const host = hostShell(
      hostThat("echo \"plot-host: cannot drive 'gitlab' — this script drives github, bitbucket\" >&2; exit 4"),
    );
    const answer = await host.backend();
    expect(answer).toEqual({ ok: false, why: 'unaskable' });
    const refusal = host.lastRefusal();
    expect(refusal?.kind).toBe('failed');
    expect(refusal?.said).toContain('gitlab');
  });

  it('still refuses where the script said nothing at all', async () => {
    // A script that exits 4 silently still refused, and a caller reading
    // `lastRefusal` after it must not read `null` and conclude the call
    // answered. The sentence falls back to the code.
    const host = hostShell(hostThat('exit 4'));
    expect(await host.backend()).toEqual({ ok: false, why: 'unaskable' });
    expect(host.lastRefusal()?.said).toContain('4');
  });

  it('keeps the script\'s words when pr-state exits 4', async () => {
    const host = hostShell(hostThat("echo 'this backend has no PR state' >&2; exit 4"));
    expect(await host.prState('feature/x')).toEqual({ ok: false, why: 'unaskable' });
    expect(host.lastRefusal()?.said).toBe('this backend has no PR state');
  });

  it('holds no refusal once the script names a host it drove', async () => {
    // The other half: a refusal that never clears would report the last
    // unknown host forever, and every caller reading `lastRefusal` after a
    // good call would back off for a reason that no longer exists.
    const host = hostShell(hostThat('echo github'));
    await host.backend();
    expect(host.lastRefusal()).toBeNull();
  });

  it('passes the word through unnarrowed', async () => {
    // Asserting only the refusal above would pass against an adapter that
    // refused everything.
    const answer = await hostShell(hostThat('echo bitbucket')).backend();
    expect(answer).toEqual({ ok: true, value: 'bitbucket' });
  });

  it('refuses a merge answer it does not recognise', async () => {
    const answer = await hostShell(hostThat('echo probably')).prMerged('some/branch');
    expect(answer).toEqual({ ok: false, why: 'failed' });
  });
});

/**
 * THE TWO LIMITS SURVIVE THE TRIP FROM THE SCRIPT.
 *
 * `plot-host.sh` splits its refusals off the host's wording — exit 5 for a spent
 * quota, exit 6 for a secondary limit — and that split is worth nothing if the
 * adapter folds them back into one word. Asserted through a real spawn of a real
 * script, so the exit code travels the production path.
 */
describe('a refusal names which limit it hit', () => {
  it('reads exit 5 as a spent quota', async () => {
    const host = hostShell(hostThat('echo "API rate limit already exceeded" >&2; exit 5'));
    await host.prList('open');
    expect(host.lastRefusal()?.kind).toBe('throttled');
  });

  it('reads exit 6 as a secondary limit', async () => {
    const host = hostShell(
      hostThat('echo "You have exceeded a secondary rate limit" >&2; exit 6'),
    );
    await host.prList('open');
    expect(host.lastRefusal()?.kind).toBe('secondary');
  });

  /**
   * The whole point of the split: the two arrive as different words. A single
   * assertion on either alone passes just as well against a mapping that
   * answers `throttled` for both.
   */
  it('keeps the two apart rather than answering one word for both', async () => {
    const quota = hostShell(hostThat('exit 5'));
    const secondary = hostShell(hostThat('exit 6'));
    await quota.prList('open');
    await secondary.prList('open');
    expect(quota.lastRefusal()?.kind).not.toBe(secondary.lastRefusal()?.kind);
  });

  /**
   * THE SPLIT FALLS ONE WAY ONLY. An exit code the mapping does not know must
   * not be promoted into a limit: both limit words counsel a wait, and a wait
   * does not fix an auth error.
   *
   * THE WITNESS WAS 7 UNTIL `plot-host.sh` SPENT IT. Seven is the partial
   * answer now, and a test asserting a code means nothing must be witnessed by
   * a code that means nothing — otherwise it passes for a reason it did not
   * intend and stops guarding the rule it was written for. Nine is unspent.
   */
  it('gives no exit code it does not know the more specific name', async () => {
    const host = hostShell(hostThat('exit 9'));
    await host.prList('open');
    expect(host.lastRefusal()?.kind).toBe('failed');
  });
});

describe('a healthy host that holds nothing', () => {
  it('reads an empty list as an answer, not a failure', async () => {
    // ABSENT IS NOT NONE. This is the assertion the two above exist to be
    // distinguishable from: a host asked and holding nothing answers `[]`, and
    // a caller must be able to tell that from a host that could not be reached.
    const answer = await hostShell(hostThat('exit 0')).prList('open');
    expect(answer).toEqual({ ok: true, value: [] });
  });

  it('reads a lookup miss as an answer carrying null', async () => {
    // `plot-host.sh` prints `{"state":"NONE"}` on exit 0 for a branch with no
    // PR, and its header is explicit that this is an answer. Reading it as a
    // failure would make "no PR yet" indistinguishable from an outage.
    const answer = await hostShell(
      hostThat('echo \'{"number":0,"state":"NONE","draft":false,"url":""}\''),
    ).prState('branch/with-no-pr');
    expect(answer).toEqual({ ok: true, value: null });
  });

  it('tells an empty list apart from both refusals', async () => {
    const script = hostThat('exit 0');
    const empty = await hostShell(script).prList('open');
    const broke = await hostShell(hostThat('exit 3')).prList('open');
    const cannot = await hostShell(hostThat('exit 4')).prList('open');
    expect(empty).not.toEqual(broke);
    expect(empty).not.toEqual(cannot);
  });
});

describe('a host that answers', () => {
  it('names a backend it recognises', async () => {
    expect(await hostShell(hostThat('echo bitbucket')).backend()).toEqual({
      ok: true,
      value: 'bitbucket',
    });
    expect(await hostShell(hostThat('echo github')).backend()).toEqual({
      ok: true,
      value: 'github',
    });
  });

  it('passes --with-checks to pr-state only when the caller asks for checks', async () => {
    const host = hostShell(hostThat(
      'case " $* " in *" --with-checks "*) c=green ;; *) c=unknown ;; esac\n'
      + 'printf \'{"number":7,"state":"OPEN","isDraft":false,"url":"u","checks":"%s"}\' "$c"',
    ));
    expect(await host.prState(7, { withChecks: true })).toMatchObject({ ok: true, value: { checks: 'green' } });
    expect(await host.prState(7)).toMatchObject({ ok: true, value: { checks: 'unknown' } });
  });

  it('reads the rollup items pr-state reports as the PR\'s check runs, and leaves them absent where none are reported', async () => {
    const host = hostShell(hostThat(
      'printf \'{"number":7,"state":"OPEN","checks":"green","checkRuns":[{"name":"build","status":"COMPLETED","conclusion":"SUCCESS","at":"2026-11-07T07:41:02Z"},{"name":"validate"}]}\'',
    ));
    expect(await host.prState(7, { withChecks: true })).toMatchObject({ ok: true, value: { checkRuns: [
      { name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS', at: '2026-11-07T07:41:02Z' },
      { name: 'validate', status: '', conclusion: '', at: '' },
    ] } });
    const none = await hostShell(hostThat('printf \'{"number":7,"state":"OPEN","checks":"unknown"}\'')).prState(7);
    expect(none.ok && none.value !== null && 'checkRuns' in none.value).toBe(false);
  });

  it('answers the merged question with each of its three words', async () => {
    for (const word of ['merged', 'not-merged', 'unknown'] as const) {
      const answer = await hostShell(hostThat(`echo ${word}`)).prMerged('some/branch');
      expect(answer).toEqual({ ok: true, value: word });
    }
  });

  it('reads exit 3 on the merged question as unknown, never as not-merged', async () => {
    // The one operation that overrides the exit-code mapping, and the reason it
    // does: every caller of `prMerged` is deciding whether to DELETE something,
    // so a host that could not be asked must not answer `not-merged`. It fails
    // safe toward keeping.
    const answer = await hostShell(hostThat('exit 3')).prMerged('some/branch');
    expect(answer).toEqual({ ok: true, value: 'unknown' });
  });

  it('passes a limit through, and omits it when unset', async () => {
    // The argument list is built by two ternaries. A limit that silently fails
    // to reach the script is how a truncated page reads as a complete one.
    const echoArgs = hostThat('printf "%s\\n" "$*" >&2; exit 0');
    await hostShell(echoArgs).prList('open', 25);
    const withLimit = await hostShell(
      hostThat('[ "$*" = "pr-list --state open --limit 25" ] || exit 1; exit 0'),
    ).prList('open', 25);
    expect(withLimit).toEqual({ ok: true, value: [] });
    const withoutLimit = await hostShell(
      hostThat('[ "$*" = "pr-list --state open" ] || exit 1; exit 0'),
    ).prList('open');
    expect(withoutLimit).toEqual({ ok: true, value: [] });
  });

  it('passes --since through, after --limit, and omits it when unset', async () => {
    const withSince = await hostShell(
      hostThat('[ "$*" = "pr-list --state merged --limit 500 --since 2026-10-20T12:33:56Z" ] || exit 1; exit 0'),
    ).prList('merged', 500, '2026-10-20T12:33:56Z');
    expect(withSince).toEqual({ ok: true, value: [] });
    const withoutSince = await hostShell(
      hostThat('[ "$*" = "pr-list --state merged --limit 500" ] || exit 1; exit 0'),
    ).prList('merged', 500);
    expect(withoutSince).toEqual({ ok: true, value: [] });
  });

  it('passes --draft only when the request asks for one', async () => {
    const request = { title: 't', body: 'b', head: 'idea/a-spec' };
    const withDraft = await hostShell(
      hostThat('case " $* " in *" --draft "*) exit 0 ;; *) exit 1 ;; esac'),
    ).prCreate({ ...request, draft: true });
    expect(withDraft).toEqual({ ok: true, value: '' });
    const withoutDraft = await hostShell(
      hostThat('case " $* " in *" --draft "*) exit 1 ;; *) exit 0 ;; esac'),
    ).prCreate(request);
    expect(withoutDraft).toEqual({ ok: true, value: '' });
  });
});

describe('branchRestrictions', () => {
  it('maps each exit of branch-restrictions to its answer', async () => {
    expect(await hostShell(hostThat('echo protected')).branchRestrictions('main')).toEqual({ ok: true, value: ['protected'] });
    expect(await hostShell(hostThat('exit 0')).branchRestrictions('main')).toEqual({ ok: true, value: [] });
    expect(await hostShell(hostThat('exit 3')).branchRestrictions('main')).toEqual({ ok: false, why: 'failed' });
    expect(await hostShell(hostThat('exit 4')).branchRestrictions('main')).toEqual({ ok: false, why: 'unaskable' });
  });

  it('reads a word it does not know as failed, never as unprotected', async () => {
    expect(await hostShell(hostThat('echo null')).branchRestrictions('main')).toEqual({ ok: false, why: 'failed' });
  });

  it('names the branch to the script', async () => {
    const answer = await hostShell(hostThat('[ "$1 $2" = "branch-restrictions release/2" ] && echo protected')).branchRestrictions('release/2');
    expect(answer).toEqual({ ok: true, value: ['protected'] });
  });
});

describe('commitStatus', () => {
  const write = {
    sha: 'abc123',
    state: 'success',
    context: 'plot/review',
    description: 'no HIGH findings',
    targetUrl: 'https://example.invalid/pr/1',
  };

  it('passes the commit, state, context, description and url as positional args', async () => {
    const echoArgs = hostThat(
      '[ "$1" = "commit-status" ] && [ "$2" = "abc123" ] && [ "$3" = "success" ] '
        + '&& [ "$4" = "plot/review" ] && [ "$5" = "no HIGH findings" ] '
        + '&& [ "$6" = "https://example.invalid/pr/1" ] || exit 1; exit 0',
    );
    const answer = await hostShell(echoArgs).commitStatus(write);
    expect(answer).toEqual({ ok: true, value: true });
  });

  it('reads exit 0 as answered true', async () => {
    const answer = await hostShell(hostThat('exit 0')).commitStatus(write);
    expect(answer).toEqual({ ok: true, value: true });
  });

  it('reads exit 1 and exit 3 as failed, not unaskable', async () => {
    // Bad arguments (1) and a broken write — a failed JWT sign, no
    // installation, a non-2xx response (3) — are both ordinary failures: a
    // caller may retry, but nothing here says the capability is permanently
    // absent.
    expect(await hostShell(hostThat('exit 1')).commitStatus(write)).toEqual({
      ok: false,
      why: 'failed',
    });
    expect(await hostShell(hostThat('exit 3')).commitStatus(write)).toEqual({
      ok: false,
      why: 'failed',
    });
  });

  it('reads exit 4 as unaskable — the backend cannot drive this write', async () => {
    // `plot-host.sh` exits 4 for `commit-status` on any backend but GitHub.
    const answer = await hostShell(hostThat('exit 4')).commitStatus(write);
    expect(answer).toEqual({ ok: false, why: 'unaskable' });
  });
});

describe('prReview', () => {
  it('passes the PR number and reads one JSON line as the reading', async () => {
    const reading = { sha: 'abc', state: 'absent', description: '', time: '', bypass: false };
    const answer = await hostShell(
      hostThat(`[ "$1 $2" = "pr-review 7" ] || exit 1; echo '${JSON.stringify(reading)}'`),
    ).prReview(7);
    expect(answer).toEqual({ ok: true, value: reading });
  });

  it('reads exit 3 as failed and exit 4 as unaskable', async () => {
    expect(await hostShell(hostThat('exit 3')).prReview(7)).toEqual({ ok: false, why: 'failed' });
    expect(await hostShell(hostThat('exit 4')).prReview(7)).toEqual({ ok: false, why: 'unaskable' });
  });
});

describe('reviewWriter', () => {
  /** A host whose `backend` answers `backend` and a writer script that runs `writer`. */
  const withWriter = (backend: string, writer: string): ShellContext => {
    const context = hostThat(`[ "$1" = backend ] && { echo ${backend}; exit 0; }; exit 1`);
    writeFileSync(join(context.scriptDir, 'plot-review-writer.ts'), writer);
    return context;
  };

  it('answers the login the script prints', async () => {
    const answer = await hostShell(withWriter('github', "console.log('plot-review[bot]');")).reviewWriter();
    expect(answer).toEqual({ ok: true, value: 'plot-review[bot]' });
  });

  it('answers an empty login where the script prints nothing: no key is declared', async () => {
    const answer = await hostShell(withWriter('github', '')).reviewWriter();
    expect(answer).toEqual({ ok: true, value: '' });
  });

  it('asks the script with `bitbucket` on Bitbucket and answers what it prints', async () => {
    const answer = await hostShell(withWriter('bitbucket', "console.log(process.argv[2] === 'bitbucket' ? 'review account' : 'wrong');")).reviewWriter();
    expect(answer).toEqual({ ok: true, value: 'review account' });
  });

  it('answers an empty login on Bitbucket where the script prints nothing: no Review identity is declared', async () => {
    const answer = await hostShell(withWriter('bitbucket', '')).reviewWriter();
    expect(answer).toEqual({ ok: true, value: '' });
  });

  it('answers an empty login on a backend with no writer reading, without running the script', async () => {
    const answer = await hostShell(withWriter('gitlab', "console.log('plot-review[bot]');")).reviewWriter();
    expect(answer).toEqual({ ok: true, value: '' });
  });

  it('answers unaskable or failed where the script exits non-zero', async () => {
    const answer = await hostShell(withWriter('github', 'process.exit(4);')).reviewWriter();
    expect(answer.ok).toBe(false);
  });
});

describe('prConversation', () => {
  it('answers unaskable: the conversation read is in-process only', async () => {
    const answer = await hostShell(hostThat('exit 0')).prConversation(7);
    expect(answer.ok).toBe(false);
    expect(answer).toMatchObject({ why: 'unaskable' });
  });
});

describe('prsOfCommit', () => {
  it('answers unaskable and runs no script', async () => {
    const context = hostThat(`touch "$(dirname "$0")/ran"; exit 0`);
    const answer = await hostShell(context).prsOfCommit('a'.repeat(40));
    expect(answer).toMatchObject({ ok: false, why: 'unaskable' });
    expect(existsSync(join(context.scriptDir, 'ran'))).toBe(false);
  });
});

describe('prReview statuses', () => {
  it('passes the statuses the script reports through to the reading', async () => {
    const reading = {
      sha: 'abc', state: 'success', description: '', time: 't', bypass: false,
      statuses: [{ state: 'success', description: '', time: 't', writer: 'jwloka' }],
    };
    const answer = await hostShell(hostThat(`echo '${JSON.stringify(reading)}'`)).prReview(7);
    expect(answer).toEqual({ ok: true, value: reading });
  });
});

describe('prReady', () => {
  it('passes the PR number and reads exit 0 as taken out of draft', async () => {
    const answer = await hostShell(hostThat('[ "$1 $2" = "pr-ready 7" ] || exit 1')).prReady(7);
    expect(answer).toEqual({ ok: true, value: undefined });
  });

  it('reads exit 3 as failed and exit 4 as unaskable', async () => {
    expect(await hostShell(hostThat('exit 3')).prReady(7)).toEqual({ ok: false, why: 'failed' });
    expect(await hostShell(hostThat('exit 4')).prReady(7)).toEqual({ ok: false, why: 'unaskable' });
  });
});

describe('prClose', () => {
  it('passes the PR number and reads exit 0 as closed', async () => {
    const answer = await hostShell(hostThat('[ "$1 $2" = "pr-close 7" ] && [ $# = 2 ] || exit 1')).prClose(7);
    expect(answer).toEqual({ ok: true, value: undefined });
  });

  it('reads exit 3 as failed and exit 4 as unaskable', async () => {
    expect(await hostShell(hostThat('exit 3')).prClose(7)).toEqual({ ok: false, why: 'failed' });
    expect(await hostShell(hostThat('exit 4')).prClose(7)).toEqual({ ok: false, why: 'unaskable' });
  });
});

describe('prComment', () => {
  it('passes the PR number and the body as one argument, and reads exit 0 as written', async () => {
    const answer = await hostShell(
      hostThat('[ "$1 $2" = "pr-comment 7" ] && [ "$3" = "two words" ] && [ $# = 3 ] || exit 1'),
    ).prComment(7, 'two words');
    expect(answer).toEqual({ ok: true, value: true });
  });

  it('passes the marker as a third argument only when one is given', async () => {
    const answer = await hostShell(
      hostThat('[ "$3" = "b" ] && [ "$4" = "<!-- m -->" ] && [ $# = 4 ] || exit 1'),
    ).prComment(7, 'b', '<!-- m -->');
    expect(answer).toEqual({ ok: true, value: true });
  });

  it('reads exit 3 as failed with the host’s words, and exit 4 as unaskable', async () => {
    const failing = hostShell(hostThat('echo "plot-host: HTTP 403" >&2; exit 3'));
    expect(await failing.prComment(7, 'b')).toEqual({ ok: false, why: 'failed' });
    expect(failing.lastRefusal()?.said).toBe('plot-host: HTTP 403');
    expect(await hostShell(hostThat('exit 4')).prComment(7, 'b')).toEqual({ ok: false, why: 'unaskable' });
  });
});

describe('the host’s words are read against what the entity allows', () => {
  /** One PR row as the host prints it, with everything the mapper reads. */
  const fullPr = {
    number: 42,
    repo: 'plot-pm/plot',
    head: 'infra/a-branch',
    base: 'main',
    state: 'MERGED',
    mergedAt: '2026-08-30T10:00:00Z',
    mergeCommit: 'abc123',
    draft: true,
    mergeable: 'conflicting',
    review: 'APPROVED',
    checks: 'failing',
    failing_checks: ['build'],
    url: 'https://github.com/plot-pm/plot/pull/42',
    author: 'jwloka',
  };

  it('reads every field a host states', async () => {
    const answer = await hostShell(
      hostThat(`cat <<'JSON'\n${JSON.stringify(fullPr)}\nJSON`),
    ).prList('all');
    expect(answer).toEqual({
      ok: true,
      value: [
        {
          number: 42,
          repo: 'plot-pm/plot',
          head: 'infra/a-branch',
          base: 'main',
          state: 'MERGED',
          mergedAt: '2026-08-30T10:00:00Z',
          mergeCommit: 'abc123',
          draft: true,
          mergeable: 'conflicting',
          review: 'APPROVED',
          checks: 'failing',
          failingChecks: ['build'],
          url: 'https://github.com/plot-pm/plot/pull/42',
          author: 'jwloka',
        },
      ],
    });
  });

  it('degrades an unrecognised word toward unknown, never toward confidence', async () => {
    // A host wording nobody has seen — a new `mergeable` state, a review verdict
    // from a backend that spells it differently. Each fallback is the
    // cannot-verify member of its own enum, so an unknown word can never arrive
    // in the domain as `mergeable` or `green`.
    const answer = await hostShell(
      hostThat(
        `echo '${JSON.stringify({
          number: 1,
          state: 'ROLLED_UP',
          mergeable: 'behind',
          review: 'COMMENTED',
          checks: 'flaky',
        })}'`,
      ),
    ).prList('all');
    expect(answer).toMatchObject({
      ok: true,
      value: [{ state: 'OPEN', mergeable: 'unknown', review: '', checks: 'unknown' }],
    });
  });

  it('fills every unstated field rather than carrying undefined inward', async () => {
    // A host that omits a field has not said it is empty, but the entity has no
    // absent case — so the mapper decides once, here, rather than every rule
    // downstream re-deciding it.
    const answer = await hostShell(hostThat("echo '{}'")).prState('main');
    expect(answer).toEqual({
      ok: true,
      value: {
        number: 0,
        repo: '',
        head: '',
        base: '',
        state: 'OPEN',
        mergedAt: null,
        mergeCommit: '',
        draft: false,
        mergeable: 'unknown',
        review: '',
        checks: 'unknown',
        failingChecks: [],
        url: '',
        author: '',
      },
    });
  });

  it('carries the base branch the host names', async () => {
    const answer = await hostShell(hostThat('echo \'{"number":3,"base":"release/1.0"}\'')).prState('3');
    expect(answer).toMatchObject({ ok: true, value: { number: 3, base: 'release/1.0' } });
  });

  it('reads a null mergedAt as null and keeps it apart from absent', async () => {
    const answer = await hostShell(hostThat('echo \'{"number":3,"mergedAt":null}\'')).prState('3');
    expect(answer).toMatchObject({ ok: true, value: { number: 3, mergedAt: null } });
  });
});

/**
 * The connector answering for its own limit.
 *
 * The script is faked the same way everything above is: a real `plot-host.sh`
 * on disk, spawned by the real adapter, printing what a real one prints.
 *
 * ONE OP IS ASKED, `limit`, and that is the whole of what this port meters.
 * `ci-limit` used to be asked in the same call on the grounds that CI is a
 * separate axis — which is true, and is why the build connector now answers it.
 * See `build-shell.test.ts`.
 */
describe('a connector answers for its limit', () => {
  /** A script answering `limit` with the given body. */
  const limitsOf = (git: string) =>
    hostThat(
      `case "$1" in\n` +
        `  limit) ${git === '' ? ':' : `printf '%s\\n' '${git}'`} ;;\n` +
        `esac\nexit 0`,
    );

  it('reads what the connector reported as an ACTUAL reading', async () => {
    // The GitHub case: `X-RateLimit-Limit`/`Remaining`/`Resource` off a real
    // response, which is the only reading that has ever been right — the
    // `rate_limit` endpoint reported 5000/5000 used 0 while these headers read
    // 1236 remaining, 3764 used, same account, seconds apart, 2026-09-01.
    const answer = await hostShell(
      limitsOf(
        '{"connector":"github","bucket":"graphql","limit":5000,"remaining":1236,"reset":1788269670,"basis":"actual"}',
      ),
    ).limit();
    expect(answer).toEqual({
      ok: true,
      value: [
        {
          connector: 'github',
          bucket: 'graphql',
          limit: 5000,
          remaining: 1236,
          resetAt: 1_788_269_670_000,
          basis: 'actual',
        },
      ],
    });
  });

  it('reads a value from experience as PREDICTED, and it is answered', async () => {
    // A `predicted` limit is not a failure. The adapter is telling the truth
    // about what it knows, and a caller that read this as `failed` would treat
    // an honest answer as an outage.
    const answer = await hostShell(
      limitsOf(
        '{"connector":"bitbucket","bucket":"api","limit":1000,"remaining":null,"reset":null,"basis":"predicted"}',
      ),
    ).limit();
    expect(answer).toEqual({
      ok: true,
      value: [
        {
          connector: 'bitbucket',
          bucket: 'api',
          limit: 1000,
          remaining: null,
          resetAt: null,
          basis: 'predicted',
        },
      ],
    });
  });

  it('reads a connector that reports nothing as UNKNOWN, never as free', async () => {
    const answer = await hostShell(
      limitsOf(
        '{"connector":"trello","bucket":"","limit":null,"remaining":null,"reset":null,"basis":"unknown"}',
      ),
    ).limit();
    expect(answer).toMatchObject({ ok: true, value: [{ basis: 'unknown', limit: null }] });
  });

  it('refuses to carry a number on an unknown basis', async () => {
    // A script that contradicted itself — `basis: unknown` beside a number — is
    // the collapse this slice exists to refuse. The mapper decides once, here,
    // rather than letting every rule downstream re-decide which field to trust.
    const answer = await hostShell(
      limitsOf('{"connector":"x","bucket":"","limit":5000,"basis":"unknown"}'),
    ).limit();
    expect(answer).toMatchObject({ ok: true, value: [{ limit: null }] });
  });

  it('degrades a basis word it does not recognise toward unknown', async () => {
    // The cannot-verify member of this enum is `unknown`. A word nobody has
    // seen must never arrive as `actual`, which is the one basis a caller is
    // entitled to trust.
    const answer = await hostShell(
      limitsOf('{"connector":"x","bucket":"b","limit":9,"basis":"guessed"}'),
    ).limit();
    expect(answer).toMatchObject({ ok: true, value: [{ basis: 'unknown', limit: null }] });
  });

  it('reads an absent remaining as null rather than as a spent bucket', async () => {
    // ABSENT IS NOT ZERO, and here it costs something real: `remaining: 0` says
    // every call is refused, while an unreported one says the connector did not
    // say. A fallback of 0 would read silence as exhaustion.
    const answer = await hostShell(
      limitsOf('{"connector":"github","bucket":"core","limit":5000,"basis":"actual"}'),
    ).limit();
    expect(answer).toMatchObject({ ok: true, value: [{ remaining: null, resetAt: null }] });
    const spent = await hostShell(
      limitsOf(
        '{"connector":"github","bucket":"core","limit":5000,"remaining":0,"basis":"actual"}',
      ),
    ).limit();
    expect(spent).toMatchObject({ ok: true, value: [{ remaining: 0 }] });
  });

  it('reports every bucket THIS connector meters, and no other service’s', async () => {
    // One connector metering two pools is the normal case — GitHub's REST and
    // GraphQL buckets refill independently. What is NOT here is CI: this repo
    // is GitHub + Actions and `ekzweb` is Bitbucket + Jenkins, so a caller
    // pacing against a reading from the wrong axis spends a budget it never
    // measured. That reading comes from the build connector now.
    const answer = await hostShell(
      limitsOf(
        '{"connector":"github","bucket":"core","limit":5000,"basis":"actual"}\n' +
          '{"connector":"github","bucket":"graphql","limit":5000,"basis":"actual"}',
      ),
    ).limit();
    expect(answer).toMatchObject({
      ok: true,
      value: [{ bucket: 'core' }, { bucket: 'graphql' }],
    });
  });

  it('answers an empty list where the connector meters nothing', async () => {
    // An ANSWER, and not `free`. There is no reading to read, which a caller
    // can tell from a reading that says 5000.
    expect(await hostShell(limitsOf('')).limit()).toEqual({ ok: true, value: [] });
  });

  it('fails where the git host could not be asked at all', async () => {
    // *Could not ask* and *asked, and it reports no limit* are different facts.
    // Collapsing them is how an outage reads as a connector with no budget.
    const answer = await hostShell(hostThat('exit 3')).limit();
    expect(answer).toEqual({ ok: false, why: 'failed' });
  });

  it('asks ci-limit nowhere — a CI outage is not this connector’s refusal', async () => {
    // THE MEASURED SEPARATION. A script that dies on `ci-limit` must not affect
    // this answer at all, because this port no longer asks it: a Jenkins that
    // is down says nothing about the GitHub budget the caller came for, and it
    // used to be able to overwrite the refusal that explained one.
    const script = hostThat(
      `case "$1" in\n` +
        `  limit) echo '{"connector":"github","bucket":"graphql","limit":5000,"basis":"actual"}' ;;\n` +
        `  ci-limit) exit 3 ;;\n` +
        `esac\nexit 0`,
    );
    const host = hostShell(script);
    expect(await host.limit()).toMatchObject({
      ok: true,
      value: [{ connector: 'github' }],
    });
    expect(host.lastRefusal()).toBeNull();
  });
});

describe('a refusal corrects the prediction for the rest of the session', () => {
  /** A script whose `limit` answer never changes, so only the adapter can learn. */
  const stubbornHost = () =>
    hostThat(
      `case "$1" in\n` +
        `  limit) echo '{"connector":"bitbucket","bucket":"api","limit":60,"basis":"predicted"}' ;;\n` +
        `esac\nexit 0`,
    );

  /** The limit one reading carries, or null. */
  const limitIn = (answer: Awaited<ReturnType<ReturnType<typeof hostShell>['limit']>>) =>
    answer.ok ? (answer.value[0]?.limit ?? null) : null;

  it('LOWERS the number the next read reports', async () => {
    // THE DISCRIMINATING ASSERTION. The script answers 60 every time, so if the
    // second read still says 60 the adapter learnt nothing — and a test that
    // only checked the basis was still `predicted` would have passed.
    const host = hostShell(stubbornHost());
    expect(limitIn(await host.limit())).toBe(60);
    host.observe('throttled');
    expect(limitIn(await host.limit())).toBe(30);
  });

  it('keeps correcting across refusals rather than resetting each read', async () => {
    const host = hostShell(stubbornHost());
    await host.limit();
    host.observe('throttled');
    await host.limit();
    host.observe('throttled');
    expect(limitIn(await host.limit())).toBe(15);
  });

  it('learns nothing from a call that succeeded', async () => {
    const host = hostShell(stubbornHost());
    await host.limit();
    host.observe('ok');
    expect(limitIn(await host.limit())).toBe(60);
  });

  it('leaves an ACTUAL reading alone — a header is not an inference', async () => {
    // A refusal beside a reported ceiling means something other than a wrong
    // ceiling: a secondary limit, a burst. Lowering the number the connector
    // itself gave would overwrite a measurement with a guess.
    const host = hostShell(
      hostThat(
        `case "$1" in\n` +
          `  limit) echo '{"connector":"github","bucket":"graphql","limit":5000,"remaining":1236,"basis":"actual"}' ;;\n` +
          `esac\nexit 0`,
      ),
    );
    expect(limitIn(await host.limit())).toBe(5000);
    host.observe('throttled');
    expect(limitIn(await host.limit())).toBe(5000);
  });

  it('keeps each session apart — one adapter’s learning is not another’s', async () => {
    // The correction is the SESSION's. Two adapters over the same script are
    // two sessions, and a correction leaking between them would be a persisted
    // record wearing a session's clothes — which is another slice's question.
    const learned = hostShell(stubbornHost());
    await learned.limit();
    learned.observe('throttled');
    expect(limitIn(await learned.limit())).toBe(30);
    expect(limitIn(await hostShell(stubbornHost()).limit())).toBe(60);
  });

  it('records nothing from a refusal observed before anything was read', async () => {
    // An observation is evidence about a reading. With no reading in hand there
    // is nothing to lower, and inventing one would be the adapter predicting a
    // connector it has not asked.
    const host = hostShell(stubbornHost());
    host.observe('throttled');
    expect(limitIn(await host.limit())).toBe(60);
  });
});

/**
 * A PARTIAL ANSWER KEEPS ITS ROWS.
 *
 * `plot-host.sh` exits 7 where several states were asked and some answered:
 * the answering states' rows are on stdout and the failures are named on
 * stderr. `a-partial-page-is-not-an-outage` (#951) taught the `Scripts` port to
 * read that and did not teach this one — `record()` sent 7 through
 * `refusalKindOfExit`, which knew only 5 and 6, and `resultOf` then discarded
 * the rows because every non-zero code is `failed` there.
 *
 * THESE PIN THE ADAPTER'S READING OF THE CODE, NOT A ROUTE `prList` CAN REACH.
 * `prList(state, limit)` passes ONE state, and `plot-host.sh:587` states that
 * with one state asked *"some answered and some did not"* is unreachable by
 * construction — a single-state call against a failing host exits 3. So the
 * scripts below exit 7 anyway, deliberately, because what is under test is
 * what this adapter does with the code when a caller on the multi-state route
 * produces one. The suite below this proves the script really spends 7.
 *
 * Do not delete these as unreachable. The contract is what is being pinned.
 */
describe('a host that answered some of what it was asked', () => {
  /** A script that prints two rows and exits 7, as the partial arm does. */
  const partialHost = () =>
    hostThat(
      [
        `echo '{"number":11,"state":"OPEN","head":"feature/a","url":"u1"}'`,
        `echo '{"number":12,"state":"OPEN","head":"feature/b","url":"u2"}'`,
        `echo "plot-host: pr-list: answered 2 of 3 states; missing: merged" >&2`,
        'exit 7',
      ].join('\n'),
    );

  it('keeps the rows the answering states printed', async () => {
    // THE ASSERTION THE HALF-FIX FAILS. Mapping the refusal kind and returning
    // `resultOf(run, parse)` unchanged still discards stdout on a non-zero
    // code, so a fix that only touches `refusalKindOfExit` passes every other
    // test here and fails this one.
    const answer = await hostShell(partialHost()).prList('all');
    expect(answer.ok).toBe(true);
    expect(answer.ok && answer.value.map((pr) => pr.number)).toEqual([11, 12]);
  });

  /**
   * A PARTIAL BOTH ANSWERS AND HAS SOMETHING TO REPORT, and this is the line a
   * later reader would otherwise re-litigate: `lastRefusal()` is NOT nulled.
   * The port documents it as *"the last refusal, or null where the last call
   * answered"*, and a partial answers only in part — the states that did not is
   * a fact no other reading carries, and the sentence names them.
   */
  it('still reports which states went missing', async () => {
    const host = hostShell(partialHost());
    await host.prList('all');
    expect(host.lastRefusal()?.said).toContain('missing: merged');
  });

  /**
   * `failed` IS A DECISION HERE, NOT A FALLBACK. The kind answers one question
   * — how long should a caller wait — and on a partial the states that did not
   * answer failed for ordinary reasons a wait does not fix. Neither limit word
   * may be promoted onto it, and a fourth kind would be a second place to read
   * the partiality from, which the rows already carry.
   */
  it('names the refusal `failed` rather than either limit', async () => {
    const host = hostShell(partialHost());
    await host.prList('all');
    expect(host.lastRefusal()?.kind).toBe('failed');
    expect(refusalKindOfExit(7)).toBe('failed');
  });

  /**
   * ROWS THAT WILL NOT PARSE ARE NO ANSWER AT ALL. The reflex fix wraps the
   * parse and lets a throw become `answered([])`, which reports a host holding
   * nothing — the one reading a partial must never collapse into, and the
   * failure #912 is made of.
   */
  it('refuses a partial whose rows are malformed rather than reading it as empty', async () => {
    const answer = await hostShell(
      hostThat('echo "{not json}"; echo "missing: merged" >&2; exit 7'),
    ).prList('all');
    expect(answer).toEqual({ ok: false, why: 'failed' });
  });

  /**
   * THE SINGLE-STATE ROUTE IS UNAFFECTED, which is the other half of the
   * unreachability above: `prList('open')` against a failing host gets the
   * total-refusal code, and nothing here changes what that means.
   */
  it('leaves a single-state refusal a refusal', async () => {
    const answer = await hostShell(hostThat('exit 3')).prList('open');
    expect(answer).toEqual({ ok: false, why: 'failed' });
  });

  /**
   * THE CODES THAT WERE ALREADY UNDERSTOOD ARE BYTE-IDENTICAL, pinned per code
   * rather than in aggregate. A refactor of `refusalKindOfExit` that widens 7's
   * arm into a range, or narrows 5 and 6 while adding it, fails here.
   */
  it.each([
    [3, 'failed'],
    [5, 'throttled'],
    [6, 'secondary'],
  ])('leaves exit %i reading %s, exactly as before', async (code, kind) => {
    const host = hostShell(hostThat(`exit ${code}`));
    const answer = await host.prList('open');
    expect(answer).toEqual({ ok: false, why: 'failed' });
    expect(host.lastRefusal()?.kind).toBe(kind);
    expect(refusalKindOfExit(code)).toBe(kind);
  });
});

/**
 * THE NUMBER IS THE SCRIPT'S, AND THIS IS WHERE THAT IS PROVED.
 *
 * Every case above writes its own `plot-host.sh`, so `EXIT_PARTIAL` could be
 * any integer and they would all still pass: they agree with themselves. A
 * constant naming a code the script does not spend is the failure a shared
 * exit-code file exists to prevent, and only the real script can refute it.
 *
 * So this runs the REAL `skills/plot/scripts/plot-host.sh` against a
 * PATH-stubbed `bb` that fails one of the three states `--state all` expands
 * to. What is faked is the host CLI and nothing else — the state loop, the
 * counting, and the exit code are production's.
 *
 * Bitbucket rather than GitHub deliberately: `bb pr list` has no `all` state,
 * so that arm calls once per state and is the one that can answer some and not
 * others. The backend is read from the remote, hence the fake repository.
 */
describe('the exit code this adapter reads is the one the script spends', () => {
  /**
   * A fake Bitbucket repository whose `bb` is the given script body.
   *
   * No `ShellContext` here: this spawns `plot-host.sh` itself rather than
   * going through the adapter, because what is under test is the SCRIPT's exit
   * code. Routing it through `hostShell` would put the reading being verified
   * on both sides of the assertion.
   */
  const repoWhoseBbIs = (body: string): { repoRoot: string; path: string } => {
    const root = mkdtempSync(join(tmpdir(), 'plot-host-real-'));
    shells.push(root);
    const bin = join(root, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'bb'), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, 'bb'), 0o755);
    execFileSync('git', ['init', '-q', '.'], { cwd: root });
    execFileSync('git', ['remote', 'add', 'origin', 'git@bitbucket.org:acme/widget.git'], {
      cwd: root,
    });
    return { repoRoot: root, path: `${bin}:${process.env.PATH ?? ''}` };
  };

  /**
   * Runs the real `plot-host.sh pr-list --state all` in that repository.
   *
   * The budget record and its concurrency slots live in the repository's own
   * `budget` directory, under a fixed account. The operator's record bounds a
   * Bitbucket account to one slot, so every `bb` call would otherwise wait
   * behind the machine's real agents.
   */
  const prListAll = (repo: { repoRoot: string; path: string }) =>
    spawnSync('bash', [join(realScriptDir, 'plot-host.sh'), 'pr-list', '--state', 'all'], {
      cwd: repo.repoRoot,
      env: {
        ...process.env,
        PATH: repo.path,
        PLOT_BUDGET_HOME: join(repo.repoRoot, 'budget'),
        PLOT_BUDGET_ACCOUNT: 'acme-reader',
      },
      encoding: 'utf8',
    });

  /**
   * A `bb` that refuses any request asking the `merged` state.
   *
   * It imitates the call the script makes: one
   * `bb api …?state=OPEN&state=MERGED&state=DECLINED&pagelen=50` for every
   * state, answered with a paginated `{"values": […]}` page.
   */
  const ONE_STATE_FAILS = [
    'for a in "$@"; do',
    '  case "$a" in *state=MERGED*) echo "bb: HTTP 500 on merged" >&2; exit 1;; esac',
    'done',
    `echo '{"pagelen":50,"values":[{"id":11,"title":"t","state":"OPEN","source":{"branch":{"name":"feature/a"}},"links":{"html":{"href":"u"}}}]}'`,
  ].join('\n');

  /** A `bb` that answers nothing at all. */
  const EVERY_STATE_FAILS = 'echo "bb: down" >&2\nexit 1';

  it('fails the whole listing when its one request fails, never on EXIT_PARTIAL', () => {
    // Every state travels in one request, so a refused request leaves no
    // state answered and no rows to print as a partial answer.
    const run = prListAll(repoWhoseBbIs(ONE_STATE_FAILS));
    expect(run.status).not.toBe(EXIT_PARTIAL);
    expect(run.status).not.toBe(0);
    expect(run.stdout.trim()).toBe('');
    expect(run.stderr).toContain('no state answered');
  });

  it('keeps a total outage on its own code, never on EXIT_PARTIAL', () => {
    // THE OTHER HALF OF THE CONTRACT. Where NO state answers the script keeps
    // the code it has always had, so an outage can never read as a partial
    // page — which is what lets the adapter above trust the rows.
    const run = prListAll(repoWhoseBbIs(EVERY_STATE_FAILS));
    expect(run.status).not.toBe(EXIT_PARTIAL);
    expect(run.stderr).toContain('no state answered');
  });
});

/**
 * `prState` over the REAL `plot-host.sh`, with only `gh` stubbed on PATH.
 *
 * The desk's early merge (`worker-loop.ts` `readPass`) acts on
 * `mergeable === 'conflicting'`. A fake script that prints the word would pass
 * while the real one never asks for it, so this runs production's script.
 */
describe('prState reads mergeability through the real script', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** A GitHub context whose `gh` prints the given `pr view` payload. */
  const githubWhoseGhSays = (payload: object): ShellContext => {
    const root = mkdtempSync(join(tmpdir(), 'plot-host-real-'));
    shells.push(root);
    const bin = join(root, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'gh'), `#!/usr/bin/env bash\nprintf '%s' '${JSON.stringify(payload)}'\n`);
    chmodSync(join(bin, 'gh'), 0o755);
    vi.stubEnv('PATH', `${bin}:${process.env.PATH ?? ''}`);
    vi.stubEnv('PLOT_HOST', 'github');
    vi.stubEnv('PLOT_BUDGET_HOME', join(root, 'budget'));
    vi.stubEnv('PLOT_BUDGET_ACCOUNT', 'octo-reader');
    return { repoRoot: root, scriptDir: realScriptDir };
  };

  it('answers conflicting for a PR GitHub reports CONFLICTING', async () => {
    const host = hostShell(
      githubWhoseGhSays({ number: 7, state: 'OPEN', isDraft: false, url: 'u', mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' }),
    );
    const answer = await host.prState('feature/x');
    expect(answer).toMatchObject({ ok: true, value: { number: 7, mergeable: 'conflicting' } });
  });

  describe('the head branch reaches the merge controller (#3058)', () => {
    const HEAD = 'a'.repeat(40);
    const LAST_GREEN = '6a321aee0df2'.padEnd(40, '0');
    const readPr = async (headRefName: string, statusCheckRollup: readonly object[] = [{ conclusion: 'SUCCESS' }]) => {
      const answer = await hostShell(
        githubWhoseGhSays({
          number: 3057, state: 'OPEN', isDraft: false, url: 'u', headRefName, headRefOid: HEAD,
          statusCheckRollup, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
        }),
      ).prState(3057);
      if (!answer.ok || answer.value === null) throw new Error('the stubbed host answered no PR');
      return answer.value;
    };
    const mergeWith = async (headRefName: string, statusCheckRollup?: readonly object[]) => {
      const out = handMerge(
        {
          caller: 'person',
          prHold: { kind: 'absent' },
          pr: await readPr(headRefName, statusCheckRollup),
          defaultBranch: { sha: LAST_GREEN, checks: 'green' },
          reviewWriter: '',
        },
        { pr: 3057, sha: HEAD, minHexLen: 7 },
      );
      return out.merge ? 'merge' : out.reason;
    };

    it('reads a failing plot/main as no check of the PR, so the PR still merges', async () => {
      const rollup = [{ conclusion: 'SUCCESS', name: 'validate' }, { context: 'plot/main', state: 'FAILURE' }];
      expect(await readPr('bug/main-repair-6a321aee0df2', rollup)).toMatchObject({ checks: 'green', ciChecks: 'green', failingChecks: [] });
      expect(await mergeWith('bug/main-repair-6a321aee0df2', rollup)).toBe('merge');
    });

    it('refuses a changeset-release head as release-pr', async () => {
      expect(await mergeWith('changeset-release/main')).toBe('release-pr');
    });
  });

  it('answers mergeable for a PR GitHub reports MERGEABLE', async () => {
    const host = hostShell(
      githubWhoseGhSays({ number: 7, state: 'OPEN', isDraft: false, url: 'u', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' }),
    );
    expect(await host.prState('feature/x')).toMatchObject({ ok: true, value: { mergeable: 'mergeable' } });
  });
});

describe('the signed-in account', () => {
  it('answers the login the script printed', async () => {
    const answer = await hostShell(hostThat('echo octo-reader')).account();
    expect(answer).toEqual({ ok: true, value: 'octo-reader' });
  });

  it('never answers `unknown` as a login, even on a zero exit', async () => {
    // `budget_account`'s group name for an unread account. As a login it
    // matches nothing and reads as a name.
    const answer = await hostShell(hostThat('echo unknown')).account();
    expect(answer).toEqual({ ok: false, why: 'failed' });
  });

  it('reads an unreadable hosts.yml (exit 3) as failed', async () => {
    const answer = await hostShell(hostThat('echo "no user" >&2; exit 3')).account();
    expect(answer).toEqual({ ok: false, why: 'failed' });
  });

  it('reads a host that stores no free username (exit 4) as unaskable', async () => {
    const answer = await hostShell(hostThat('exit 4')).account();
    expect(answer).toEqual({ ok: false, why: 'unaskable' });
  });
});

/**
 * A cross-repo `--repo` reference over the REAL `plot-host.sh`, with only `gh`
 * and `bb` stubbed on PATH (#2158). The checkout's own backend answers first;
 * only a clean miss asks the other drivable backend, once.
 */
describe('a cross-repo reference finds the host it lives on', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** What one stubbed CLI does: print a payload, or fail with a message. */
  type Cli = { json: string } | { fail: string };

  /** The shell body of one stubbed CLI; `bb` also answers its capability probe. */
  const cliBody = (cli: Cli, argvFile: string, probes: boolean): string =>
    [
      '#!/usr/bin/env bash',
      ...(probes
        ? [
            'if [[ "$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi',
            'if [[ "$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi',
          ]
        : []),
      `printf '%s\\n' "$@" > '${argvFile}'`,
      'json' in cli ? `printf '%s' '${cli.json}'` : `printf '%s\\n' '${cli.fail}' >&2\nexit 1`,
    ].join('\n');

  /** A checkout declaring `backend`, whose `gh` and `bb` behave as given. */
  const checkoutWhose = (backend: 'github' | 'bitbucket', gh: Cli, bb: Cli) => {
    const root = mkdtempSync(join(tmpdir(), 'plot-host-xrepo-'));
    shells.push(root);
    const bin = join(root, 'bin');
    mkdirSync(bin);
    const argv = { gh: join(root, 'gh.argv'), bb: join(root, 'bb.argv') };
    writeFileSync(join(bin, 'gh'), cliBody(gh, argv.gh, false));
    writeFileSync(join(bin, 'bb'), cliBody(bb, argv.bb, true));
    chmodSync(join(bin, 'gh'), 0o755);
    chmodSync(join(bin, 'bb'), 0o755);
    execFileSync('git', ['init', '-q', '.'], { cwd: root });
    vi.stubEnv('PATH', `${bin}:${process.env.PATH ?? ''}`);
    vi.stubEnv('PLOT_HOST', backend);
    vi.stubEnv('PLOT_BUDGET_HOME', join(root, 'budget'));
    vi.stubEnv('PLOT_BUDGET_ACCOUNT', 'octo-reader');
    vi.stubEnv('PLOT_HOST_OTHER', '');
    const context: ShellContext = { repoRoot: root, scriptDir: realScriptDir };
    return { host: hostShell(context), argv };
  };

  const REPO = 'quatico/the-github-side';
  const MERGED_PR = { json: '{"number":4711,"state":"MERGED","isDraft":false,"url":"https://github.test/pr/4711","mergeCommit":{"oid":"abc1234"}}' };
  const NO_PR = { fail: 'no pull requests found for 4711' };
  const DOWN = { fail: 'error connecting to api.github.com: 503 Service Unavailable' };

  it('asks the other backend on a clean miss, and answers what it holds', async () => {
    const { host } = checkoutWhose('bitbucket', MERGED_PR, NO_PR);
    const answer = await host.prState(4711, { repo: REPO });
    expect(answer).toMatchObject({ ok: true, value: { number: 4711, state: 'MERGED' } });
    // The retry answered, so no refusal is left from the first backend's miss.
    expect(host.lastRefusal()).toBeNull();
  });

  it('stays a clean miss when neither backend holds the PR', async () => {
    const { host } = checkoutWhose('bitbucket', NO_PR, NO_PR);
    expect(await host.prState(4711, { repo: REPO })).toEqual({ ok: true, value: null });
  });

  it('fails, never a false miss, when the other backend is unreachable', async () => {
    // `503`, not `command not found`: the latter is `is_lookup_miss`'s own
    // carve-out for "not a miss", so it cannot tell a correct retry from one
    // that discards a transport failure.
    const { host } = checkoutWhose('bitbucket', DOWN, NO_PR);
    expect(await host.prState(4711, { repo: REPO })).toEqual({ ok: false, why: 'failed' });
  });

  it('never asks the other backend when the checkout’s own holds the PR', async () => {
    const { host, argv } = checkoutWhose('github', MERGED_PR, { fail: 'bash: bb: command not found' });
    expect(await host.prState(4711, { repo: 'quatico/the-same-side' })).toMatchObject({
      ok: true,
      value: { state: 'MERGED' },
    });
    expect(existsSync(argv.bb)).toBe(false);
  });

  it('keeps the first backend’s own reason when that call fails, and never retries', async () => {
    const { host, argv } = checkoutWhose('bitbucket', MERGED_PR, {
      fail: 'error connecting to bitbucket.org: 503 Service Unavailable',
    });
    expect(await host.prState(4711, { repo: 'quatico/the-bitbucket-side' })).toEqual({ ok: false, why: 'failed' });
    expect(host.lastRefusal()?.said).toMatch(/503 Service Unavailable/);
    expect(existsSync(argv.gh)).toBe(false);
  });

  it('asks the other backend for a merged branch on a clean not-merged', async () => {
    // `pr-merged`'s GitHub arm reads the REST `pulls?head=<owner>:<branch>` rows, an array.
    const { host } = checkoutWhose(
      'bitbucket',
      { json: '[{"number":1,"state":"closed","merged_at":"2026-10-20T00:00:00Z","updated_at":"2026-10-20T00:00:00Z","head":{"ref":"feature/lives-on-github","sha":null},"base":{"ref":"main"}}]' },
      { fail: 'no pull requests found for feature/lives-on-github' },
    );
    expect(await host.prMerged('feature/lives-on-github', { repo: REPO })).toEqual({ ok: true, value: 'merged' });
  });

  it('answers unknown, never not-merged, when the other backend is unreachable', async () => {
    const { host } = checkoutWhose('bitbucket', DOWN, { fail: 'no pull requests found for feature/lives-on-github' });
    expect(await host.prMerged('feature/lives-on-github', { repo: REPO })).toEqual({ ok: true, value: 'unknown' });
  });

  it('asks only the checkout’s own backend where no repo is named', async () => {
    const { host, argv } = checkoutWhose('bitbucket', MERGED_PR, NO_PR);
    expect(await host.prState(4711)).toEqual({ ok: true, value: null });
    expect(existsSync(argv.gh)).toBe(false);
  });
});
