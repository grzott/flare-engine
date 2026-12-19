/**
 * The two server-rendered apps of the end-to-end run: a Next.js app router app (`next/`) and an
 * Astro site whose React components are islands (`astro/`).
 *
 * They use ui-fx as an app does, from its package: the built `dist`, the exports map and the
 * `'use client'` of its entries are part of what is tested. So `prepareServerApps` builds ui-fx and
 * its workspace dependencies, packs them, and installs the tarballs with the frameworks in a
 * directory of its own under the OS temp directory. `package.json` here is that install's manifest.
 * It is no workspace member, so the repository's lockfile holds neither framework.
 *
 * The install leaves out every optional peer of ui-fx. An app that plays only live presets has
 * none, and has to build all the same.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT, workspaceClosure } from '../../../../scripts/lib/pack.mjs';
import { linkToTarballs, registryResolutions } from '../../../../scripts/scaffold-e2e.mjs';

/** @typedef {'next' | 'astro'} ServerApp */
/** @typedef {'production' | 'development'} ServerMode */
/** @typedef {{ app: ServerApp, mode: ServerMode, url: string, stop(): void }} RunningApp */

const HERE = dirname(fileURLToPath(import.meta.url));
const UI_FX = '@flare-engine/ui-fx';
const START_TIMEOUT_MS = 90_000;
const COMMAND_TIMEOUT_MS = 10 * 60 * 1000;

const ENV = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', ASTRO_TELEMETRY_DISABLED: '1' };

const CLI = {
  next: join('node_modules', 'next', 'dist', 'bin', 'next'),
  astro: join('node_modules', 'astro', 'bin', 'astro.mjs'),
};

/** @type {Record<ServerApp, string[]>} */
const BUILD = { next: ['build', 'next'], astro: ['build', '--root', 'astro'] };

/** @type {Record<ServerApp, Record<ServerMode, (port: string) => string[]>>} */
const SERVE = {
  next: {
    production: (port) => ['start', 'next', '-H', '127.0.0.1', '-p', port],
    development: (port) => ['dev', 'next', '-H', '127.0.0.1', '-p', port],
  },
  astro: {
    production: (port) => ['preview', '--root', 'astro', '--host', '127.0.0.1', '--port', port],
    development: (port) => ['dev', '--root', 'astro', '--host', '127.0.0.1', '--port', port],
  },
};

/** `bun pm pack` the package in `dir` into `dest`, and give the tarball's name. */
function pack(dir, dest) {
  const before = new Set(readdirSync(dest));
  execFileSync('bun', ['pm', 'pack', '--ignore-scripts', '--quiet', '--destination', dest], {
    cwd: dir,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const made = readdirSync(dest).filter((file) => !before.has(file));
  if (made.length !== 1) throw new Error(`packing ${dir} made ${made.length} files`);
  return made[0];
}

/** Run `command` in `cwd` to its end, and throw with the end of its output when it fails. */
function finish(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: ENV, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk) => {
        output += chunk;
      });
    }
    const timer = setTimeout(() => stopTree(child), COMMAND_TIMEOUT_MS);
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(output);
      else reject(new Error(`${args.join(' ')} exited with ${code}\n${output.slice(-4000)}`));
    });
  });
}

/** Stop `child` with the processes it started: `next dev` serves from one of its own. */
function stopTree(child) {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  child.kill();
}

/** @returns {Promise<string>} */
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(String(typeof address === 'object' ? address?.port : address)));
    });
  });
}

/**
 * Build and pack ui-fx, install the apps in a new directory, and build both.
 *
 * @param {readonly ServerApp[]} apps
 * @returns {Promise<{ dir: string, remove(): void }>}
 */
export async function prepareServerApps(apps) {
  const dir = mkdtempSync(join(tmpdir(), 'ui-fx-ssr-'));
  const remove = () =>
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  try {
    await finish('bun', ['run', 'build', `--filter=${UI_FX}`], REPO_ROOT);

    const tarballDir = join(dir, 'tarballs');
    mkdirSync(tarballDir);
    const tarballs = new Map();
    const closure = workspaceClosure([UI_FX]);
    for (const packageDir of closure.dirs) {
      const path = join(REPO_ROOT, 'packages', packageDir);
      const { name } = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'));
      tarballs.set(name, pack(path, tarballDir));
    }

    for (const source of ['shared', ...apps]) {
      cpSync(join(HERE, source), join(dir, source), { recursive: true });
    }
    const manifest = JSON.parse(readFileSync(join(HERE, 'package.json'), 'utf8'));
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify(linkToTarballs(manifest, tarballs, './tarballs'), null, 2),
    );
    await finish('bun', ['install'], dir);
    const published = registryResolutions(readFileSync(join(dir, 'bun.lock'), 'utf8'));
    if (published.length > 0) {
      throw new Error(`installed from the registry, not from this tree: ${published.join(', ')}`);
    }

    await Promise.all(apps.map((app) => finish('node', [CLI[app], ...BUILD[app]], dir)));
    return { dir, remove };
  } catch (error) {
    remove();
    throw error;
  }
}

/**
 * Serve `app` from `dir`, and resolve once it answers.
 *
 * @param {string} dir
 * @param {ServerApp} app
 * @param {ServerMode} mode
 * @returns {Promise<RunningApp>}
 */
export async function serveApp(dir, app, mode) {
  const port = await freePort();
  const child = spawn('node', [CLI[app], ...SERVE[app][mode](port)], {
    cwd: dir,
    env: ENV,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => {
      output = (output + chunk).slice(-4000);
    });
  }
  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline && child.exitCode === null) {
    const answered = await fetch(url).then(
      (response) => response.ok,
      () => false,
    );
    if (answered) return { app, mode, url, stop: () => stopTree(child) };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  stopTree(child);
  throw new Error(`the ${mode} server of the ${app} app did not answer\n${output}`);
}
