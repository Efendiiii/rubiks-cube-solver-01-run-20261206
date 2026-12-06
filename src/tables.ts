// Move tables and pruning (pattern-database) tables.
//
// Move tables are built by setting a coordinate on a fresh cube, applying
// each move, and reading the coordinate back, so they are correct exactly
// when the coordinate encode/decode in coord.ts is correct (the tests check
// that against the cubie model). Pruning tables are BFS distances in the
// projected coordinate spaces; a table entry is a lower bound on the true
// distance, so the search stays admissible.
//
// Tables:
//   twistMove, flipMove, frToBrMove, urfToDlfMove, urToDfMove (raw; 18 moves
//   except urToDf, which is only filled for the ten phase-2 moves)
//   sliceMove (495 x 18, slice transitions derived from frToBrMove)
//   mpermMove (24 x 10, slice-edge order transitions at the solved slice)
//   sliceTwist, sliceFlip (phase-1 tables: coordinate x slice)
//   twistFlip (the joint twist+flip table — the main phase-1 upgrade over
//   the house baseline)
//   sliceUrfToDlfParity, sliceUrToDfParity (phase-2 tables)
//
// All tables are generated at startup (nothing is shipped as data — the
// repository cap is 1 MiB). The BFS loops decode each popped state ONCE
// and then expand all its moves from the decoded values; decoding per edge
// would redo a division and a modulo 18 times per state for no reason.

import { BASIC, solvedCubie, type Cubie } from './cube.ts';
import {
  flipOf,
  frToBrOf,
  N_FLIP,
  N_FR_TO_BR,
  N_MPERM,
  N_SLICE,
  N_TWIST,
  N_URF_TO_DLF,
  N_UR_TO_DF,
  setFlip,
  setFrToBr,
  setTwist,
  setUrfToDlf,
  setUrToDf,
  SOLVED_SLICE,
  twistOf,
  urfToDlfOf,
  urToDfOf,
} from './coord.ts';

// The ten phase-2 moves: U, U2, U', R2, F2, D, D2, D', L2, B2.
export const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];

// Corner parity after a move: quarter turns flip it, half turns do not.
export function parityAfter(parity: number, m: number): number {
  return (m % 3) === 1 ? parity : parity ^ 1;
}

const ALL_MOVES = Array.from({ length: 18 }, (_, i) => i);

// Build a raw move table: for every coordinate value and every listed move,
// the coordinate after the move (-1 where the move leaves the coordinate
// undefined, e.g. urToDf outside phase 2). The cube is reset to the
// coordinate's value before each face's four quarter-turns, and the other
// half (corners vs edges) is reset to solved so the two halves never mix.
function buildMoveTable(
  size: number,
  set: (c: Cubie, v: number) => Cubie,
  get: (c: Cubie) => number,
  corners: boolean,
  moves: number[] = ALL_MOVES,
): Int32Array {
  const wanted = new Array(18).fill(false);
  for (const m of moves) wanted[m] = true;
  const table = new Int32Array(size * 18).fill(-1);
  const cube = solvedCubie();
  const scratchCp = new Array(8);
  const scratchCo = new Array(8);
  const scratchEp = new Array(12);
  const scratchEo = new Array(12);
  const quarterTurn = (face: number): void => {
    const f = BASIC[face];
    if (corners) {
      for (let to = 0; to < 8; to++) {
        const from = f.cp[to];
        scratchCp[to] = cube.cp[from];
        scratchCo[to] = (cube.co[from] + f.co[to]) % 3;
      }
      cube.cp = scratchCp.slice();
      cube.co = scratchCo.slice();
    } else {
      for (let to = 0; to < 12; to++) {
        const from = f.ep[to];
        scratchEp[to] = cube.ep[from];
        scratchEo[to] = (cube.eo[from] + f.eo[to]) % 2;
      }
      cube.ep = scratchEp.slice();
      cube.eo = scratchEo.slice();
    }
  };
  for (let i = 0; i < size; i++) {
    set(cube, i);
    if (corners) {
      cube.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      cube.eo = new Array(12).fill(0);
    } else {
      cube.cp = [0, 1, 2, 3, 4, 5, 6, 7];
      cube.co = new Array(8).fill(0);
    }
    for (let face = 0; face < 6; face++) {
      // Quarter, half, counter-quarter, then one more quarter to restore.
      for (let k = 0; k < 3; k++) {
        quarterTurn(face);
        const m = face * 3 + k;
        if (wanted[m]) table[i * 18 + m] = get(cube);
      }
      quarterTurn(face);
    }
  }
  return table;
}

export interface Tables {
  twistMove: Int32Array;
  flipMove: Int32Array;
  frToBrMove: Int32Array;
  urfToDlfMove: Int32Array;
  urToDfMove: Int32Array;
  sliceMove: Int32Array;
  mpermMove: Int32Array;
  sliceTwist: Uint8Array;
  sliceFlip: Uint8Array;
  twistFlip: Uint8Array;
  sliceUrfToDlfParity: Uint8Array;
  sliceUrToDfParity: Uint8Array;
}

