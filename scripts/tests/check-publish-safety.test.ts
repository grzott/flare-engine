import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  changesetIgnored,
  checkManifests,
  checkPublishSafety,
  type PublishManifest,
  workspaceManifests,
} from '../check-publish-safety.mjs';

const NONE: ReadonlySet<string> = new Set();

const publishable = (extra: PublishManifest = {}): PublishManifest => ({
  name: '@flare-engine/core',
  version: '0.4.19',
  exports: { '.': './dist/index.js' },
  ...extra,
});

describe('checkManifests', () => {
  it('passes a versioned manifest with concrete ranges and an entry point', () => {
    const manifest = publishable({ dependencies: { '@flare-engine/math': '^0.4.19' } });
    expect(checkManifests([manifest], NONE)).toEqual({ violations: [], publishCount: 1 });
  });

  it('refuses a workspace: range in dependencies', () => {
    const manifest = publishable({ dependencies: { '@flare-engine/math': 'workspace:*' } });
    expect(checkManifests([manifest], NONE)).toEqual({
      violations: [
        '@flare-engine/core: dependencies.@flare-engine/math = "workspace:*" — must be concretized to ^x.y.z before publish',
      ],
      publishCount: 1,
    });
  });

  it('refuses a workspace: range in every dependency field and every protocol form', () => {
    const manifest = publishable({
      dependencies: { a: 'workspace:*' },
      peerDependencies: { b: 'workspace:^' },
      optionalDependencies: { c: 'workspace:~' },
      devDependencies: { d: 'workspace:^1.2.3' },
    });
    expect(checkManifests([manifest], NONE).violations).toEqual([
      '@flare-engine/core: dependencies.a = "workspace:*" — must be concretized to ^x.y.z before publish',
      '@flare-engine/core: peerDependencies.b = "workspace:^" — must be concretized to ^x.y.z before publish',
      '@flare-engine/core: optionalDependencies.c = "workspace:~" — must be concretized to ^x.y.z before publish',
      '@flare-engine/core: devDependencies.d = "workspace:^1.2.3" — must be concretized to ^x.y.z before publish',
    ]);
  });

  it('refuses a missing version and the never-versioned 0.0.0', () => {
    const unversioned: PublishManifest = { name: '@flare-engine/a', main: './index.js' };
    const zero: PublishManifest = { name: '@flare-engine/b', version: '0.0.0', main: './index.js' };
    expect(checkManifests([unversioned, zero], NONE)).toEqual({
      violations: [
        '@flare-engine/a: version is "missing" — never versioned',
        '@flare-engine/b: version is "0.0.0" — never versioned',
      ],
      publishCount: 2,
    });
  });

  it('refuses a manifest with neither exports nor main, and accepts either', () => {
    const neither: PublishManifest = { name: '@flare-engine/a', version: '1.0.0' };
    const mainOnly: PublishManifest = { name: '@flare-engine/b', version: '1.0.0', main: './i.js' };
    expect(checkManifests([neither, mainOnly, publishable()], NONE)).toEqual({
      violations: ['@flare-engine/a: no "exports" or "main" — nothing for a consumer to import'],
      publishCount: 3,
    });
  });

  it('leaves a private package out of the publish set, workspace: ranges and all', () => {
    const app: PublishManifest = {
      name: '@flare-engine-apps/bench-web',
      private: true,
      dependencies: { '@flare-engine/core': 'workspace:*' },
    };
    expect(checkManifests([app], NONE)).toEqual({ violations: [], publishCount: 0 });
  });

  it('leaves a changeset-ignored package out of the publish set', () => {
    const bench: PublishManifest = {
      name: '@flare-engine/benchmarks',
      dependencies: { '@flare-engine/core': 'workspace:*' },
    };
    const ignored = new Set(['@flare-engine/benchmarks']);
    expect(checkManifests([bench], ignored)).toEqual({ violations: [], publishCount: 0 });
    expect(checkManifests([bench], NONE).publishCount).toBe(1);
  });

  it('refuses a private package one deleted line away from a public publish', () => {
    const armed = publishable({ private: true, publishConfig: { access: 'public' } });
    expect(checkManifests([armed], NONE)).toEqual({
      violations: [
        '@flare-engine/core is private with publishConfig.access:"public" — removing "private" would publish it publicly.',
      ],
      publishCount: 0,
    });
  });

  it('allows public publishConfig on a package that is not private', () => {
    const open = publishable({ publishConfig: { access: 'public' } });
    expect(checkManifests([open], NONE)).toEqual({ violations: [], publishCount: 1 });
  });

  it('skips a manifest with no name', () => {
    expect(checkManifests([{ version: '0.0.0' }], NONE)).toEqual({
      violations: [],
      publishCount: 0,
    });
  });
});

