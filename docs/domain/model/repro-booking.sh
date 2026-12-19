#!/usr/bin/env bash
# repro-booking.sh — findings 1, 2 and 10 of the README, run against the shipped entry bundles
# (skills/plot/scripts/board/plot-deliver.mjs and plot-needs-design.mjs).
# Each scenario gets a sandbox of its own in a temp dir: a bare repository as origin, a clone A that is not pulled,
# and a clone B that moves origin on. A fake `gh` on PATH stands for the host; there is no network.
# For each finding it runs the stale case, which must show the finding, and a control with clone A pulled first,
# which must be refused. Findings 1, 2 and 10 are fixed: the stale cases of 1 and 2 must now be refused too, and
# the stale case of 10 must keep the Spec. Exit 0 when every scenario shows what the README says.
# Run: bash docs/domain/model/repro-booking.sh      (needs node, 22.18 or newer)
set -u

HERE="$(cd "$(dirname "$0")" && pwd)"
PLOT="$(cd "$HERE/../../.." && pwd)"
BOARD="$PLOT/skills/plot/scripts/board"
NODE="$(command -v node)" || { echo "node is not on PATH"; exit 2; }
SB="$(mktemp -d "${TMPDIR:-/tmp}/plot-repro-booking.XXXXXX")"
trap 'rm -rf "$SB"' EXIT
mkdir -p "$SB/stub" "$SB/tmp" "$SB/home"

# Everything the entries may write outside a repo goes inside the sandbox.
export TMPDIR="$SB/tmp" HOME="$SB/home"
export PLOT_BUDGET_HOME="$SB/home/budget" PLOT_PR_INDEX_HOME="$SB/home/pr-index"
export PLOT_HOST=github GIT_CONFIG_NOSYSTEM=1
unset PLOT_UNATTENDED PLOT_REPO_ROOT GH_TOKEN GITHUB_TOKEN
git config --global user.email sandbox@example.invalid
git config --global user.name "Sandbox Person"
git config --global commit.gpgsign false
git config --global init.defaultBranch main

# THE FAKE HOST: `gh` on PATH. `pr-merged <branch>` reads REST
# `repos/<o>/<r>/pulls?state=all&...&head=<o>:<branch>`; feature/one has one
# MERGED PR, every other branch has no PR at all. Every call is logged.
cat > "$SB/stub/gh" <<STUB
#!/usr/bin/env bash
printf '%s\n' "gh \$*" >> "$SB/stub/calls.log"
if [ "\$1" = api ] && [[ "\$2" == */pulls\?* ]]; then
  if [[ "\$2" == *head=*:feature/one ]]; then
    printf '%s' '[{"number":7,"title":"one","state":"closed","draft":false,"html_url":"https://example.invalid/pr/7","merged_at":"2026-12-01T10:00:00Z","updated_at":"2026-12-01T10:00:00Z","merge_commit_sha":"0123456789abcdef0123456789abcdef01234567","user":{"login":"x"},"head":{"ref":"feature/one","sha":"89abcdef0123456789abcdef0123456789abcdef"},"base":{"ref":"main"}}]'
  else
    printf '[]'
  fi
elif [ "\$1" = repo ] && [ "\$2" = view ]; then
  printf 'main'
elif [ "\$1" = pr ] && [ "\$2" = view ]; then
  echo "no pull requests found" >&2; exit 1
elif [ "\$1" = pr ] && [ "\$2" = list ]; then
  printf '[]'
else
  printf '{}'
fi
STUB
chmod +x "$SB/stub/gh"
export PATH="$SB/stub:$PATH"

g() { git -C "$@"; }
state_on_origin() {
  git -C "$1/origin.git" show "main:$2" | grep -n 'State:\|feature/\|Approved:\*\* .\|Delivered:\*\* .\|Design:' | tr '\n' ';'
  printf ' index: %s' "$(git -C "$1/origin.git" ls-tree -r --name-only main docs/plans | grep '/\(active\|delivered\)/.*\.md' | tr '\n' ' ')"
}

# make_sandbox <name> <slug> <plan-rel> — plan body on stdin. Leaves
# <name>/origin.git (bare), <name>/A (the stale clone) and <name>/B (the other).
make_sandbox() {
  local d="$SB/$1" slug="$2" rel="$3"
  mkdir -p "$d"
  git init -q --bare -b main "$d/origin.git"
  git clone -q "$d/origin.git" "$d/seed" 2>/dev/null
  mkdir -p "$d/seed/docs/plans/active" "$d/seed/docs/plans/delivered"
  printf '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n- **Delivered index:** docs/plans/delivered/\n- **Branch prefixes:** idea/, feature/, bug/, docs/, infra/\n' > "$d/seed/CLAUDE.md"
  cat > "$d/seed/$rel"
  touch "$d/seed/docs/plans/delivered/.gitkeep"
  ln -s "../$(basename "$rel")" "$d/seed/docs/plans/active/$slug.md"
  g "$d/seed" add -A
  g "$d/seed" commit -qm "plan"
  g "$d/seed" push -q origin main
  git clone -q "$d/origin.git" "$d/A"   # step 2: clone A taken NOW
  git clone -q "$d/origin.git" "$d/B"
}

