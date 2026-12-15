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

export interface Widening {
  /** Report base name, without `api/` and `.api.md`. */
  report: string;
  /** The key as `check:api` prints it. */
  key: string;
}

export interface NamedWidening extends Widening {
  /** File name of the changeset that carries the line. */
  name: string;
}

export interface RefusedBreak {
  /** The line in `breaks`. */
  text: string;
  /** The `Widens:` line that would allow a change; null for a removal. */
  hint: string | null;
}

export interface ApiJudgement {
  allowed: boolean;
  stale: string[];
  /** One line per removal or change, prefixed with its report. */
  breaks: string[];
  /** The changes a `Widens:` line names. */
  widened: string[];
  /** The breaks no `Widens:` line allows; they need a changeset above `patch`. */
  refused: RefusedBreak[];
  /** `Widens:` lines that name no changed key, prefixed with their changeset. */
  unmatched: string[];
  /** File names of the pending changesets above `patch`. */
  raised: string[];
}

export declare function widensLine(report: string, key: string): string;

export declare function parseWidens(source: string): Widening[];

export declare function readWidens(
  changesetDir: string,
  entries: readonly string[],
  baseSourceOf?: (name: string) => string | undefined,
): NamedWidening[];

export declare function reportNameFor(packageDir: string, typesEntry: string): string;

export declare function reportsOf(
  packageDir: string,
  manifest: Record<string, unknown>,
): ReportTarget[];

export declare function stripUndocumented(report: string): string;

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
  widens?: readonly NamedWidening[];
}): ApiJudgement;

export declare function resolveApiBase(
  requested: string | undefined,
  git: (...args: string[]) => string,
): string | null;
