/**
 * Type surface for `ui-fx-android-app.mjs`, hand-written because the implementation is plain ESM
 * like every sibling `scripts/**\/*.mjs` gate. Only the pure helpers
 * `scripts/tests/ui-fx-android-app.test.ts` exercises.
 */
import type { DependencyMap, ScaffoldManifest } from './scaffold-e2e.mjs';

export declare function expoSdkFromPeerFloor(manifest: {
  name?: string;
  peerDependencies?: DependencyMap;
}): number;

export declare function withUiFx<T extends ScaffoldManifest>(
  manifest: T,
  tarballs: ReadonlyMap<string, string>,
  tarballsRel: string,
): T & { dependencies: DependencyMap; overrides: DependencyMap };

export interface AppJson {
  expo?: { android?: { package?: string; [key: string]: unknown }; [key: string]: unknown };
  [key: string]: unknown;
}

export declare function withAndroidPackage(appJson: AppJson, androidPackage: string): AppJson;
