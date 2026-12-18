import { describe, expect, it } from 'vitest';
import {
  actionEntry,
  controllerGateArm,
  hasNoReceipt,
  isFinalHttpAction,
  type ControllerAction,
  type ControllerGateReadings,
  mayRunController,
  mergeCalls,
  mergeTargets,
  prHoldMergeRefusal,
  prHoldUnreadRefusal,
  unpinnedMerges,
  unpinnedMergeRefusal,
  withoutMessageSinks,
  withoutQuotedHeredocs,
} from '../src/rules/controller-gate.ts';
import { controllerRefusal, finalControllerRefusal } from '../src/rules/controller-work-refusal.ts';
import { controllerHttpAction, controllerInvocation } from '../src/rules/ci-suite.ts';
import { prPersonHold } from '../src/rules/pr-hold-person.ts';
import type { PrHoldReading } from '../src/entities/pr-hold-person.ts';

describe('withoutQuotedHeredocs', () => {
  it('blanks the body of a single-quoted heredoc and keeps the opener, the terminator and every line', () => {
    const command = "cat <<'EOF'\nplot-deliver.sh x\nEOF\nls";
    expect(withoutQuotedHeredocs(command)).toBe(`cat <<'EOF'\n${' '.repeat(17)}\nEOF\nls`);
  });

  it('accepts <<- with a tab-indented terminator', () => {
    expect(withoutQuotedHeredocs("cat <<-'END'\n\tbody\n\tEND\nls")).toBe("cat <<-'END'\n     \n\tEND\nls");
  });

  it('blanks the body of a heredoc inside a quoted $( ) substitution', () => {
    const command = ['git commit -m "$(cat <<\'EOF\'', 'plot-deliver.sh flipped it', 'EOF', ')"'].join('\n');
    const stripped = withoutQuotedHeredocs(command);
    expect(stripped.split('\n')[1].trim()).toBe('');
    expect(controllerInvocation(stripped)).toBeNull();
  });

  // Outside #2518's diff, found in its review (#2544): the old line reader
  // took `<< 'x'` out of `<<< 'x'` and dropped every later line.
  it('reads a here-string as no heredoc and drops no later line', () => {
    const command = "git log <<< 'x'\nbash skills/plot/scripts/plot-deliver.sh slug";
    expect(withoutQuotedHeredocs(command)).toBe(command);
    expect(controllerInvocation(withoutQuotedHeredocs(command))).toBe('deliver');
  });

  it('reads a << inside quotes as no heredoc', () => {
    const command = ['echo "<<\'X\'"', 'plot-deliver.sh slug', 'X'].join('\n');
    expect(withoutQuotedHeredocs(command)).toBe(command);
  });

  it('returns an unterminated heredoc unchanged', () => {
    const command = "cat <<'EOF'\nplot-deliver.sh slug";
    expect(withoutQuotedHeredocs(command)).toBe(command);
  });

  it('keeps an unquoted or double-quoted body', () => {
    const unquoted = 'cat <<EOF\nplot-deliver.sh x\nEOF';
    expect(withoutQuotedHeredocs(unquoted)).toBe(unquoted);
    const double = 'cat <<"EOF"\nplot-deliver.sh x\nEOF';
    expect(withoutQuotedHeredocs(double)).toBe(double);
  });
});

describe('withoutMessageSinks', () => {
  // Issue #2440: the gate refused a commit message that only names a gated
  // script, never runs one — `controllerInvocation` reads this output, so
  // these pin the reading through that function, the same as the heredoc strip above.
  it('blanks a git commit -m value naming a gated script', () => {
    const command = 'git commit -m "plot-deliver.sh flipped only the Status block"';
    expect(controllerInvocation(withoutMessageSinks(command))).toBeNull();
  });

  it('blanks a git commit -m value in a loop body', () => {
    const command = 'for i in 1; do git commit -m "plot-deliver.sh"; done';
    expect(controllerInvocation(withoutMessageSinks(command))).toBeNull();
  });

  it('blanks a git commit --message value naming a gated script', () => {
    const command = 'git commit --message "plot-deliver.sh flipped only the Status block"';
    expect(controllerInvocation(withoutMessageSinks(command))).toBeNull();
  });

  it('blanks an unquoted git commit -F - heredoc body naming a gated script', () => {
    const command = ['git commit -F - <<EOF', 'plot-deliver.sh flipped only the Status block', 'EOF'].join('\n');
    expect(controllerInvocation(withoutMessageSinks(withoutQuotedHeredocs(command)))).toBeNull();
  });

  it('blanks the reason argument of plot-state-receipt.sh --unowned-action', () => {
    const command = 'plot-state-receipt.sh --unowned-action deliver some-slug "plot-deliver.sh flipped only the Status block"';
    expect(controllerInvocation(withoutMessageSinks(command))).toBeNull();
  });

  it('never blanks a heredoc body holding a $( ) substitution — it can still invoke a gated script', () => {
    const command = ['git commit -F - <<EOF', 'written by $(plot-deliver.sh --note)', 'EOF'].join('\n');
    expect(controllerInvocation(withoutMessageSinks(withoutQuotedHeredocs(command)))).toBe('deliver');
  });

  it('never blanks a heredoc body holding a backtick substitution', () => {
    const body = 'written by `plot-deliver.sh --note`';
    const command = ['git commit -F - <<EOF', body, 'EOF'].join('\n');
    expect(withoutMessageSinks(withoutQuotedHeredocs(command))).toContain(body);
  });

  it('does not touch a heredoc feeding a command other than git commit -F -', () => {
    const command = ['cat <<EOF', 'plot-deliver.sh x', 'EOF'].join('\n');
    expect(withoutMessageSinks(command)).toBe(command);
  });

  it('still reads a gated script that follows a blanked -m value on the same line', () => {
    const command = 'git commit -m "unrelated text" && bash plot-dispatch.sh slug';
    expect(controllerInvocation(withoutMessageSinks(command))).toBe('dispatch');
  });

  it('a real invocation beside a stripped commit message still refuses', () => {
    const command = ['plot-dispatch.sh slug && git commit -F - <<EOF', 'and we recorded it', 'EOF'].join('\n');
    expect(controllerInvocation(withoutMessageSinks(withoutQuotedHeredocs(command)))).toBe('dispatch');
  });

  it('does not treat git push as git commit', () => {
    const command = 'git push origin plot-deliver.sh-notes';
    expect(withoutMessageSinks(command)).toBe(command);
  });

  it('leaves an empty segment from a doubled delimiter untouched', () => {
    const command = 'git commit -m "plot-deliver.sh flipped only the Status block" && && ls';
    expect(controllerInvocation(withoutMessageSinks(command))).toBeNull();
  });
});

