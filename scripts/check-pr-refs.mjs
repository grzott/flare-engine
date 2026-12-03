#!/usr/bin/env bun
/**
 * check-pr-refs: a PR that keeps its issue open does not close it.
 *
 * A PR that leaves items of an issue for later names it on a line starting `Refs #<n>`.
 * GitHub closes an issue when a closing keyword (close, closes, closed, fix, fixes, fixed,
 * resolve, resolves, resolved) comes before its number in the PR's title, body or commits,
 * whatever words precede the keyword: "does not close #717" in #749's body closed #717 on
 * merge. This fails the PR when any closing keyword targets an issue it keeps open.
 *
 * It runs in the `ci` job like check-attribution and reads the same event payload and
 * checkout. Outside a pull_request run it checks only itself. A body edited after the run is
 * not re-checked here.
 *
 * Exit codes: 0 = clean · 1 = a kept-open issue would close, or the selftest failed · 2 = setup error.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { REPO_ROOT } from './lib/pack.mjs';

const KEYWORD = String.raw`\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?\s*`;
const TARGET = String.raw`(?:[\w.-]+\/[\w.-]+)?#(\d+)\b|https?:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/(\d+)\b`;
const CLOSING = new RegExp(`${KEYWORD}(?:${TARGET})`, 'gi');

/** Issue numbers named on lines that start with `Refs`. */
export function keptOpen(body) {
  const ids = new Set();
  for (const line of (body ?? '').split(/\r?\n/)) {
    if (!/^\s*refs\b/i.test(line)) continue;
    for (const m of line.matchAll(/#(\d+)\b/g)) ids.add(m[1]);
  }
  return ids;
}

/** Each closing reference in `text`, as `{ line, issue, match }` with a 1-based line. */
export function closingRefs(text) {
  const source = text ?? '';
  const hits = [];
  for (const m of source.matchAll(CLOSING)) {
    hits.push({
      line: source.slice(0, m.index).split('\n').length,
      issue: m[1] ?? m[2],
      match: m[0].replace(/\s+/g, ' '),
    });
  }
  return hits;
}

/** The closing references in `text` that target an issue in `kept`. */
export function closesKept(text, kept) {
  return closingRefs(text).filter((hit) => kept.has(hit.issue));
}

function selftest() {
  const f = [];
  const kept = keptOpen('Refs #717\n\nSummary');
  if (kept.size !== 1 || !kept.has('717')) f.push('a Refs line not read');
  if (keptOpen('Closes #717\n\nSee the Refs below.').size !== 0) f.push('a non-Refs line read');
  const must = [
    ['the #749 phrase', 'This PR does not close #717: it fixes one item.'],
    ['colon form', 'Fixes: #717'],
    ['past tense', 'resolved #717'],
    ['repo-qualified', 'closes grzott/flare-engine#717'],
    ['issue URL', 'Fixes https://github.com/grzott/flare-engine/issues/717'],
    ['across a line break', 'This does not close\n#717 yet.'],
    ['upper case', 'CLOSES #717'],
  ];
  for (const [name, text] of must) {
    if (closesKept(text, kept).length === 0) f.push(`${name} not detected`);
  }
  const mustNot = [
    ['the Refs line', 'Refs #717'],
    ['another issue', 'Closes #716'],
    ['a longer number', 'Closes #7170'],
    ['a keyword not before the number', 'the fix in #717 stays open'],
    ['a word containing a keyword', 'disclose #717'],
    ['leaves-open prose', 'This PR leaves #717 open for the bench items.'],
  ];
  for (const [name, text] of mustNot) {
    if (closesKept(text, kept).length !== 0) f.push(`${name} flagged by mistake`);
  }
  return f;
}

const failures = selftest();
if (failures.length > 0) {
  console.error("check-pr-refs: SELFTEST FAILED — the gate's own logic is broken:");
  for (const x of failures) console.error(`  - ${x}`);
  process.exit(1);
}
if (process.argv.includes('--selftest')) {
  console.log('check-pr-refs --selftest: OK');
  process.exit(0);
}

const eventPath = process.env.GITHUB_EVENT_PATH;
let pr;
try {
  pr = eventPath ? JSON.parse(readFileSync(eventPath, 'utf8')).pull_request : undefined;
} catch (err) {
  console.error(`check-pr-refs: cannot read ${eventPath}: ${err.message}`);
  process.exit(2);
}
if (pr === undefined) {
  console.log('check-pr-refs: not a pull_request run; selftest only. OK');
  process.exit(0);
}

const kept = keptOpen(pr.body);
if (kept.size === 0) {
  console.log('check-pr-refs: OK — no `Refs #<n>` line, so the PR keeps no issue open.');
  process.exit(0);
}

const sources = [
  ['title', pr.title],
  ['body', pr.body],
];
const log = execFileSync(
  'git',
  ['log', '--format=%H%x00%B%x01', `${pr.base.sha}..${pr.head.sha}`],
  { cwd: REPO_ROOT, encoding: 'utf8' },
);
for (const entry of log.split('\x01')) {
  const [sha, message] = entry.replace(/^\s+/, '').split('\x00');
  if (sha && message !== undefined) sources.push([`commit ${sha.slice(0, 8)}`, message]);
}

let found = 0;
for (const [where, text] of sources) {
  for (const hit of closesKept(text, kept)) {
    console.error(`  ${where}, line ${hit.line}: "${hit.match}"`);
    found++;
  }
}
if (found > 0) {
  const ids = [...kept].map((n) => `#${n}`).join(', ');
  console.error(
    `\ncheck-pr-refs: ${found} closing reference(s) to ${ids}, which the PR keeps open with Refs. ` +
      'GitHub closes an issue on any close/fix/resolve keyword before its number, negated or ' +
      'not. Reword it (for example "leaves #<n> open"), then push again (an edit alone does not ' +
      're-run ci).',
  );
  process.exit(1);
}
console.log(
  `check-pr-refs: OK — no closing keyword targets ${[...kept].map((n) => `#${n}`).join(', ')}.`,
);
