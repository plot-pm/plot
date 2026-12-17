#!/usr/bin/env bash
# Launcher. The fleet's PreToolUse gates (brief-name, work-controller,
# brief-push) are answered by `board/plot-work-gate.mjs` — see its header. This
# runs `plot-gates.sh` with that bundle, so a missing bundle or no `node` on
# PATH ALLOWS the call and says so, as for the public gates.
exec bash "$(dirname "${BASH_SOURCE[0]}")/plot-gates.sh" plot-work-gate.mjs
