/**
 * Type surface for `scaffold-e2e.mjs`, hand-written because the implementation
 * is plain ESM like every sibling `scripts/**\/*.mjs` gate: the pure helpers
 * `scripts/tests/scaffold-e2e.test.ts` exercises, and the workspace reader and
 * packer `ui-fx-android-app.mjs` reuses.
 */

export interface ScaffoldArgs {
  keep: boolean;
  only: string | undefined;
  workDir: string | undefined;
}

export declare function parseArgs(argv: readonly string[]): ScaffoldArgs;

export type DependencyMap = Record<string, string>;

export interface WorkspaceManifest {
  name: string;
  version?: string;
  dependencies?: DependencyMap;
  devDependencies?: DependencyMap;
  peerDependencies?: DependencyMap;
  optionalDependencies?: DependencyMap;
}

export interface ScaffoldManifest {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: DependencyMap;
  devDependencies?: DependencyMap;
  peerDependencies?: DependencyMap;
  optionalDependencies?: DependencyMap;
  overrides?: DependencyMap;
}

export declare function flareClosure(
  names: readonly string[],
  manifests: ReadonlyMap<string, WorkspaceManifest>,
): string[];

export declare function registryResolutions(lockText: string): string[];

export declare function linkToTarballs<T extends ScaffoldManifest>(
  manifest: T,
  tarballs: ReadonlyMap<string, string>,
  tarballsRel: string,
): T & { overrides: DependencyMap };

/** Every workspace package manifest by name, with the directory under `packages/` it lives in. */
export declare function readWorkspaceManifests(): Map<string, WorkspaceManifest & { dir: string }>;

/** `bun pm pack`s the package in `dir` into `dest`; the tarball's file name, or `undefined`. */
export declare function packTarball(dir: string, dest: string): string | undefined;
