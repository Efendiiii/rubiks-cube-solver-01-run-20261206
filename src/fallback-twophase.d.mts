// Types for the vendored cubejs fallback (MIT, kit baseline).
export function initTables(): void;
export function solve(
  cube: unknown,
  opts?: { maxLength?: number; nodes?: number; first?: boolean },
): { moves: number[] | null; nodes: number; length: number };
