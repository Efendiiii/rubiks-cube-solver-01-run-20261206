// Coordinates for the two-phase search.
//
// A cube state is projected onto a handful of small integers; each
// coordinate has a move table (where every move takes it), so one search
// step is a few table lookups instead of cubie algebra.
//
// Phase 1 (the goal is all three equal to their solved values):
//   twist  0..2186  corner orientation, 7 base-3 digits (the 8th is fixed:
//                  the twist sum is 0 mod 3)
//   flip   0..2047  edge orientation, 11 bits (the 12th is fixed: the flip
//                  sum is even)
//   slice  0..494   positions of the four E-layer edges among the 12 edge
//                  slots, ignoring their internal order
// A state is in the phase-2 subgroup H exactly when twist = flip = 0 and
// slice is the solved combination.
//
// Phase 2 (inside H, orientations are already 0; only permutations remain):
//   urfToDlf  0..20159  positions and order of corners URF..DLF (0..5)
//   urToDf    0..20159  positions and order of edges UR..DF (0..5) among
//                       the eight UD-layer edge positions; -1 when a tracked
//                       edge sits in the E-layer (not a phase-2 state)
//   frToBr    0..11879  slice combination x order of the four E-layer edges
//   mperm     0..23     order of the four E-layer edges among themselves
//   parity    0..1      parity of the corner permutation
//
// Combination ranking used here: for a sorted set p0 < p1 < ... < pk-1,
// rank = sum_j C(p_j, j+1). This is a bijection onto 0..C(n,k)-1, and the
// set/get pairs below are exact inverses. It differs from the kit
// baseline's ranking (which counts from the other end), so slice values
// here are NOT numerically equal to the kit's — only the structure matches.
// Every table in this entry is built consistently with this ranking.

import {
  cloneCubie,
  CORNER_FACELET,
  EDGE_FACELET,
  inverseCubie,
  multiply,
  solvedCubie,
  type Cubie,
} from './cube.ts';

export const N_TWIST = 2187;
export const N_FLIP = 2048;
export const N_SLICE = 495;
export const N_URF_TO_DLF = 20160;
export const N_UR_TO_DF = 20160;
export const N_FR_TO_BR = 11880;
export const N_MPERM = 24;

// Binomial coefficient C(n, k); 0 when k < 0, k > n, or n < 0.
export function cnk(n: number, k: number): number {
  if (k < 0 || k > n || n < 0) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

// Factorial number of a permutation (Lehmer code), 0..n!-1.
export function permutationIndex(perm: number[]): number {
  const n = perm.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (perm[j] < perm[i]) smaller++;
    idx = idx * (n - i) + smaller;
  }
  return idx;
}

// Inverse of permutationIndex: the permutation with the given index.
export function permutationFromIndex(idx: number, n: number): number[] {
  // permutationIndex builds idx = d0*(n-1)! + d1*(n-2)! + ... + d_{n-2}*1!,
  // so the digits come out least-significant first with divisors 1..n.
  const digits = new Array(n);
  for (let i = n - 1; i >= 0; i--) {
    const divisor = n - i;
    digits[i] = idx % divisor;
    idx = (idx / divisor) | 0;
  }
  const avail = Array.from({ length: n }, (_, i) => i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = avail.splice(digits[i], 1)[0] as number;
  return out;
}

// Combination rank of a sorted set of positions (see header).
export function combinationRank(sorted: number[]): number {
  let rank = 0;
  for (let j = 0; j < sorted.length; j++) rank += cnk(sorted[j] as number, j + 1);
  return rank;
}

// Inverse of combinationRank: the sorted k-set with the given rank.
export function combinationFromRank(rank: number, k: number, n: number): number[] {
  const out: number[] = [];
  let remaining = rank;
  let next = n - 1;
  for (let j = k - 1; j >= 0; j--) {
    let p = next;
    while (cnk(p, j + 1) > remaining) p--;
    out.unshift(p);
    remaining -= cnk(p, j + 1);
    next = p - 1;
  }
  return out;
}

// ---------------------------------------------------------------- twist/flip

export function twistOf(c: Cubie): number {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + c.co[i];
  return v;
}

export function flipOf(c: Cubie): number {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + c.eo[i];
  return v;
}

export function setTwist(c: Cubie, twist: number): Cubie {
  let parity = 0;
  let v = twist;
  for (let i = 6; i >= 0; i--) {
    const ori = v % 3;
    v = (v / 3) | 0;
    c.co[i] = ori;
    parity += ori;
  }
  c.co[7] = (3 - (parity % 3)) % 3;
  return c;
}

export function setFlip(c: Cubie, flip: number): Cubie {
  let parity = 0;
  let v = flip;
  for (let i = 10; i >= 0; i--) {
    const ori = v % 2;
    v = (v / 2) | 0;
    c.eo[i] = ori;
    parity += ori;
  }
  c.eo[11] = (2 - (parity % 2)) % 2;
  return c;
}

// ---------------------------------------------------------------- slice

// Positions (0..11) currently holding the four E-layer edges (cubies 8..11).
export function slicePositions(c: Cubie): number[] {
  const out: number[] = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) out.push(i);
  return out;
}

