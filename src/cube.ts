// Cubie model of the 3x3x3 cube.
//
// A state is four parallel arrays: corner permutation cp[8] and corner
// orientation co[8] (0..2), edge permutation ep[12] and edge orientation
// eo[12] (0..1). Corner orientation counts how far the corner's U/D sticker
// sits from the U/D facelet of its position; an edge is oriented when its
// primary (U/D, or F/B for E-layer edges) sticker sits on its primary
// facelet. This is the representation Kociemba published, and the one the
// competition kit's generator and checker use, so facelet strings round-trip
// exactly.
//
// Facelet order (Kociemba): faces U, R, F, D, L, B, nine facelets each, row
// by row as seen from outside with U on top for the side faces. Solved:
// 'U'*9 + 'R'*9 + 'F'*9 + 'D'*9 + 'L'*9 + 'B'*9.
//
// Move numbers: face index (U=0, R=1, F=2, D=3, L=4, B=5) times 3, plus a
// power (0 = clockwise quarter turn, 1 = half turn, 2 = counter-clockwise
// quarter turn), 18 moves in all. Clockwise is seen looking at the face
// from outside.

export const FACES = 'URFDLB';

// Corner positions, in the order the facelet tables below use them.
export const URF = 0;
export const UFL = 1;
export const ULB = 2;
export const UBR = 3;
export const DFR = 4;
export const DLF = 5;
export const DBL = 6;
export const DRB = 7;
// Edge positions.
export const UR = 0;
export const UF = 1;
export const UL = 2;
export const UB = 3;
export const DR = 4;
export const DF = 5;
export const DL = 6;
export const DB = 7;
export const FR = 8;
export const FL = 9;
export const BL = 10;
export const BR = 11;

function faceletIndex(face: string, n: number): number {
  return 9 * FACES.indexOf(face) + n - 1;
}

// Facelets of each corner position, ordered [primary (U/D), second, third].
// The primary facelet is always on U or D, which fixes the twist convention.
export const CORNER_FACELET: number[][] = [
  [faceletIndex('U', 9), faceletIndex('R', 1), faceletIndex('F', 3)],
  [faceletIndex('U', 7), faceletIndex('F', 1), faceletIndex('L', 3)],
  [faceletIndex('U', 1), faceletIndex('L', 1), faceletIndex('B', 3)],
  [faceletIndex('U', 3), faceletIndex('B', 1), faceletIndex('R', 3)],
  [faceletIndex('D', 3), faceletIndex('F', 9), faceletIndex('R', 7)],
  [faceletIndex('D', 1), faceletIndex('L', 9), faceletIndex('F', 7)],
  [faceletIndex('D', 7), faceletIndex('B', 9), faceletIndex('L', 7)],
  [faceletIndex('D', 9), faceletIndex('R', 9), faceletIndex('B', 7)],
];
// Facelets of each edge position, ordered [primary (U/D or F/B), secondary].
export const EDGE_FACELET: number[][] = [
  [faceletIndex('U', 6), faceletIndex('R', 2)],
  [faceletIndex('U', 8), faceletIndex('F', 2)],
  [faceletIndex('U', 4), faceletIndex('L', 2)],
  [faceletIndex('U', 2), faceletIndex('B', 2)],
  [faceletIndex('D', 6), faceletIndex('R', 8)],
  [faceletIndex('D', 2), faceletIndex('F', 8)],
  [faceletIndex('D', 4), faceletIndex('L', 8)],
  [faceletIndex('D', 8), faceletIndex('B', 8)],
  [faceletIndex('F', 6), faceletIndex('R', 4)],
  [faceletIndex('F', 4), faceletIndex('L', 6)],
  [faceletIndex('B', 6), faceletIndex('L', 4)],
  [faceletIndex('B', 4), faceletIndex('R', 6)],
];
export const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
export const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export interface Cubie {
  cp: number[];
  co: number[];
  ep: number[];
  eo: number[];
}

