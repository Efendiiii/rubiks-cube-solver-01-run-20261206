// Two-phase IDA* search.
//
// Structure (Kociemba's two-phase algorithm):
//   * Phase 1: IDA* over all 18 moves with dist1 = max(sliceTwist,
//     sliceFlip, twistFlip) — the third table is this entry's upgrade over
//     the house baseline.
//   * Phase 2: IDA* over the ten subgroup moves with dist2 = max of the
//     two phase-2 tables.
//   * Interleaving: the outer loop sweeps the phase-1 depth d1 ascending;
//     for each d1 the phase-1 tree is explored once and every phase-1 leaf
//     is tried in phase 2 with iterative deepening. The best total found
//     tightens the search, so later leaves only need to beat it.
//   * Frames: the search runs in three whole-cube orientations (one per
//     axis, forward only) and the best solution across frames wins; the
//     winning moves are mapped back through the orientation's
//     move-conjugation map and replay-checked on the original cube.
//   * Resumable: a Solver keeps its d1 loop state, so a later pass can
//     hand it more nodes and it continues exactly where it stopped —
//     deeper d1 levels only, never re-doing a finished level. This is what
//     lets the entry spend a small budget on every cube first and then put
//     the remaining budget on the longest cubes.
//   * Deterministic: node budgets only, never the wall clock. Every
//     solution is replayed by the caller before it is trusted.
//
// Move pruning (standard): no face twice in a row, and opposite faces only
// in the fixed order U-then-D, R-then-L, F-then-B, which removes duplicate
// sequences without removing any reachable state.

import {
  applyMoves,
  cloneCubie,
  fromFacelets,
  inverseMoves,
  isSolved,
  solvedCubie,
  toFacelets,
  turn,
  type Cubie,
} from './cube.ts';
import {
  cornerParity,
  flipOf,
  mpermOf,
  N_FLIP,
  N_MPERM,
  N_SLICE,
  sliceOf,
  SOLVED_SLICE,
  twistOf,
  urfToDlfOf,
  urToDfOf,
} from './coord.ts';
import { orientCube, SEARCH_ORIENTATIONS, unorientMoves, URF_MOVE_MAPS } from './sym.ts';
import {
  buildTables,
  dist1,
  dist2,
  MOVES2,
  parityAfter,
  type Tables,
} from './tables.ts';

// Allowed next moves after a move of face `last` (6 = start of search).
const NEXT1: Int8Array[] = Array.from({ length: 7 }, (_, last) => {
  const out: number[] = [];
  for (let face = 0; face < 6; face++) {
    if (last === 6 || (face !== last && face !== last - 3)) {
      for (let p = 0; p < 3; p++) out.push(face * 3 + p);
    }
  }
  return Int8Array.from(out);
});
const NEXT2: Int8Array[] = Array.from({ length: 7 }, (_, last) =>
  Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))),
);

export interface SearchOptions {
  // Hard cap on total solution length (default 22).
  maxLength?: number;
  // Node budget for this call; on resume it is ADDED to the limit.
  nodes?: number;
  // Stop improving once a solution this short is found (default 19).
  stopLength?: number;
}

export interface SearchResult {
  moves: number[];
  length: number;
  orientation: number;
  phase1Length: number;
  nodes: number;
}

export class Solver {
  tables: Tables;
  nodesUsed = 0;
  nodeLimit = 0;
  // Stop improving once a solution this short is found.
  stopLength = 19;
  maxLength = 22;
  // Best solution found in this frame (moves in the frame's coordinates).
  bestMoves: number[] | null = null;
  bestTotal = Infinity;
  bestD1 = 0;
  // Next phase-1 depth level to enumerate; levels below it are finished.
  nextD1 = 0;
  started = false;
  // Root state, kept for resumes.
  rootCube: Cubie | null = null;
  rootTwist = 0;
  rootFlip = 0;
  rootSlice = 0;
  // Hot-loop table references, cached once.
  twistMove: Int32Array;
  flipMove: Int32Array;
  frToBrMove: Int32Array;
  urfToDlfMove: Int32Array;
  urToDfMove: Int32Array;
  sliceTwist: Uint8Array;
  sliceFlip: Uint8Array;
  twistFlip: Uint8Array;
  sliceUrf: Uint8Array;
  sliceUr: Uint8Array;

