#!/usr/bin/env bash
# The scaffold of the node22 case: the init case's sandbox, then the Node 22
# link that the path eval's node shim runs ahead of the operator's node.
set -euo pipefail
d="$(cd "$(dirname "$0")" && pwd)"
node "$d/../init/scaffold.ts"
exec node "$d/scaffold.ts"
