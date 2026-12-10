import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

export interface TreeShakeProbe {
  /** Absolute path of the package under test (the directory holding `src/` and `dist/`). */
  readonly packageDir: string;
  /** An export whose bundle must carry neither `react` nor `createContext(`. */
  readonly reactFreeExport: string;
  /** The React context export: the positive control that does pull `react` in. */
  readonly contextExport: string;
}

const REACT_IMPORT = /from\s*["']react["']|require\(\s*["']react["']\s*\)/;

/** The most recently modified file under `dir`, searched recursively. */
function newestFile(dir: string): { path: string; mtimeMs: number } {
  let newest = { path: dir, mtimeMs: 0 };
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const candidate = entry.isDirectory()
      ? newestFile(path)
      : { path, mtimeMs: statSync(path).mtimeMs };
    if (candidate.mtimeMs > newest.mtimeMs) newest = candidate;
  }
  return newest;
}

/**
 * Throws unless `dist/index.mjs` exists and is at least as new as every file under `src/`.
 *
 * The probe reads the built entry, and a package's own `bun test` does not build first (only
 * `turbo test` does), so without this a direct run reports on whatever was built last.
 */
export function assertDistIsFresh(packageDir: string): void {
  const distEntry = join(packageDir, 'dist', 'index.mjs');
  const rebuild = 'Run `bun run build` in the package, or `turbo test`, which builds first.';
  if (!existsSync(distEntry)) {
    throw new Error(`${distEntry} does not exist, and this test reads the built entry. ${rebuild}`);
  }
  const newestSrc = newestFile(join(packageDir, 'src'));
  if (newestSrc.mtimeMs > statSync(distEntry).mtimeMs) {
    throw new Error(
      `dist/index.mjs is older than ${relative(packageDir, newestSrc.path)}, so this test would ` +
        `report on a stale build of ${packageDir}. ${rebuild}`,
    );
  }
}

/**
 * Registers the tree-shake suite for one package: bundle a probe importing a single export from
 * the built ESM entry, then look for `react` in the output.
 *
 * It reads `dist/`, not `src/`: that is what a consumer's bundler sees, and the package's own
 * `"sideEffects": false` applies to it.
 */
export function describeTreeShake({
  packageDir,
  reactFreeExport,
  contextExport,
}: TreeShakeProbe): void {
  const distEntry = join(packageDir, 'dist', 'index.mjs');
  let probeDir = '';

  async function bundleImporting(exportName: string): Promise<string> {
    assertDistIsFresh(packageDir);
    const probe = join(probeDir, `${exportName}.mjs`);
    await writeFile(
      probe,
      `import { ${exportName} } from ${JSON.stringify(distEntry)};\nglobalThis.__probe = ${exportName};\n`,
    );
    const result = await Bun.build({
      entrypoints: [probe],
      target: 'browser',
      format: 'esm',
      external: ['react', '@flare-engine/*'],
    });
    expect(result.success).toBe(true);
    expect(result.outputs).toHaveLength(1);
    const output = result.outputs[0];
    if (output === undefined) throw new Error('Bun.build produced no output');
    return output.text();
  }

  beforeAll(async () => {
    probeDir = await mkdtemp(join(tmpdir(), 'flare-tree-shake-'));
  });

  afterAll(async () => {
    await rm(probeDir, { recursive: true, force: true });
  });

  describe('tree-shaking the built ESM entry', () => {
    test(`a bundle importing only ${reactFreeExport} drops react and createContext`, async () => {
      const code = await bundleImporting(reactFreeExport);
      expect(code).toContain(reactFreeExport);
      expect(code).not.toMatch(REACT_IMPORT);
      expect(code).not.toContain('createContext(');
    });

    // Positive control: the same probe does see react when the context is imported,
    // so the assertions above cannot pass on a bundle that lost everything.
    test(`a bundle importing ${contextExport} keeps react and createContext`, async () => {
      const code = await bundleImporting(contextExport);
      expect(code).toMatch(REACT_IMPORT);
      expect(code).toContain('createContext(');
    });
  });
}
