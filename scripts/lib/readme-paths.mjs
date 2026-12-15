/**
 * readme-paths — the pure half of `check-readme-snippets.mjs`'s `paths` map:
 * which source file a package export stands for, and whether every mapped
 * target is a file on disk.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// The conditions TypeScript matches for the generated tsconfig (`bundler`
// resolution, no `customConditions`), so a platform split such as
// `react-native` / `browser` / `default` maps to the file a snippet would get.
const SNIPPET_CONDITIONS = new Set(['types', 'import', 'default']);

const exportTarget = (entry) => {
  if (typeof entry === 'string') return entry;
  if (!entry || typeof entry !== 'object') return undefined;
  for (const condition of Object.keys(entry)) {
    if (!SNIPPET_CONDITIONS.has(condition)) continue;
    const target = exportTarget(entry[condition]);
    if (target) return target;
  }
  return exportTarget(entry.require);
};

/**
 * Reverse a package export target (`./dist/headless.d.mts`) to its src file
 * base (`headless`). Falls back to the export key, then to `index`.
 */
export const srcBaseFor = (key, entry) => {
  const target = exportTarget(entry);
  if (typeof target === 'string') {
    const m = target.match(/dist\/(.+?)\.(?:d\.m?ts|d\.cts|m?js|cjs)$/);
    if (m) return m[1];
  }
  return key === '.' ? 'index' : key.replace(/^\.\//, '');
};

/**
 * Every `paths` target that is not a file on disk, resolved from the directory
 * of the tsconfig that carries the map — the same base TypeScript resolves a
 * `paths` target from when there is no `baseUrl`. TypeScript does not report a
 * target that is missing: it falls through to `node_modules`, which links to
 * the workspace package and its built `dist`.
 */
export const findMissingPathTargets = (paths, tsconfigDir) => {
  const missing = [];
  for (const [specifier, targets] of Object.entries(paths)) {
    for (const target of targets) {
      const resolved = resolve(tsconfigDir, target);
      if (!existsSync(resolved)) missing.push({ specifier, target, resolved });
    }
  }
  return missing;
};
