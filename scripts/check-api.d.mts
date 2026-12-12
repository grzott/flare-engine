/**
 * Type surface for `check-api.mjs`, hand-written because the implementation is
 * plain ESM like every sibling `scripts/**\/*.mjs` gate.
 */
import type { PendingBump } from './check-bump-level.mjs';

/** Repo-relative folder holding the committed reports. */
export declare const REPORT_DIR: string;

export interface ReportTarget {
  /** Report base name, without `.api.md`. */
  name: string;
  /** Types entry, relative to the package folder. */
  entry: string;
}

export interface ExtractOptions {
  /** Folder holding the package's `package.json`. */
  projectFolder: string;
  /** Built declaration entry, relative to `projectFolder`. */
  entry: string;
  reportName: string;
  /** Where the committed report lives. */
  reportFolder: string;
  /** Scratch folder the fresh report is written to before the comparison. */
  tempFolder: string;
  /** True rewrites the committed report; false only compares. */
  local: boolean;
}

export interface ExtractResult {
  /** False on an extractor error or, when not `local`, on `changed`. */
  ok: boolean;
  /** The committed report was missing or different. */
  changed: boolean;
  /** Extractor errors; empty on a clean run. */
  messages: string[];
}

export interface ReportDiff {
  removed: string[];
  changed: string[];
  added: string[];
}

export interface NamedReportDiff extends ReportDiff {
  /** Repo-relative report path. */
  report: string;
}

export interface ApiJudgement {
  allowed: boolean;
  stale: string[];
  /** One line per removal or change, prefixed with its report. */
  breaks: string[];
  /** File names of the pending changesets above `patch`. */
  raised: string[];
}

export declare function reportNameFor(packageDir: string, typesEntry: string): string;

export declare function reportsOf(
  packageDir: string,
  manifest: Record<string, unknown>,
): ReportTarget[];

export declare function extractReport(options: ExtractOptions): ExtractResult;

export declare function parseReport(markdown: string): Map<string, Set<string>>;

export declare function diffReports(
  baseMarkdown: string | undefined,
  headMarkdown: string | undefined,
): ReportDiff;

export declare function judgeApi(input: {
  stale: readonly string[];
  diffs: readonly NamedReportDiff[];
  pending: readonly PendingBump[];
}): ApiJudgement;

export declare function resolveApiBase(
  requested: string | undefined,
  git: (...args: string[]) => string,
): string | null;