describe('withoutMessageSinks never blanks what the shell runs (#2544)', () => {
  const D = 'skills/plot/scripts/plot-deliver.sh';
  const read = (command: string): string => withoutMessageSinks(withoutQuotedHeredocs(command));

  // HIGH 1: a substitution in a -m/--message value or a receipt reason runs before git does.
  it.each([
    ['a $( ) in -m', `git commit -m "$(bash ${D} slug)"`],
    ['a backtick in -m', `git commit -m "\`bash ${D} slug\`"`],
    ['a bare $( ) in -m', `git commit -m $(bash ${D} slug)`],
    ['a $( ) in --message=', `git commit --message="$(bash ${D} slug)"`],
    ['a $( ) after -am', `git commit -am "$(bash ${D} slug)"`],
    ['a backslash-newline that joins $( ) in -m', `git commit -m "$\\\n(bash ${D} slug)"`],
    ['a $( ) in a receipt reason', `plot-state-receipt.sh --unowned-action deliver s "$(${D} x)"`],
    // HIGH 2: the heredoc belongs to sh or bash, not to git commit -F -.
    ['a heredoc fed to sh piped into git commit -F -', ['sh <<EOF | git commit -F -', `bash ${D} slug`, 'EOF'].join('\n')],
    ['a heredoc fed to bash beside git commit -F -', ['bash <<A && git commit -F - <<B', `bash ${D} slug`, 'A', 'msg', 'B'].join('\n')],
    // HIGH 3: a false or unterminated tag hides no later line.
    ['a here-string on git commit -F -', ['git commit -F - <<< "x"', `bash ${D} slug`].join('\n')],
    ['a << inside quotes', ['echo "<<EOF" | git commit -F -', `bash ${D} slug`].join('\n')],
    ['an unterminated heredoc', ['git commit -F - <<EOF', `bash ${D} slug`].join('\n')],
    // MEDIUM 1: the receipt script is an argument here, not the program.
    ['the receipt name as an argument of bash -c', `bash -c '"\${@:4}"' plot-state-receipt.sh --unowned-action a b bash ${D} slug`],
    ['the receipt name as an argument of echo', `echo plot-state-receipt.sh --unowned-action a b; bash ${D} slug`],
  ])('keeps %s readable as a run', (_label, command) => {
    expect(controllerInvocation(read(command))).toBe('deliver');
  });

  it('keeps an unpinned merge inside a quoted -m substitution readable', () => {
    expect(unpinnedMerges(read('git commit -m "$(gh pr merge 12)"'))).toEqual(['gh']);
  });

  it('keeps every line, and every new line in place', () => {
    const command = ['git commit -m "title', '', 'plot-deliver.sh flipped it"', 'git commit -F - <<EOF', 'plot-deliver.sh', 'EOF', 'ls'].join('\n');
    const stripped = read(command);
    expect(stripped.length).toBe(command.length);
    expect([...stripped].map((c, i) => (c === '\n' ? i : -1)).filter((i) => i >= 0)).toEqual(
      [...command].map((c, i) => (c === '\n' ? i : -1)).filter((i) => i >= 0),
    );
    expect(controllerInvocation(stripped)).toBeNull();
  });
});

describe('withoutMessageSinks reads the commit forms agents use (#2440)', () => {
  it.each([
    ['a ; inside the quoted -m value', 'git commit -m "plot-deliver.sh: fix; retry"'],
    ['a multi-line -m value', ['git commit -m "plot: record', '', 'plot-deliver.sh flipped the field"'].join('\n')],
    ['-am', 'git commit -am "plot-deliver.sh flipped the field"'],
    ['-m with the value attached', 'git commit -m"plot-deliver.sh flipped the field"'],
    ['git -C <dir> commit', 'git -C /tmp/x commit -m "plot-deliver.sh flipped the field"'],
    ['a single-quoted -m value holding backticks', "git commit -m 'use `plot-deliver.sh` there'"],
    ['a $VAR in the -m value', 'git commit -m "plot-deliver.sh flipped $FIELD"'],
    ['a double-quoted heredoc delimiter', ['git commit -F - <<"EOF"', 'plot-deliver.sh flipped it', 'EOF'].join('\n')],
    ['-F - after other flags', ['git commit -s -F - <<EOF', 'plot-deliver.sh flipped it', 'EOF'].join('\n')],
    ['the receipt run by bash', 'bash skills/plot/scripts/plot-state-receipt.sh --unowned-action deliver s plot-deliver.sh flipped'],
    ['the quoted $(cat <<\'EOF\') commit form', ['git commit -m "$(cat <<\'EOF\'', 'plot-deliver.sh flipped it', 'EOF', ')"'].join('\n')],
  ])('blanks %s', (_label, command) => {
    expect(controllerInvocation(withoutMessageSinks(withoutQuotedHeredocs(command)))).toBeNull();
  });

  it.each([
    ['a program before git that it does not know', 'command git commit -m "plot-deliver.sh flipped"'],
    ['a git option it does not know', 'git --exec-path=/x commit -m "plot-deliver.sh flipped"'],
    ['a case statement on the line', 'case x in a) git commit -m "plot-deliver.sh flipped";; esac'],
  ])('leaves %s unchanged', (_label, command) => {
    expect(withoutMessageSinks(command)).toBe(command);
  });
});

