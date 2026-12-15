import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findMissingPathTargets, srcBaseFor } from '../lib/readme-paths.mjs';

const dual = (base: string) => ({
  import: { types: `./dist/${base}.d.mts`, default: `./dist/${base}.mjs` },
  require: { types: `./dist/${base}.d.ts`, default: `./dist/${base}.js` },
});

describe('srcBaseFor', () => {
  it('reads the src base from a dual export', () => {
    expect(srcBaseFor('.', dual('index'))).toBe('index');
    expect(srcBaseFor('./headless', dual('headless'))).toBe('headless');
  });

  it('reads it from a string target and from a require-only export', () => {
    expect(srcBaseFor('./cli', './dist/bin.mjs')).toBe('bin');
    expect(srcBaseFor('./legacy', { require: { default: './dist/old.cjs' } })).toBe('old');
  });

  it('takes the default branch of a platform split, not the export key', () => {
    const split = {
      'react-native': dual('fx.native'),
      browser: dual('fx.browser'),
      default: dual('fx.web'),
    };
    expect(srcBaseFor('./fx', split)).toBe('fx.web');
  });

  it('falls back to the export key, and to index for the root', () => {
    expect(srcBaseFor('./extra', { import: './lib/extra.mjs' })).toBe('extra');
    expect(srcBaseFor('.', undefined)).toBe('index');
  });
});

describe('findMissingPathTargets', () => {
  const root = mkdtempSync(join(tmpdir(), 'readme-paths-'));
  const genDir = join(root, 'scripts', 'readme-snippets');
  mkdirSync(genDir, { recursive: true });
  mkdirSync(join(root, 'packages', 'math', 'src'), { recursive: true });
  writeFileSync(join(root, 'packages', 'math', 'src', 'index.ts'), 'export {};\n');
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('reports nothing when every target is a file', () => {
    const paths = { '@flare-engine/math': ['../../packages/math/src/index.ts'] };
    expect(findMissingPathTargets(paths, genDir)).toEqual([]);
  });

  it('names the import and the path of a target that does not exist', () => {
    const paths = {
      '@flare-engine/math': ['../../packages/math/src/index.ts'],
      '@flare-engine/math/extra': ['../../packages/math/src/extra.ts'],
    };
    expect(findMissingPathTargets(paths, genDir)).toEqual([
      {
        specifier: '@flare-engine/math/extra',
        target: '../../packages/math/src/extra.ts',
        resolved: join(root, 'packages', 'math', 'src', 'extra.ts'),
      },
    ]);
  });

  it('resolves from the tsconfig directory, so a mapping one level short is missing', () => {
    const paths = { '@flare-engine/math': ['../packages/math/src/index.ts'] };
    expect(findMissingPathTargets(paths, genDir).map((m) => m.specifier)).toEqual([
      '@flare-engine/math',
    ]);
  });
});
