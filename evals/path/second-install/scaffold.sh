#!/usr/bin/env bash
# The scaffold of the second-install case. `claude plugin eval --scaffold` runs it as the
# operator, with the case's cwd, HOME and TMPDIR; scaffold.ts does the work.
set -euo pipefail
exec node "$(cd "$(dirname "$0")" && pwd)/scaffold.ts"
