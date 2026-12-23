import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import * as childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { TEMPLATES } from '../../create/src/manifest.js';
import { version } from '../package.json';
import {
  buildProgram,
  createAppSpawnArgs,
  createAppSpawnCall,
  createAppSpawnSpec,
  isValidAppName,
} from '../src/cli.js';

// libvips' cache keeps the files it wrote open, and on Windows that makes the afterEach rm EBUSY.
sharp.cache(false);

describe('buildProgram', () => {
  test('registers pack-atlas, tiled-to-flare, and new commands', () => {
    const program = buildProgram();
    const names = program.commands.map((c) => c.name()).sort();
    expect(names).toEqual(['new', 'pack-atlas', 'tiled-to-flare']);
  });

  test('pack-atlas has expected options', () => {
    const program = buildProgram();
    const cmd = program.commands.find((c) => c.name() === 'pack-atlas');
    expect(cmd).toBeDefined();
    const flags = cmd?.options.map((o) => o.long).sort();
    expect(flags).toEqual(['--format', '--max-size', '--name', '--out', '--padding']);
  });

  test('new command accepts template option', () => {
    const program = buildProgram();
    const cmd = program.commands.find((c) => c.name() === 'new');
    const flags = cmd?.options.map((o) => o.long).sort();
    expect(flags).toEqual(['--package-manager', '--template']);
  });

  test('version matches package.json', () => {
    expect(buildProgram().version()).toBe(version);
  });
});

interface SpawnCall {
  cmd: string;
  args: readonly string[];
  shell: boolean;
}

const spawnCalls: SpawnCall[] = [];
let spawnExitCode = 0;
let spawnError: Error | undefined;

/** The command line a spawn amounts to, whether it went through a shell or not. */
function commandLine(call: SpawnCall): string {
  return [call.cmd, ...call.args].join(' ');
}

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

// `flare new` shells out to npx. Every other export stays real: bun applies a
// module mock process-wide, and bin.test.ts needs the real execFileSync.
const realChildProcess = { ...childProcess };
mock.module('node:child_process', () => ({
  ...realChildProcess,
  spawn: (cmd: string, args: readonly string[], options: { shell?: boolean }) => {
    spawnCalls.push({ cmd, args, shell: options.shell === true });
    const child = new EventEmitter();
    const failure = spawnError;
    // A command that cannot be started emits `error` and never `exit`.
    queueMicrotask(() =>
      failure ? child.emit('error', failure) : child.emit('exit', spawnExitCode),
    );
    return child;
  },
}));

/**
 * Runs `flare <argv>` in-process and returns the spawns it made. PATH points at
 * an empty directory as a second guard, so a spawn that slipped past the module
 * mock would fail to find `npx` rather than run it.
 */
async function runFlare(
  argv: readonly string[],
  exitCode = 0,
  platform: NodeJS.Platform = process.platform,
): Promise<SpawnCall[]> {
  const program = buildProgram();
  for (const cmd of [program, ...program.commands]) {
    cmd.exitOverride();
    cmd.configureOutput({ writeOut: () => {}, writeErr: () => {} });
  }
  const emptyBin = await mkdtemp(join(tmpdir(), 'flare-cli-nopath-'));
  tempDirs.push(emptyBin);
  const savedPath = process.env.PATH;
  const exitSpy = spyOn(process, 'exit').mockImplementation((code) => {
    throw new Error(`process.exit(${code})`);
  });
  const writeSpy = spyOn(process.stdout, 'write').mockImplementation(() => true);
  process.env.PATH = emptyBin;
  spawnCalls.length = 0;
  spawnExitCode = exitCode;
  const realPlatform = process.platform;
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  try {
    await program.parseAsync([...argv], { from: 'user' });
  } finally {
    Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true });
    spawnError = undefined;
    process.env.PATH = savedPath;
    exitSpy.mockRestore();
    writeSpy.mockRestore();
  }
  return [...spawnCalls];
}

