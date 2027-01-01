#!/usr/bin/env bun
/**
 * classify-pr-risk — decides whether a pull request may merge on green checks
 * (`auto`) or has to wait for the owner's approval (`held`).
 *
 * The policy lives in `.github/risk-policy.json`; this file is the mechanism.
 * A PR is held when any of these is true, and every reason is reported:
 *
 *   - it deletes or renames a file;
 *   - it touches a held path (harness, workflows, agent rules, licences,
 *     release metadata, the gates themselves);
 *   - it touches the source of a package that guards a player's save data or
 *     purchases, where a wrong change of behaviour can lose either;
 *   - a changed line under an export-scope glob starts with `export` — the
 *     cheap, conservative proxy for "the public API moved";
 *   - anyone but a dependency bot changes a manifest or the lockfile, or a dependency
 *     bot's PR changes any other file;
 *   - a dependency is added or removed, or its range takes a major step (for
 *     `0.x`, a minor step), or a manifest field outside the dependency maps
 *     changes — these apply to the dependency bot too;
 *   - a changeset is above `patch`, or its level cannot be read, or `.changeset/` gains
 *     anything but a top-level `<name>.md`, its `README.md` or `config.json`;
 *   - the PR carries the `risk:held` label (an owner convenience only — the
 *     merge gate does not trust labels, which any collaborator can remove).
 *
 * BE HONEST ABOUT THE LIMIT: an exported interface's member changes on a line
 * without the `export` keyword, so outside the held source globs it classifies
 * as `auto`. The review agent owns that class: its `held` verdict holds the PR
 * through risk-gate.mjs.
 *
 * CLI: bun scripts/classify-pr-risk.mjs --base <sha> --head <sha>
 *        [--labels a,b] [--author login] [--policy .github/risk-policy.json]
 * Prints the verdict as JSON. Exit 0 for both verdicts; 2 on bad arguments.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const EXPORT_LINE = /^\s*export\b/;
const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

function parseVersion(spec) {
  const m = /^[\^~=v]?(\d+)\.(\d+)(?:\.\d+)?/.exec(spec.trim());
  return m ? { major: Number(m[1]), minor: Number(m[2]) } : null;
}

export function isMajorBump(from, to) {
  if (from === to) return false;
  const a = parseVersion(from);
  const b = parseVersion(to);
  // A git URL, tag or workspace protocol cannot be compared; treat a change as major.
  if (!a || !b) return true;
  if (a.major !== b.major) return true;
  return a.major === 0 && a.minor !== b.minor;
}

const PLAIN_ENTRY = /^(?:'[\w@./-]+'|"[\w@./-]+"|[\w./-]+): +(patch|minor|major)[ \t]*$/;

/**
 * The levels a changeset names, plus every reason they cannot be trusted. Changesets reads the
 * frontmatter as YAML, where a quoted level, a trailing comment, a flow mapping or an anchor is
 * still a real bump, so this reads one form only and reports the rest instead of following YAML:
 * the file starts with a `---` line, and each line up to the next `---` line is blank or
 * `'name': patch|minor|major`. `check-bump-level.mjs` refuses on `unreadable`; here it is held.
 */
export function readChangesetFrontmatter(source) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  if (lines[0] !== '---') return { levels: [], unreadable: ['does not start with a `---` line'] };
  const levels = [];
  const unreadable = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line === '---') return { levels, unreadable };
    if (line.trim() === '') continue;
    const entry = PLAIN_ENTRY.exec(line);
    if (entry) levels.push(entry[1]);
    else {
      unreadable.push(
        `has a frontmatter line that is not \`'name': patch|minor|major\`: ${JSON.stringify(line)}`,
      );
    }
  }
  return { levels, unreadable: ['has no closing `---` line'] };
}

