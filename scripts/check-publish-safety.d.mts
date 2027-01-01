/**
 * Type surface for `check-publish-safety.mjs`, hand-written because the
 * implementation is plain ESM like every sibling `scripts/**\/*.mjs` gate.
 */

export interface PublishManifest {
  name?: string;
  version?: string;
  private?: boolean;
  main?: string;
  exports?: unknown;
  publishConfig?: { access?: string };
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

export interface PublishSafetyResult {
  /** One human-readable line per violation, in manifest order. */
  violations: string[];
  /** Manifests that `changeset publish` would actually publish. */
  publishCount: number;
}

/** Absolute package.json paths for every root `workspaces` glob; defaults to this repo. */
export declare function workspaceManifests(root?: string): string[];

/** The `ignore` list of `<root>/.changeset/config.json`; empty when there is none. */
export declare function changesetIgnored(root?: string): Set<string>;

export declare function checkManifests(
  manifests: readonly PublishManifest[],
  ignored: ReadonlySet<string>,
): PublishSafetyResult;

/** One line per version about to be published that `changelog` has no `## <version>` text for. */
export declare function checkChangelog(
  manifests: readonly PublishManifest[],
  ignored: ReadonlySet<string>,
  changelog: string,
): string[];

export declare function checkPublishSafety(root?: string): PublishSafetyResult;