export function sliceOf(c: Cubie): number {
  return combinationRank(slicePositions(c));
}

// The slice combination of the solved cube (edges 8..11 at positions 8..11).
export const SOLVED_SLICE = combinationRank([8, 9, 10, 11]);

export function setSlice(c: Cubie, slice: number): Cubie {
  const positions = combinationFromRank(slice, 4, 12);
  const others: number[] = [];
  for (let i = 0; i < 12; i++) if (!positions.includes(i)) others.push(i);
  const ep = new Array(12);
  for (let j = 0; j < 4; j++) ep[positions[j] as number] = 8 + j;
  for (let j = 0; j < 8; j++) ep[others[j] as number] = j;
  c.ep = ep;
  c.eo = new Array(12).fill(0);
  return c;
}

// ---------------------------------------------------------------- phase-2 coordinates

// Parity (0 even, 1 odd) of the corner permutation.
export function cornerParity(c: Cubie): number {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
}

// Partial-permutation coordinate: the positions and order of the cubies
// `first..last` (inclusive) among the given position list.
// index = combinationRank(positions) * (k!) + permutationIndex(order),
// where order lists the tracked cubies in position order.
function partialPermOf(
  perm: number[],
  positions: number[],
  first: number,
  last: number,
): number {
  const tracked: number[] = [];
  const order: number[] = [];
  for (const p of positions) {
    const v = perm[p] as number;
    if (v >= first && v <= last) {
      tracked.push(p);
      order.push(v - first);
    }
  }
  const k = last - first + 1;
  if (tracked.length !== k) return -1;
  return combinationRank(tracked) * FACT[k] + permutationIndex(order);
}

function setPartialPerm(
  perm: number[],
  positions: number[],
  first: number,
  last: number,
  index: number,
): void {
  const k = last - first + 1;
  const b = index % FACT[k];
  const a = (index / FACT[k]) | 0;
  const trackedPositions = combinationFromRank(a, k, positions.length);
  const order = permutationFromIndex(b, k);
  for (let j = 0; j < k; j++) {
    const pos = positions[trackedPositions[j] as number] as number;
    perm[pos] = first + (order[j] as number);
  }
  // Untracked positions keep whatever they had (caller sets them first).
}

// Positions and order of corners URF..DLF (0..5) among the 8 corners.
export function urfToDlfOf(c: Cubie): number {
  return partialPermOf(c.cp, [0, 1, 2, 3, 4, 5, 6, 7], 0, 5);
}

export function setUrfToDlf(c: Cubie, v: number): Cubie {
  for (let i = 0; i < 8; i++) c.cp[i] = -1;
  setPartialPerm(c.cp, [0, 1, 2, 3, 4, 5, 6, 7], 0, 5, v);
  const rest = [6, 7];
  let r = 0;
  for (let i = 0; i < 8; i++) if (c.cp[i] === -1) c.cp[i] = rest[r++] as number;
  c.co = new Array(8).fill(0);
  return c;
}

// Positions and order of edges UR..DF (0..5) among the eight UD-edge
// positions (0..7). Returns -1 when a tracked edge sits in the E-layer
// (not a phase-2 state).
export function urToDfOf(c: Cubie): number {
  return partialPermOf(c.ep, [0, 1, 2, 3, 4, 5, 6, 7], 0, 5);
}

export function setUrToDf(c: Cubie, v: number): Cubie {
  for (let i = 0; i < 12; i++) c.ep[i] = -1;
  setPartialPerm(c.ep, [0, 1, 2, 3, 4, 5, 6, 7], 0, 5, v);
  const rest = [6, 7, 8, 9, 10, 11];
  let r = 0;
  for (let i = 0; i < 12; i++) if (c.ep[i] === -1) c.ep[i] = rest[r++] as number;
  c.eo = new Array(12).fill(0);
  return c;
}

// Slice combination x order of the four E-layer edges (8..11).
export function frToBrOf(c: Cubie): number {
  return partialPermOf(c.ep, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 8, 11);
}

export function setFrToBr(c: Cubie, v: number): Cubie {
  for (let i = 0; i < 12; i++) c.ep[i] = -1;
  setPartialPerm(c.ep, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 8, 11, v);
  const rest = [0, 1, 2, 3, 4, 5, 6, 7];
  let r = 0;
  for (let i = 0; i < 12; i++) if (c.ep[i] === -1) c.ep[i] = rest[r++] as number;
  c.eo = new Array(12).fill(0);
  return c;
}

