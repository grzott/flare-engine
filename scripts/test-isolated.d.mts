/**
 * Type surface for `test-isolated.mjs`, hand-written because the implementation
 * is plain ESM like every sibling `scripts/**\/*.mjs` gate.
 */

export declare function discoverTestFiles(dir: string): string[];

/** `status` from `spawnSync`; null (killed by a signal) maps to a failing 1. */
export declare function exitStatus(status: number | null): number;

export declare function runIsolated(
  files: readonly string[],
  args: readonly string[],
  runFile: (file: string, args: readonly string[]) => number,
): string[];
