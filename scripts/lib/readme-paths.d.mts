/** Type surface for `readme-paths.mjs`, hand-written like `pack.d.mts`. */

export interface MissingPathTarget {
  /** The import a snippet writes, e.g. `@flare-engine/ui-fx/fx`. */
  specifier: string;
  /** The target as written in the tsconfig `paths` map. */
  target: string;
  /** `target` resolved from the tsconfig's directory. */
  resolved: string;
}

export declare function srcBaseFor(key: string, entry: unknown): string;

export declare function findMissingPathTargets(
  paths: Readonly<Record<string, readonly string[]>>,
  tsconfigDir: string,
): MissingPathTarget[];
