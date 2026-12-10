import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { filesUnder, importSpecifiers, sourceFiles } from './source-scan';

describe('importSpecifiers', () => {
  test('sees static, type, side-effect, re-export, dynamic and require specifiers', () => {
    const code = [
      "import { a } from 'pkg-a';",
      'import type { B } from "pkg-b";',
      "import 'pkg-c';",
      "export { d } from 'pkg-d';",
      "const e = await import('pkg-e');",
      "const f = require('pkg-f');",
      "import { g } from 'pkg-g/lib/deep';",
    ].join('\n');
    expect(importSpecifiers(code)).toEqual([
      'pkg-a',
      'pkg-b',
      'pkg-c',
      'pkg-d',
      'pkg-e',
      'pkg-f',
      'pkg-g/lib/deep',
    ]);
  });

  test('does not count an import that is commented out', () => {
    const code = [
      "// import { a } from 'line-comment';",
      "/* import { b } from 'block-comment'; */",
      '/**',
      " * import { c } from 'doc-comment';",
      ' */',
      "import { d } from 'real'; // import 'trailing-comment';",
    ].join('\n');
    expect(importSpecifiers(code)).toEqual(['real']);
  });

  test('keeps the imports after a string that holds // or /*', () => {
    const code = [
      "const url = 'https://example.com'; import { a } from 'after-url';",
      "const glob = 'src/**/*.ts';",
      "import { b } from 'after-glob';",
      "const end = '*/';",
    ].join('\n');
    expect(importSpecifiers(code)).toEqual(['after-url', 'after-glob']);
  });
});

describe('sourceFiles and filesUnder', () => {
  let dir = '';
  const names = (files: readonly string[]): string[] =>
    files.map((file) => relative(dir, file).split(sep).join('/')).sort();

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'ui-fx-source-scan-'));
    mkdirSync(join(dir, 'a', 'b'), { recursive: true });
    for (const name of [
      'top.ts',
      'view.tsx',
      'notes.md',
      'a/mid.ts',
      'a/b/deep.tsx',
      'a/b/x.mjs',
    ]) {
      writeFileSync(join(dir, name), '');
    }
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test('sourceFiles finds the .ts and .tsx files at every depth, and nothing else', () => {
    expect(names(sourceFiles(dir))).toEqual(['a/b/deep.tsx', 'a/mid.ts', 'top.ts', 'view.tsx']);
  });

  test('filesUnder finds the files the pattern names', () => {
    expect(names(filesUnder(dir, /\.mjs$/))).toEqual(['a/b/x.mjs']);
  });

  test('a directory that is not there throws, rather than scanning nothing', () => {
    expect(() => sourceFiles(join(dir, 'no-such-directory'))).toThrow();
  });
});