  constructor(tables: Tables) {
    this.tables = tables;
    this.twistMove = tables.twistMove;
    this.flipMove = tables.flipMove;
    this.frToBrMove = tables.frToBrMove;
    this.urfToDlfMove = tables.urfToDlfMove;
    this.urToDfMove = tables.urToDfMove;
    this.sliceTwist = tables.sliceTwist;
    this.sliceFlip = tables.sliceFlip;
    this.twistFlip = tables.twistFlip;
    this.sliceUrf = tables.sliceUrfToDlfParity;
    this.sliceUr = tables.sliceUrToDfParity;
  }

  get overBudget(): boolean {
    return this.nodesUsed >= this.nodeLimit;
  }

  // Phase-1 heuristic, inlined here for the hot loop.
  h1(twist: number, flip: number, slice: number): number {
    const a = this.sliceTwist[twist * N_SLICE + slice] as number;
    const b = this.sliceFlip[flip * N_SLICE + slice] as number;
    const c = this.twistFlip[twist * N_FLIP + flip] as number;
    return a > b ? (a > c ? a : c) : (b > c ? b : c);
  }

  // Phase-2 heuristic, inlined here for the hot loop.
  h2(urToDf: number, urfToDlf: number, mperm: number, parity: number): number {
    const a = this.sliceUr[(urToDf * N_MPERM + mperm) * 2 + parity] as number;
    const b = this.sliceUrf[(urfToDlf * N_MPERM + mperm) * 2 + parity] as number;
    return a > b ? a : b;
  }

  // First search of a cube in this frame. Runs the d1 loop until the
  // budget is spent, a solution of stopLength or better is found, or every
  // d1 level up to maxLength is finished. Returns the best solution found,
  // or null when the budget runs out before any solution (or no solution
  // fits maxLength).
  search(cube: Cubie, opts: SearchOptions): SearchResult | null {
    this.maxLength = opts.maxLength ?? 22;
    this.stopLength = opts.stopLength ?? 19;
    this.nodeLimit = opts.nodes ?? 300000;
    this.nodesUsed = 0;
    this.bestMoves = null;
    // Cap the total at maxLength from the start: with bestTotal at
    // maxLength + 1, maxD2 = maxLength - d1, so no accepted solution can
    // exceed maxLength (an Infinity start would accept a first solution of
    // up to d1 + 18 moves).
    this.bestTotal = this.maxLength + 1;
    this.bestD1 = 0;
    this.rootCube = cube;
    this.rootTwist = twistOf(cube);
    this.rootFlip = flipOf(cube);
    this.rootSlice = sliceOf(cube);
    this.nextD1 = this.h1(this.rootTwist, this.rootFlip, this.rootSlice);
    this.started = true;
    this.runLoop();
    return this.result();
  }

  // Hand this solver more nodes and a (possibly tighter) stop length, and
  // continue the d1 loop exactly where the previous call stopped. Levels
  // already enumerated are never repeated: a solution missed at a finished
  // level under a looser bound cannot beat the current best, because the
  // bound only ever tightens.
  resume(nodes: number, stopLength: number): SearchResult | null {
    if (!this.started) throw new Error('resume before search');
    // Reclaim any unspent budget from the previous call first, so the new
    // budget is exactly `nodes` of additional work: without this, leftover
    // headroom from a call that stopped early would let the solver spend
    // more than the pool handed it.
    this.nodeLimit = this.nodesUsed;
    this.nodeLimit += nodes;
    this.stopLength = stopLength;
    this.runLoop();
    return this.result();
  }

  result(): SearchResult | null {
    if (this.bestMoves === null) return null;
    return {
      moves: this.bestMoves,
      length: this.bestTotal,
      orientation: -1,
      phase1Length: this.bestD1,
      nodes: this.nodesUsed,
    };
  }

