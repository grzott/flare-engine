/**
 * check-publish-safety — release preflight run by `bun run release` after
 * `changeset version` (deps concretized), before `changeset publish`. Guards the
 * publish path against shipping a broken manifest. For every package that
 * `changeset publish` would actually publish, it fails on:
 *
 *   - any `workspace:` range in dependencies / peerDependencies /
 *     optionalDependencies / devDependencies — concretize-workspace-deps must
 *     have rewritten these to `^x.y.z`; a leaked `workspace:` ships an
 *     uninstallable dependency (bun.lock is stale + npm can't transform it),
 *   - version `0.0.0` or missing — a never-versioned package,
 *   - no `exports` and no `main` — nothing for a consumer to import.
 *
 * It also fails when the root `CHANGELOG.md` has no `## <version>` section with
 * text for the version being published. That entry is written by hand, and
 * release.yml copies it to the GitHub release page once, right after the publish.
 *
 * The publish set MIRRORS `changeset publish`: every workspace package (root
 * `workspaces` globs — packages/*, benchmarks, apps/*) that is NOT `private` and
 * NOT in the changeset `ignore` list. Scanning ALL workspaces (not just
 * packages/*) matters because benchmarks + apps/* carry live `workspace:*` deps
 * today guarded ONLY by their `private` flag — flip one non-private without this
 * and it would publish an uninstallable manifest.
 *
 * Safe to run at HEAD too: all internal deps are `^x.y.z` today, so concretize
 * is a no-op and this passes. A `private` package carrying
 * `publishConfig.access: "public"` is a violation: deleting the one `private`
 * line would publish it publicly, past the restricted scope (the old unscoped
 * scaffolder sat in exactly that state until it became `@flare-engine/create`).
 *
 * Bun-runnable plain ESM. Exit 1 on any violation, 0 when the publish set is
 * safe.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEP_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies'];

// Every workspace package.json, resolved from the root `workspaces` globs so the
// scan can never silently miss a workspace (packages/*, benchmarks, apps/*).
export const workspaceManifests = (root = ROOT) => {
  const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const paths = [];
  for (const glob of rootPkg.workspaces ?? []) {
    if (glob.endsWith('/*')) {
      const parent = join(root, glob.slice(0, -2));
      if (!existsSync(parent)) continue;
      for (const d of readdirSync(parent).sort()) {
        const pj = join(parent, d, 'package.json');
        if (existsSync(pj)) paths.push(pj);
      }
    } else {
      const pj = join(root, glob, 'package.json');
      if (existsSync(pj)) paths.push(pj);
    }
  }
  return paths;
};

// Packages changesets is configured to never publish (e.g. @flare-engine/benchmarks).
export const changesetIgnored = (root = ROOT) => {
  const cfg = join(root, '.changeset', 'config.json');
  if (!existsSync(cfg)) return new Set();
  const { ignore } = JSON.parse(readFileSync(cfg, 'utf8'));
  return new Set(ignore ?? []);
};

/** Pure: judge parsed manifests against the changeset `ignore` set. */
export const checkManifests = (manifests, ignored) => {
  const violations = [];
  let publishCount = 0;

  for (const j of manifests) {
    if (!j.name) continue;

    if (j.private || ignored.has(j.name)) {
      if (j.private && j.publishConfig?.access === 'public') {
        violations.push(
          `${j.name} is private with publishConfig.access:"public" — removing "private" would publish it publicly.`,
        );
      }
      continue;
    }

    publishCount += 1;

    for (const field of DEP_FIELDS) {
      for (const [dep, range] of Object.entries(j[field] ?? {})) {
        if (typeof range === 'string' && range.startsWith('workspace:')) {
          violations.push(
            `${j.name}: ${field}.${dep} = "${range}" — must be concretized to ^x.y.z before publish`,
          );
        }
      }
    }

    if (!j.version || j.version === '0.0.0') {
      violations.push(`${j.name}: version is "${j.version ?? 'missing'}" — never versioned`);
    }

    if (!j.exports && !j.main) {
      violations.push(`${j.name}: no "exports" or "main" — nothing for a consumer to import`);
    }
  }

  return { violations, publishCount };
};

/** Pure: one violation per version about to be published that `changelog` has no text for. */
export const checkChangelog = (manifests, ignored, changelog) => {
  const lines = changelog.split(/\r?\n/);
  const hasText = (version) => {
    const start = lines.indexOf(`## ${version}`);
    if (start < 0) return false;
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((line) => line.startsWith('## '));
    return (end < 0 ? rest : rest.slice(0, end)).some((line) => line.trim() !== '');
  };

  const versions = new Set();
  for (const j of manifests) {
    if (!j.name || j.private || ignored.has(j.name)) continue;
    // checkManifests already refuses a package that was never versioned.
    if (j.version && j.version !== '0.0.0') versions.add(j.version);
  }
  return [...versions]
    .filter((version) => !hasText(version))
    .map(
      (version) =>
        `CHANGELOG.md: no "## ${version}" section with text — the release page is written from it`,
    );
};

/** The gate over one repo root: every workspace manifest and the changelog, read from disk. */
export const checkPublishSafety = (root = ROOT) => {
  const manifests = workspaceManifests(root).map((pj) => JSON.parse(readFileSync(pj, 'utf8')));
  const ignored = changesetIgnored(root);
  const file = join(root, 'CHANGELOG.md');
  const changelog = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const { violations, publishCount } = checkManifests(manifests, ignored);
  return {
    violations: [...violations, ...checkChangelog(manifests, ignored, changelog)],
    publishCount,
  };
};

if (import.meta.main) {
  const { violations, publishCount } = checkPublishSafety();

  if (violations.length > 0) {
    console.error('\ncheck-publish-safety: FAILED — publish set is not safe to ship:');
    for (const v of violations) console.error(`  ${v}`);
    console.error('');
    process.exit(1);
  }

  console.log(
    `check-publish-safety: OK — ${publishCount} publishable package(s), all safe to ship.`,
  );
  process.exit(0);
}
