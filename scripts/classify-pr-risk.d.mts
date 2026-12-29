/**
 * Type surface for `classify-pr-risk.mjs`, hand-written because the
 * implementation is plain ESM like its sibling `scripts/*.mjs` gates.
 */

export type ChangedFile = {
  path: string;
  status: 'A' | 'M' | 'D' | 'R';
  added: string[];
  removed: string[];
};

/** `from: null` = dependency added; `to: null` = dependency removed. */
export type DepChange = { manifest: string; name: string; from: string | null; to: string | null };

export type ChangesetLevel = 'patch' | 'minor' | 'major';

export type ChangesetFrontmatter = {
  /** The level of each plain `'name': level` line between the two `---` lines, in order. */
  levels: ChangesetLevel[];
  /** Why the levels cannot be trusted, one entry per reason; empty for the plain form. */
  unreadable: string[];
};

export type ClassifyInput = {
  files: ChangedFile[];
  /**
   * `unknown` stands for a changeset whose frontmatter is not in the plain form, and for an added
   * or modified path under `.changeset/` that is not a top-level `.md` file or `config.json`.
   */
  changesetLevels: Array<ChangesetLevel | 'unknown'>;
  depChanges: DepChange[];
  /** Manifests whose fields other than the four dependency maps changed. */
  manifestFieldChanges: string[];
  labels: string[];
  author: string;
};

export type RiskPolicy = {
  heldGlobs: string[];
  /** Package source where a change of behaviour alone, with no `export` line, is held. */
  heldSourceGlobs: string[];
  manifestGlobs: string[];
  dependencyBots: string[];
  exportScopeGlobs: string[];
};

export type RiskVerdict = { risk: 'auto' | 'held'; reasons: string[] };

export declare function readChangesetFrontmatter(source: string): ChangesetFrontmatter;

export declare function classifyPrRisk(input: ClassifyInput, policy: RiskPolicy): RiskVerdict;

export declare function isMajorBump(from: string, to: string): boolean;

export declare function collectInput(
  base: string,
  head: string,
  labels: string[],
  author?: string,
): ClassifyInput;
