import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discoverTestFiles, exitStatus, runIsolated } from '../test-isolated.mjs';

const SCRIPT = join(import.meta.dir, '..', 'test-isolated.mjs');

let pkg = '';

beforeAll(() => {
  pkg = mkdtempSync(join(tmpdir(), 'test-isolated-'));
  const files = [
    'tests/b.test.ts',
    'tests/a.test.tsx',
    'tests/nested/c_test.ts',
    'tests/d.spec.mjs',
    'tests/helpers.ts',
    'tests/e.test.ts.snap',
    'src/inline.test.ts',
    'node_modules/dep/x.test.ts',
    'dist/y.test.js',
  ];
  for (const file of files) {
    mkdirSync(join(pkg, file, '..'), { recursive: true });
    writeFileSync(join(pkg, file), '');
  }
});

afterAll(() => {
  rmSync(pkg, { recursive: true, force: true });
});

describe('discoverTestFiles', () => {
  it('finds every test file bun would, sorted, skipping node_modules and dist', () => {
    expect(discoverTestFiles(pkg)).toEqual([
      './src/inline.test.ts',
      './tests/a.test.tsx',
      './tests/b.test.ts',
      './tests/d.spec.mjs',
      './tests/nested/c_test.ts',
    ]);
  });

  it('returns an empty list for a directory with no tests', () => {
    const empty = mkdtempSync(join(tmpdir(), 'test-isolated-empty-'));
    try {
      expect(discoverTestFiles(empty)).toEqual([]);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});

describe('runIsolated', () => {
  it('runs every file once, in order, passing the same args to each', () => {
    const calls: string[] = [];
    runIsolated(['./a.test.ts', './b.test.ts'], ['--timeout', '50'], (file, args) => {
      calls.push(`${file} ${args.join(' ')}`);
      return 0;
    });
    expect(calls).toEqual(['./a.test.ts --timeout 50', './b.test.ts --timeout 50']);
  });

  it('reports exactly the files whose run exited non-zero', () => {
    const status: Record<string, number> = { './a.test.ts': 0, './b.test.ts': 1, './c.test.ts': 2 };
    expect(runIsolated(Object.keys(status), [], (file) => status[file] ?? 0)).toEqual([
      './b.test.ts',
      './c.test.ts',
    ]);
  });

  it('keeps running after a failure instead of stopping at the first one', () => {
    const ran: string[] = [];
    runIsolated(['./a.test.ts', './b.test.ts', './c.test.ts'], [], (file) => {
      ran.push(file);
      return file === './a.test.ts' ? 1 : 0;
    });
    expect(ran).toEqual(['./a.test.ts', './b.test.ts', './c.test.ts']);
  });
});

describe('exitStatus', () => {
  it('maps a signal-killed run, whose status is null, to a failing 1', () => {
    expect(exitStatus(null)).toBe(1);
  });

  it.each([0, 1, 2, 137])('keeps a real exit status of %d', (status) => {
    expect(exitStatus(status)).toBe(status);
  });

  it('makes runIsolated report a signal-killed file as failed', () => {
    const status: Record<string, number | null> = { './ok.test.ts': 0, './killed.test.ts': null };
    const failed = runIsolated(Object.keys(status), [], (file) => exitStatus(status[file] ?? null));
    expect(failed).toEqual(['./killed.test.ts']);
  });
});

describe('the CLI', () => {
  const run = (cwd: string) => spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8' });

  it('refuses a directory with no test files: exit 1 and a message, not a green run', () => {
    const empty = mkdtempSync(join(tmpdir(), 'test-isolated-cli-empty-'));
    try {
      writeFileSync(join(empty, 'helpers.ts'), '');
      const result = run(empty);
      expect(result.status).toBe(1);
      expect(result.stderr).toBe(
        'test-isolated: no test files found — refusing to report an empty run as green.\n',
      );
      expect(result.stdout).toBe('');
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it('exits 0 and counts the files when every one passes', () => {
    const passing = mkdtempSync(join(tmpdir(), 'test-isolated-cli-pass-'));
    try {
      const body = "import { expect, it } from 'bun:test';\nit('ok', () => expect(1).toBe(1));\n";
      writeFileSync(join(passing, 'a.test.ts'), body);
      writeFileSync(join(passing, 'b.test.ts'), body);
      const result = run(passing);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('test-isolated: all 2 file(s) passed, one process each.');
    } finally {
      rmSync(passing, { recursive: true, force: true });
    }
  });

  it('exits 1 and names the file that failed', () => {
    const failing = mkdtempSync(join(tmpdir(), 'test-isolated-cli-fail-'));
    try {
      writeFileSync(
        join(failing, 'a.test.ts'),
        "import { expect, it } from 'bun:test';\nit('ok', () => expect(1).toBe(1));\n",
      );
      writeFileSync(
        join(failing, 'b.test.ts'),
        "import { expect, it } from 'bun:test';\nit('bad', () => expect(1).toBe(2));\n",
      );
      const result = run(failing);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('test-isolated: 1 of 2 file(s) failed:\n  ./b.test.ts\n');
    } finally {
      rmSync(failing, { recursive: true, force: true });
    }
  });
});