// BFS over a pair space (a, b) with combined index a * sizeB + b.
// moveA / moveB are the 18-wide raw move tables for the two coordinates.
// Distances are capped at 255 (unreachable); real distances here are <= 14.
function bfsPair(
  sizeA: number,
  sizeB: number,
  rootA: number,
  rootB: number,
  moveA: Int32Array,
  moveB: Int32Array,
  moves: number[],
): Uint8Array {
  const size = sizeA * sizeB;
  const dist = new Uint8Array(size).fill(255);
  const queue = new Uint32Array(size);
  const root = rootA * sizeB + rootB;
  dist[root] = 0;
  let head = 0;
  let tail = 1;
  queue[0] = root;
  while (head < tail) {
    const i = queue[head++] as number;
    const a = (i / sizeB) | 0;
    const b = i % sizeB;
    const d = (dist[i] as number) + 1;
    const baseA = a * 18;
    const baseB = b * 18;
    for (let k = 0; k < moves.length; k++) {
      const m = moves[k] as number;
      const j = (moveA[baseA + m] as number) * sizeB + (moveB[baseB + m] as number);
      if (dist[j] === 255) {
        dist[j] = d;
        queue[tail++] = j;
      }
    }
  }
  return dist;
}

// BFS over a phase-2 triple (coord, mperm, parity) with combined index
// (coord * 24 + mperm) * 2 + parity. moveC is the 18-wide raw move table
// for the coordinate; mpermMove is 24 x 10 over the ten phase-2 moves.
function bfsPhase2(
  sizeC: number,
  moveC: Int32Array,
  mpermMove: Int32Array,
  moves2: number[],
): Uint8Array {
  const size = sizeC * N_MPERM * 2;
  const dist = new Uint8Array(size).fill(255);
  const queue = new Uint32Array(size);
  dist[0] = 0;
  let head = 0;
  let tail = 1;
  queue[0] = 0;
  while (head < tail) {
    const i = queue[head++] as number;
    const parity = i & 1;
    const rest = i >> 1;
    const mperm = rest % N_MPERM;
    const c = (rest / N_MPERM) | 0;
    const d = (dist[i] as number) + 1;
    const baseC = c * 18;
    const baseM = mperm * moves2.length;
    for (let k = 0; k < moves2.length; k++) {
      const m = moves2[k] as number;
      const nc = moveC[baseC + m] as number;
      if (nc < 0) continue;
      const j = ((nc * N_MPERM + (mpermMove[baseM + k] as number)) * 2) + parityAfter(parity, m);
      if (dist[j] === 255) {
        dist[j] = d;
        queue[tail++] = j;
      }
    }
  }
  return dist;
}

export function buildTables(): Tables {
  const twistMove = buildMoveTable(N_TWIST, setTwist, twistOf, true);
  const flipMove = buildMoveTable(N_FLIP, setFlip, flipOf, false);
  const frToBrMove = buildMoveTable(N_FR_TO_BR, setFrToBr, frToBrOf, false);
  const urfToDlfMove = buildMoveTable(N_URF_TO_DLF, setUrfToDlf, urfToDlfOf, true);
  const urToDfMove = buildMoveTable(N_UR_TO_DF, setUrToDf, urToDfOf, false, MOVES2);

  // Slice transitions: the slice part of the frToBr coordinate, which is
  // (slice * 24 + mperm); dividing by 24 recovers the slice after a move.
  const sliceMove = new Int32Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++) {
    for (let m = 0; m < 18; m++) {
      sliceMove[s * 18 + m] = ((frToBrMove[(s * N_MPERM) * 18 + m] as number) / N_MPERM) | 0;
    }
  }
  // Slice-edge order transitions at the solved slice (phase-2 moves keep
  // the slice solved, so mperm moves within the solved-slice row).
  const mpermMove = new Int32Array(N_MPERM * MOVES2.length);
  for (let p = 0; p < N_MPERM; p++) {
    for (let k = 0; k < MOVES2.length; k++) {
      const m = MOVES2[k] as number;
      mpermMove[p * MOVES2.length + k] = (frToBrMove[(SOLVED_SLICE * N_MPERM + p) * 18 + m] as number) % N_MPERM;
    }
  }

  // The solved slice has combination rank SOLVED_SLICE (494), not 0, in
  // this ranking — so the slice tables' BFS roots there, not at index 0.
  const sliceTwist = bfsPair(N_TWIST, N_SLICE, 0, SOLVED_SLICE, twistMove, sliceMove, ALL_MOVES);
  const sliceFlip = bfsPair(N_FLIP, N_SLICE, 0, SOLVED_SLICE, flipMove, sliceMove, ALL_MOVES);
  const twistFlip = bfsPair(N_TWIST, N_FLIP, 0, 0, twistMove, flipMove, ALL_MOVES);

  const sliceUrfToDlfParity = bfsPhase2(N_URF_TO_DLF, urfToDlfMove, mpermMove, MOVES2);
  const sliceUrToDfParity = bfsPhase2(N_UR_TO_DF, urToDfMove, mpermMove, MOVES2);

  return {
    twistMove, flipMove, frToBrMove, urfToDlfMove, urToDfMove,
    sliceMove, mpermMove,
    sliceTwist, sliceFlip, twistFlip, sliceUrfToDlfParity, sliceUrToDfParity,
  };
}

// Phase-1 heuristic: max of the three tables (all admissible).
export function dist1(t: Tables, twist: number, flip: number, slice: number): number {
  const a = t.sliceTwist[twist * N_SLICE + slice] as number;
  const b = t.sliceFlip[flip * N_SLICE + slice] as number;
  const c = t.twistFlip[twist * N_FLIP + flip] as number;
  return Math.max(a, b, c);
}

// Phase-2 heuristic: max of the two tables (both admissible).
export function dist2(t: Tables, urToDf: number, urfToDlf: number, mperm: number, parity: number): number {
  const a = t.sliceUrToDfParity[(urToDf * N_MPERM + mperm) * 2 + parity] as number;
  const b = t.sliceUrfToDlfParity[(urfToDlf * N_MPERM + mperm) * 2 + parity] as number;
  return Math.max(a, b);
}