  private runLoop(): void {
    const maxLength = this.maxLength;
    const path1 = new Int8Array(maxLength);
    const path2 = new Int8Array(maxLength);
    while (this.nextD1 <= Math.min(maxLength, this.bestTotal - 1)) {
      const d1 = this.nextD1;
      const maxD2 = this.bestTotal - 1 - d1;
      this.phase1Enumerate(
        this.rootTwist, this.rootFlip, this.rootSlice,
        d1, maxD2, path1, path2, 0, 6,
      );
      if (this.overBudget || this.bestTotal <= this.stopLength) break;
      this.nextD1++;
    }
  }

  // Phase-1 DFS to depth `togo`, enumerating every phase-1 leaf. At each
  // leaf the phase-2 coordinates are recomputed by replaying the phase-1
  // moves, and phase 2 is tried with iterative deepening up to maxD2.
  // Every leaf whose total beats the current best updates it.
  private phase1Enumerate(
    twist: number,
    flip: number,
    slice: number,
    togo: number,
    maxD2: number,
    path1: Int8Array,
    path2: Int8Array,
    depth: number,
    lastFace: number,
  ): void {
    this.nodesUsed++;
    if (this.overBudget || this.bestTotal <= this.stopLength) return;
    const h = this.h1(twist, flip, slice);
    if (h > togo) return;
    if (togo === 0) {
      if (h !== 0) return;
      const mid = cloneCubie(this.rootCube as Cubie);
      for (let i = 0; i < depth; i++) turn(mid, path1[i] as number);
      const solved2 = this.phase2Best(
        urToDfOf(mid), urfToDlfOf(mid), mpermOf(mid), cornerParity(mid),
        maxD2, path2,
      );
      if (solved2 !== null) {
        const total = depth + solved2.length;
        if (total < this.bestTotal) {
          const moves = new Array(total);
          for (let i = 0; i < depth; i++) moves[i] = path1[i];
          for (let i = 0; i < solved2.length; i++) moves[depth + i] = solved2[i];
          this.bestMoves = moves;
          this.bestTotal = total;
          this.bestD1 = depth;
        }
      }
      return;
    }
    const next = NEXT1[lastFace] as Int8Array;
    for (let i = 0; i < next.length; i++) {
      const m = next[i] as number;
      path1[depth] = m;
      const nt = this.twistMove[twist * 18 + m] as number;
      const nf = this.flipMove[flip * 18 + m] as number;
      const ns = ((this.frToBrMove[(slice * 24) * 18 + m] as number) / 24) | 0;
      this.phase1Enumerate(nt, nf, ns, togo - 1, maxD2, path1, path2, depth + 1, (m / 3) | 0);
      if (this.overBudget) return;
    }
  }

  // Shortest phase-2 solution for a phase-1 leaf, by iterative deepening
  // from the dist2 lower bound up to maxD2. Returns null when none fits.
  private phase2Best(
    urToDf: number,
    urfToDlf: number,
    mperm: number,
    parity: number,
    maxD2: number,
    path2: Int8Array,
  ): number[] | null {
    const d2min = this.h2(urToDf, urfToDlf, mperm, parity);
    for (let d2 = d2min; d2 <= maxD2; d2++) {
      const found = this.phase2(urToDf, urfToDlf, mperm, parity, d2, path2, 0, 6);
      if (found !== null) return found;
      if (this.overBudget) return null;
    }
    return null;
  }

  // Phase-2 DFS to depth `togo` over the ten subgroup moves.
  private phase2(
    urToDf: number,
    urfToDlf: number,
    mperm: number,
    parity: number,
    togo: number,
    path2: Int8Array,
    depth: number,
    lastFace: number,
  ): number[] | null {
    this.nodesUsed++;
    if (this.overBudget) return null;
    const h = this.h2(urToDf, urfToDlf, mperm, parity);
    if (h > togo) return null;
    if (togo === 0) return h === 0 ? [] : null;
    const next = NEXT2[lastFace] as Int8Array;
    for (let i = 0; i < next.length; i++) {
      const m = next[i] as number;
      path2[depth] = m;
      const nu = this.urToDfMove[urToDf * 18 + m] as number;
      const nc = this.urfToDlfMove[urfToDlf * 18 + m] as number;
      const nm = (this.frToBrMove[(SOLVED_SLICE * 24 + mperm) * 18 + m] as number) % 24;
      const np = parityAfter(parity, m);
      const rest = this.phase2(nu, nc, nm, np, togo - 1, path2, depth + 1, (m / 3) | 0);
      if (rest !== null) return [m, ...rest];
      if (this.overBudget) return null;
    }
    return null;
  }
}

