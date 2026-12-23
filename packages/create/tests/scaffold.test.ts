import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, rmSync } from 'node:fs';
import { mkdtemp, readdir, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { version } from '../package.json';
import { isTemplateId, TEMPLATES, type TemplateId } from '../src/manifest.js';
import {
  detectPackageManager,
  installSpawnCall,
  installSpawnSpec,
  isValidAppName,
  scaffoldApp,
} from '../src/scaffold.js';
import { readFakePmArgs, useFakePackageManagers } from './support/fake-pm';

const TEMPLATES_DIR = join(__dirname, '..', 'templates');

const tmpDirs: string[] = [];

async function tmp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'flare-scaffold-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tmpDirs) rmSync(dir, { recursive: true, force: true });
  tmpDirs.length = 0;
});

describe('manifest', () => {
  test('exposes blank, topdown, and shmup templates', () => {
    expect(Object.keys(TEMPLATES).sort()).toEqual(['blank', 'shmup', 'topdown']);
  });

  test('isTemplateId narrows valid ids', () => {
    expect(isTemplateId('blank')).toBe(true);
    expect(isTemplateId('topdown')).toBe(true);
    expect(isTemplateId('shmup')).toBe(true);
    expect(isTemplateId('unknown')).toBe(false);
  });

  test('TemplateId is exactly the literal union (compile-time)', () => {
    // With `TEMPLATES satisfies Record<…>`, `keyof typeof TEMPLATES` collapses
    // to the literal union. Were TEMPLATES annotated `Record<string, …>` again,
    // TemplateId would widen to `string | number` and `Equal<…>` would be
    // `false`, failing this assignment under root tsc.
    type Equal<A, B> =
      (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
    const isLiteralUnion: Equal<TemplateId, 'blank' | 'topdown' | 'shmup'> = true;
    expect(isLiteralUnion).toBe(true);
  });

  test('isTemplateId narrows a plain string to a real template key', () => {
    const raw = 'topdown' as string;
    if (isTemplateId(raw)) {
      // Compile-time: `raw` is now `TemplateId`, so it indexes the concrete
      // TEMPLATES object (no `| undefined`) and is assignable to the union —
      // both fail typecheck if the guard stops narrowing (TemplateId widens).
      const manifest = TEMPLATES[raw];
      const asUnion: 'blank' | 'topdown' | 'shmup' = raw;
      expect(manifest.id).toBe('topdown');
      expect(asUnion).toBe('topdown');
    } else {
      throw new Error('expected "topdown" to be a template id');
    }
  });
});

describe('detectPackageManager', () => {
  test('respects explicit value', () => {
    expect(detectPackageManager('npm')).toBe('npm');
    expect(detectPackageManager('pnpm')).toBe('pnpm');
    expect(detectPackageManager('bun')).toBe('bun');
  });

  function withUserAgent<T>(value: string, fn: () => T): T {
    const prev = process.env.npm_config_user_agent;
    process.env.npm_config_user_agent = value;
    try {
      return fn();
    } finally {
      if (prev === undefined) delete process.env.npm_config_user_agent;
      else process.env.npm_config_user_agent = prev;
    }
  }

  test('falls back to bun when nothing is detected', () => {
    expect(withUserAgent('', () => detectPackageManager(undefined))).toBe('bun');
  });

  for (const [agent, expected] of [
    ['bun/1.3.0 npm/? node/v24.3.0', 'bun'],
    ['npm/10.8.2 node/v20.17.0', 'npm'],
    ['yarn/4.5.0 npm/? node/v20.17.0', 'npm'],
    ['pnpm/8.0.0 node/20', 'pnpm'],
  ] as const) {
    test(`reads npm_config_user_agent "${agent}" as ${expected}`, () => {
      expect(withUserAgent(agent, () => detectPackageManager(undefined))).toBe(expected);
    });
  }
});

describe('isValidAppName', () => {
  test('accepts valid names', () => {
    expect(isValidAppName('my-app')).toBe(true);
    expect(isValidAppName('MyApp123')).toBe(true);
    expect(isValidAppName('@scope/name')).toBe(true);
    expect(isValidAppName('a_b-c')).toBe(true);
  });

  test('rejects names with shell-injection characters', () => {
    expect(isValidAppName('bad name; rm -rf')).toBe(false);
    expect(isValidAppName('a b')).toBe(false);
    expect(isValidAppName('a&b')).toBe(false);
    expect(isValidAppName('a|b')).toBe(false);
  });
});

describe('installSpawnSpec', () => {
  test('win32 → shell:true, cmd is the pm name', () => {
    expect(installSpawnSpec('bun', 'win32')).toEqual({ cmd: 'bun', shell: true });
    expect(installSpawnSpec('npm', 'win32')).toEqual({ cmd: 'npm', shell: true });
    expect(installSpawnSpec('pnpm', 'win32')).toEqual({ cmd: 'pnpm', shell: true });
  });

  test('linux → shell:false, cmd is the pm name', () => {
    expect(installSpawnSpec('bun', 'linux')).toEqual({ cmd: 'bun', shell: false });
    expect(installSpawnSpec('npm', 'linux')).toEqual({ cmd: 'npm', shell: false });
  });
});

describe('installSpawnCall', () => {
  test('win32 → one command line for the shell and no argument array', () => {
    expect(installSpawnCall('npm', 'win32')).toEqual({ cmd: 'npm install', args: [], shell: true });
    expect(installSpawnCall('pnpm', 'win32')).toEqual({
      cmd: 'pnpm install',
      args: [],
      shell: true,
    });
  });

  test('linux → the pm name with an argument array and no shell', () => {
    expect(installSpawnCall('bun', 'linux')).toEqual({
      cmd: 'bun',
      args: ['install'],
      shell: false,
    });
  });
});

describe('scaffoldApp', () => {
  test('scaffolds the blank template with token replacement', async () => {
    const base = await tmp();
    const target = join(base, 'my-app');
    const r = await scaffoldApp({
      name: 'my-app',
      template: 'blank',
      targetDir: target,
      skipInstall: true,
      templatesDir: TEMPLATES_DIR,
      flareVersion: '^1.2.3',
    });

    expect(r.targetDir).toBe(target);
    expect(r.template).toBe('blank');
    expect(r.installed).toBe(false);

    const pkgRaw = await readFile(join(target, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw);
    expect(pkg.name).toBe('my-app');
    expect(pkg.dependencies['@flare-engine/engine']).toBe('^1.2.3');
    expect(pkgRaw).not.toContain('{{FLARE_VERSION}}');

    const readme = await readFile(join(target, 'README.md'), 'utf8');
    expect(readme).toContain('# my-app');
    expect(readme).toContain('`blank` template');
    expect(readme).not.toContain('{{APP_NAME}}');
    expect(readme).not.toContain('{{TEMPLATE_ID}}');

    const app = await readFile(join(target, 'src', 'App.tsx'), 'utf8');
    expect(app.length).toBeGreaterThan(0);
  });

  test('uses live package version when flareVersion is omitted', async () => {
    const base = await tmp();
    const target = join(base, 'live-version');
    await scaffoldApp({
      name: 'live-version',
      template: 'blank',
      targetDir: target,
      skipInstall: true,
      templatesDir: TEMPLATES_DIR,
    });
    const pkg = JSON.parse(await readFile(join(target, 'package.json'), 'utf8'));
    expect(pkg.dependencies['@flare-engine/engine']).toBe(`^${version}`);
  });

  test('rejects an injection-y app name', async () => {
    const base = await tmp();
    await expect(
      scaffoldApp({
        name: 'bad name; rm -rf',
        template: 'blank',
        targetDir: join(base, 'x'),
        skipInstall: true,
        templatesDir: TEMPLATES_DIR,
      }),
    ).rejects.toThrow(/invalid app name/);
  });

  async function scaffoldTemplate(id: TemplateId): Promise<{ app: string; flareDeps: string[] }> {
    const target = join(await tmp(), id);
    const r = await scaffoldApp({
      name: id,
      template: id,
      targetDir: target,
      skipInstall: true,
      templatesDir: TEMPLATES_DIR,
    });
    expect(r.template).toBe(id);
    const pkg = JSON.parse(await readFile(join(target, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    return {
      app: await readFile(join(target, 'src', 'App.tsx'), 'utf8'),
      flareDeps: Object.keys(pkg.dependencies)
        .filter((name) => name.startsWith('@flare-engine/'))
        .sort(),
    };
  }

  test('scaffolds the topdown template with its engine dependencies', async () => {
    const { app, flareDeps } = await scaffoldTemplate('topdown');
    expect(flareDeps).toEqual([
      '@flare-engine/engine',
      '@flare-engine/physics',
      '@flare-engine/react',
      '@flare-engine/tilemap',
    ]);
    expect(app).toContain('camera.follow');
    expect(app).toContain('TilemapRenderer');
  });

  test('scaffolds the shmup template with its engine dependencies', async () => {
    const { app, flareDeps } = await scaffoldTemplate('shmup');
    expect(flareDeps).toEqual([
      '@flare-engine/ecs',
      '@flare-engine/engine',
      '@flare-engine/react',
      '@flare-engine/render',
    ]);
    expect(app).toContain('setupShmup');
    expect(app).toContain('anchorCameraTopLeft(ctx.camera, vw, vh)');
  });

  test('throws on unknown template', async () => {
    const base = await tmp();
    await expect(
      scaffoldApp({
        name: 'x',
        template: 'does-not-exist',
        targetDir: join(base, 'x'),
        skipInstall: true,
        templatesDir: TEMPLATES_DIR,
      }),
    ).rejects.toThrow(/unknown template/);
  });

  test('throws when target dir is non-empty', async () => {
    const base = await tmp();
    const target = join(base, 'existing');
    await scaffoldApp({
      name: 'existing',
      template: 'blank',
      targetDir: target,
      skipInstall: true,
      templatesDir: TEMPLATES_DIR,
    });
    await expect(
      scaffoldApp({
        name: 'existing',
        template: 'blank',
        targetDir: target,
        skipInstall: true,
        templatesDir: TEMPLATES_DIR,
      }),
    ).rejects.toThrow(/already exists/);
  });

  test('renames the packed gitignore to .gitignore', async () => {
    const base = await tmp();
    const target = join(base, 'with-dotfiles');
    await scaffoldApp({
      name: 'with-dotfiles',
      template: 'blank',
      targetDir: target,
      skipInstall: true,
      templatesDir: TEMPLATES_DIR,
    });
    const info = await stat(join(target, '.gitignore'));
    expect(info.isFile()).toBe(true);
    expect(existsSync(join(target, 'gitignore'))).toBe(false);
  });
});

describe('scaffoldApp token replacement', () => {
  // The token shape, not a bare `{{`: template sources legitimately contain
  // JSX such as `style={{ flex: 1 }}`.
  const TOKEN = /\{\{[A-Z0-9_]+\}\}/g;

  async function listFiles(dir: string): Promise<string[]> {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
  }

  for (const id of Object.keys(TEMPLATES)) {
    test(`${id}: no file in the scaffolded tree keeps a {{TOKEN}}`, async () => {
      const target = join(await tmp(), 'swept-app');
      await scaffoldApp({
        name: 'swept-app',
        template: id,
        targetDir: target,
        skipInstall: true,
        templatesDir: TEMPLATES_DIR,
        flareVersion: '^1.2.3',
      });

      const files = await listFiles(target);
      const leftovers: string[] = [];
      for (const file of files) {
        const found = (await readFile(file, 'utf8')).match(TOKEN);
        if (found) leftovers.push(`${relative(target, file)}: ${found.join(' ')}`);
      }

      expect(files).toContain(join(target, 'app.json'));
      expect(leftovers).toEqual([]);
    });

    test(`${id}: app.json takes the app name as expo.name and expo.slug`, async () => {
      const target = join(await tmp(), 'named-app');
      await scaffoldApp({
        name: 'named-app',
        template: id,
        targetDir: target,
        skipInstall: true,
        templatesDir: TEMPLATES_DIR,
      });

      const appJson = JSON.parse(await readFile(join(target, 'app.json'), 'utf8'));
      expect(appJson.expo.name).toBe('named-app');
      expect(appJson.expo.slug).toBe('named-app');
    });
  }
});

describe('scaffoldApp install step', () => {
  let restorePath: (() => void) | undefined;

  afterEach(() => {
    restorePath?.();
    restorePath = undefined;
  });

  test('runs `<pm> install` in the target dir and reports installed: true on exit 0', async () => {
    const target = join(await tmp(), 'installed-app');
    restorePath = useFakePackageManagers(['npm'], 0);

    const r = await scaffoldApp({
      name: 'installed-app',
      template: 'blank',
      targetDir: target,
      packageManager: 'npm',
      templatesDir: TEMPLATES_DIR,
    });

    expect(r.installed).toBe(true);
    expect(r.packageManager).toBe('npm');
    expect(readFakePmArgs(target)).toEqual(['install']);
  });

  test('a failed install names the exit code, the project folder and the command to finish', async () => {
    const target = join(await tmp(), 'failed-app');
    restorePath = useFakePackageManagers(['pnpm'], 3);

    await expect(
      scaffoldApp({
        name: 'failed-app',
        template: 'blank',
        targetDir: target,
        packageManager: 'pnpm',
        templatesDir: TEMPLATES_DIR,
      }),
    ).rejects.toThrow(
      `[flare-create] pnpm install exited with code 3. The project files are in ${target}: run \`pnpm install\` there to finish.`,
    );
    expect(readFakePmArgs(target)).toEqual(['install']);
    const pkg = JSON.parse(await readFile(join(target, 'package.json'), 'utf8'));
    expect(pkg.name).toBe('failed-app');
  });

  test('a package manager that is not on PATH is reported with the same way forward', async () => {
    const target = join(await tmp(), 'no-pm-app');
    restorePath = useFakePackageManagers([], 0);

    const err = await scaffoldApp({
      name: 'no-pm-app',
      template: 'blank',
      targetDir: target,
      packageManager: 'npm',
      templatesDir: TEMPLATES_DIR,
    }).catch((e: unknown) => e);

    if (!(err instanceof Error)) throw new Error('expected scaffoldApp to reject');
    // Windows runs the install through a shell, which starts, reports the missing command itself
    // and exits 1. Elsewhere the spawn itself fails and there is no exit code to report.
    expect(err.message).toStartWith(
      process.platform === 'win32'
        ? '[flare-create] npm install exited with code 1. '
        : '[flare-create] could not run npm (',
    );
    expect(err.message).toEndWith(
      `The project files are in ${target}: run \`npm install\` there to finish.`,
    );
  });
});
