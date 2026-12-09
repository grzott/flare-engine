import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const RENDER_DIR = join(__dirname, '..');
const DIST_CJS = join(RENDER_DIR, 'dist', 'index.js');
const DIST_ESM = join(RENDER_DIR, 'dist', 'index.mjs');

// turbo.json declares test.dependsOn: ["build"] and build.dependsOn: ["^build"],
// so under `bun run test` all dep builds complete before this suite starts.
// For a bare `bun test` run the first assertions below fail clearly if dist is
// absent; the fix is `bun run build` in packages/render.
//
// PERF-10 changed what this canary guards. The `fillXforms` counters used to
// read the bare `__DEV__` identifier, and the risk was tsdown constant-folding
// it (`typeof true`), which would freeze the flag at build time. They now read
// `globalThis.__DEV__` as a property, which is ~400x cheaper when the global is
// undeclared (B28). A `define`-style substitution cannot rewrite a member
// expression, so the folding risk is gone — but the *reason* the property form
// exists is that the identifier form is expensive, and nothing else in the repo
// would notice a well-meaning refactor putting it back. That is what these
// assertions now pin. A build that folded the flag away after all would leave
// no `.__DEV__` read behind, so the first assertion below covers that too.
//
// Both artifacts are checked: the ESM one is what Metro and every web bundler
// actually load via the `import` condition, so a CJS-only grep would miss a
// per-format regression.
//
// The suite reads whatever dist/ is on disk and does not compare its age with
// src/: file times are not a freshness signal once dist can come out of a build
// cache while src is stamped by the checkout.

/**
 * The artifact with its comments removed — they mention the flag by name. A
 * `//` or `/*` inside a string literal is cut as well; that can only remove
 * text, never add a match.
 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

describe('frame-renderer dist: the dev-flag read stays a property access', () => {
  test('dist/index.js exists after build', () => {
    expect(existsSync(DIST_CJS)).toBe(true);
  });

  test('dist/index.mjs exists after build', () => {
    expect(existsSync(DIST_ESM)).toBe(true);
  });

  for (const [label, path] of [
    ['dist/index.js', DIST_CJS],
    ['dist/index.mjs', DIST_ESM],
  ] as const) {
    test(`${label} reads the flag as a globalThis property`, () => {
      const code = stripComments(readFileSync(path, 'utf8'));
      // The minifier may alias `globalThis` to a local; what must survive is a
      // member read of `.__DEV__` rather than a bare identifier reference.
      expect(code).toMatch(/\.__DEV__/);
    });

    test(`${label} never evaluates the bare __DEV__ identifier`, () => {
      const code = stripComments(readFileSync(path, 'utf8'));
      // The bare identifier — behind `typeof` or not — is the ~270 ns/eval form
      // PERF-10 removed. Any reintroduction, by a refactor or by a bundler
      // transform, fails here. A member read (`x.__DEV__`) and a longer
      // identifier are not matches.
      expect(code).not.toMatch(/(?<![.\w$])__DEV__(?![\w$])/);
    });
  }
});
