/**
 * Type surface for `check-recipes.mjs`, hand-written because the
 * implementation is plain ESM like every sibling `scripts/**\/*.mjs` gate.
 */

/** The rules of part 5 of `docs/documentation-standard.md`, keyed by a short name. */
export declare const RULES: {
  readonly title: string;
  readonly summary: string;
  readonly headings: string;
  readonly fenceLanguage: string;
  readonly absoluteLinks: string;
  readonly noHtml: string;
};

export interface FormatProblem {
  /** 1-indexed line the broken rule is reported on. */
  line: number;
  /** One of the `RULES` values. */
  rule: string;
}

export interface RecipeProblem extends FormatProblem {
  /** File name inside the checked directory. */
  file: string;
}

export declare function findFormatProblems(source: string): FormatProblem[];

export declare function checkRecipes(dir: string): {
  files: string[];
  problems: RecipeProblem[];
};