// Order of the four E-layer edges among the E-layer positions (0..23).
export function mpermOf(c: Cubie): number {
  const order = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  return permutationIndex(order);
}

// ---------------------------------------------------------------- whole-cube rotations (3D)

// Build the CubieCube of a whole-cube reorientation given as a 3x3 matrix
// with entries -1/0/1 (rows = images of the x, y, z unit vectors).
// Axes: x = +R, y = +U, z = +F. Each facelet is identified by its 3D
// position and its outward normal; the matrix maps both.
export function cubeFromRotation(m: number[][]): Cubie {
  // Facelet 3D positions and normals, derived from the corner/edge tables
  // in cube.ts (each facelet index belongs to exactly one cubie position).
  const pos: number[][] = new Array(54);
  const nor: number[][] = new Array(54);
  const facePos = (
    face: number,
    r: number,
    col: number,
  ): [number, number, number] => {
    switch (face) {
      case 0: return [col - 1, 1, r - 1]; // U
      case 1: return [1, 1 - r, 1 - col]; // R
      case 2: return [col - 1, 1 - r, 1]; // F
      case 3: return [col - 1, -1, 1 - r]; // D
      case 4: return [-1, 1 - r, col - 1]; // L
      default: return [1 - col, 1 - r, -1]; // B
    }
  };
  const faceNor = (face: number): [number, number, number] => {
    switch (face) {
      case 0: return [0, 1, 0];
      case 1: return [1, 0, 0];
      case 2: return [0, 0, 1];
      case 3: return [0, -1, 0];
      case 4: return [-1, 0, 0];
      default: return [0, 0, -1];
    }
  };
  for (let f = 0; f < 54; f++) {
    const face = (f / 9) | 0;
    const rc = f % 9;
    const r = (rc / 3) | 0;
    const col = rc % 3;
    pos[f] = facePos(face, r, col);
    nor[f] = faceNor(face);
  }
  const key = (p: number[], n: number[]): string => `${p[0]},${p[1]},${p[2]}|${n[0]},${n[1]},${n[2]}`;
  const lookup = new Map<string, number>();
  for (let f = 0; f < 54; f++) lookup.set(key(pos[f] as number[], nor[f] as number[]), f);
  const apply = (v: number[]): number[] => [
    (m[0] as number[])[0] * (v[0] as number) + (m[0] as number[])[1] * (v[1] as number) + (m[0] as number[])[2] * (v[2] as number),
    (m[1] as number[])[0] * (v[0] as number) + (m[1] as number[])[1] * (v[1] as number) + (m[1] as number[])[2] * (v[2] as number),
    (m[2] as number[])[0] * (v[0] as number) + (m[2] as number[])[1] * (v[1] as number) + (m[2] as number[])[2] * (v[2] as number),
  ];
  // Facelet permutation: image of facelet f.
  const img = new Array(54);
  for (let f = 0; f < 54; f++) {
    const f2 = lookup.get(key(apply(pos[f] as number[]), apply(nor[f] as number[])));
    if (f2 === undefined) throw new Error('rotation maps a facelet nowhere');
    img[f] = f2;
  }
  // Corner/edge facelet tables (same geometry as cube.ts).
  const out = solvedCubie();
  for (let j = 0; j < 8; j++) {
    // Find the corner position i whose facelets map onto j's facelets.
    for (let i = 0; i < 8; i++) {
      const mapped = (CORNER_FACELET[i] as number[]).map((f) => img[f]).sort((a, b) => a - b);
      const target = (CORNER_FACELET[j] as number[]).slice().sort((a, b) => a - b);
      if (mapped.every((v, k) => v === target[k])) {
        out.cp[j] = i;
        out.co[j] = (CORNER_FACELET[j] as number[]).indexOf(img[(CORNER_FACELET[i] as number[])[0] as number]);
        break;
      }
    }
  }
  for (let j = 0; j < 12; j++) {
    for (let i = 0; i < 12; i++) {
      const mapped = (EDGE_FACELET[i] as number[]).map((f) => img[f]).sort((a, b) => a - b);
      const target = (EDGE_FACELET[j] as number[]).slice().sort((a, b) => a - b);
      if (mapped.every((v, k) => v === target[k])) {
        out.ep[j] = i;
        out.eo[j] = (EDGE_FACELET[j] as number[]).indexOf(img[(EDGE_FACELET[i] as number[])[0] as number]);
        break;
      }
    }
  }
  return out;
}

// Conjugate a cube state by a symmetry: S * C * S^-1.
export function conjugate(c: Cubie, s: Cubie): Cubie {
  const out = cloneCubie(s);
  multiply(out, c);
  multiply(out, inverseCubie(s));
  return out;
}
