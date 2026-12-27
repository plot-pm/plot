# Path eval pass rates

The committed record of `node evals/path/record.ts`, which runs every case in `evals/path/` and appends one row set per run. `evals/path/README.md` lists the cases and their readings.

**Fall rule:** Each case runs three times. A case falls when its pass count is two runs or more below the previous row's rate times three. A falling case runs five times more, and the fall is confirmed when that pass count is also two runs or more below the previous rate times five. A confirmed fall opens one issue with the `ai-generated` label; a fall that the rerun does not confirm opens nothing. The script exits 0 in both cases, and no release reads a rate.

## 2026-12-27T12:08:27Z

- Cost: $11.54
- Wall time: 753 s
- Real-host case: none, because PLOT_PATH_EVAL_REAL_HOST_REPO is unset.

| Case | Pass rate | Runs | Fall |
|---|---|---|---|
| `approve` | 3/3 | 3 | |
| `board` | 3/3 | 3 | |
| `idea` | 3/3 | 3 | |
| `implement` | 3/3 | 3 | |
| `init` | 3/3 | 3 | |
| `node22` | 3/3 | 3 | |
| `reused-name` | 3/3 | 3 | |
| `second-install` | 3/3 | 3 | |