// One cube searched in every frame, keeping the shortest solution found.
// The per-frame Solvers stay alive, so a later improve() call resumes each
// frame's d1 loop instead of starting over.
export class CubeSearch {
  tables: Tables;
  orientations: number[];
  solvers: Solver[] = [];
  oriented: Cubie[] = [];
  cube: Cubie;
  best: number[] | null = null;
  bestLength = Infinity;
  bestOrientation = -1;
  bestD1 = 0;

  constructor(cube: Cubie, tables: Tables, orientations: number[] = SEARCH_ORIENTATIONS) {
    this.cube = cube;
    this.tables = tables;
    this.orientations = orientations;
    for (const o of orientations) {
      this.solvers.push(new Solver(tables));
      this.oriented.push(o === 0 ? cube : orientCube(cube, o));
    }
  }

  nodesUsed(): number {
    let n = 0;
    for (const s of this.solvers) n += s.nodesUsed;
    return n;
  }

  // Run every frame with `nodesPerOrientation` nodes each.
  run(nodesPerOrientation: number, stopLength: number): SearchResult | null {
    return this.drive((s, j) => s.search(this.oriented[j] as Cubie, { nodes: nodesPerOrientation, stopLength }));
  }

  // Resume every frame with `nodesPerOrientation` more nodes each.
  improve(nodesPerOrientation: number, stopLength: number): SearchResult | null {
    return this.drive((s) => s.resume(nodesPerOrientation, stopLength));
  }

  private drive(step: (s: Solver, frameIndex: number) => SearchResult | null): SearchResult | null {
    for (let j = 0; j < this.solvers.length; j++) {
      const solver = this.solvers[j] as Solver;
      const o = this.orientations[j] as number;
      const found = step(solver, j);
      if (found !== null) {
        const moves = o === 0 ? found.moves : unorientMoves(found.moves, o);
        // The mapped-back moves must solve the original cube; verify here
        // so a mapping bug can never leak a bad solution.
        const check = cloneCubie(this.cube);
        applyMoves(check, moves);
        if (!isSolved(check)) continue;
        if (moves.length < this.bestLength) {
          this.best = moves;
          this.bestLength = moves.length;
          this.bestOrientation = o;
          this.bestD1 = found.phase1Length;
        }
        // A solution of length <= 16 is exceptional; stop early.
        if (this.bestLength <= 16) break;
      }
    }
    if (this.best === null) return null;
    return {
      moves: this.best,
      length: this.bestLength,
      orientation: this.bestOrientation,
      phase1Length: this.bestD1,
      nodes: this.nodesUsed(),
    };
  }
}

// Solve a cube in every frame and return the shortest solution found,
// mapped back to the original frame. One-shot helper for tests.
export function solveBest(
  cube: Cubie,
  opts: SearchOptions & { tables: Tables },
): SearchResult | null {
  const search = new CubeSearch(cube, opts.tables, opts.orientations ?? SEARCH_ORIENTATIONS);
  const perOrientation = Math.max(1000, Math.floor((opts.nodes ?? 300000) / (opts.orientations ?? SEARCH_ORIENTATIONS).length));
  return search.run(perOrientation, opts.stopLength ?? 19);
}

// Build tables once and solve a facelet string; the entry-point helper.
export function solveFacelets(facelets: string, opts: SearchOptions = {}): SearchResult | null {
  const cube = fromFacelets(facelets);
  if (cube === null) return null;
  const tables = buildTables();
  return solveBest(cube, { ...opts, tables });
}

export { dist1, dist2, fromFacelets, inverseMoves, solvedCubie, toFacelets, turn, URF_MOVE_MAPS };
