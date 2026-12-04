import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Reanimated's Babel plugin only moves a function to the UI thread if it sees
// the 'worklet' directive, and GameView's native capture is such a function:
// without the directive it runs on the JS thread and the canvas renders black.
// Bun's test transpile strips the directive from src, so this reads the built
// dist, which `turbo test` builds first (turbo.json: test dependsOn build).

const PKG = join(import.meta.dir, '..');
const SRC = join(PKG, 'src');
const DIST = join(PKG, 'dist');

/** A function body whose first statement is the directive, in either quote style. */
const WORKLET_BODY = /\{\s*(['"])worklet\1/g;

/** captureSceneOnUI declared as an arrow whose body opens with the directive. */
const CAPTURE_IS_WORKLET =
  /\bcaptureSceneOnUI\s*=\s*\([^)]*\)\s*(?::\s*void\s*)?=>\s*\{\s*(['"])worklet\1/;

const countDirectives = (files: readonly string[]): number => {
  let count = 0;
  for (const file of files) count += readFileSync(file, 'utf8').match(WORKLET_BODY)?.length ?? 0;
  return count;
};

const sourceFiles = (dir: string): string[] => {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(entry.name)) found.push(full);
  }
  return found;
};

describe("dist keeps the 'worklet' directive", () => {
  test('the package is built', () => {
    // Without this an unbuilt package would fail below with a bare ENOENT.
    expect(existsSync(join(DIST, 'index.mjs'))).toBe(true);
    expect(existsSync(join(DIST, 'index.js'))).toBe(true);
  });

  test('src declares captureSceneOnUI as a worklet', () => {
    expect(CAPTURE_IS_WORKLET.test(readFileSync(join(SRC, 'game-view.tsx'), 'utf8'))).toBe(true);
  });

  test("the ESM build's captureSceneOnUI body starts with the directive", () => {
    expect(CAPTURE_IS_WORKLET.test(readFileSync(join(DIST, 'index.mjs'), 'utf8'))).toBe(true);
  });

  test("the CJS build's captureSceneOnUI body starts with the directive", () => {
    expect(CAPTURE_IS_WORKLET.test(readFileSync(join(DIST, 'index.js'), 'utf8'))).toBe(true);
  });

  test('each build has as many worklet functions as src', () => {
    const expected = countDirectives(sourceFiles(SRC));
    expect(expected).toBeGreaterThan(0);
    expect(countDirectives([join(DIST, 'index.mjs')])).toBe(expected);
    expect(countDirectives([join(DIST, 'index.js')])).toBe(expected);
  });

  test('the matchers accept a directive that opens the body and reject one that does not', () => {
    const typed =
      "const captureSceneOnUI = (a: A<B | null>, w: number): void => {\n  'worklet';\n};";
    const built = 'const captureSceneOnUI = (a, w) => {\n\t"worklet";\n\tconst key = w;\n};';
    const stripped = 'const captureSceneOnUI = (a, w) => {\n\tconst key = w;\n};';
    const late = 'const captureSceneOnUI = (a, w) => {\n\tconst key = w;\n\t"worklet";\n};';
    const other = 'const captureSceneOnUI = (a) => {};\nconst b = () => {\n\t"worklet";\n};';
    expect(CAPTURE_IS_WORKLET.test(typed)).toBe(true);
    expect(CAPTURE_IS_WORKLET.test(built)).toBe(true);
    expect(CAPTURE_IS_WORKLET.test(stripped)).toBe(false);
    expect(CAPTURE_IS_WORKLET.test(late)).toBe(false);
    expect(CAPTURE_IS_WORKLET.test(other)).toBe(false);
    expect(`${built}\n${other}\n// worklet`.match(WORKLET_BODY)?.length).toBe(2);
  });
});
