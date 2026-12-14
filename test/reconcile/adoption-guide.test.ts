// Contract test for docs/adoption-guide.md, the page that lists every step from
// the plugin install to the first autonomous run in the order a person performs
// them.
//
// The page is kept by hand, so this test holds it to the repository: the level
// headings and their order, fourteen numbered steps each with a `Do:` and a
// `Check:` line, the order of the cost step, the review step and the ruleset
// step, every relative link and anchor, every `/plot-*` command and its flags,
// every `## Plot Config` key, the Node major, the git floor, no App id, no line
// number, one `Open question:` blockquote per open "Second operator"
// question of the guide's plan and per open "Bitbucket run" question of the
// Bitbucket plan, and the Bitbucket section's keys and credential variables.
//
// It reads the repository and writes nothing, so it creates no temp entry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, type PathOrFileDescriptor } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), 'utf8');
const GUIDE = 'docs/adoption-guide.md';
const PLAN = 'docs/plans/2026-11-21-a-guide-leads-from-install-to-the-first-autonomous-run.md';
const BITBUCKET_PLAN = 'docs/plans/2026-12-02-plot-runs-in-a-bitbucket-code-repository.md';
const guide = read(GUIDE);

// A fenced block is blanked in `prose` so that a numbered line or a heading
// inside a code block is not read as a step or a section. `fenced` keeps the
// lines of the fenced blocks, where the guide's commands sit. Blanking keeps
// every offset, so a span of `prose` is the same span of `guide`.
const FENCE = /^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[ \t]*$/gm;
const prose = guide.replace(FENCE, (block) => block.replace(/[^\n]/g, ' '));
const fenced = [...guide.matchAll(FENCE)].flatMap((m) => m[0].split('\n').slice(1, -1));
const inlineSpans = [...prose.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
const codeTexts = [...inlineSpans, ...fenced];

const headings = [...prose.matchAll(/^(#{1,6}) (.+)$/gm)].map((m) => ({ level: m[1].length, text: m[2].trim(), at: m.index }));

// ---------------------------------------------------------------------------
// Title, levels and tiers
// ---------------------------------------------------------------------------

test('the first heading is the title the plan names', () => {
  assert.equal(headings[0]?.text, 'From install to the first autonomous run');
  assert.equal(headings[0]?.level, 1);
});

const LEVELS = ['plans only', 'the board', 'the fleet, a person merges', 'the full loop'];
const levelHeadings = headings
  .map((h) => ({ ...h, m: h.text.match(/^Level (\d): (.+)$/) }))
  .filter((h): h is typeof h & { m: RegExpMatchArray } => h.m !== null);
const tierTwo = headings.find((h) => /^Tier two: the fleet \(operator\)$/.test(h.text));

test('four level headings name the levels in order', () => {
  assert.deepEqual(levelHeadings.map((h) => Number(h.m[1])), [1, 2, 3, 4]);
  assert.deepEqual(levelHeadings.map((h) => h.m[2]), LEVELS);
});

test('the heading that opens tier two sits between level 2 and level 3', () => {
  assert.ok(tierTwo, `${GUIDE} has no heading "Tier two: the fleet (operator)"`);
  assert.ok(levelHeadings[1].at < tierTwo.at && tierTwo.at < levelHeadings[2].at, 'the tier-two heading is not between level 2 and level 3');
});

const textBetween = (from: number|undefined, to: number|undefined) => prose.slice(from, to);

test('tier one ends with the statement that a team can stop there', () => {
  assert.ok(tierTwo, `${GUIDE} has no heading "Tier two: the fleet (operator)"`);
  assert.match(textBetween(levelHeadings[1].at, tierTwo.at), /Tier one ends here[^\n]*a team can stop here/);
});

test('the tier-two paragraph names the operator, the stop before the tier and the stop of the fleet', () => {
  assert.ok(tierTwo, `${GUIDE} has no heading "Tier two: the fleet (operator)"`);
  const opening = textBetween(tierTwo.at, levelHeadings[2].at);
  assert.match(opening, /the operator runs it/);
  assert.match(opening, /A team can stop before this tier/);
  assert.match(opening, /`\/plot-fleet --stop`/);
  assert.match(opening, /`Auto-dispatch` off/);
});

test('the tiers link the page that defines them, and the guide holds no tier table of its own', () => {
  assert.match(prose, /\]\(automation-spectrum\.md#plot-without-a-fleet\)/);
  assert.match(prose, /\]\(automation-spectrum\.md#the-fleet\)/);
  assert.doesNotMatch(prose, /^\s*\|/m, `${GUIDE} holds a table; the tier table belongs to docs/automation-spectrum.md`);
  assert.doesNotMatch(prose, /What runs by itself \|/);
});

test('the first paragraph names the scope and the status of the guide', () => {
  const first = prose.slice(headings[0].at).split('\n\n')[1];
  assert.match(first, /not yet run end to end by a second person/);
  assert.match(first, /Bitbucket is covered only by \[[^\]]+\]\(#a-bitbucket-code-repository\), which one person ran on Bitbucket on 2026-12-03, from install to one merged slice pull request/);
  assert.match(first, /Jira is out of scope/);
  assert.match(first, /\]\(\.\.\/README\.md#which-stacks-plot-drives\)/);
  assert.match(first, /Windows, WSL and Cursor are out of scope/);
});

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

// Steps are counted by their number at the start of a line, not by a heading,
// so a step split in two or a step lost fails the count. A step's body runs to
// the next step or the next heading.
const stepStarts = [...prose.matchAll(/^(\d+)\. \*\*(.+?)\*\*/gm)];
const boundaries = [...stepStarts.map((m) => m.index), ...headings.map((h) => h.at), prose.length].sort((a, b) => a - b);
const steps = stepStarts.map((m) => {
  const end = boundaries.find((b) => b > m.index);
  return { number: Number(m[1]), title: m[2], body: prose.slice(m.index, end), raw: guide.slice(m.index, end) };
});
const step = (n: number) => steps.find((s) => s.number === n)?.body ?? '';

test('the guide holds fourteen steps numbered 1 to 14', () => {
  assert.deepEqual(steps.map((s) => s.number), Array.from({ length: 14 }, (_, i) => i + 1));
});

test('each step has a Do line and a Check line', () => {
  for (const s of steps) {
    assert.match(s.body, /^\s*Do[^:\n]*:/m, `step ${s.number} "${s.title}" has no Do: line`);
    assert.match(s.body, /^\s*Check[^:\n]*:/m, `step ${s.number} "${s.title}" has no Check: line`);
  }
});

test('the steps sit under the levels the plan gives them', () => {
  const levelOf = (n: number) => {
    const start = stepStarts.find((m) => Number(m[1]) === n);
    assert.ok(start, `${GUIDE} has no step ${n}`);
    return levelHeadings.filter((h) => h.at < start.index).length;
  };
  const want = { 1: 1, 4: 1, 5: 2, 6: 3, 7: 3, 8: 4, 14: 4 };
  for (const [n, level] of Object.entries(want)) assert.equal(levelOf(Number(n)), level, `step ${n} is not under level ${level}`);
});

test('step 6 states the cost, the risk, the availability and the stop before the fleet starts', () => {
  const six = step(6);
  assert.match(six, /`Slice max tokens: <tokens>`/);
  assert.match(six, /no spend cap/);
  assert.match(six, /either runner/);
  assert.match(six, /`Agent max spend` and `Slice max spend`[^\n]*SDK runner only/);
  assert.match(six, /runs as the operator's user/);
  assert.match(six, /`~\/\.config\/plot\/`/);
  assert.match(six, /separate OS user or on a separate machine/);
  assert.match(six, /logged-in session/);
  assert.match(six, /sleeps stops fleetd and the board/);
  assert.match(six, /`\/plot-fleet --stop`/);
  assert.match(six, /This step comes before `\/plot-fleet --start`/);
  const runners = steps.filter((s) => /^\s*\/plot-fleet --start\b/m.test(s.raw)).map((s) => s.number);
  assert.deepEqual(runners, [7], 'the step whose command block runs /plot-fleet --start is not step 7 alone');
});

test('step 12 switches review on and proves both status writers before step 13 adds the ruleset', () => {
  const twelve = step(12);
  assert.match(twelve, /`Auto-review`/);
  assert.match(twelve, /This step comes before the ruleset/);
  const check = twelve.slice(twelve.search(/^\s*Check:/m));
  assert.match(check, /slice pull request[^\n]*`plot\/review`/);
  assert.match(check, /release pull request[^\n]*`plot\/review`/);
  assert.match(twelve, /fleetd also writes the `plot\/main` status/);
  const thirteen = step(13);
  assert.match(thirteen, /Rulesets/);
  assert.match(thirteen, /status checks `plot\/review` and `plot\/main`/);
  assert.match(thirteen, /`plot\/main` is a person's addition/);
  assert.match(thirteen, /Do not add the Merger App or the Review App to the bypass list/);
  const rulesetAt = steps.filter((s) => /Rules, Rulesets/.test(s.body)).map((s) => s.number);
  assert.deepEqual(rulesetAt, [13], 'only step 13 adds the ruleset');
});

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

// GitHub's heading anchor: lower case, every character but a letter, a digit,
// a space, a hyphen or an underscore removed, each space a hyphen.
const slug = (heading: string) => heading.toLowerCase().replace(/[^a-z0-9 _-]/g, '').replace(/ /g, '-');
const anchorsOf = (file: PathOrFileDescriptor) => new Set([...readFileSync(file, 'utf8').replace(FENCE, '').matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1].trim())));

const links = [...prose.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).filter((href) => !/^[a-z]+:/.test(href));

test('every relative link resolves to a file, and every anchor to a heading', () => {
  assert.ok(links.length > 0);
  for (const href of links) {
    const [rel, anchor] = href.split('#');
    const target = rel ? path.resolve(repoRoot, 'docs', rel) : path.join(repoRoot, GUIDE);
    assert.ok(existsSync(target) && statSync(target).isFile(), `${GUIDE} links ${href}, which names no file`);
    if (anchor && target.endsWith('.md')) assert.ok(anchorsOf(target).has(anchor), `${GUIDE} links ${href}, and ${path.relative(repoRoot, target)} has no heading with that anchor`);
  }
});

test('the guide links the pages that own the facts it does not repeat', () => {
  const targets = new Set(links.map((href) => href.split('#')[0]));
  for (const want of ['automation-spectrum.md', 'review-status-rollout.md', '../skills/plot-fleet/SKILL.md']) {
    assert.ok(targets.has(want), `${GUIDE} does not link ${want}`);
  }
});

test('the guide cites no line number', () => {
  assert.doesNotMatch(guide, /\.[a-z]{1,5}`?:\d+/, `${GUIDE} cites a file:line; cite a heading or a symbol, because line numbers move`);
});

test('the guide holds no number of six or more digits, so no App id', () => {
  assert.doesNotMatch(guide, /\d{6,}/);
});

// ---------------------------------------------------------------------------
// Commands, flags and config keys
// ---------------------------------------------------------------------------

// A command is `/plot` or `/plot-<name>` at the start of a code span, a fenced
// line or after a space inside one, never inside a path such as
// `skills/plot-fleet/`. Its flags are the `--` tokens after it, up to the next
// command or shell separator.
const commands = codeTexts.flatMap((text) =>
  [...text.matchAll(/(?<![\w./-])\/(plot(?:-[a-z]+)*)\b([^\n]*)/g)].map((m) => {
    const flags = [];
    for (const token of m[2].trim().split(/\s+/)) {
      if (/^(\/|&&|;|\|)/.test(token)) break;
      if (/^--[a-z][a-z-]*$/.test(token)) flags.push(token);
    }
    return { name: m[1], flags };
  }),
);

test('every /plot-* command names a skill, and every flag occurs in that skill', () => {
  assert.ok(commands.some((c) => c.name === 'plot-fleet' && c.flags.includes('--start')), 'the guide names no /plot-fleet --start');
  for (const { name, flags } of commands) {
    const skill = path.join(repoRoot, 'skills', name, 'SKILL.md');
    assert.ok(existsSync(skill), `/${name} names no directory under skills/`);
    const text = readFileSync(skill, 'utf8');
    for (const flag of flags) {
      assert.ok(new RegExp(`${flag}(?![a-z-])`).test(text), `/${name} ${flag}: skills/${name}/SKILL.md does not carry ${flag}`);
    }
  }
});

// How the test tells a config key from other backticked text: a code span is a
// key when it is two or more words, the first capitalised and the rest lower
// case, joined by a space or a hyphen, optionally followed by `: <value>` — the
// shape of every `## Plot Config` key (`Slice max tokens`, `Auto-dispatch`,
// `Review app: <app id>`). A single word (`Register`, a plan's state line), an
// environment variable (`PLOT_UNATTENDED=1`), a path or a command does not have
// that shape. The key of a `plot-config.sh get "<key>"` call is a key too.
const KEY_SHAPE = /^([A-Z][a-z]+(?:[ -][a-z]+)+)(?::\s.*)?$/;
const keys = new Set([
  ...inlineSpans.map((s) => s.match(KEY_SHAPE)?.[1]).filter((k): k is string => Boolean(k)),
  ...[...guide.matchAll(/plot-config\.sh get "([^"]+)"/g)].map((m) => m[1]),
]);

const KEY_SOURCES = ['skills/plot/scripts/plot-config.sh', 'packages/fleet/src/shared/fleet-settings-store.ts'].map(read);

// Keys that neither of the two files names. Each is read by the file named
// here, and the test asserts the key still occurs in it, so a renamed key or a
// moved reader fails rather than passes.
const READ_ELSEWHERE: Record<string, string> = {
  'Review app': 'packages/fleet/src/shared/auto-main-status.ts',
  'Writer app': 'skills/plot/scripts/plot-host.sh',
  'Merger app': 'packages/domain/src/adapters/merger-app/merger-app-shell.ts',
  'Review required since': 'skills/plot/scripts/plot-reconcile-scan.sh',
  'Board port': 'skills/plot/scripts/plot-boardctl.sh',
  'Notify command': 'packages/fleet/src/server/entry/registryd-main.ts',
  'Checks wait': 'packages/fleet/src/server/entry/registryd-main.ts',
  'Correction budget': 'packages/fleet/src/server/entry/worker-loop.ts',
  'Release hold': 'packages/fleet/src/shared/auto-merge.ts',
  'State branch': 'packages/fleet/src/shared/state-sync-tick.ts',
};

test('the key shape tells a config key from other backticked text', () => {
  assert.ok(keys.has('Slice max tokens'));
  assert.ok(keys.has('Auto-dispatch'));
  assert.equal(KEY_SHAPE.test('PLOT_UNATTENDED=1'), false);
  assert.equal(KEY_SHAPE.test('Register'), false);
  assert.equal(KEY_SHAPE.test('merged as app'), false);
});

test('every backticked config key occurs in the code that reads it', () => {
  for (const key of keys) {
    if (KEY_SOURCES.some((text) => text.includes(key))) continue;
    const reader = READ_ELSEWHERE[key];
    assert.ok(reader, `\`${key}\` occurs in neither plot-config.sh nor fleet-settings-store.ts, and READ_ELSEWHERE names no reader for it`);
    assert.ok(read(reader).includes(key), `\`${key}\` no longer occurs in ${reader}`);
  }
});

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

test('every Node major the guide names equals .nvmrc', () => {
  const pinnedMatch = read('.nvmrc').trim().match(/^v?(\d+)/);
  assert.ok(pinnedMatch, '.nvmrc names no Node major');
  const pinned = pinnedMatch[1];
  // A floor (`Node 22.18 or newer`) is not a pin; the next test reads it.
  const named = [...guide.matchAll(/\bNode (\d+)\b(?!\.\d+ or newer)|nvm (?:install|use) (\d+)|`v(\d+)`/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  assert.ok(named.length > 0, `${GUIDE} names no Node major`);
  for (const major of named) assert.equal(major, pinned, `${GUIDE} names Node ${major}; .nvmrc pins ${pinned}`);
});

test('the Node floor the guide names equals the one plot-tmp.sh checks', () => {
  const floor = read('skills/plot/scripts/plot-tmp.sh').match(/is older than (\d+\.\d+), the lowest node/)?.[1];
  assert.ok(floor, 'plot-tmp.sh states no Node floor');
  const named = [...guide.matchAll(/\bNode (\d+\.\d+) or newer/g)].map((m) => m[1]);
  assert.ok(named.length > 0, `${GUIDE} names no Node floor`);
  for (const v of named) assert.equal(v, floor, `${GUIDE} names Node ${v}; plot-tmp.sh refuses below ${floor}`);
});

test('the git floor equals the one plot-board-probe.sh states', () => {
  const header = read('skills/plot/scripts/plot-board-probe.sh').split('\n').filter((l) => l.startsWith('#')).join('\n');
  const floor = header.match(/git older than (\d+\.\d+)/)?.[1];
  assert.ok(floor, 'plot-board-probe.sh states no git floor in its header');
  const named = [...guide.matchAll(/\bgit (\d+\.\d+) or later/g)].map((m) => m[1]);
  assert.ok(named.length > 0, `${GUIDE} names no git floor`);
  for (const v of named) assert.equal(v, floor, `${GUIDE} names git ${v}; plot-board-probe.sh refuses below ${floor}`);
});

// ---------------------------------------------------------------------------
// Open questions
// ---------------------------------------------------------------------------

// A plan's question list runs from its label line ("Second operator ...:",
// "Bitbucket run ...:") to the next line that ends in a colon and opens another
// list, or to the next heading.
const questionList = (file: string, label: string) => {
  const plan = read(file);
  const start = plan.indexOf(`\n${label}`);
  assert.notEqual(start, -1, `${file} has no "${label}" list`);
  const rest = plan.slice(start + 1).split('\n').slice(1);
  const end = rest.findIndex((l) => /^\S.*:\s*$/.test(l) || /^#/.test(l));
  return rest.slice(0, end === -1 ? undefined : end);
};
const openIdsOf = (lines: string[]) => lines.map((l) => l.match(/^- \[ \] `\[(question-[a-z-]+)\]`/)?.[1]).filter((id): id is string => Boolean(id));
const openIds = [
  ...openIdsOf(questionList(PLAN, 'Second operator')),
  ...openIdsOf(questionList(BITBUCKET_PLAN, 'Bitbucket run')),
];
const boxes = [...prose.matchAll(/^\s*> Open question: (.*)$/gm)].map((m) => m[1]);

test('one Open question box stands for each open Second operator and Bitbucket run question', () => {
  assert.equal(boxes.length, openIds.length, `${GUIDE} holds ${boxes.length} Open question boxes; ${PLAN} and ${BITBUCKET_PLAN} hold ${openIds.length} open questions`);
  const boxed = boxes.map((b) => b.match(/\(`(question-[a-z-]+)`\)\s*$/)?.[1]);
  assert.deepEqual([...boxed].sort(), [...openIds].sort());
});

// ---------------------------------------------------------------------------
// The Bitbucket section
// ---------------------------------------------------------------------------

// The section runs from its heading to the next heading of level 2 or the end.
const bitbucket = (() => {
  const at = headings.find((h) => h.level === 2 && h.text === 'A Bitbucket code repository');
  assert.ok(at, `${GUIDE} has no section "A Bitbucket code repository"`);
  const next = headings.find((h) => h.level <= 2 && h.at > at.at);
  return prose.slice(at.at, next ? next.at : prose.length);
})();

test('the Bitbucket section states in its first line when one person ran it, and is no numbered step', () => {
  const firstLine = bitbucket.split('\n\n')[1];
  assert.match(firstLine, /^One person ran this section on Bitbucket on 2026-12-03, from install to one merged slice pull request/);
  assert.match(bitbucket, /in place of steps 7 to 14/);
  assert.doesNotMatch(bitbucket, /^\d+\. \*\*/m, 'the Bitbucket section holds a numbered step; the guide keeps fourteen');
  assert.doesNotMatch(bitbucket, /tested on Bitbucket/i);
});

test('every config key the Bitbucket section names is documented by plot-config.sh', () => {
  const config = read('skills/plot/scripts/plot-config.sh');
  for (const key of ['CI', 'State branch', 'Worker command', 'Jenkins instance', 'Default branch job', 'Implement command', 'Brief command']) {
    assert.ok(bitbucket.includes(`\`${key}`), `the Bitbucket section does not name \`${key}\``);
    assert.match(config, new RegExp(`^#\\s+${key}\\s{2,}`, 'm'), `plot-config.sh documents no \`${key}\` key`);
  }
  assert.match(bitbucket, /`State branch: plot\/state`/);
});

// `jen` owns JEN_SECRET_BACKEND and is not in this repository, so no component
// here reads it: the section names it in the login command that writes the store.
test('the Bitbucket section names jen 0.5.0 and the jen file store in its Check and Do lines', () => {
  assert.match(bitbucket, /^Check: .*`jen --version` prints 0\.5\.0/m);
  assert.match(bitbucket, /^Do: .*`JEN_SECRET_BACKEND=file jen auth login`/m);
});

// The Messages slice rewrites fleetd's default-branch skip line, so a quoted
// copy here would drift on the day it merges.
test('the Bitbucket section quotes no default-branch skip line', () => {
  assert.doesNotMatch(bitbucket, /CI did not answer/);
});

// Each credential variable is named once, in the line that names the component
// reading it, and that component still reads it.
const CREDENTIALS = {
  BB_EMAIL: 'packages/domain/src/adapters/host/bitbucket-api.ts',
  BB_TOKEN: 'packages/domain/src/adapters/host/bitbucket-api.ts',
  BITBUCKET_REVIEW_USER: 'skills/plot/scripts/plot-bitbucket-commit-status.ts',
  BITBUCKET_REVIEW_APP_PASSWORD: 'skills/plot/scripts/plot-bitbucket-commit-status.ts',
};

test('the Bitbucket section names each credential variable once, with the component that reads it', () => {
  for (const [name, reader] of Object.entries(CREDENTIALS)) {
    const uses = [...bitbucket.matchAll(new RegExp(`\\b${name}\\b`, 'g'))];
    assert.equal(uses.length, 1, `the Bitbucket section names ${name} ${uses.length} times`);
    const line = bitbucket.split('\n').find((l) => new RegExp(`\\b${name}\\b`).test(l));
    assert.ok(line?.includes(reader), `the line naming ${name} does not name ${reader}`);
    assert.ok(read(reader).includes(name), `${reader} no longer reads ${name}`);
  }
});

test('the Bitbucket section names the board words the build-status fold gives', () => {
  assert.match(bitbucket, /`checks unknown`/);
  assert.match(bitbucket, /`STOPPED` status reads `unknown`/);
  assert.match(bitbucket, /`FAILED` or `INPROGRESS` status beside it still decides the row/);
  assert.match(bitbucket, /\]\(review-status-rollout\.md#bitbucket\)/);
});
