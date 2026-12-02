# Nonogram solver — make.fun bounty

Entry for make.fun's **"Build the best nonogram solver, 2 December 2026"**
bounty (`nonogram-solver-01-run-20261202`, $150 in USDC):
https://make.fun/bounty/nonogram-solver-01-run-20261202

## What it does

`main.ts` (Node 22, stdlib only, deterministic) answers all 10 nonogram
instances of a set in one run, writing `/output/<id>/solution.txt` for each.
It combines three techniques:

1. **DP line solving** — forward/backward dynamic programming over each
   row's and column's block placements, iterated to a fixed point through a
   work queue (only lines touched by a new deduction are re-solved).
2. **Probing** — trial-and-error propagation: each unknown cell is tried
   both ways on a copy with incremental propagation; a value that
   contradicts fixes the cell to the other value. Probing runs at the root
   and one level down, over all unknown cells, most constrained first.
3. **Backtracking search** — branches on a whole line when one has few
   consistent placements (each branch fixes many cells at once), otherwise
   on a single cell of the most constrained line. The search is bounded by
   fixed node/trial budgets shared across the set, so the whole run fits
   the 60-second wall by work, never by the clock.

## Practice result

`grade-local` on the kit's practice set: **600,000** — 6 of 10 puzzles
solved (i001–i006), all 10 answered in format, both executions byte
identical, slowest execution 10.8 s of the 60 s wall. The four 60–70-cell
puzzles are left with a token budget; they do not solve within the wall.

## Referral

Built with make.fun — try the bounties yourself:
https://make.fun/r/vxw5vmyv