# run_entry <name> <bundle> <args...> — runs the bundle in clone A as a person.
run_entry() {
  local d="$SB/$1"; shift
  local bundle="$1"; shift
  : > "$SB/stub/calls.log"
  echo "  \$ (cd $d/A && node $BOARD/$bundle $*)"
  (cd "$d/A" && "$NODE" "$BOARD/$bundle" "$@") > "$d/entry.out" 2>&1
  RC=$?
  echo "  exit code: $RC"
  echo "  --- last lines of output ---"
  tail -n 10 "$d/entry.out" | sed 's/^/  | /'
  echo "  host calls this run made: $(sed 's/^gh api //' "$SB/stub/calls.log" | tr '\n' ' ')"
}

VERDICTS=()

###############################################################################
# FINDING 1 — deliver checks the checkout, writes on origin
###############################################################################
F1_SLUG=deliver-me
F1_REL=docs/plans/2026-12-01-deliver-me.md
f1_plan() { cat <<'PLAN'
# Deliver me

## Status

- **State:** Approved
- **Type:** feature
- **Review:** in-session
- **Impl:** own branches
- **Approved:** 2026-12-01, Sandbox Person, in-session
- **Started:**

## Slices

### Slice one
- `feature/one` — the first
PLAN
}

f1() { # $1 = name, $2 = pull|stale
  local name="$1" mode="$2" d="$SB/$1"
  echo; echo "=== F1 [$name] deliver, clone A ${mode} ==="
  f1_plan | make_sandbox "$name" "$F1_SLUG" "$F1_REL"
  # step 3: another clone adds a second slice, feature/two (no PR on the host)
  printf -- '- `feature/two` — the second, added after clone A was taken\n' >> "$d/B/$F1_REL"
  g "$d/B" commit -qam "plan: add slice feature/two"
  g "$d/B" push -q origin main
  [ "$mode" = pull ] && g "$d/A" pull -q origin main
  echo "  clone A's checkout plan : $(grep -n 'State:\|feature/' "$d/A/$F1_REL" | tr '\n' ';')"
  local before after
  before="$(state_on_origin "$d" "$F1_REL")"
  echo "  origin BEFORE: $before"
  run_entry "$name" plot-deliver.mjs "$F1_SLUG"
  after="$(state_on_origin "$d" "$F1_REL")"
  echo "  origin AFTER : $after"
  if [ "$mode" = stale ]; then
    # Fixed: the booking checks the slices of the plan text it writes onto.
    if [ "$RC" -ne 0 ] && [ "$before" = "$after" ]; then
      VERDICTS+=("F1 stale clone  : FIXED — stale clone refused (exit $RC), origin unchanged")
    else
      VERDICTS+=("F1 stale clone  : REGRESSED — exit $RC, origin: $after")
    fi
  else
    if [ "$RC" -ne 0 ] && [ "$before" = "$after" ]; then
      VERDICTS+=("F1 control      : AS EXPECTED — pulled clone refused (exit $RC), origin unchanged")
    else
      VERDICTS+=("F1 control      : UNEXPECTED — exit $RC, origin: $after")
    fi
  fi
}

###############################################################################
# FINDING 2 — needs-design replays its write
###############################################################################
F2_SLUG=design-me
F2_REL=docs/plans/2026-12-02-design-me.md
f2_plan() { cat <<'PLAN'
# Design me

## Status

- **State:** Draft
- **Type:** feature
- **Review:** in-session
- **Impl:** own branches
- **Approved:**
- **Started:**
- **Delivered:**

## Slices

### Slice one
- `feature/alpha` — the first
PLAN
}

