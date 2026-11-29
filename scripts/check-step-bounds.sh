#!/usr/bin/env bash
# A STEP LIMIT COVERS ITS BOUND.
#
# Issue #3778: the `Helper contract tests` step had `timeout-minutes: 16` over
# `bounded.sh 1500`, so the runner ended the step 9 minutes before the suite's
# own bound and a run ended with every test passing. This gate refuses that
# shape in `.github/workflows/ci.yml`.
#
# For each step whose `run:` calls `bounded.sh <n>` — directly, or through
# `pnpm run <script>` / `pnpm <script>` where the root `package.json` script
# holds `bounded.sh <n>` — the step's OWN `timeout-minutes` times 60 must be at
# least `n`. Equal passes. The job's limit is not read: the 2026-11-28 failure
# was the step limit, and a job limit above the step limit is this repo's
# convention so a wedged step still reaches the diagnostic step.
#
# Refused, each naming the job and the step:
#   - a limit below the bound;
#   - a `bounded.sh` call in a step with no `timeout-minutes` of its own;
#   - a limit that is not an integer, or a bound that is not one (`$BOUND`).
# An unreadable bound is refused rather than skipped: absent is not false.
#
# A `#` comment naming `bounded.sh` is not a call. The workflow is read by a
# structural parser of block YAML (mappings, sequences, block scalars), not by
# a line regex: `timeout-minutes` sits at step indent and at job indent, and the
# nearest one above a `bounded.sh` line is the wrong one in some shapes. No YAML
# library is a dependency of this repo and `yq` is not on a stock macOS, so the
# parser is the inline node program below.
#
# Usage: check-step-bounds.sh [root]   (default: this repository)
# Exit: 0 pass, 1 at least one refusal (one line each on stderr),
#       2 usage error or unreadable input (an absent ci.yml included).

set -euo pipefail

if [ "$#" -gt 1 ]; then
  echo "usage: check-step-bounds.sh [root]" >&2
  exit 2
fi

ROOT="${1:-$(cd "$(dirname "$0")/.." && pwd)}"
CI="$ROOT/.github/workflows/ci.yml"

if [ ! -f "$CI" ]; then
  echo "check-step-bounds: no workflow at $CI" >&2
  exit 2
fi
if ! command -v node >/dev/null 2>&1; then
  echo "check-step-bounds: node is not on PATH" >&2
  exit 2
fi

node - "$CI" "$ROOT/package.json" <<'NODE'
const fs = require('node:fs');
const [ciPath, pkgPath] = process.argv.slice(2);

const fail = (msg) => { process.stderr.write(`check-step-bounds: ${msg}\n`); process.exit(2); };

// ---- block YAML: mappings, sequences, block scalars, plain/quoted scalars ----
const lines = fs.readFileSync(ciPath, 'utf8').split(/\r?\n/);
const indentOf = (s) => s.length - s.trimStart().length;
const isSkip = (s) => s.trim() === '' || s.trimStart().startsWith('#');
let pos = 0;
const skip = () => { while (pos < lines.length && isSkip(lines[pos])) pos++; };