describe('withoutMessageSinks reads each git commit option form', () => {
  const heredoc = (opener: string): string => [opener, 'plot-deliver.sh flipped it', 'EOF'].join('\n');

  it.each([
    ['an unquoted --message= value', 'git commit --message=plot-deliver.sh'],
    ['a --message= value quoted as a whole word', 'git commit "--message=plot-deliver.sh flipped"'],
    ['a flag-only global option before commit', 'git --no-pager commit -m "plot-deliver.sh flipped"'],
    ['--file=- with a heredoc', heredoc('git commit --file=- <<EOF')],
    ['-F - closing a cluster', heredoc('git commit -aF - <<EOF')],
    ['-F- closing a cluster', heredoc('git commit -aF- <<EOF')],
    ['a -m after a path, an unknown short option and -C in both forms', 'git commit --amend -uno -CHEAD -C HEAD file.txt -m "plot-deliver.sh flipped"'],
  ])('blanks %s', (_label, command) => {
    expect(controllerInvocation(withoutMessageSinks(command))).toBeNull();
  });

  it.each([
    ['a word before commit with an unknown value', 'git $SUB commit -m "plot-deliver.sh flipped"'],
    ['git with global options and no subcommand', 'git --no-pager -C plot-deliver.sh'],
    ['a -m after --', 'git commit -- -m plot-deliver.sh'],
    ['a --message= value joined by a backslash-newline', 'git commit --message=plot-deliver.sh\\\nx'],
    ['a heredoc beside -F <file>', heredoc('git commit -F msg.txt <<EOF')],
    ['a heredoc beside -F <file> closing a cluster', heredoc('git commit -aF msg.txt <<EOF')],
  ])('leaves %s unchanged', (_label, command) => {
    expect(withoutMessageSinks(command)).toBe(command);
  });
});

describe('mayRunController', () => {
  it.each([
    'bash plot-deliver.sh x',
    'node board/plot-approve.mjs x',
    'bash *.sh',
    'node b/plot-appro?e.mjs',
    'gh pr merge 1',
    'plot-host.sh pr-merge 1',
    'node board/plot-ask.mjs release-approve 1 abc1234',
    'curl -X POST http://localhost:4000/api/release',
    'curl -X POST http://localhost:4000/api/release-approve',
    'curl -X POST http://localhost:4000/api/restart',
    'curl -X POST http://localhost:4000/api/loose-delete',
    'curl -X POST http://localhost:4000/api/needs-design',
    'curl -X POST http://localhost:4000/api/supersede',
    'curl -X POST http://localhost:4000/api/story-status',
  ])('passes %s', (command) => expect(mayRunController(command)).toBe(true));

  it.each(['ls -la', 'git commit -m x', 'pnpm test', 'curl http://localhost:4000/api/dispatch'])('skips %s', (command) =>
    expect(mayRunController(command)).toBe(false),
  );
});

