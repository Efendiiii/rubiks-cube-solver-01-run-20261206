// Whole-cube orientations for the multi-axis search.
//
// A two-phase search is defined with respect to one axis (U/D). Conjugating
// the cube by a whole-cube rotation re-roots the problem on a different
// axis: the same search then finds solutions that are short in that frame,
// and the best of the frames wins. If M' solves the conjugated cube
// C' = S*C*S^-1, then M = S^-1*M'*S solves C, so each move of M' maps back
// through conjugation by S^-1 (a face move conjugated by a rotation is
// another face move; the map is computed from the cubie model, not assumed).
//
// This entry searches three frames — one per axis, forward only — because
// calibration on the practice set and three random sets showed that three
// deeper searches beat six shallower ones at the same total node budget:
// each frame gets three times the nodes a six-frame split would give it,
// and the extra depth finds shorter solutions more often than the extra
// frames do.
//
// The three rotations: which pair of opposite faces plays the role of
// (U, D), and which face of the pair is "up":
//   0: UD, U up (identity)          2: RL, R up (90 deg about FB)
//   4: FB, F up (-90 deg about LR)
// Axes: x = +R, y = +U, z = +F; matrices give the images of x, y, z.

import {
  inverseCubie,
  solvedCubie,
  turn,
  type Cubie,
} from './cube.ts';
import { conjugate, cubeFromRotation } from './coord.ts';

// Rotation matrices for the six URF frames (only 0, 2, 4 are searched;
// all six are defined so the move maps stay complete and testable).
const ROT_MATRICES: number[][][] = [
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]], // identity
  [[-1, 0, 0], [0, -1, 0], [0, 0, 1]], // U<->D (180 about z)
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]], // R -> U (90 about z)
  [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], // L -> U (-90 about z)
  [[1, 0, 0], [0, 0, 1], [0, -1, 0]], // F -> U (-90 about x)
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], // B -> U (90 about x)
];

// The frames this entry searches: one per axis, forward only.
export const SEARCH_ORIENTATIONS = [0, 2, 4];

// The six orientation rotations as CubieCubes.
export const URF_ROTATIONS: Cubie[] = ROT_MATRICES.map((m) => cubeFromRotation(m));

// Inverses of the six rotations.
export const URF_ROTATION_INVERSES: Cubie[] = URF_ROTATIONS.map((s) => inverseCubie(s));

function moveCubie(m: number): Cubie {
  const c = solvedCubie();
  turn(c, m);
  return c;
}

function sameCubie(a: Cubie, b: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (a.cp[i] !== b.cp[i] || a.co[i] !== b.co[i]) return false;
  for (let i = 0; i < 12; i++) if (a.ep[i] !== b.ep[i] || a.eo[i] !== b.eo[i]) return false;
  return true;
}

// URF_MOVE_MAPS[o][m'] = the original-frame move m whose CubieCube is
// S^-1 * moveCubie(m') * S (conjugate of m' by the inverse rotation).
// Applying m' to the conjugated cube corresponds to applying m to the
// original cube.
export const URF_MOVE_MAPS: number[][] = URF_ROTATIONS.map((s) => {
  const invS = inverseCubie(s);
  const moves = Array.from({ length: 18 }, (_, m) => moveCubie(m));
  const map = new Array(18);
  for (let mPrime = 0; mPrime < 18; mPrime++) {
    const target = conjugate(moves[mPrime] as Cubie, invS);
    const found = moves.findIndex((mv) => sameCubie(mv, target));
    if (found < 0) throw new Error(`orientation move ${mPrime} has no conjugate`);
    map[mPrime] = found;
  }
  return map;
});

// Map a solution found in orientation o's frame back to the original frame.
export function unorientMoves(moves: number[], orientation: number): number[] {
  const map = URF_MOVE_MAPS[orientation] as number[];
  return moves.map((m) => map[m] as number);
}

// Conjugate a cube into orientation o's frame.
export function orientCube(c: Cubie, orientation: number): Cubie {
  return conjugate(c, URF_ROTATIONS[orientation] as Cubie);
}