const stripComment = (v) => {
  let q = null;
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '#' && (i === 0 || /\s/.test(v[i - 1]))) return v.slice(0, i).trimEnd();
  }
  return v.trimEnd();
};
const scalar = (raw) => {
  const v = stripComment(raw).trim();
  if (/^".*"$/.test(v)) return JSON.parse(v);
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  return v;
};
const blockScalar = (parentIndent) => {
  const out = [];
  let ind = -1;
  while (pos < lines.length) {
    const l = lines[pos];
    if (l.trim() === '') { out.push(''); pos++; continue; }
    const i = indentOf(l);
    if (i <= parentIndent) break;
    if (ind < 0) ind = i;
    out.push(l.slice(Math.min(ind, i)));
    pos++;
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n');
};
// A key/value pair on a line already positioned at `indent`; `text` excludes the indent.
const keyValue = (text, indent, into) => {
  const m = /^("[^"]*"|'[^']*'|[^\s#][^:]*?)\s*:(?:\s+(.*))?$/.exec(text);
  if (!m) fail(`${ciPath}:${pos + 1}: unreadable line: ${text}`);
  const key = scalar(m[1]);
  const rest = m[2] === undefined ? '' : m[2];
  pos++;
  const v = stripComment(rest).trim();
  if (/^[|>][-+0-9]*$/.test(v)) into[key] = blockScalar(indent);
  else if (v === '') {
    skip();
    if (pos < lines.length && (indentOf(lines[pos]) > indent ||
        (indentOf(lines[pos]) === indent && lines[pos].trimStart().startsWith('- ')))) {
      into[key] = node(indentOf(lines[pos]));
    } else into[key] = null;
  } else into[key] = scalar(rest);
};
const node = (indent) => {
  skip();
  const first = lines[pos].slice(indent);
  if (first === '-' || first.startsWith('- ')) {
    const seq = [];
    while (true) {
      skip();
      if (pos >= lines.length || indentOf(lines[pos]) !== indent) break;
      const t = lines[pos].slice(indent);
      if (!(t === '-' || t.startsWith('- '))) break;
      const body = t.slice(1).trimStart();
      const inner = indent + (t.length - body.length);
      if (body === '' || body.startsWith('#')) { pos++; seq.push(node(indentOf(lines[pos]))); continue; }
      if (/^("[^"]*"|'[^']*'|[^\s#'"{[][^:]*?)\s*:(\s|$)/.test(body)) {
        const map = {};
        keyValue(body, inner, map);
        mapping(inner, map);
        seq.push(map);
      } else { seq.push(scalar(body)); pos++; }
    }
    return seq;
  }
  return mapping(indent, {});
};
const mapping = (indent, map) => {
  while (true) {
    skip();
    if (pos >= lines.length || indentOf(lines[pos]) !== indent) break;
    const t = lines[pos].slice(indent);
    if (t.startsWith('- ') || t === '-') break;
    keyValue(t, indent, map);
  }
  return map;
};

let doc;
try { doc = node(0); } catch (e) { fail(`${ciPath}: ${e.message}`); }
if (!doc || typeof doc.jobs !== 'object' || doc.jobs === null) fail(`${ciPath}: no jobs mapping`);

// ---- bounded.sh calls in a run block, following root package.json scripts ----
let scripts = {};
if (fs.existsSync(pkgPath)) {
  try { scripts = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).scripts || {}; }
  catch (e) { fail(`${pkgPath}: ${e.message}`); }
}
const shellCode = (run) => run.split('\n').map(stripComment).join('\n');
const boundsIn = (code, seen) => {
  const out = [];
  for (const m of code.matchAll(/(?:^|[\s;&|(])(?:\S*\/)?bounded\.sh(?=[\s;&|)]|$)[ \t]*([^\s;&|)]*)/gm)) {
    out.push(m[1]);
  }
  for (const m of code.matchAll(/(?:^|[\s;&|(])pnpm\s+(?:run\s+)?([A-Za-z0-9:_.-]+)/gm)) {
    const name = m[1];
    if (seen.has(name) || typeof scripts[name] !== 'string') continue;
    seen.add(name);
    out.push(...boundsIn(scripts[name], seen));
  }
  return out;
};

const refusals = [];
let checked = 0;
for (const [job, def] of Object.entries(doc.jobs)) {
  const steps = def && Array.isArray(def.steps) ? def.steps : [];
  steps.forEach((step, i) => {
    if (!step || typeof step.run !== 'string') return;
    const bounds = boundsIn(shellCode(step.run), new Set());
    if (bounds.length === 0) return;
    checked++;
    const name = step.name || step.id || `step ${i + 1}`;
    const where = `job ${job} step "${name}"`;
    const limit = step['timeout-minutes'];
    if (limit === undefined || limit === null || limit === '') {
      refusals.push(`${where}: calls bounded.sh ${bounds.join(', ')} but has no timeout-minutes of its own`);
      return;
    }
    if (!/^\d+$/.test(String(limit))) {
      refusals.push(`${where}: timeout-minutes "${limit}" is not an integer number of minutes`);
      return;
    }
    const minutes = Number(limit);
    for (const b of bounds) {
      if (!/^\d+$/.test(b)) {
        refusals.push(`${where}: bounded.sh bound "${b}" is not an integer number of seconds`);
      } else if (minutes * 60 < Number(b)) {
        refusals.push(`${where}: timeout-minutes ${minutes} (${minutes * 60} s) is below bounded.sh ${b} s`);
      }
    }
  });
}

for (const r of refusals) process.stderr.write(`check-step-bounds: ${r}\n`);
process.stdout.write(`steps calling bounded.sh: ${checked}\n`);
if (!refusals.length) process.stdout.write('Step bounds: clean.\n');
process.exit(refusals.length ? 1 : 0);
NODE
