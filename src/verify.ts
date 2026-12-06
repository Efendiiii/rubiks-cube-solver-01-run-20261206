// Independent solution verification — deliberately uses ONLY cube.ts (the
// cubie model), never the search or its tables, so a bug in the search
// cannot certify its own output. Every solution the entry writes passes
// through here first.

import {
  applyMoves,
  cloneCubie,
  fromFacelets,
  isSolved,
  isValidCube,
  moveName,
} from './cube.ts';

export interface VerifyResult {
  ok: boolean;
  reason?: string;
}

// Replay `moves` on the cube named by `facelets`; ok iff it solves it.
export function verifySolution(facelets: string, moves: number[]): VerifyResult {
  const cube = fromFacelets(facelets);
  if (cube === null) return { ok: false, reason: 'invalid facelet string' };
  if (!isValidCube(cube)) return { ok: false, reason: 'cube violates the cube laws' };
  if (moves.length > 22) return { ok: false, reason: `solution length ${moves.length} exceeds 22` };
  const work = cloneCubie(cube);
  applyMoves(work, moves);
  if (!isSolved(work)) return { ok: false, reason: 'moves do not solve the cube' };
  return { ok: true };
}

export function formatMoves(moves: number[]): string {
  return moves.map(moveName).join(' ');
}
