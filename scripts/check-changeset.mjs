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
 * A src change that ships nothing a consumer sees still needs a changeset naming
 * its package: an empty changeset (`bunx changeset --empty`) names none and
 * covers none. Bun-runnable plain ESM. Exit 1 on any violation, 0 when clean.
 *
 * It also REFUSES a pending changeset that names a `"private": true` package.
 * Versioning is lockstep (`fixed: [["@flare-engine/*"]]`), so such a file bumps
 * and publishes every public package for a change that never ships. This runs
 * before every early exit below: a change confined to a private package takes
 * the "no publishable src changed" path. A package going public drops
 * `"private": true` in the same PR that adds its first changeset, so that PR
 * passes.
 *
 * It FAILS CLOSED when it cannot find its baseline: no release tag, or a newest
 * tag that resolves to no commit, exits 1. Releases are tagged, so either means
 * the checkout lacks tags or history (a shallow clone) and the gate would pass
 * every PR unseen. `CHECK_CHANGESET_ALLOW_NO_TAGS=1` restores the exit-0 skip
 * for a repo that has no release yet; it covers the no-tag case only.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCOPE = '@flare-engine/';
const IGNORE = new Set(['benchmarks']);
/** Set to `1` to let a repo with no release tag pass. Off by default: see the header. */
const ALLOW_NO_TAGS = 'CHECK_CHANGESET_ALLOW_NO_TAGS';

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

/** Publishable `@flare-engine/*` packages under `root/packages` (private and ignored ones skipped), keyed by short name. */
export function readPublishablePackages(root) {
  const packagesDir = join(root, 'packages');
  const pkgs = {};
  for (const dir of readdirSync(packagesDir)) {
    const pj = join(packagesDir, dir, 'package.json');
    if (!existsSync(pj)) continue;
    const j = readJson(pj);
    if (!j.name?.startsWith(SCOPE)) continue;
    const short = j.name.slice(SCOPE.length);
    if (j.private || IGNORE.has(short)) continue;
    pkgs[short] = { name: j.name, version: j.version };
  }
  return pkgs;
}

/**
 * The gate's core rule over already-gathered inputs. `changedPkgs` is every
 * publishable package with a changed `packages/<pkg>/src/` file; `uncovered`
 * is the sorted subset no pending changeset names, that has a release tag, and
 * whose version still equals it. `releasedVersion(short)` returns the version
 * of the package's newest release tag, or `null` when it was never released.
 */
export function findUncovered({ changedFiles, pkgs, pendingChangesets, releasedVersion }) {
  const changedPkgs = new Set();
  for (const f of changedFiles) {
    const m = f.trim().match(/^packages\/([^/]+)\/src\//);
    if (m && pkgs[m[1]]) changedPkgs.add(m[1]);
  }
  if (changedPkgs.size === 0) return { changedPkgs: [], uncovered: [] };

  const covered = new Set();
  for (const { packages } of pendingChangesets) {
    for (const name of packages) {
      if (name.startsWith(SCOPE)) covered.add(name.slice(SCOPE.length));
    }
  }

  const uncovered = [];
  for (const short of changedPkgs) {
    if (covered.has(short)) continue;
    const tagV = releasedVersion(short);
    if (tagV === null) continue; // never released → inherently pending
    if (pkgs[short].version !== tagV) continue; // already bumped → release pending
    uncovered.push(short);
  }
  return { changedPkgs: [...changedPkgs], uncovered: uncovered.sort() };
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
    if (process.env[ALLOW_NO_TAGS] === '1') {
      console.log(`check-changeset: no release tags yet — skipping (${ALLOW_NO_TAGS}=1).`);
      process.exit(0);
    }
    console.error(
      `\ncheck-changeset: FAILED — no release tag matches ${SCOPE}*@*.\n` +
        '\nThe check needs full history and tags to find the last release. Likely cause: tags were' +
        '\nnot fetched (a shallow clone), or git cannot run here. Fix: `git fetch --tags --unshallow`,' +
        '\nor `fetch-depth: 0` on actions/checkout. For a repo with no release yet, set' +
        `\n${ALLOW_NO_TAGS}=1.\n`,
    );
    process.exit(1);
  }
  const baseline = git('rev-list', '-n', '1', newestTag);
  if (!baseline) {
    console.error(
      `\ncheck-changeset: FAILED — cannot resolve ${newestTag} to a commit.\n` +
        '\nThe check needs full history and tags to find the last release. Likely cause: a shallow' +
        '\nclone that fetched the tag without its commit. Fix: `git fetch --tags --unshallow`, or' +
        '\n`fetch-depth: 0` on actions/checkout.\n',
    );
    process.exit(1);
  }

  // Changed since the last release: committed + working tree.
  const { changedPkgs, uncovered } = findUncovered({
    changedFiles: git('diff', '--name-only', baseline, '--', 'packages').split('\n'),
    pkgs: readPublishablePackages(ROOT),
    pendingChangesets: readPendingChangesets(ROOT),
    releasedVersion: (short) => {
      const t = newestTagMatching(`${SCOPE}${short}@*`);
      return t ? t.slice(t.lastIndexOf('@') + 1) : null;
    },
  });
  if (changedPkgs.length === 0) {
    console.log('check-changeset: no publishable src changed since last release — OK.');
    process.exit(0);
  }

  if (uncovered.length > 0) {
    console.error('\ncheck-changeset: FAILED — publishable src changed with no changeset:');
    for (const s of uncovered) {
      console.error(`  ${SCOPE}${s}  — add one with \`bunx changeset\``);
    }
    console.error(
      '\nA src change needs a changeset that names its package, even when nothing a consumer' +
        '\nsees changed. An empty changeset (`bunx changeset --empty`) names no package and' +
        '\ncovers none.\n',
    );
    process.exit(1);
  }

  console.log(`check-changeset: OK — ${changedPkgs.length} changed package(s), all covered.`);
  process.exit(0);
}
