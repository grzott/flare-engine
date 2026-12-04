/**
 * Type surface for `check-deps-tiers.mjs`, hand-written because the
 * implementation is plain ESM like every sibling `scripts/**\/*.mjs` gate.
 */

/** Short package name (no `@flare-engine/` scope) -> tier; lower is lower. */
export declare const LAYER_MAP: Readonly<Record<string, number>>;

export interface TierPackage {
  /** Directory name under `packages/`; its basename is the tier-map key. */
  dir: string;
  /** `name` from package.json, or the directory name when it has none. */
  name: string;
  /** Short names of the `@flare-engine/*` deps + peerDeps the manifest declares. */
  declared: Set<string>;
  /** Short names of the `@flare-engine/*` packages `src/` imports. */
  imported: Set<string>;
}

export interface TierAllowlistEntry {
  pkg: string;
  dep: string;
  kind: 'phantom' | 'missing' | 'tier';
}

export interface TierCheckResult {
  phantoms: { pkg: string; dep: string }[];
  missing: { pkg: string; dep: string }[];
  upward: { pkg: string; dep: string; selfTier: number; depTier: number }[];
  unmapped: { pkg: string; name: string }[];
}

export declare function stripComments(src: string): string;

export declare function collectImports(source: string, found?: Set<string>): Set<string>;

export declare function collectSourceImports(srcDir: string): Set<string>;

export declare function declaredScopedDeps(pkg: {
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}): Set<string>;

export declare function loadPackages(packagesDir: string): TierPackage[];

export declare function checkPackages(
  packages: readonly TierPackage[],
  layerMap?: Readonly<Record<string, number>>,
  allowlist?: readonly TierAllowlistEntry[],
): TierCheckResult;
