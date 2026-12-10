import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { version } from '../package.json';

const PKG_DIR = join(__dirname, '..');

// Build order comes from turbo (`test.dependsOn: ["build"]`), so the bins are
// not rebuilt here; a bare `bun test` with no build fails naming the fix.
function builtBin(name: string): string {
  const path = join(PKG_DIR, 'dist', name);
  expect(existsSync(path), `${path} is missing: run \`bun run build\` in packages/create`).toBe(
    true,
  );
  return path;
}

describe('bin smoke', () => {
  test('CJS bin (dist/bin.js) prints version without crashing', () => {
    const output = execFileSync('node', [builtBin('bin.js'), '--version'], {
      cwd: PKG_DIR,
      encoding: 'utf8',
    });
    expect(output.trim()).toBe(version);
  });

  test('ESM bin (dist/bin.mjs) prints version without crashing', () => {
    const output = execFileSync('node', [builtBin('bin.mjs'), '--version'], {
      cwd: PKG_DIR,
      encoding: 'utf8',
    });
    expect(output.trim()).toBe(version);
  });
});