describe('controllerInvocation reads plot-ask.mjs and the gated HTTP routes', () => {
  it('answers release-approve for plot-ask.mjs release-approve', () => {
    expect(controllerInvocation('node skills/plot/scripts/board/plot-ask.mjs release-approve 1 abc1234')).toBe('release-approve');
  });

  it('answers null for a different plot-ask.mjs subcommand', () => {
    expect(controllerInvocation('node skills/plot/scripts/board/plot-ask.mjs merge 1 abc1234')).toBeNull();
  });

  it.each([
    ['release', 'curl -X POST http://localhost:4000/api/release'],
    ['release-approve', 'curl -X POST http://localhost:4000/api/release-approve'],
    ['restart', 'curl -X POST http://localhost:4000/api/restart'],
    ['loose-delete', 'curl -X POST http://localhost:4000/api/loose-delete'],
    ['needs-design', 'curl -X POST http://localhost:4000/api/needs-design'],
    ['supersede', 'curl -X POST http://localhost:4000/api/supersede'],
    ['story-status', 'curl -X POST http://localhost:4000/api/story-status'],
    ['release-finish', 'curl -X POST http://localhost:4000/api/release-finish'],
    ['release-hold', 'curl -X POST http://localhost:4000/api/release-hold'],
    ['release-hold-lift', 'curl -X POST http://localhost:4000/api/release-hold-lift'],
    ['pr-hold', 'curl -X POST http://localhost:4000/api/pr-hold'],
    ['pr-hold-lift', 'curl -X POST http://localhost:4000/api/pr-hold-lift'],
    ['amend', 'curl -X POST http://localhost:4000/api/amend'],
    ['edit-hold', 'curl -X POST http://localhost:4000/api/edit-hold'],
    ['edit-hold-lift', 'curl -X POST http://localhost:4000/api/edit-hold-lift'],
  ])('answers %s for a POST to its route', (action, command) => expect(controllerInvocation(command)).toBe(action));

  it('reads /api/pr-hold-lift as pr-hold-lift, never as /api/pr-hold', () => {
    expect(controllerHttpAction('curl -X POST http://localhost:4000/api/pr-hold-lift -d \'{"pr":3940}\'')).toBe('pr-hold-lift');
    expect(controllerHttpAction('curl --json \'{"pr":3940}\' http://localhost:4000/api/pr-hold')).toBe('pr-hold');
    expect(mayRunController('curl -X POST http://localhost:4000/api/pr-hold')).toBe(true);
  });

  it('reads /api/edit-hold-lift as edit-hold-lift, never as /api/edit-hold', () => {
    expect(controllerHttpAction('curl -X POST http://localhost:4000/api/edit-hold-lift -d \'{"branch":"bug/x"}\'')).toBe('edit-hold-lift');
    expect(controllerHttpAction('curl --json \'{"branch":"bug/x","reason":"r"}\' http://localhost:4000/api/edit-hold')).toBe('edit-hold');
    expect(mayRunController('curl -X POST http://localhost:4000/api/edit-hold')).toBe(true);
    expect(mayRunController('curl -X POST http://localhost:4000/api/amend')).toBe(true);
  });

  it.each([
    ['a GET of /api/pr-hold', 'curl http://localhost:4000/api/pr-hold'],
    ['a GET of /api/pr-hold-lift', 'curl -X GET http://localhost:4000/api/pr-hold-lift'],
    ['a GET of /api/amend', 'curl http://localhost:4000/api/amend'],
    ['a GET of /api/edit-hold', 'curl http://localhost:4000/api/edit-hold'],
  ])('does not refuse %s', (_label, command) => {
    expect(controllerInvocation(command)).toBeNull();
    expect(controllerHttpAction(command)).toBeNull();
  });

  it('answers restart for --request POST', () => {
    expect(controllerInvocation('curl --request POST http://localhost:4000/api/restart')).toBe('restart');
  });

  it.each([
    // A quoted URL or method: the quote must not hide the route or the method.
    ['a quoted URL', 'release', 'curl -X POST "http://localhost:4000/api/release"'],
    ['a single-quoted URL', 'release-approve', "curl -X POST 'http://localhost:4000/api/release-approve'"],
    ['a quoted method', 'release', "curl -X 'POST' http://localhost:4000/api/release"],
    ['a quoted --request value', 'restart', 'curl --request="POST" http://localhost:4000/api/restart'],
    // A short option group: `-X` may be glued to its value or end the group.
    ['a grouped short option', 'release', 'curl -sXPOST http://localhost:4000/api/release'],
    ['a group ending at X', 'restart', 'curl -sX POST http://localhost:4000/api/restart'],
    ['--request=POST', 'release', 'curl --request=POST http://localhost:4000/api/release'],
    // A body flag makes curl POST with no method named at all.
    ['-d', 'release', 'curl -d \'{"slug":"x","version":"1.2.3"}\' http://localhost:4000/api/release'],
    ['a glued -d value', 'release', 'curl -d@body.json http://localhost:4000/api/release'],
    ['--data', 'release', 'curl --data slug=x http://localhost:4000/api/release'],
    ['--data-raw', 'release-approve', 'curl --data-raw slug=x http://localhost:4000/api/release-approve'],
    ['--data-binary', 'restart', 'curl --data-binary @b.json http://localhost:4000/api/restart'],
    ['--data-urlencode', 'release', 'curl --data-urlencode slug=x http://localhost:4000/api/release'],
    ['--json', 'release', 'curl --json \'{"slug":"x"}\' http://localhost:4000/api/release'],
    ['-F', 'restart', 'curl -F slug=x http://localhost:4000/api/restart'],
    ['--form', 'release', 'curl --form slug=x http://localhost:4000/api/release'],
    // wget names its method with --method and implies a POST from a body flag.
    ['wget --post-data', 'release', 'wget --post-data=slug=x http://localhost:4000/api/release'],
    ['wget --post-file', 'release', 'wget --post-file=b.json http://localhost:4000/api/release'],
    ['wget --body-data', 'restart', 'wget --body-data=slug=x http://localhost:4000/api/restart'],
    ['wget --method=POST', 'restart', 'wget --method=POST http://localhost:4000/api/restart'],
    ['wget --method POST', 'release-approve', 'wget --method POST http://localhost:4000/api/release-approve'],
    // httpie takes a method as its first operand, and POSTs on a body item.
    ['httpie with a method', 'release', 'http POST :4000/api/release'],
    ['the https binary', 'release-approve', 'https POST localhost:4000/api/release-approve'],
    ['the httpie binary', 'restart', 'httpie POST :4000/api/restart'],
    ['httpie body items', 'release', 'http :4000/api/release slug=x version=1.2.3'],
    ['an httpie raw-JSON item', 'release', 'http :4000/api/release count:=1'],
    ['an httpie file item', 'release', 'http :4000/api/release body@b.json'],
    // A read segment ahead of the real call is skipped, not matched.
    ['a grep ahead of the POST', 'release', 'grep release-approve notes.md && curl -X POST http://localhost:4000/api/release'],
  ])('answers %s for %s written as %s', (_label, action, command) => {
    expect(controllerInvocation(command)).toBe(action);
    expect(controllerHttpAction(command)).toBe(action);
    expect(mayRunController(command)).toBe(true);
  });

  it.each([
    ['no method (GET by default)', 'curl http://localhost:4000/api/release'],
    ['an explicit GET', 'curl -X GET http://localhost:4000/api/release'],
    ['a POST to a different route', 'curl -X POST http://localhost:4000/api/dispatch'],
    ['a quoted GET', 'curl "http://localhost:4000/api/release"'],
    // `skills/plot-release/SKILL.md:487` polls this route while a release runs.
    ['the per-plan release poll', 'curl -s http://localhost:4000/api/release/my-slug'],
    ['a quoted release poll', 'curl "http://localhost:4000/api/release/my-slug"'],
    ['httpie polling the release', 'http GET :4000/api/release/my-slug'],
    // An explicit method wins over one a body flag implies, as curl does.
    ['a body flag an explicit GET overrides', 'curl -d slug=x -X GET http://localhost:4000/api/release'],
    ['wget with an explicit GET', 'wget --method=GET --post-data=slug=x http://localhost:4000/api/release'],
    ['httpie with an explicit GET and a body item', 'http GET :4000/api/release slug=x'],
    // httpie items that send no body.
    ['an httpie header', 'http :4000/api/release X-Token:abc'],
    ['an httpie query parameter', 'http :4000/api/release q==1'],
    ['a bare httpie URL', 'http :4000/api/release'],
    ['a route the name only prefixes', 'curl -X POST http://localhost:4000/api/release2'],
    ['a POST by a program that makes no request', 'node tools/post.mjs -X POST http://localhost:4000/api/release'],
    ['an empty segment between two separators', 'echo start ;; echo done'],
    ['an httpie flag, which is not a method or body operand', 'http -v :4000/api/release'],
    ['a trailing -X with no value', 'curl http://localhost:4000/api/release -X'],
  ])("keeps today's null answer for %s", (_label, command) => {
    expect(controllerInvocation(command)).toBeNull();
    expect(controllerHttpAction(command)).toBeNull();
  });

  it.each([
    ['a grep for the subcommand', 'grep release-approve docs/plans/2026-11-03-who-may-approve-a-release-and.md'],
    ['a cat of a file naming it', 'cat notes/release-approve.md'],
    ['a comment naming plot-ask.mjs release-approve', '# plot-ask.mjs release-approve runs the merge'],
    [
      'a single-quoted heredoc body naming the route',
      withoutQuotedHeredocs(["cat <<'EOF'", 'curl -X POST http://localhost:4000/api/release', 'EOF'].join('\n')),
    ],
  ])('leaves %s as a read', (_label, command) => expect(controllerInvocation(withoutMessageSinks(command))).toBeNull());
});

