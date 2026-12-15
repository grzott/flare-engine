import { afterAll, describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..', '..');
const SCRIPT = join(ROOT, 'scripts', 'check-ts-floor.mjs');

describe('check-ts-floor CLI', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'check-ts-floor-'));

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  const run = (...args: string[]) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8' });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };

  // Each test gets a package directory of its own, so none reads what another wrote.
  const writePkg = (declaration: string | undefined, extra: Record<string, string> = {}) => {
    const pkgDir = mkdtempSync(join(scratch, 'pkg-'));
    mkdirSync(join(pkgDir, 'dist'), { recursive: true });
    writeFileSync(
      join(pkgDir, 'package.json'),
      JSON.stringify({
        name: '@tmp/floor-pkg',
        version: '0.0.0',
        files: ['dist'],
        exports: {
          '.': { import: { types: './dist/index.d.mts', default: './dist/index.mjs' } },
        },
      }),
    );
    writeFileSync(join(pkgDir, 'dist', 'index.mjs'), 'export {};\n');
    if (declaration !== undefined) writeFileSync(join(pkgDir, 'dist', 'index.d.mts'), declaration);
    for (const [rel, text] of Object.entries(extra)) writeFileSync(join(pkgDir, rel), text);
    return pkgDir;
  };

  it('passes declarations TypeScript 5.5 accepts', () => {
    const r = run(writePkg('export declare const buffer: Float32Array;\n'));
    expect(r.out).toContain(
      'check-ts-floor: OK — 1 shipped declaration file(s) from 1 package(s) and 1 specifier(s) typecheck under TypeScript 5.5.',
    );
    expect(r.code).toBe(0);
  });

  it('fails a generic typed array, which TypeScript 5.7 and later emit', () => {
    const r = run(writePkg('export declare const buffer: Float32Array<ArrayBuffer>;\n'));
    expect(r.code).toBe(1);
    expect(r.out).toContain("error TS2315: Type 'Float32Array' is not generic.");
    expect(r.out).toContain('check-ts-floor: FAILED — 1 diagnostic(s) under TypeScript 5.5.');
  });

  it('fails a syntax error in a shipped declaration file', () => {
    const r = run(writePkg('export declare const broken: ;\n'));
    expect(r.code).toBe(1);
    expect(r.out).toContain('error TS1110: Type expected.');
  });

  it('judges only what npm pack ships', () => {
    const r = run(
      writePkg('export declare const ok: number;\n', {
        'unshipped.d.ts': 'export declare const buffer: Float32Array<ArrayBuffer>;\n',
      }),
    );
    expect(r.out).toContain('1 shipped declaration file(s)');
    expect(r.code).toBe(0);
  });

  it('tells the user to build when a declared entry point is not packed', () => {
    const r = run(writePkg(undefined));
    expect(r.code).toBe(1);
    expect(r.out).toContain(
      'check-ts-floor: @tmp/floor-pkg: dist/index.d.mts not packed — run `bun run build` first.',
    );
  });

  it('fails a package directory without a package.json', () => {
    const empty = join(scratch, 'empty');
    mkdirSync(empty, { recursive: true });
    const r = run(empty);
    expect(r.code).toBe(1);
    expect(r.out).toContain('has no package.json.');
  });
});