export function solvedCubie(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

export function cloneCubie(c: Cubie): Cubie {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// The six clockwise quarter-turns as cubie permutations plus orientation
// deltas. For a move m, the cubie ending at position `to` came from
// position `from = m.cp[to]` (corners) or `m.ep[to]` (edges), gaining the
// orientation delta stored at `to`. (Kociemba's published move tables; the
// kit's generator uses the same data.)
export interface BasicMove {
  cp: number[];
  co: number[];
  ep: number[];
  eo: number[];
}
export const BASIC: BasicMove[] = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Compose: target = target * m, corners only. Mutates and returns target.
export function cornerMultiply(t: Cubie, m: BasicMove): Cubie {
  const cp = new Array(8);
  const co = new Array(8);
  for (let to = 0; to < 8; to++) {
    const from = m.cp[to];
    cp[to] = t.cp[from];
    co[to] = (t.co[from] + m.co[to]) % 3;
  }
  t.cp = cp;
  t.co = co;
  return t;
}

// Compose: target = target * m, edges only. Mutates and returns target.
export function edgeMultiply(t: Cubie, m: BasicMove): Cubie {
  const ep = new Array(12);
  const eo = new Array(12);
  for (let to = 0; to < 12; to++) {
    const from = m.ep[to];
    ep[to] = t.ep[from];
    eo[to] = (t.eo[from] + m.eo[to]) % 2;
  }
  t.ep = ep;
  t.eo = eo;
  return t;
}

// Compose target with a whole move object (corners + edges).
export function multiply(t: Cubie, m: Cubie): Cubie {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let to = 0; to < 8; to++) {
    const from = m.cp[to];
    cp[to] = t.cp[from];
    co[to] = (t.co[from] + m.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = m.ep[to];
    ep[to] = t.ep[from];
    eo[to] = (t.eo[from] + m.eo[to]) % 2;
  }
  t.cp = cp;
  t.co = co;
  t.ep = ep;
  t.eo = eo;
  return t;
}

// Apply move number m (0..17) to the cube, in place.
export function turn(c: Cubie, m: number): Cubie {
  const face = BASIC[(m / 3) | 0];
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) {
    cornerMultiply(c, face);
    edgeMultiply(c, face);
  }
  return c;
}

// Apply a list of move numbers, in place.
export function applyMoves(c: Cubie, moves: number[]): Cubie {
  for (const m of moves) turn(c, m);
  return c;
}

// The inverse of a move number: same face, mirrored power.
export function inverseMove(m: number): number {
  const face = (m / 3) | 0;
  const power = m % 3;
  return face * 3 + (power === 1 ? 1 : 2 - power);
}

// Inverse of a move list (reversed, each inverted).
export function inverseMoves(moves: number[]): number[] {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) out[moves.length - 1 - i] = inverseMove(moves[i]);
  return out;
}

// The cube that undoes c.
export function inverseCubie(c: Cubie): Cubie {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[c.cp[i]] = i;
    co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[c.ep[i]] = i;
    eo[c.ep[i]] = c.eo[i];
  }
  return { cp, co, ep, eo };
}

export function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Facelet string of the cube (54 letters, Kociemba order).
export function toFacelets(c: Cubie): string {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) {
      out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) {
      out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
    }
  }
  return out.join('');
}

// Parse a 54-letter facelet string into a cube, or null when invalid.
// A string is accepted only if it names every cubie exactly once and
// re-encodes to itself, so no invalid input can slip through as a cube.
export function fromFacelets(s: string): Cubie | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCubie();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}

// Check the cube laws (twist sum 0 mod 3, flip sum even, parity match).
export function isValidCube(c: Cubie): boolean {
  let tw = 0;
  for (let i = 0; i < 8; i++) tw += c.co[i];
  if (tw % 3 !== 0) return false;
  let fl = 0;
  for (let i = 0; i < 12; i++) fl += c.eo[i];
  if (fl % 2 !== 0) return false;
  const parity = (perm: number[]): number => {
    let s = 0;
    for (let i = perm.length - 1; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (perm[j] > perm[i]) s++;
    return s % 2;
  };
  return parity(c.cp) === parity(c.ep);
}

// Move number to name: U, U2, U', R, ...
export function moveName(m: number): string {
  return FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
}

// Move name to number, or -1 when not a move.
export function moveNumber(name: string): number {
  const m = /^([URFDLB])([2']?)$/.exec(name);
  if (m === null) return -1;
  return FACES.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2);
}

// Parse a space-separated move string into move numbers, or null.
export function parseMoves(text: string): number[] | null {
  const out: number[] = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = moveNumber(tok);
    if (m < 0) return null;
    out.push(m);
  }
  return out;
}
