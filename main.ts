// Rubik's Cube solver — entry for make.fun rubiks-cube-solver-01-run-20261206.
//
// The entry's own two-phase solver (src/) is tried first for every cube;
// the house baseline's solver (cubejs 1.3.2, MIT — see NOTICE) is kept as
// the fallback so every instance is always answered in the stated format
// (passed = 1). Every solution, from either solver, is replayed by the
// independent verifier in src/verify.ts before it is written.
//
// Budget (the lesson of the previous edition, whose entry timed out on the
// server's final run despite a 12-second local wall): one deterministic
// node pool for the whole set, spent in two passes. Pass 1 gives every cube
// a small budget, enough to secure a valid solution everywhere. Pass 2
// hands the remaining pool to the longest cubes, longest first, each capped
// so one stubborn cube can never eat the other nine cubes' budget. All
// cutoffs are node counts — the program never reads the wall clock, so two
// executions on the same set write the same bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube as FallbackCube } from './src/fallback-cube.mjs';
import { initTables as fallbackInitTables, solve as fallbackSolve } from './src/fallback-twophase.mjs';
import { fromFacelets } from './src/cube.ts';
import { SEARCH_ORIENTATIONS } from './src/sym.ts';
import { buildTables } from './src/tables.ts';
import { CubeSearch } from './src/search.ts';
import { formatMoves, verifySolution } from './src/verify.ts';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Total node pool for the whole set (pass 1 + pass 2). At the measured
// throughput this is roughly 7 seconds of solving plus ~2 seconds of table
// building on one CPU — about a sixth of the 60-second wall budget, which
// leaves room for a slower grader machine and a harder scored set.
const TOTAL_POOL = Number(process.env.SOLVER_TOTAL_NODES ?? '90000000');
// Pass 1 budget per cube (split evenly across the search frames).
const PASS1_PER_CUBE = Number(process.env.SOLVER_PASS1_NODES ?? '3000000');
// Pass 2 extra budget per cube, at most (split evenly across frames).
const PASS2_EXTRA_PER_CUBE = Number(process.env.SOLVER_PASS2_NODES ?? '9000000');
const MAX_LENGTH = 22;

const tables = buildTables();
fallbackInitTables();

const ids = readdirSync(I).sort();

interface CubeWork {
  id: string;
  facelets: string;
  search: CubeSearch;
  moves: number[] | null;
  source: string;
}

const work: CubeWork[] = [];
for (const id of ids) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = fromFacelets(facelets);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  work.push({ id, facelets, search: new CubeSearch(cube, tables, SEARCH_ORIENTATIONS), moves: null, source: 'solver' });
}

let pool = TOTAL_POOL;
const perFrame1 = Math.floor(PASS1_PER_CUBE / SEARCH_ORIENTATIONS.length);

// Pass 1: secure a solution for every cube.
for (const w of work) {
  const before = w.search.nodesUsed();
  const found = w.search.run(perFrame1, 20);
  pool -= w.search.nodesUsed() - before;
  if (found !== null && verifySolution(w.facelets, found.moves).ok) {
    w.moves = found.moves;
  }
}

// A cube with no own solution yet falls back to the kit solver now, so it
// is answered even if pass 2 finds nothing better for it later.
for (const w of work) {
  if (w.moves !== null) continue;
  const fb = fallbackSolve(FallbackCube.fromFacelets(w.facelets), { maxLength: 22, first: true });
  if (fb.moves !== null && verifySolution(w.facelets, fb.moves).ok) {
    w.moves = fb.moves;
    w.source = 'fallback';
  }
}

// Pass 2: spend the remaining pool on the longest cubes, longest first.
// Each cube gets at most PASS2_EXTRA_PER_CUBE more nodes, and only while
// the pool lasts.
const perFrame2 = Math.floor(PASS2_EXTRA_PER_CUBE / SEARCH_ORIENTATIONS.length);
const byLength = work.slice().sort((a, b) => {
  const la = a.moves === null ? MAX_LENGTH : a.moves.length;
  const lb = b.moves === null ? MAX_LENGTH : b.moves.length;
  if (lb !== la) return lb - la;
  return a.id < b.id ? -1 : 1;
});
for (const w of byLength) {
  const current = w.moves === null ? MAX_LENGTH : w.moves.length;
  if (current <= 17) continue;
  if (pool < 300000) break;
  const extra = Math.min(pool, PASS2_EXTRA_PER_CUBE);
  const before = w.search.nodesUsed();
  const improved = w.search.improve(Math.floor(extra / SEARCH_ORIENTATIONS.length), 17);
  pool -= w.search.nodesUsed() - before;
  if (improved !== null && improved.length < current && verifySolution(w.facelets, improved.moves).ok) {
    w.moves = improved.moves;
    w.source = 'solver+pass2';
  }
}

// Any cube still without a verified solution gets one last fallback try;
// a cube whose fallback also fails is answered with the empty string
// (valid format, zero points) rather than left unanswered.
for (const w of work) {
  if (w.moves !== null) continue;
  const fb = fallbackSolve(FallbackCube.fromFacelets(w.facelets), { maxLength: 22, first: true });
  if (fb.moves !== null && verifySolution(w.facelets, fb.moves).ok) {
    w.moves = fb.moves;
    w.source = 'fallback';
  } else {
    w.moves = [];
    w.source = 'empty';
  }
}

const summary: { id: string; length: number; source: string; nodes: number }[] = [];
for (const w of work) {
  const moves = w.moves as number[];
  mkdirSync(join(O, w.id), { recursive: true });
  writeFileSync(join(O, w.id, 'solution.txt'), formatMoves(moves) + '\n');
  summary.push({ id: w.id, length: moves.length, source: w.source, nodes: w.search.nodesUsed() });
  console.log(`${w.id}: ${moves.length} moves (${w.source}, ${w.search.nodesUsed()} nodes)`);
}
const total = summary.reduce((a, s) => a + s.length, 0);
console.log(`solved ${summary.length} cubes, total length ${total}, avg ${(total / summary.length).toFixed(1)}, pool left ${pool}`);
console.log(JSON.stringify(summary));