describe('controllerHttpAction', () => {
  it.each([
    ['release', 'curl -X POST http://localhost:4000/api/release'],
    ['release-approve', 'curl -X POST http://localhost:4000/api/release-approve'],
    ['restart', 'curl -X POST http://localhost:4000/api/restart'],
    ['loose-delete', 'curl -X POST http://localhost:4000/api/loose-delete'],
    ['needs-design', 'curl -X POST http://localhost:4000/api/needs-design'],
    ['supersede', 'curl -X POST http://localhost:4000/api/supersede'],
    ['story-status', 'curl -X POST http://localhost:4000/api/story-status'],
  ])('answers %s for a POST to its route', (action, command) => expect(controllerHttpAction(command)).toBe(action));

  it('answers null for the plot-ask.mjs script call, which is not an HTTP request', () => {
    expect(controllerHttpAction('node skills/plot/scripts/board/plot-ask.mjs release-approve 1 abc1234')).toBeNull();
  });

  it('answers null for a GET', () => {
    expect(controllerHttpAction('curl http://localhost:4000/api/release')).toBeNull();
  });

  it('does not read a release-finish POST as release', () => {
    expect(controllerHttpAction('curl -X POST http://localhost:4000/api/release-finish')).not.toBe('release');
  });
});

describe('finalControllerRefusal', () => {
  const dir = '/plugins/plot/skills/plot/scripts';

  it('names the board button and plot-ask.mjs for release-approve, and offers no receipt bypass', () => {
    const text = finalControllerRefusal('release-approve', dir);
    expect(text).toContain(`node ${dir}/board/plot-ask.mjs release-approve <pr> <sha>`);
    expect(text).toContain("board's Approve release button");
    expect(text).not.toContain('plot-state-receipt.sh');
    expect(text).not.toContain('unowned-action');
  });

  it('names the board button for release, and the receipt and bundle as the shell route', () => {
    const text = finalControllerRefusal('release', dir);
    expect(text).toContain('POST /api/release');
    expect(text).toContain('No receipt bypasses');
    expect(text).toContain(`1. bash ${dir}/plot-state-receipt.sh --unowned-action release <slug> "<reason>"`);
    expect(text).toContain(`2. node ${dir}/board/plot-deliver.mjs --release <version> <slug>`);
  });

  it('the two release refusals name one shell route, so neither sends an agent to the other', () => {
    const http = finalControllerRefusal('release', dir);
    const bundle = controllerRefusal('release', dir);
    const route = [`--unowned-action release <slug>`, `node ${dir}/board/plot-deliver.mjs --release <version> <slug>`];
    for (const text of [http, bundle]) for (const part of route) expect(text).toContain(part);
    expect(bundle).toContain('The gate refuses that request from a shell.');
    expect(bundle).not.toContain('Call the controller instead:\n      POST /api/release');
  });

  it('names the board button and the restart bundle for restart, with no receipt bypass', () => {
    const text = finalControllerRefusal('restart', dir);
    expect(text).toContain('POST /api/restart');
    expect(text).toContain(`node ${dir}/board/plot-restart-command.mjs <branch>`);
    expect(text).not.toContain('plot-state-receipt.sh');
  });

  it('names the board button and the needs-design bundle for needs-design, with no receipt bypass', () => {
    const text = finalControllerRefusal('needs-design', dir);
    expect(text).toContain('POST /api/needs-design');
    expect(text).toContain(`node ${dir}/board/plot-needs-design.mjs <slug>`);
    expect(text).not.toContain('plot-state-receipt.sh');
  });

  it('names the board button and the supersede bundle for supersede, with no receipt bypass', () => {
    const text = finalControllerRefusal('supersede', dir);
    expect(text).toContain('POST /api/supersede');
    expect(text).toContain(`node ${dir}/board/plot-supersede.mjs --by <successor> <slug>`);
    expect(text).not.toContain('plot-state-receipt.sh');
  });

  it('names the board button and the story-status bundle for story-status, with no receipt bypass', () => {
    const text = finalControllerRefusal('story-status', dir);
    expect(text).toContain('POST /api/story-status');
    expect(text).toContain(`node ${dir}/board/plot-story-status.mjs <slug> <status>`);
    expect(text).not.toContain('plot-state-receipt.sh');
  });

  it('names the board button and the loose-delete bundle for loose-delete, with no receipt bypass', () => {
    const text = finalControllerRefusal('loose-delete', dir);
    expect(text).toContain('POST /api/loose-delete');
    expect(text).toContain(`node ${dir}/board/plot-loose-delete-command.mjs <branch>`);
    expect(text).not.toContain('plot-state-receipt.sh');
    expect(text).not.toContain('plot-restart-command');
  });

  it.each(['release-hold', 'release-hold-lift'] as const)('names no board button and no plot-ask %s, with no receipt bypass', (action) => {
    const text = finalControllerRefusal(action, dir);
    expect(text).toContain(`POST /api/${action} {"sha"`);
    expect(text).toContain(`the board-free ${action} command`);
    expect(text).toContain('This board does not serve this route');
    expect(text).not.toContain("board's button");
    expect(text).not.toContain('plot-ask.mjs');
    expect(text).not.toContain('plot-state-receipt.sh');
  });

  it.each(['pr-hold', 'pr-hold-lift'] as const)('names the board button and plot-ask %s, with no receipt bypass', (action) => {
    const text = finalControllerRefusal(action, dir);
    expect(text).toContain(`POST /api/${action} {"pr"`);
    expect(text).toContain(`node ${dir}/board/plot-ask.mjs ${action} <pr>`);
    expect(text).not.toContain('plot-state-receipt.sh');
  });

  it('names no board button and no plot-ask route-decide, with no receipt bypass', () => {
    const text = finalControllerRefusal('route-decide', dir);
    expect(text).toContain('POST /api/route-decide');
    expect(text).toContain('the board-free route-decide command');
    expect(text).toContain('This board does not serve this route');
    expect(text).not.toContain("board's button");
    expect(text).not.toContain('plot-ask.mjs');
    expect(text).not.toContain('plot-state-receipt.sh');
  });

  it('names no board button and no plot-ask ticket-plan-retry, with no receipt bypass', () => {
    const text = finalControllerRefusal('ticket-plan-retry', dir);
    expect(text).toContain('POST /api/ticket-plan-retry {"key"');
    expect(text).toContain('the board-free ticket-plan-retry command');
    expect(text).toContain('This board does not serve this route');
    expect(text).not.toContain("board's button");
    expect(text).not.toContain('plot-ask.mjs');
    expect(text).not.toContain('plot-state-receipt.sh');
  });

  it.each(['edit-hold', 'edit-hold-lift'] as const)('names no board button and no plot-ask %s, with no receipt bypass', (action) => {
    const text = finalControllerRefusal(action, dir);
    expect(text).toContain(`POST /api/${action} {"branch"`);
    expect(text).toContain(`the board-free ${action} command`);
    expect(text).toContain('This board does not serve this route');
    expect(text).not.toContain("board's button");
    expect(text).not.toContain('plot-ask.mjs');
    expect(text).not.toContain('plot-state-receipt.sh');
  });

  it('names the board button and plot-amend-command for amend, with no receipt bypass', () => {
    const text = finalControllerRefusal('amend', dir);
    expect(text).toContain('POST /api/amend {"branch"');
    expect(text).toContain(`node ${dir}/board/plot-amend-command.mjs <branch> <instruction | ->`);
    expect(text).not.toContain('plot-state-receipt.sh');
    expect(text).not.toContain('plot-restart-command');
  });

  it('names the board button and the release-finish bundle for release-finish, with no receipt bypass', () => {
    const text = finalControllerRefusal('release-finish', dir);
    expect(text).toContain('POST /api/release-finish');
    expect(text).toContain(`node ${dir}/board/plot-ask.mjs release-finish <version>`);
    expect(text).not.toContain('plot-state-receipt.sh');
    expect(text).not.toContain('plot-restart-command');
  });
});