describe('flare new', () => {
  test('spawns the pinned scaffolder with the name and the default template', async () => {
    const calls = await runFlare(['new', 'my-game']);
    expect(calls.map(commandLine)).toEqual([
      `npx @flare-engine/create@${version} my-game --template blank`,
    ]);
  });

  test('forwards --template and --package-manager', async () => {
    const calls = await runFlare(['new', '@scope/game', '-t', 'shmup', '-p', 'pnpm']);
    expect(calls.map(commandLine)).toEqual([
      `npx @flare-engine/create@${version} @scope/game --template shmup --package-manager pnpm`,
    ]);
  });

  test('spawns in the form for this platform, never an argument array through a shell', async () => {
    const calls = await runFlare(['new', 'my-game', '-t', 'topdown']);
    expect(calls).toEqual([
      createAppSpawnCall(process.platform, version, ['my-game', '--template', 'topdown']),
    ]);
    expect(calls.filter((c) => c.shell && c.args.length > 0)).toEqual([]);
  });

  // The platform is set by hand so that the Windows form is checked on every runner.
  test('on Windows the shell gets one command line and an empty argument array', async () => {
    const calls = await runFlare(['new', 'my-game', '-t', 'topdown'], 0, 'win32');
    expect(calls).toEqual([
      {
        cmd: `npx @flare-engine/create@${version} my-game --template topdown`,
        args: [],
        shell: true,
      },
    ]);
  });

  test('off Windows npx is started without a shell, with an argument array', async () => {
    const calls = await runFlare(['new', 'my-game', '-t', 'topdown'], 0, 'linux');
    expect(calls).toEqual([
      {
        cmd: 'npx',
        args: [`@flare-engine/create@${version}`, 'my-game', '--template', 'topdown'],
        shell: false,
      },
    ]);
  });

  test('says so on stderr, with a command to run instead, when npx cannot be started', async () => {
    const written: string[] = [];
    const errSpy = spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      written.push(String(chunk));
      return true;
    });
    spawnError = new Error('spawn npx ENOENT');
    try {
      await expect(runFlare(['new', 'my-game', '-t', 'shmup'])).rejects.toThrow('process.exit(1)');
    } finally {
      errSpy.mockRestore();
    }
    expect(written.join('')).toBe(
      `[flare] could not run npx (spawn npx ENOENT). Run the scaffolder with another runner, for example: bunx @flare-engine/create@${version} my-game --template shmup\n`,
    );
  });

  test('exits with the scaffolder exit code when it fails', async () => {
    await expect(runFlare(['new', 'my-game'], 3)).rejects.toThrow('process.exit(3)');
  });

  test('rejects an app name with shell metacharacters without spawning', async () => {
    await expect(runFlare(['new', 'a;b'])).rejects.toThrow('invalid app name: a;b');
    expect(spawnCalls).toEqual([]);
    await expect(runFlare(['new', 'my game'])).rejects.toThrow('invalid app name: my game');
    expect(spawnCalls).toEqual([]);
  });

  test('rejects an unknown --template without spawning', async () => {
    await expect(runFlare(['new', 'my-game', '--template', 'platformer'])).rejects.toThrow(
      'invalid --template: platformer',
    );
    expect(spawnCalls).toEqual([]);
  });

  test('rejects an unknown --package-manager without spawning', async () => {
    await expect(runFlare(['new', 'my-game', '--package-manager', 'yarn'])).rejects.toThrow(
      'invalid --package-manager: yarn',
    );
    expect(spawnCalls).toEqual([]);
  });

  test('accepts and advertises exactly the template ids @flare-engine/create ships', async () => {
    const createIds = Object.keys(TEMPLATES).sort();
    expect(createIds.length).toBeGreaterThan(0);

    for (const id of createIds) {
      const calls = await runFlare(['new', 'my-game', '--template', id]);
      expect(calls.map((c) => commandLine(c).split(' ').slice(3))).toEqual([['--template', id]]);
    }

    const rejection = await runFlare(['new', 'my-game', '--template', 'no-such-template']).then(
      () => '',
      (err: unknown) => (err instanceof Error ? err.message : String(err)),
    );
    const advertised = /\(expected ([^)]+)\)/.exec(rejection)?.[1]?.split('|').sort();
    expect(advertised).toEqual(createIds);
  });
});

// Never created: these parses must reject before the packer touches the disk.
const MISSING_DIR = join(tmpdir(), 'flare-cli-missing', 'sprites');

