/**
 * Type surface for `check-peer-completeness.mjs`, hand-written because the
 * implementation is plain ESM like every sibling `scripts/**\/*.mjs` gate.
 */

export interface PeerManifest {
  name?: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}

export interface PeerPackage {
  /** Directory name under `packages/`. */
  dir: string;
  json: PeerManifest;
}

export interface UndeclaredPeer {
  /** The package missing the peer. */
  name: string;
  dir: string;
  peer: string;
  range: string;
  /** The workspace dependency that requires the peer. */
  via: string;
}

/** pkg name -> peer name -> why that package does not re-declare it. */
export type PeerAllowlist = Readonly<Record<string, Readonly<Record<string, string>>>>;

export declare function loadPackages(packagesDir: string): Map<string, PeerPackage>;

export declare function findUndeclaredPeers(
  pkgs: ReadonlyMap<string, PeerPackage>,
  allowlist?: PeerAllowlist,
): UndeclaredPeer[];
