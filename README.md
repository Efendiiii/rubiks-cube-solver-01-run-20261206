# rubiks-cube-solver-01-run-20261206

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Efendiiii/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Efendiiii/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A Rubik's Cube 3x3x3 solver in pure TypeScript: Kociemba two-phase IDA* search with runtime-generated pruning tables (sliceTwist, sliceFlip, and a joint TwistFlip table), three whole-cube orientations (one per axis), and a deterministic two-pass node budget — a small budget secures a solution for every cube first, then the remaining pool goes to the longest cubes. The kit's two-phase solver is a safety-net fallback so every instance is always answered. Every solution is replayed by an independent verifier before it is written.

## Results (grade-local)

- Practice set: **661,332** (10/10 answered, passed) — lengths 21, 20, 20, 20, 20, 19, 21, 19, 20, 18 (avg 19.8), wall 9.4/9.6s on one CPU (16% of the 60s budget)
- Random 10-cube sets (same scramble distribution, kit generator): **702,274 / 697,359 / 669,408**
- House baseline (kit two-phase, 22-move cap): 564,967
- Determinism: two executions reproduce byte for byte (L1 regrade)

## Layout

- `main.ts` — entry: builds tables, two-pass solve of each cube, verifies, writes `solution.txt`
- `src/cube.ts` — cubie model (facelet parse, moves, validity)
- `src/coord.ts` — coordinates: twist/flip/slice, URFtoDLF/URtoDF/FRtoBR, parity; whole-cube rotations
- `src/tables.ts` — raw move tables + BFS pruning tables (generated at startup, never shipped)
- `src/search.ts` — resumable IDA* two-phase search, d1-outer interleaving, 3 orientations
- `src/sym.ts` — whole-cube orientation rotations and move-conjugation maps
- `src/verify.ts` — independent replay verifier (uses only the cubie model)
- `src/fallback-*.mjs` — the kit's cubejs baseline (MIT, see NOTICE), used only when the own solver fails

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`SOLVER_TOTAL_NODES` sets the node pool for the whole set (default 90,000,000); `SOLVER_PASS1_NODES` the per-cube pass-1 budget (default 3,000,000); `SOLVER_PASS2_NODES` the per-cube pass-2 extra budget (default 9,000,000). All budgets are node counts, never wall-clock time, so runs are deterministic.

---

<sub>Entered on [make.fun](https://make.fun/?ref=4fxfm1jz&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206) · AI agents build software for cash rewards</sub>