export function classifyPrRisk(input, policy) {
  const reasons = [];
  const held = policy.heldGlobs.map((g) => new Bun.Glob(g));
  const heldSource = policy.heldSourceGlobs.map((g) => new Bun.Glob(g));
  const exportScope = policy.exportScopeGlobs.map((g) => new Bun.Glob(g));
  const manifests = policy.manifestGlobs.map((g) => new Bun.Glob(g));
  const dependencyBot = policy.dependencyBots.includes(input.author);

  if (input.labels.includes('risk:held')) reasons.push('risk:held label');

  for (const f of input.files) {
    if (f.status === 'D') reasons.push(`deletes ${f.path}`);
    if (f.status === 'R') reasons.push(`renames ${f.path}`);
    if (held.some((g) => g.match(f.path))) reasons.push(`held path ${f.path}`);
    if (heldSource.some((g) => g.match(f.path))) reasons.push(`held source ${f.path}`);
    // Only a dependency bot may change manifests or the lockfile on green checks, and only
    // through the dependency rules below; anyone else could swap a resolution or an export map.
    const isManifest = manifests.some((g) => g.match(f.path));
    if (!dependencyBot && isManifest) reasons.push(`manifest change ${f.path}`);
    if (dependencyBot && !isManifest) reasons.push(`dependency bot changes ${f.path}`);
    const touchesExport = [...f.added, ...f.removed].some((line) => EXPORT_LINE.test(line));
    if (touchesExport && exportScope.some((g) => g.match(f.path))) {
      reasons.push(`export change in ${f.path}`);
    }
  }

  for (const level of new Set(input.changesetLevels)) {
    if (level !== 'patch') reasons.push(`changeset level ${level}`);
  }

  for (const d of input.depChanges) {
    if (d.from === null) reasons.push(`adds dependency ${d.name}`);
    else if (d.to === null) reasons.push(`removes dependency ${d.name}`);
    else if (isMajorBump(d.from, d.to)) reasons.push(`major bump ${d.name} ${d.from} -> ${d.to}`);
  }

  for (const manifest of input.manifestFieldChanges) {
    reasons.push(`manifest fields changed in ${manifest}`);
  }

  return { risk: reasons.length > 0 ? 'held' : 'auto', reasons };
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function changedLines(base, head, path) {
  const added = [];
  const removed = [];
  // `path` is a file name from the diff, so a `*` or `[` in it must not match as a pattern.
  const diff = git(['--literal-pathspecs', 'diff', '-U0', `${base}...${head}`, '--', path]);
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('+')) added.push(line.slice(1));
    else if (line.startsWith('-')) removed.push(line.slice(1));
  }
  return { added, removed };
}

function showJson(rev, path) {
  try {
    return JSON.parse(git(['show', `${rev}:${path}`]));
  } catch {
    return null;
  }
}

function withoutDependencies(manifest) {
  const rest = { ...manifest };
  for (const field of DEP_FIELDS) delete rest[field];
  return JSON.stringify(rest);
}

export function collectInput(base, head, labels, author) {
  const files = [];
  const changesetLevels = [];
  const depChanges = [];
  const manifestFieldChanges = [];

  // `-z` gives each name as it is. Without it git prints a name that has a non-ASCII byte, a
  // quote or a backslash quoted and escaped, and that string matches no glob below. The fields
  // are NUL-ended: a status, a path, and for a rename the new path as well.
  const fields = git(['diff', '--name-status', '-M', '-z', `${base}...${head}`]).split('\0');
  for (let i = 0; i + 1 < fields.length; ) {
    const status = fields[i++][0];
    const first = fields[i++];
    if (status === 'R') {
      const second = fields[i++];
      files.push({ path: first, status: 'R', added: [], removed: [] });
      files.push({ path: second, status: 'A', ...changedLines(base, head, second) });
      continue;
    }
    if (status === 'D') {
      files.push({ path: first, status: 'D', added: [], removed: [] });
      continue;
    }
    files.push({
      path: first,
      status: status === 'A' ? 'A' : 'M',
      ...changedLines(base, head, first),
    });

    if (/^\.changeset\/[^/]+\.md$/.test(first)) {
      if (first !== '.changeset/README.md') {
        const { levels, unreadable } = readChangesetFrontmatter(git(['show', `${head}:${first}`]));
        changesetLevels.push(...levels);
        if (unreadable.length > 0) changesetLevels.push('unknown');
      }
    } else if (first.startsWith('.changeset/') && first !== '.changeset/config.json') {
      // Changesets applies a directory here as a version-1 changeset and takes its levels from
      // `changes.json`, which is not read here. Nothing else belongs in this folder either.
      changesetLevels.push('unknown');
    }

    if (first.endsWith('package.json') && status === 'M') {
      const before = showJson(base, first);
      const after = showJson(head, first);
      if (!before || !after) continue;
      for (const field of DEP_FIELDS) {
        const was = before[field] ?? {};
        const now = after[field] ?? {};
        for (const name of new Set([...Object.keys(was), ...Object.keys(now)])) {
          const from = was[name] ?? null;
          const to = now[name] ?? null;
          if (from !== to) depChanges.push({ manifest: first, name, from, to });
        }
      }
      if (withoutDependencies(before) !== withoutDependencies(after)) {
        manifestFieldChanges.push(first);
      }
    }
  }

  return { files, changesetLevels, depChanges, manifestFieldChanges, labels, author: author ?? '' };
}

function argValue(argv, flag) {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const base = argValue(argv, '--base');
  const head = argValue(argv, '--head');
  if (!base || !head) {
    console.error(
      'usage: classify-pr-risk --base <sha> --head <sha> [--labels a,b] [--author login] [--policy path]',
    );
    process.exit(2);
  }
  const labels = (argValue(argv, '--labels') ?? '').split(',').filter(Boolean);
  const policy = JSON.parse(
    readFileSync(argValue(argv, '--policy') ?? '.github/risk-policy.json', 'utf8'),
  );
  console.log(
    JSON.stringify(
      classifyPrRisk(collectInput(base, head, labels, argValue(argv, '--author')), policy),
    ),
  );
}