describe('mergeCalls', () => {
  it.each([
    ['gh pr merge 42', ['gh']],
    ['gh pr merge 42 --match-head-commit deadbeef', ['gh']],
    ['plot-host.sh pr-merge 42 --match-head deadbeef', ['plot-host']],
    ['command gh pr merge 42 && skills/plot/scripts/plot-host.sh pr-merge 7', ['gh', 'plot-host']],
    ['git commit -m "$(gh pr merge 12 --match-head-commit abc)"', ['gh']],
  ])('reads %s, pinned or not', (command, programs) => expect(mergeCalls(command)).toEqual(programs));

  it.each(['gh pr view 42 && git merge origin/main', 'echo "gh pr merge 42"', 'grep pr-merge plot-host.sh'])('reads no merge in %s', (command) =>
    expect(mergeCalls(command)).toEqual([]),
  );
});

describe('mergeTargets', () => {
  const SHA = 'deadbeefcafe';
  it.each([
    [`gh pr merge 3940 --match-head-commit ${SHA}`, [{ program: 'gh', pr: 3940 }]],
    [`plot-host.sh pr-merge 3940 --match-head ${SHA}`, [{ program: 'plot-host', pr: 3940 }]],
    [`bash skills/plot/scripts/plot-host.sh pr-merge 3940 --squash --match-head=${SHA}`, [{ program: 'plot-host', pr: 3940 }]],
    [`gh pr merge --match-head-commit 1234567 3940`, [{ program: 'gh', pr: 3940 }]],
    [`gh pr merge --match-head-commit=${SHA} --squash 3940`, [{ program: 'gh', pr: 3940 }]],
    [`gh -R o/r pr merge --repo o/r 3940 --squash`, [{ program: 'gh', pr: 3940 }]],
    [`gh pr merge --body "a 12 b" 3940`, [{ program: 'gh', pr: 3940 }]],
    [`gh pr merge https://github.com/o/r/pull/3940 --match-head-commit ${SHA}`, [{ program: 'gh', pr: 3940 }]],
    [`command gh pr merge 3940`, [{ program: 'gh', pr: 3940 }]],
    [`gh pr merge 3940 --match-head-commit ${SHA} && gh pr merge 12 --match-head-commit ${SHA}`, [{ program: 'gh', pr: 3940 }, { program: 'gh', pr: 12 }]],
    [`git commit -m "$(gh pr merge 12 --match-head-commit abc)"`, [{ program: 'gh', pr: 12 }]],
    ['gh pr merge', [{ program: 'gh', pr: null }]],
    ['gh pr merge bug/some-branch --squash', [{ program: 'gh', pr: null }]],
    ['gh pr merge "$PR" --squash', [{ program: 'gh', pr: null }]],
    ['gh pr merge 0', [{ program: 'gh', pr: null }]],
  ])('reads %s', (command, targets) => expect(mergeTargets(command)).toEqual(targets));

  it.each(['gh pr view 3940', 'git commit -m "gh pr merge 3940"', 'echo "gh pr merge 3940"', 'grep pr-merge plot-host.sh 3940'])(
    'reads no merge in %s',
    (command) => expect(mergeTargets(command)).toEqual([]),
  );
});

describe('a merge of a held PR', () => {
  const SHA = 'deadbeefcafe';
  const record = (pr: number, act: 'hold' | 'lift'): PrHoldReading => ({
    kind: 'record',
    record: { v: 1, pr, act, at: '2026-12-06T10:00:00Z', by: 'jwloka', reason: act === 'hold' ? 'waiting on the client' : '' },
  });
  /** The holds the merges of `command` meet, read against one reading per PR; a PR with no reading has no file. */
  const holdsOf = (command: string, readings: Record<number, PrHoldReading>) =>
    mergeTargets(command).flatMap(({ pr }) => {
      if (pr === null) return [];
      const hold = prPersonHold(pr, readings[pr] ?? { kind: 'absent' });
      return hold.holds ? [hold] : [];
    });

  it.each([
    `gh pr merge 3940 --match-head-commit ${SHA}`,
    `plot-host.sh pr-merge 3940 --match-head ${SHA}`,
  ])('%s refuses person-hold where 3940 is held', (command) => {
    const holds = holdsOf(command, { 3940: record(3940, 'hold') });
    expect(holds.map((h) => h.word)).toEqual(['person-hold']);
  });

  it('passes the same call for an unheld PR', () => {
    expect(holdsOf(`gh pr merge 3940 --match-head-commit ${SHA}`, {})).toEqual([]);
  });

  it('passes a merge of PR 12 while 3940 is held', () => {
    expect(holdsOf(`gh pr merge 12 --match-head-commit ${SHA}`, { 3940: record(3940, 'hold') })).toEqual([]);
  });

  it('passes a lifted PR and refuses an unreadable record', () => {
    expect(holdsOf(`gh pr merge 3940 --match-head-commit ${SHA}`, { 3940: record(3940, 'lift') })).toEqual([]);
    expect(holdsOf(`gh pr merge 3940 --match-head-commit ${SHA}`, { 3940: { kind: 'unreadable' } }).map((h) => h.word)).toEqual(['pr-hold-unreadable']);
  });

  it('names the PR, by, since, the reason and the lift command', () => {
    const [hold] = holdsOf(`gh pr merge 3940 --match-head-commit ${SHA}`, { 3940: record(3940, 'hold') });
    const text = prHoldMergeRefusal(hold, '/s');
    expect(text).toContain('person-hold');
    expect(text).toContain('#3940');
    expect(text).toContain('jwloka');
    expect(text).toContain('2026-12-06T10:00:00Z');
    expect(text).toContain('waiting on the client');
    expect(text).toContain('plot-ask.mjs pr-hold-lift 3940');
  });

  it('names a hold with an empty reason as given no reason', () => {
    const empty: PrHoldReading = { kind: 'record', record: { v: 1, pr: 3940, act: 'hold', at: '2026-12-06T10:00:00Z', by: 'jwloka', reason: '' } };
    const [hold] = holdsOf(`gh pr merge 3940 --match-head-commit ${SHA}`, { 3940: empty });
    expect(prHoldMergeRefusal(hold, '/s')).toContain('since 2026-12-06T10:00:00Z: (no reason given)');
  });

  it('names an unreadable hold file and an unread hold', () => {
    const [hold] = holdsOf('gh pr merge 3940', { 3940: { kind: 'unreadable' } });
    expect(prHoldMergeRefusal(hold, '/s')).toContain('pr-hold-unreadable');
    expect(prHoldUnreadRefusal(3940)).toContain('#3940 could not be read');
  });
});

