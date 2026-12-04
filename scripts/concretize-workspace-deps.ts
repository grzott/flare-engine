/**
 * concretize-workspace-deps — rewrite internal `workspace:*` ranges to `^<version>`.
 *
 * Run AFTER `changeset version`, BEFORE publish. `changeset version` bumps each
 * package's `version` but leaves internal deps as the `workspace:*` protocol, which
 * is resolved at publish time by the package manager. That resolution is unreliable
 * here: bun reads a stale version from `bun.lock` (changeset version doesn't update
 * the lockfile), and `@changesets/cli` may fall back to `npm publish`, which can't
 * transform `workspace:*` at all and would publish it literally. Both ship broken
 * deps. Concretizing to `^<version>` in `package.json` makes the published manifest
 * correct regardless of publisher or lockfile state; local dev still links because
 * the local version satisfies the caret range.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGES_DIR = 'packages';

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Pure: one manifest's text with every `workspace:` range on a known package made `^<version>`. */
export const concretizeManifestText = (
  source: string,
  versions: ReadonlyMap<string, string>,
): { text: string; changedDeps: number } => {
  let text = source;
  let changedDeps = 0;
  for (const [name, version] of versions) {
    const re = new RegExp(`("${escapeRegExp(name)}"\\s*:\\s*)"workspace:[^"]*"`, 'g');
    text = text.replace(re, (_match, prefix: string) => {
      changedDeps += 1;
      return `${prefix}"^${version}"`;
    });
  }
  return { text, changedDeps };
};

/** Rewrite every `<packagesDir>/<dir>/package.json` in place; unchanged files are not written. */
export const concretizeWorkspaceDeps = (
  packagesDir: string,
): { changedDeps: number; changedFiles: number } => {
  const packageJsonPaths = readdirSync(packagesDir)
    .map((dir) => join(packagesDir, dir, 'package.json'))
    .filter((path) => existsSync(path));

  const versions = new Map<string, string>();
  for (const path of packageJsonPaths) {
    const pkg = JSON.parse(readFileSync(path, 'utf8')) as { name?: string; version?: string };
    if (pkg.name?.startsWith('@flare-engine/') && pkg.version) {
      versions.set(pkg.name, pkg.version);
    }
  }

  let changedDeps = 0;
  let changedFiles = 0;
  for (const path of packageJsonPaths) {
    const result = concretizeManifestText(readFileSync(path, 'utf8'), versions);
    if (result.changedDeps > 0) {
      writeFileSync(path, result.text);
      changedDeps += result.changedDeps;
      changedFiles += 1;
    }
  }
  return { changedDeps, changedFiles };
};

if (import.meta.main) {
  const { changedDeps, changedFiles } = concretizeWorkspaceDeps(PACKAGES_DIR);
  console.log(
    `concretize-workspace-deps: rewrote ${changedDeps} workspace:* deps across ${changedFiles} package.json files`,
  );
}