describe('checkPublishSafety over a repo root', () => {
  let root: string;

  const writeJson = (path: string, json: unknown): void => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(json));
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'check-publish-safety-'));
    writeJson('package.json', { workspaces: ['packages/*', 'benchmarks', 'apps/*', 'tools/*'] });
    writeJson('.changeset/config.json', { ignore: ['@flare-engine/benchmarks'] });
    writeJson('packages/math/package.json', {
      name: '@flare-engine/math',
      version: '0.4.19',
      main: './dist/index.js',
    });
    writeJson('packages/core/package.json', {
      name: '@flare-engine/core',
      version: '0.4.19',
      exports: { '.': './dist/index.js' },
      dependencies: { '@flare-engine/math': '^0.4.19' },
    });
    writeJson('benchmarks/package.json', {
      name: '@flare-engine/benchmarks',
      dependencies: { '@flare-engine/core': 'workspace:*' },
    });
    writeJson('apps/bench-web/package.json', {
      name: '@flare-engine-apps/bench-web',
      private: true,
      dependencies: { '@flare-engine/core': 'workspace:*' },
    });
    mkdirSync(join(root, 'packages', 'no-manifest'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('finds every workspace manifest, sorted within a glob, skipping absent ones', () => {
    expect(workspaceManifests(root)).toEqual([
      join(root, 'packages', 'core', 'package.json'),
      join(root, 'packages', 'math', 'package.json'),
      join(root, 'benchmarks', 'package.json'),
      join(root, 'apps', 'bench-web', 'package.json'),
    ]);
  });

  it('reads the changeset ignore list, and an empty set when there is no config', () => {
    expect([...changesetIgnored(root)]).toEqual(['@flare-engine/benchmarks']);
    rmSync(join(root, '.changeset'), { recursive: true });
    expect(changesetIgnored(root).size).toBe(0);
  });

  it('passes a root whose only workspace: ranges sit behind private or ignore', () => {
    expect(checkPublishSafety(root)).toEqual({ violations: [], publishCount: 2 });
  });

  it('refuses a workspace: range that concretize left in a publishable package', () => {
    writeJson('packages/core/package.json', {
      name: '@flare-engine/core',
      version: '0.4.19',
      exports: { '.': './dist/index.js' },
      dependencies: { '@flare-engine/math': 'workspace:^' },
    });
    expect(checkPublishSafety(root)).toEqual({
      violations: [
        '@flare-engine/core: dependencies.@flare-engine/math = "workspace:^" — must be concretized to ^x.y.z before publish',
      ],
      publishCount: 2,
    });
  });

  it('refuses an app that lost its private flag', () => {
    writeJson('apps/bench-web/package.json', {
      name: '@flare-engine-apps/bench-web',
      dependencies: { '@flare-engine/core': 'workspace:*' },
    });
    expect(checkPublishSafety(root)).toEqual({
      violations: [
        '@flare-engine-apps/bench-web: dependencies.@flare-engine/core = "workspace:*" — must be concretized to ^x.y.z before publish',
        '@flare-engine-apps/bench-web: version is "missing" — never versioned',
        '@flare-engine-apps/bench-web: no "exports" or "main" — nothing for a consumer to import',
      ],
      publishCount: 3,
    });
  });
});
