[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Masque999/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Masque999/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# diff-speed-01-run-20261126

A faster drop-in for makefun-diff 1.0.0: an exact Myers line diff that answers
exactly as makefun-diff does on every case, with the lines interned to integers
and the search running on flat typed arrays with a stored trace.

## How it works

- Lines are cut after every `\n` (a last line with no `\n` is a line too).
- The common prefix is kept, then the common suffix of what is left.
- Between them Myers's greedy search runs on interned line ids: on each
  diagonal the path reaching furthest into the old text, a deletion winning a
  tie with an insertion, never past either text's end, every run of equal lines
  followed as far as it goes. The trace of furthest points is walked backwards
  to rebuild the first path to both ends.
- The patch is laid out exactly as makefun-diff lays it out: header line, hunks
  with 3 kept lines of context, runs at most 6 kept lines apart sharing a hunk,
  deletions before insertions inside a run.

## Entry

`solve.js` is the ES module: `run({ old, new })` returns makefun-diff's patch
as one string. `main.ts` is the driver the harness runs: it reads
`/input/cases.json` and writes `/output/answers.json`.

Built for the [make.fun bounty](https://make.fun/bounty/diff-speed-01-run-20261126).