f2() { # $1 = name, $2 = Approved|Delivered, $3 = pull|stale
  local name="$1" to="$2" mode="$3" d="$SB/$1"
  echo; echo "=== F2 [$name] needs-design, origin moved Draft -> $to, clone A ${mode} ==="
  f2_plan | make_sandbox "$name" "$F2_SLUG" "$F2_REL"
  # step 3: another clone moves the plan on (a hand edit; the sandbox has no gate hook)
  sed -e "s/^- \*\*State:\*\* Draft$/- **State:** $to/" \
      -e 's/^- \*\*Approved:\*\*$/- **Approved:** 2026-12-10, Other Person, in-session/' "$d/B/$F2_REL" > "$d/plan.new"
  mv "$d/plan.new" "$d/B/$F2_REL"
  if [ "$to" = Delivered ]; then
    sed -e 's/^- \*\*Delivered:\*\*$/- **Delivered:** 2026-12-15/' "$d/B/$F2_REL" > "$d/plan.new"
    mv "$d/plan.new" "$d/B/$F2_REL"
    g "$d/B" mv "docs/plans/active/$F2_SLUG.md" "docs/plans/delivered/$F2_SLUG.md"
  fi
  g "$d/B" commit -qam "plot: move $F2_SLUG to $to (other clone)"
  g "$d/B" push -q origin main
  [ "$mode" = pull ] && g "$d/A" pull -q origin main
  echo "  clone A's checkout plan : $(grep -n 'State:' "$d/A/$F2_REL" | tr '\n' ';')"
  local before after
  before="$(state_on_origin "$d" "$F2_REL")"
  echo "  origin BEFORE: $before"
  run_entry "$name" plot-needs-design.mjs "$F2_SLUG"
  after="$(state_on_origin "$d" "$F2_REL")"
  echo "  origin AFTER : $after"
  if [ "$mode" = stale ]; then
    # Fixed: the booking decides again on the plan text it writes onto.
    if [ "$RC" -ne 0 ] && [ "$before" = "$after" ]; then
      VERDICTS+=("F2 stale ($to): FIXED — stale clone refused (exit $RC), origin unchanged")
    else
      VERDICTS+=("F2 stale ($to): REGRESSED — exit $RC, origin: $after")
    fi
  else
    if [ "$RC" -ne 0 ] && [ "$before" = "$after" ]; then
      VERDICTS+=("F2 control ($to): AS EXPECTED — pulled clone refused (exit $RC), origin unchanged")
    else
      VERDICTS+=("F2 control ($to): UNEXPECTED — exit $RC, origin: $after")
    fi
  fi
}

###############################################################################
# FINDING 10 — needs-design replaces a Spec section that the checkout does not have
###############################################################################
f3() { # $1 = name, $2 = pull|stale
  local name="$1" mode="$2" d="$SB/$1"
  echo; echo "=== F10 [$name] needs-design, origin gained a Spec section and stays Draft, clone A ${mode} ==="
  f2_plan | make_sandbox "$name" "$F2_SLUG" "$F2_REL"
  # step 3: another clone writes the plan's Spec section; the plan stays Draft
  printf '\n## Spec\n\nTHE SPEC, written by another person after clone A was taken.\n' >> "$d/B/$F2_REL"
  g "$d/B" commit -qam "plan: write the spec"
  g "$d/B" push -q origin main
  [ "$mode" = pull ] && g "$d/A" pull -q origin main
  run_entry "$name" plot-needs-design.mjs "$F2_SLUG"
  local after
  after="$(git -C "$d/origin.git" show "main:$F2_REL")"
  echo "  origin AFTER : $(printf '%s\n' "$after" | grep -n 'State:' | tr '\n' ';') spec: $(printf '%s\n' "$after" | sed -n '/^## Spec/,$p' | sed -n 3p)"
  if [ "$RC" -eq 0 ] && [[ "$after" == *"State:** Design"* ]]; then
    if [[ "$after" == *"THE SPEC, written by another person"* ]]; then
      if [ "$mode" = pull ]; then VERDICTS+=("F10 control     : AS EXPECTED — pulled clone moved the plan to Design and kept the Spec")
      else VERDICTS+=("F10 stale clone : FIXED — the stale clone moved the plan to Design and kept the Spec"); fi
    else
      if [ "$mode" = stale ]; then VERDICTS+=("F10 stale clone : REGRESSED — exit 0, a legal Draft to Design, and origin's Spec is replaced by the placeholder")
      else VERDICTS+=("F10 control     : UNEXPECTED — the pulled clone lost the Spec"); fi
    fi
  else
    VERDICTS+=("F10 $mode      : UNEXPECTED — exit $RC")
  fi
}

f1 f1-stale   stale
f1 f1-control pull
f2 f2a-stale   Approved  stale
f2 f2a-control Approved  pull
f2 f2b-stale   Delivered stale
f2 f2b-control Delivered pull
f3 f10-stale   stale
f3 f10-control pull

echo; echo "=== VERDICTS (node $("$NODE" --version)) ==="
bad=0
for v in "${VERDICTS[@]}"; do
  echo "$v"
  case "$v" in *"NOT REPRODUCED"* | *UNEXPECTED* | *REGRESSED*) bad=1 ;; esac
done
exit "$bad"
