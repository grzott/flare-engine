/**
 * check-changeset — fail if a publishable package's shipped `src` changed since
 * the last release without a changeset (or an already-applied version bump) to
 * cover it. Keeps the changelog honest: every shipped change is described.
 *
 * A changed publishable package is COVERED when either:
 *   - a pending `.changeset/*.md` lists it, OR
 *   - its `package.json` version is already ahead of its latest release tag
 *     (i.e. `changeset version` has run; the release is pending publish).
 *
 * Exempt: private packages, `benchmarks`, and anything
 * whose change is confined to `tests/`, docs, or tooling (only `src/**` counts).
 * For a truly non-shippable src change, add an empty changeset (`bunx changeset
 * --empty`). Bun-runnable plain ESM. Exit 1 on any violation, 0 when clean.
 *
 * It also REFUSES a pending changeset that names a `"private": true` package.
 * Versioning is lockstep (`fixed: [["@flare-engine/*"]]`), so such a file bumps
 * and publishes every public package for a change that never ships. This runs
 * before every early exit below: a change confined to a private package takes
 * the "no publishable src changed" path. A package going public drops
 * `"private": true` in the same PR that adds its first changeset, so that PR
 * passes.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGES_DIR = join(ROOT, 'packages');
const SCOPE = '@flare-engine/';
const IGNORE = new Set(['benchmarks']);

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** Every pending `.changeset/*.md` under `root`, with the package names its frontmatter lists. */
export function readPendingChangesets(root) {
  const csDir = join(root, '.changeset');
  if (!existsSync(csDir)) return [];
  const out = [];
  for (const file of readdirSync(csDir).sort()) {
    if (!file.endsWith('.md') || file === 'README.md') continue;
    const fm = readFileSync(join(csDir, file), 'utf8').split('---')[1] ?? '';
    const packages = [];
    for (const line of fm.split('\n')) {
      const m = line.match(/^\s*["']?(@?[\w./-]+)["']?\s*:/);
      if (m) packages.push(m[1]);
    }
    out.push({ file, packages });
  }
  return out;
}

/** Names of every workspace package under `root` whose `package.json` is `"private": true`. */
export function readPrivatePackageNames(root) {
  const names = new Set();
  const workspaces = readJson(join(root, 'package.json')).workspaces ?? [];
  for (const pattern of workspaces) {
    const parent = pattern.endsWith('/*') ? join(root, pattern.slice(0, -2)) : null;
    const dirs = parent
      ? existsSync(parent)
        ? readdirSync(parent).map((d) => join(parent, d))
        : []
      : [join(root, pattern)];
    for (const dir of dirs) {
      const pj = join(dir, 'package.json');
      if (!existsSync(pj)) continue;
      const j = readJson(pj);
      if (j.private === true && j.name) names.add(j.name);
    }
  }
  return names;
}

/** `{ file, name }` for every pending changeset entry under `root` that names a private package. */
export function findPrivateChangesetEntries(root) {
  const privateNames = readPrivatePackageNames(root);
  const out = [];
  for (const { file, packages } of readPendingChangesets(root)) {
    for (const name of packages) {
      if (privateNames.has(name)) out.push({ file, name });
    }
  }
  return out;
}

// No shell — args go straight to git.exe (safe on Windows cmd.exe and POSIX).
const git = (...args) => {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
};

const newestTagMatching = (pattern) =>
  git('for-each-ref', '--sort=-creatordate', '--format=%(refname:short)', `refs/tags/${pattern}`)
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)[0] ?? null;

if (import.meta.main) {
  const refused = findPrivateChangesetEntries(ROOT);
  if (refused.length > 0) {
    console.error('\ncheck-changeset: FAILED — a changeset names a private package:');
    for (const { file, name } of refused) {
      console.error(`  .changeset/${file}  names ${name}`);
    }
    console.error(
      '\nA private package is never published and needs no changeset. Versioning is lockstep, so' +
        '\nthis file would bump and publish every public package. Delete the entry (or the file).' +
        '\nIf the package is going public, drop `"private": true` from its package.json in this' +
        '\nsame PR.\n',
    );
    process.exit(1);
  }

  const newestTag = newestTagMatching(`${SCOPE}*@*`);
  if (!newestTag) {
    console.log('check-changeset: no release tags yet — skipping.');
    process.exit(0);
  }
  const baseline = git('rev-list', '-n', '1', newestTag);
  if (!baseline) {
    console.log('check-changeset: cannot resolve baseline commit — skipping.');
    process.exit(0);
  }

  // Publishable @flare-engine/* packages (skip private + ignored).
  const pkgs = {};
  for (const dir of readdirSync(PACKAGES_DIR)) {
    const pj = join(PACKAGES_DIR, dir, 'package.json');
    if (!existsSync(pj)) continue;
    const j = readJson(pj);
    if (!j.name?.startsWith(SCOPE)) continue;
    const short = j.name.slice(SCOPE.length);
    if (j.private || IGNORE.has(short)) continue;
    pkgs[short] = { name: j.name, version: j.version };
  }

  // Publishable-package src changed since the last release (committed + working tree).
  const changedPkgs = new Set();
  for (const f of git('diff', '--name-only', baseline, '--', 'packages').split('\n')) {
    const m = f.trim().match(/^packages\/([^/]+)\/src\//);
    if (m && pkgs[m[1]]) changedPkgs.add(m[1]);
  }
  if (changedPkgs.size === 0) {
    console.log('check-changeset: no publishable src changed since last release — OK.');
    process.exit(0);
  }

  // Packages named by a pending changeset.
  const covered = new Set();
  for (const { packages } of readPendingChangesets(ROOT)) {
    for (const name of packages) {
      if (name.startsWith(SCOPE)) covered.add(name.slice(SCOPE.length));
    }
  }

  const releasedVersion = (short) => {
    const t = newestTagMatching(`${SCOPE}${short}@*`);
    return t ? t.slice(t.lastIndexOf('@') + 1) : null;
  };

  const uncovered = [];
  for (const short of changedPkgs) {
    if (covered.has(short)) continue;
    const tagV = releasedVersion(short);
    if (tagV === null) continue; // never released → inherently pending
    if (pkgs[short].version !== tagV) continue; // already bumped → release pending
    uncovered.push(short);
  }

  if (uncovered.length > 0) {
    console.error('\ncheck-changeset: FAILED — publishable src changed with no changeset:');
    for (const s of uncovered.sort()) {
      console.error(`  ${SCOPE}${s}  — add one with \`bunx changeset\``);
    }
    console.error('\nFor a truly non-shippable src change, use `bunx changeset --empty`.\n');
    process.exit(1);
  }

  console.log(`check-changeset: OK — ${changedPkgs.size} changed package(s), all covered.`);
  process.exit(0);
}
