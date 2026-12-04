import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** File the fake package manager writes its arguments to, in the directory it was run in. */
export const FAKE_PM_ARGS_FILE = 'fake-pm-args.txt';

/** The fake is a POSIX shell script, so the tests that use it skip on Windows. */
export const FAKE_PM_UNSUPPORTED = process.platform === 'win32';

/**
 * Makes `PATH` a single temp directory holding the given fake package managers,
 * so `scaffoldApp`'s install step spawns a script that records its arguments
 * and exits with `exitCode`. Because nothing else is on `PATH`, a lookup that
 * misses the fake fails to spawn; it can never reach a real package manager.
 *
 * Returns a function that restores `PATH` and deletes the directory.
 */
export function useFakePackageManagers(
  names: readonly ('bun' | 'npm' | 'pnpm')[],
  exitCode: number,
): () => void {
  const dir = mkdtempSync(join(tmpdir(), 'flare-fake-pm-'));
  for (const name of names) {
    const file = join(dir, name);
    writeFileSync(
      file,
      `#!/bin/sh\nprintf '%s\\n' "$@" > ${FAKE_PM_ARGS_FILE}\nexit ${exitCode}\n`,
    );
    chmodSync(file, 0o755);
  }
  const previous = process.env.PATH;
  process.env.PATH = dir;
  return () => {
    if (previous === undefined) delete process.env.PATH;
    else process.env.PATH = previous;
    rmSync(dir, { recursive: true, force: true });
  };
}
