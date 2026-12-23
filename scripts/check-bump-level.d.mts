/**
 * Type surface for `check-bump-level.mjs`, hand-written because the
 * implementation is plain ESM like every sibling `scripts/**\/*.mjs` gate.
 */

export type BumpLevel = 'patch' | 'minor' | 'major';

export interface PendingBump {
  /** File name inside `.changeset/`, or a directory name there for a `readPendingDirs` entry. */
  name: string;
  /** Highest level its frontmatter names in the plain form, or null when it names none. */
  level: BumpLevel | null;
  /** Four-digit ADR ids cited anywhere in the file, in order, duplicates kept. */
  adrs: string[];
  /** Why the level cannot be trusted, as `readChangesetFrontmatter` reports it; usually empty. */
  unreadable: string[];
}

export interface BumpJudgement {
  allowed: boolean;
  highest: BumpLevel | null;
  /** The changesets above `patch`; empty when `highest` is `patch` or null. */
  raised: PendingBump[];
  /** One line per unreadable frontmatter and per unauthorised citation; empty when allowed. */
  problems: string[];
}

export declare function parseLevels(source: string): BumpLevel[];

export declare function parseAdrRefs(source: string): string[];

export declare function isAccepted(adrSource: string): boolean;

export declare function maxLevel(levels: readonly BumpLevel[]): BumpLevel | null;

export declare function listChangesetFiles(changesetDir: string): string[];

export declare function readPending(
  changesetDir: string,
  entries: readonly string[],
): PendingBump[];

/** One entry per directory in `changesetDir`, each with `level: null` and one `unreadable` reason. */
export declare function readPendingDirs(changesetDir: string): PendingBump[];

export declare function raisedAbovePatch(pending: readonly PendingBump[]): PendingBump[];

export declare function findBumpProblems(
  raised: readonly PendingBump[],
  designDir: string,
): string[];

export declare function judgePending(
  pending: readonly PendingBump[],
  designDir: string,
): BumpJudgement;
