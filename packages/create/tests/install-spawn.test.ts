import { afterEach, describe, expect, mock, test } from 'bun:test';
import * as childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { rmSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scaffoldApp } from '../src/scaffold.js';

const TEMPLATES_DIR = join(__dirname, '..', 'templates');

interface SpawnCall {
  cmd: string;
  args: readonly string[];
  shell: boolean;
  cwd: string | undefined;
}

let captured: SpawnCall[] | undefined;

// bun applies a module mock process-wide, so outside `captureInstallSpawn` the
// spawn goes to the real one: the install-step tests in scaffold.test.ts run a
// fake package manager through it.
const realChildProcess = { ...childProcess };
mock.module('node:child_process', () => ({
  ...realChildProcess,
  spawn: (cmd: string, args: readonly string[], options: childProcess.SpawnOptions) => {
    if (captured === undefined) return realChildProcess.spawn(cmd, args, options);
    captured.push({
      cmd,
      args,
      shell: options.shell === true,
      cwd: typeof options.cwd === 'string' ? options.cwd : undefined,
    });
    const child = new EventEmitter();
    queueMicrotask(() => child.emit('exit', 0));
    return child;
  },
}));

const tmpDirs: string[] = [];

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Scaffolds with the install step on, as `platform`, and returns the target and the spawns made. */
async function captureInstallSpawn(
  pm: 'bun' | 'npm' | 'pnpm',
  platform: NodeJS.Platform,
): Promise<{ target: string; calls: SpawnCall[] }> {
  const base = await mkdtemp(join(tmpdir(), 'flare-install-spawn-'));
  tmpDirs.push(base);
  const target = join(base, 'app');
  const calls: SpawnCall[] = [];
  const realPlatform = process.platform;
  captured = calls;
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  try {
    const r = await scaffoldApp({
      name: 'app',
      template: 'blank',
      targetDir: target,
      packageManager: pm,
      templatesDir: TEMPLATES_DIR,
    });
    expect(r.installed).toBe(true);
  } finally {
    Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true });
    captured = undefined;
  }
  return { target, calls };
}

// The platform is set by hand so that the Windows form is checked on every runner.
describe('scaffoldApp install spawn', () => {
  test('on Windows the shell gets one command line and an empty argument array', async () => {
    const { target, calls } = await captureInstallSpawn('pnpm', 'win32');
    expect(calls).toEqual([{ cmd: 'pnpm install', args: [], shell: true, cwd: target }]);
  });

  test('off Windows the package manager is started without a shell, with an argument array', async () => {
    const { target, calls } = await captureInstallSpawn('npm', 'linux');
    expect(calls).toEqual([{ cmd: 'npm', args: ['install'], shell: false, cwd: target }]);
  });
});