describe('unpinnedMerges', () => {
  it.each([
    ['gh pr merge 12 --squash', ['gh']],
    ['gh pr merge 12', ['gh']],
    ['gh -R o/r pr merge 12', ['gh']],
    ['bash skills/plot/scripts/plot-host.sh pr-merge 12', ['plot-host']],
    ['cd x && gh pr merge 12 --squash --delete-branch', ['gh']],
    ['gh pr merge 12 --squash # --match-head-commit abc', ['gh']],
    ['command gh pr merge 12', ['gh']],
    ['builtin exec gh pr merge 12', ['gh']],
    ['gh pr merge 12 --match-head abc123', ['gh']],
    ['bash plot-host.sh pr-merge 12 --match-head-commit abc', ['plot-host']],
    ['gh pr merge 1; bash plot-host.sh pr-merge 2', ['gh', 'plot-host']],
    ['if true; then gh pr merge 12; fi', ['gh']],
    ['for i in 1; do gh pr merge 12; done', ['gh']],
    ['! gh pr merge 12', ['gh']],
  ])('refuses %s', (command, programs) => expect(unpinnedMerges(command)).toEqual(programs));

  it.each([
    'gh pr merge 12 --squash --match-head-commit abc123',
    'for i in 1; do gh pr merge 12 --match-head-commit abc; done',
    'gh pr merge 12 --match-head-commit=abc123',
    'bash plot-host.sh pr-merge 12 --match-head abc',
    'command gh pr merge 12 --match-head-commit abc',
    'gh pr view 12',
    'gh pr list --search merge',
    'git commit -m "gh pr merge 12"',
    'git grep -l "gh pr merge"',
    'ls gh pr merge',
    'FOO=1',
    'command',
    'echo ok # gh pr merge 12',
    'case x in a) b;; esac',
  ])('allows %s', (command) => expect(unpinnedMerges(command)).toEqual([]));

  it('leaves controllerInvocation null for a merge', () => {
    expect(controllerInvocation('gh pr merge 123 --squash')).toBeNull();
  });
});

describe('the refusal texts', () => {
  const dir = '/plugins/plot/skills/plot/scripts';

  it('names the command first for approve and deliver, then the board route as the button', () => {
    const approve = controllerRefusal('approve', dir);
    expect(approve).toContain(`node ${dir}/board/plot-approve-command.mjs [--who <handle>] <slug>`);
    expect(approve).toContain('which runs with no board and refuses PLOT_UNATTENDED=1.');
    expect(approve.indexOf('plot-approve-command.mjs')).toBeLessThan(approve.indexOf('POST /api/approve'));
    const deliver = controllerRefusal('deliver', dir);
    expect(deliver).toContain(`node ${dir}/board/plot-deliver-command.mjs <slug>`);
    expect(deliver.indexOf('plot-deliver-command.mjs')).toBeLessThan(deliver.indexOf('POST /api/deliver'));
  });

  it('names --spike on the command and the spike body on the route', () => {
    const text = controllerRefusal('approve', dir, true);
    expect(text).toContain(`plot-approve-command.mjs --spike [--who <handle>] <slug>`);
    expect(text).toContain('POST /api/approve {"slug":"<slug>","spike":true}');
  });

  it('names the release button and the release bundle, and no command', () => {
    const text = controllerRefusal('release', dir);
    expect(text).toContain('POST /api/release {"slug":"<slug>","version":"<version>"}');
    expect(text).toContain(`2. node ${dir}/board/plot-deliver.mjs --release <version> <slug>`);
    expect(text).not.toContain('-command.mjs');
  });

  it('no controller refusal says where the board is not running', () => {
    for (const action of ['dispatch', 'approve', 'deliver', 'release', 'restart', 'release-approve'] as const) {
      const text = controllerRefusal(action, dir);
      expect(text).not.toContain('board is not running');
      expect(text).toContain(action === 'release' ? 'From a shell, run these as TWO calls' : 'Or, if you accept the bypass');
    }
  });

  it('names the bundle for dispatch and restart, and the branch for restart', () => {
    expect(controllerRefusal('dispatch', dir)).toContain(`node ${dir}/board/plot-dispatch-command.mjs <slug>`);
    expect(controllerRefusal('restart', dir)).toContain(`node ${dir}/board/plot-restart-command.mjs <branch>`);
  });

  it('names plot-ask.mjs for release-approve, which has no script and no route', () => {
    const text = controllerRefusal('release-approve', dir);
    expect(text).toContain(`node ${dir}/board/plot-ask.mjs release-approve <pr> <sha>`);
    expect(text).toContain('plot-controller-gate: plot-ask.mjs release-approve is a controller-owned action.');
    expect(text).not.toContain('plot-release-approve.sh');
  });

  it('names the two-call order and the receipt command', () => {
    const text = controllerRefusal('approve', dir);
    expect(text).toContain(`1. bash ${dir}/plot-state-receipt.sh --unowned-action approve <slug> "<reason>"`);
    expect(text).toContain('TWO calls');
  });

  it('quotes a path with a space as one word', () => {
    expect(controllerRefusal('approve', '/a b/scripts')).toContain("bash '/a b/scripts/plot-state-receipt.sh'");
  });

  it('names plot-ask.mjs merge for an unpinned merge', () => {
    expect(unpinnedMergeRefusal(dir, 'gh')).toContain(`node ${dir}/board/plot-ask.mjs merge <pr> <sha>`);
  });

  it('names the pin flag of the program refused', () => {
    expect(unpinnedMergeRefusal(dir, 'gh')).toContain('add --match-head-commit <sha>');
    expect(unpinnedMergeRefusal(dir, 'plot-host')).toContain('add --match-head <sha>');
  });

  it('names why gh has no path on a host it cannot reach, without naming the host', () => {
    const text = unpinnedMergeRefusal(dir, 'gh');
    expect(text).toContain('gh speaks to one git host');
    expect(text.toLowerCase()).not.toContain('bitbucket');
  });

  it('names no other-host reach for plot-host, which already reaches every configured host', () => {
    expect(unpinnedMergeRefusal(dir, 'plot-host')).not.toContain('speaks to one git host');
  });
});

