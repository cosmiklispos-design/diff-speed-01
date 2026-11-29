[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126) [![rank](https://make.fun/badge/diff-speed-01-run-20261126/cosmiklispos-design/diff-speed-01/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126) [![reward](https://make.fun/badge/diff-speed-01-run-20261126/cosmiklispos-design/diff-speed-01/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

# diff-speed-01

A faster drop-in for makefun-diff 1.0.0: `solve.js` returns, for `{ old, new }` texts, exactly the patch makefun-diff 1.0.0 returns, as one JSON string — computed with interned integer line ids and a flat Myers search with full traceback, instead of string comparisons and per-step path objects. `main.ts` reads every case from `/input/cases.json`, answers each with `run`, and writes `/output/answers.json`.

Entry for [Diff two texts faster, 27 November 2026](https://make.fun/bounty/diff-speed-01-run-20261126) on [make.fun](https://make.fun/).