describe('flare pack-atlas argument parsing', () => {
  test('rejects a non-numeric --padding', async () => {
    await expect(runFlare(['pack-atlas', MISSING_DIR, '--padding', 'wide'])).rejects.toThrow(
      'invalid integer: wide',
    );
  });

  test('rejects a non-numeric --max-size', async () => {
    await expect(runFlare(['pack-atlas', MISSING_DIR, '--max-size', 'big'])).rejects.toThrow(
      'invalid integer: big',
    );
  });

  test.each(['4px', '2048.5', '-3', ''])(
    'rejects --padding %p, which is not a whole number in digits',
    async (value) => {
      await expect(runFlare(['pack-atlas', MISSING_DIR, '--padding', value])).rejects.toThrow(
        `invalid integer: ${value}`,
      );
    },
  );

  test.each(['4px', '2048.5', '-3', ''])(
    'rejects --max-size %p, which is not a whole number in digits',
    async (value) => {
      await expect(runFlare(['pack-atlas', MISSING_DIR, '--max-size', value])).rejects.toThrow(
        `invalid integer: ${value}`,
      );
    },
  );

  test('rejects digits too large to be an exact integer', async () => {
    await expect(
      runFlare(['pack-atlas', MISSING_DIR, '--padding', '9007199254740993']),
    ).rejects.toThrow('invalid integer: 9007199254740993');
  });

  test('rejects a --max-size of 0', async () => {
    await expect(runFlare(['pack-atlas', MISSING_DIR, '--max-size', '0'])).rejects.toThrow(
      'invalid --max-size: 0 (expected an integer of at least 1)',
    );
  });

  test('accepts a --padding of 0 and a whole-number --max-size', async () => {
    const base = await mkdtemp(join(tmpdir(), 'flare-cli-args-'));
    tempDirs.push(base);
    const inDir = join(base, 'in');
    await mkdir(inDir);
    const sprite = { width: 4, height: 4, channels: 4 as const, background: '#ff0000' };
    await sharp({ create: sprite }).png().toFile(join(inDir, 'a.png'));
    await sharp({ create: sprite }).png().toFile(join(inDir, 'b.png'));

    await runFlare(['pack-atlas', inDir, '--padding', '0', '--max-size', '8']);

    const json = JSON.parse(await readFile(join(inDir, 'atlas.json'), 'utf8'));
    // No padding, so the two 4px sprites sit edge to edge inside the 8px limit.
    expect([json.meta.size.w, json.meta.size.h].sort((a, b) => a - b)).toEqual([4, 8]);
  });

  test('rejects a --format other than png or webp', async () => {
    await expect(runFlare(['pack-atlas', MISSING_DIR, '--format', 'jpeg'])).rejects.toThrow(
      'invalid --format: jpeg',
    );
  });

  test('passes parsed options through to the packer', async () => {
    const base = await mkdtemp(join(tmpdir(), 'flare-cli-args-'));
    tempDirs.push(base);
    const inDir = join(base, 'in');
    const outDir = join(base, 'out');
    await mkdir(inDir);
    const sprite = { width: 4, height: 4, channels: 4 as const, background: '#ff0000' };
    await sharp({ create: sprite }).png().toFile(join(inDir, 'a.png'));
    await sharp({ create: sprite }).png().toFile(join(inDir, 'b.png'));

    await runFlare(['pack-atlas', inDir, '-o', outDir, '-n', 'sheet', '-p', '5', '-f', 'webp']);

    const json = JSON.parse(await readFile(join(outDir, 'sheet.json'), 'utf8'));
    expect(json.meta.image).toBe('sheet.webp');
    expect((await sharp(join(outDir, 'sheet.webp')).metadata()).format).toBe('webp');
    // Two 4px sprites separated by the 5px padding: 4 + 5 + 4 along the packed axis.
    expect([json.meta.size.w, json.meta.size.h].sort((a, b) => a - b)).toEqual([4, 13]);
  });
});

describe('createAppSpawnSpec', () => {
  test('win32 → shell:true, cmd is npx', () => {
    expect(createAppSpawnSpec('win32')).toEqual({ cmd: 'npx', shell: true });
  });

  test('linux → shell:false, cmd is npx', () => {
    expect(createAppSpawnSpec('linux')).toEqual({ cmd: 'npx', shell: false });
  });
});

describe('createAppSpawnCall', () => {
  test('win32 → one command line for the shell and no argument array', () => {
    expect(createAppSpawnCall('win32', '0.4.0', ['my-game', '--template', 'shmup'])).toEqual({
      cmd: 'npx @flare-engine/create@0.4.0 my-game --template shmup',
      args: [],
      shell: true,
    });
  });

  test('linux → npx with an argument array and no shell', () => {
    expect(createAppSpawnCall('linux', '0.4.0', ['my-game', '--template', 'shmup'])).toEqual({
      cmd: 'npx',
      args: ['@flare-engine/create@0.4.0', 'my-game', '--template', 'shmup'],
      shell: false,
    });
  });
});

describe('createAppSpawnArgs', () => {
  test('pins the scoped scaffolder to the CLI version, then forwards the args', () => {
    expect(createAppSpawnArgs('0.4.0', ['my-game', '--template', 'shmup'])).toEqual([
      '@flare-engine/create@0.4.0',
      'my-game',
      '--template',
      'shmup',
    ]);
  });

  test('never spawns an unscoped package name', () => {
    const [spec] = createAppSpawnArgs(version, ['my-game']);
    expect(spec).toBe(`@flare-engine/create@${version}`);
  });
});

describe('isValidAppName', () => {
  test('accepts valid names', () => {
    expect(isValidAppName('my-app')).toBe(true);
    expect(isValidAppName('MyApp')).toBe(true);
    expect(isValidAppName('@scope/pkg')).toBe(true);
  });

  test('rejects injection characters', () => {
    expect(isValidAppName('a; rm -rf /')).toBe(false);
    expect(isValidAppName('a b')).toBe(false);
    expect(isValidAppName('a&b')).toBe(false);
  });
});
