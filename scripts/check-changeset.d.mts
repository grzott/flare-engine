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

export interface PublishablePackage {
  name: string;
  version: string;
}

/** Keyed by the package's short name (`math` for `@flare-engine/math`). */
export declare function readPublishablePackages(root: string): Record<string, PublishablePackage>;

export interface FindUncoveredInput {
  /** Repo-relative paths, as `git diff --name-only` prints them. */
  changedFiles: string[];
  pkgs: Record<string, PublishablePackage>;
  pendingChangesets: Pick<PendingChangeset, 'packages'>[];
  /** Version of the package's newest release tag; `null` when never released. */
  releasedVersion: (short: string) => string | null;
}

export declare function findUncovered(input: FindUncoveredInput): {
  /** Short names of publishable packages with changed `src`, in first-seen order. */
  changedPkgs: string[];
  /** The sorted subset with no changeset and no pending version bump. */
  uncovered: string[];
};
