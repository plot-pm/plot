---
'plot': minor
---

`/plot-board --start` takes the origins the board accepts writes from out of configuration as well as the environment: an exported `PLOT_BOARD_ORIGINS`, then a `PLOT_BOARD_ORIGINS=` line in the gitignored `.env` for an origin that names one machine, then the new `Board origins` key in `## Plot Config` for an origin every clone shares. `--status` and `--start` print the origins and their source, and `--start` names each entry the board would ignore with the form that counts.

<!--
bumps:
  skills:
    plot: minor
    plot-board: minor
-->
