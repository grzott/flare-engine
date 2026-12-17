#!/usr/bin/env bun
/**
 * check-recipes — the how-to format gate.
 *
 * The docs site imports every guide under docs/recipes/ as a page without rewriting it. Part 5 of
 * docs/documentation-standard.md lists the rules that keep that import possible; this script fails
 * on any of them, naming the file, the line and the rule. Without it a broken guide would first
 * fail in the docs site's import, after a release.
 *
 * It reads Markdown line by line rather than through a parser: the rules are about what a line
 * starts with or contains, and the only context they need is whether the line is inside a code
 * fence or an inline code span.
 *
 * Usage:
 *   bun scripts/check-recipes.mjs          # docs/recipes/*.md
 *   bun scripts/check-recipes.mjs <dir>    # every *.md in <dir>
 *
 * Exit codes: 0 every guide meets the format, 1 a rule is broken, 2 nothing to check.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { REPO_ROOT } from './lib/pack.mjs';

/** The rules of part 5, worded as the standard words them. */
export const RULES = {
  title: 'the first line is `# <title>`',
  summary: 'the first paragraph is a one-sentence summary of the task',
  headings: 'headings are `##` and `###` only',
  fenceLanguage: 'every code fence has a language',
  absoluteLinks: 'links are absolute (`https://`)',
  noHtml: 'no raw HTML',
};

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING_RE = /^ {0,3}(#{1,6})(?:\s|$)/;
const CODE_SPAN_RE = /(`+)(?:(?!\1)[\s\S])*?\1(?!`)/g;
const INLINE_LINK_RE = /\]\(\s*<?([^)\s>]*)/g;
const LINK_DEFINITION_RE = /^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)/;
// A tag or a comment. An autolink (`<https://…>`) is not one: its name is followed by a colon.
const HTML_RE = /<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?>|<!--/;
// What a paragraph cannot start with: a heading, a fence, a list item, a quote, a table, a rule.
const NOT_PROSE_RE = /^ {0,3}(?:#|`{3}|~{3}|[-*+]\s|\d+[.)]\s|>|\||<|(?:-{3,}|\*{3,}|_{3,})\s*$)/;

/** Inline code is replaced by a capital, so that a sentence starting with a span still counts. */
function withoutCode(line) {
  return line.replace(CODE_SPAN_RE, 'X');
}

/**
 * True when `paragraph` is one sentence: it ends with a full stop, a question mark or an
 * exclamation mark, and none of those is followed by a new sentence inside it.
 */
function isOneSentence(paragraph) {
  const text = withoutCode(paragraph)
    .replace(/\]\([^)]*\)/g, ']')
    .trim();
  if (!/[.!?][)"'*_]*$/.test(text)) return false;
  return !/[.!?][)"'*_]*\s+[A-Z[*_("']/.test(text);
}

/**
 * Every broken rule in one guide, in line order. Lines are 1-indexed.
 *
 * @param {string} source
 * @returns {Array<{ line: number, rule: string }>}
 */
export function findFormatProblems(source) {
  const lines = source.split(/\r?\n/);
  const problems = [];

  if (!/^# \S/.test(lines[0] ?? '')) problems.push({ line: 1, rule: RULES.title });

  // The fence that is open, as its marker character and length; null outside a fence.
  let fence = null;
  let summaryStart = -1;
  const summary = [];
  let summaryDone = false;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = FENCE_RE.exec(line);

    if (fence !== null) {
      const closes =
        fenceMatch !== null &&
        fenceMatch[1][0] === fence.char &&
        fenceMatch[1].length >= fence.length &&
        fenceMatch[2].trim() === '';
      if (closes) fence = null;
      continue;
    }

    if (!summaryDone) {
      if (line.trim() === '') {
        if (summary.length > 0) summaryDone = true;
      } else if (summary.length === 0 && NOT_PROSE_RE.test(line)) {
        problems.push({ line: i + 1, rule: RULES.summary });
        summaryDone = true;
      } else if (fenceMatch !== null || HEADING_RE.test(line)) {
        summaryDone = true;
      } else {
        if (summary.length === 0) summaryStart = i + 1;
        summary.push(line);
      }
      if (summaryDone && summary.length > 0 && !isOneSentence(summary.join(' '))) {
        problems.push({ line: summaryStart, rule: RULES.summary });
      }
    }

    if (fenceMatch !== null) {
      fence = { char: fenceMatch[1][0], length: fenceMatch[1].length };
      if (fenceMatch[2].trim() === '') problems.push({ line: i + 1, rule: RULES.fenceLanguage });
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading !== null && heading[1].length !== 2 && heading[1].length !== 3) {
      problems.push({ line: i + 1, rule: RULES.headings });
    }

    const prose = withoutCode(line);

    const targets = [...prose.matchAll(INLINE_LINK_RE)].map((m) => m[1]);
    const definition = LINK_DEFINITION_RE.exec(prose);
    if (definition !== null) targets.push(definition[1]);
    if (targets.some((target) => !target.startsWith('https://'))) {
      problems.push({ line: i + 1, rule: RULES.absoluteLinks });
    }

    if (HTML_RE.test(prose)) problems.push({ line: i + 1, rule: RULES.noHtml });
  }

  if (!summaryDone) {
    if (summary.length === 0) {
      problems.push({ line: Math.min(2, lines.length), rule: RULES.summary });
    } else if (!isOneSentence(summary.join(' '))) {
      problems.push({ line: summaryStart, rule: RULES.summary });
    }
  }

  return problems.sort((a, b) => a.line - b.line);
}

/**
 * Checks every `*.md` directly inside `dir`.
 *
 * @param {string} dir
 * @returns {{ files: string[], problems: Array<{ file: string, line: number, rule: string }> }}
 */
export function checkRecipes(dir) {
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .sort();
  const problems = [];
  for (const file of files) {
    for (const problem of findFormatProblems(readFileSync(join(dir, file), 'utf8'))) {
      problems.push({ file, ...problem });
    }
  }
  return { files, problems };
}

if (import.meta.main) {
  const dir = process.argv[2] ?? join(REPO_ROOT, 'docs', 'recipes');
  const shown = relative(process.cwd(), dir).replaceAll('\\', '/') || '.';
  const { files, problems } = checkRecipes(dir);

  if (files.length === 0) {
    console.error(`check-recipes: no Markdown files in ${shown}.`);
    process.exit(2);
  }
  if (problems.length === 0) {
    console.log(`check-recipes: OK, ${files.length} guide(s) in ${shown} meet the how-to format.`);
    process.exit(0);
  }
  for (const { file, line, rule } of problems) {
    console.error(`${shown}/${file}:${line}: ${rule}`);
  }
  console.error(
    `check-recipes: FAILED, ${problems.length} broken rule(s). The rules are part 5 of docs/documentation-standard.md.`,
  );
  process.exit(1);
}