describe('controllerGateArm', () => {
  const base: ControllerGateReadings = { named: true, guarded: false, unattended: false, underDesk: false, where: null, suite: 'unasked' };
  const linkedDesk = { rootOk: true, linked: true, rootHoldsMarker: true } as const;

  it('allows an unnamed call away from a desk before git is read', () => {
    expect(controllerGateArm({ ...base, named: false })).toBe('allow');
  });

  it('reads git for a named call, and for an unattended call under a desk', () => {
    expect(controllerGateArm(base)).toBe('read-git');
    expect(controllerGateArm({ ...base, named: false, unattended: true, underDesk: true })).toBe('read-git');
  });

  it('allows an unnamed call under a desk that is not unattended', () => {
    expect(controllerGateArm({ ...base, named: false, underDesk: true })).toBe('allow');
  });

  it('answers ci-suite for an unattended call at a linked desk whose root holds the marker', () => {
    expect(controllerGateArm({ ...base, unattended: true, underDesk: true, where: linkedDesk })).toBe('ci-suite');
    expect(controllerGateArm({ ...base, named: false, unattended: true, underDesk: true, where: linkedDesk })).toBe('ci-suite');
  });

  it('reaches worker-own-call for a named call at a desk once the CI-suite check declined', () => {
    expect(controllerGateArm({ ...base, unattended: true, underDesk: true, where: linkedDesk, suite: 'declined' })).toBe('worker-own-call');
  });

  it('allows an unnamed call at a desk once the CI-suite check declined', () => {
    expect(controllerGateArm({ ...base, named: false, unattended: true, underDesk: true, where: linkedDesk, suite: 'declined' })).toBe('allow');
  });

  it('gives worker-own-call for a named call in a linked worktree without the marker', () => {
    expect(controllerGateArm({ ...base, unattended: true, underDesk: true, where: { rootOk: true, linked: true, rootHoldsMarker: false } })).toBe('worker-own-call');
    expect(controllerGateArm({ ...base, where: { rootOk: true, linked: true, rootHoldsMarker: false } })).toBe('worker-own-call');
  });

  it('gives controller-check for a named call in the main checkout', () => {
    expect(controllerGateArm({ ...base, where: { rootOk: true, linked: false, rootHoldsMarker: false } })).toBe('controller-check');
    expect(controllerGateArm({ ...base, unattended: true, underDesk: true, where: { rootOk: true, linked: false, rootHoldsMarker: true } })).toBe('controller-check');
  });

  it('gives unverified-unread where git threw for a call that is neither a controller invocation nor an unpinned merge', () => {
    expect(controllerGateArm({ ...base, where: 'threw' })).toBe('unverified-unread');
    expect(controllerGateArm({ ...base, named: false, unattended: true, underDesk: true, where: 'threw' })).toBe('unverified-unread');
  });

  it('refuses where git threw for a controller invocation or an unpinned merge', () => {
    expect(controllerGateArm({ ...base, guarded: true, where: 'threw' })).toBe('refuse-unread');
  });

  it('gives unverified-no-git for a named call with no repository root, guarded or not', () => {
    const where = { rootOk: false, linked: false, rootHoldsMarker: false } as const;
    expect(controllerGateArm({ ...base, where })).toBe('unverified-no-git');
    expect(controllerGateArm({ ...base, guarded: true, where })).toBe('unverified-no-git');
  });

  it('allows an unnamed call with no repository root', () => {
    expect(controllerGateArm({ ...base, named: false, unattended: true, underDesk: true, where: { rootOk: false, linked: false, rootHoldsMarker: false } })).toBe('allow');
  });
});

describe('actionEntry', () => {
  const PUBLIC: readonly ControllerAction[] = ['approve', 'deliver', 'release', 'release-approve', 'release-finish', 'needs-design', 'supersede', 'story-status', 'pr-hold', 'pr-hold-lift'];
  const WORK: readonly ControllerAction[] = ['dispatch', 'restart', 'loose-delete', 'amend', 'route-decide', 'ticket-plan-retry', 'release-hold', 'release-hold-lift', 'edit-hold', 'edit-hold-lift'];

  it.each(PUBLIC)('answers %s from the public entry', (action) => {
    expect(actionEntry(action)).toBe('public');
  });

  it.each(WORK)('answers %s from the work entry', (action) => {
    expect(actionEntry(action)).toBe('work');
  });

  it('gives no receipt escape to the final script actions, and one to the receipt actions', () => {
    for (const action of ['dispatch', 'approve', 'deliver', 'release', 'release-approve', 'restart'] as const) expect(hasNoReceipt(action)).toBe(false);
    for (const action of ['loose-delete', 'needs-design', 'amend', 'edit-hold', 'pr-hold'] as const) expect(hasNoReceipt(action)).toBe(true);
  });

  it('refuses every gated HTTP route but dispatch, approve, deliver and release-approve with no receipt escape', () => {
    for (const action of ['dispatch', 'approve', 'deliver', 'release-approve'] as const) expect(isFinalHttpAction(action)).toBe(false);
    for (const action of ['release', 'restart', 'story-status', 'ticket-plan-retry', 'edit-hold-lift'] as const) expect(isFinalHttpAction(action)).toBe(true);
  });
});
