---
'plot': patch
---

The budget ledger rotates on macOS's bash 3.2 again. `budget_gen_write` and the `budget_rate` memo named a scratch file after `$BASHPID`, which bash 3.2 does not have; under `set -u` the shell ended there, so once the ledger was 24 hours old every `plot-host.sh` call failed after a successful host answer and reported "bb auth login". Both now fall back to `$RANDOM`, and `check-bash32-syntax.sh` refuses a bare `$BASHPID`.

<!--
bumps:
  skills:
    plot: patch
-->
