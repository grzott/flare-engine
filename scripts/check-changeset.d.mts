/**
 * Type surface for `check-changeset.mjs`, hand-written because the
 * implementation is plain ESM like every sibling `scripts/**\/*.mjs` gate.
 */

export interface PendingChangeset {
  /** File name inside `.changeset/`. */
  file: string;
  /** Package names its frontmatter lists, in file order. */
  packages: string[];
}

export interface PrivateChangesetEntry {
  file: string;
  name: string;
}

export declare function readPendingChangesets(root: string): PendingChangeset[];

export declare function readPrivatePackageNames(root: string): Set<string>;

export declare function findPrivateChangesetEntries(root: string): PrivateChangesetEntry[];
