import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** File the fake package manager writes its arguments to, in the directory it was run in. */
const FAKE_PM_ARGS_FILE = 'fake-pm-args.txt';

const WINDOWS = process.platform === 'win32';

/** The arguments the fake package manager was run with in `dir`, one per line as it wrote them. */
export function readFakePmArgs(dir: string): string[] {
  return readFileSync(join(dir, FAKE_PM_ARGS_FILE), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line !== '');
}

/**
 * Makes `PATH` a single temp directory holding the given fake package managers,
 * so `scaffoldApp`'s install step spawns a script that records its arguments
 * and exits with `exitCode`. Because nothing else is on `PATH`, a lookup that
 * misses the fake fails to find a package manager; it can never reach a real
 * one. The fake is a shell script, or on Windows a `.cmd` that the install
 * step's shell resolves by name.
 *
 * Returns a function that restores `PATH` and deletes the directory.
 */
export function useFakePackageManagers(
  names: readonly ('bun' | 'npm' | 'pnpm')[],
  exitCode: number,
): () => void {
  const dir = mkdtempSync(join(tmpdir(), 'flare-fake-pm-'));
  for (const name of names) {
    if (WINDOWS) {
      writeFileSync(
        join(dir, `${name}.cmd`),
        `@echo off\r\necho %*> ${FAKE_PM_ARGS_FILE}\r\nexit /b ${exitCode}\r\n`,
      );
      continue;
    }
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
