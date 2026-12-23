import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  findPrivateChangesetEntries,
  findUncovered,
  readPendingChangesets,
  readPrivatePackageNames,
  readPublishablePackages,
} from '../check-changeset.mjs';

// A throwaway repo root: one public package, one private package, one private app.
let root: string;

const writePackage = (dir: string, json: Record<string, unknown>): void => {
  mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, dir, 'package.json'), JSON.stringify(json));
};

const writeChangeset = (file: string, frontmatter: string, body = 'Some change.'): void => {
  writeFileSync(join(root, '.changeset', file), `---\n${frontmatter}\n---\n\n${body}\n`);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'check-changeset-'));
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ workspaces: ['packages/*', 'benchmarks', 'apps/*'] }),
  );
  writePackage('packages/math', { name: '@flare-engine/math', version: '0.4.19' });
  writePackage('packages/ui-fx', { name: '@flare-engine/ui-fx', version: '0.4.19', private: true });
  writePackage('benchmarks', { name: '@flare-engine/benchmarks', private: true });
  writePackage('apps/bench-web', { name: '@flare-engine-apps/bench-web', private: true });
  mkdirSync(join(root, '.changeset'));
  writeFileSync(join(root, '.changeset', 'README.md'), "'@flare-engine/ui-fx': patch\n");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('readPrivatePackageNames', () => {
  it('lists private packages across every workspace, and no public one', () => {
    expect(readPrivatePackageNames(root)).toEqual(
      new Set(['@flare-engine/ui-fx', '@flare-engine/benchmarks', '@flare-engine-apps/bench-web']),
    );
  });
});

describe('readPendingChangesets', () => {
  it('reads quoted and unquoted names from the frontmatter only, skipping README.md', () => {
    writeChangeset('a.md', `'@flare-engine/math': patch\n"@flare-engine/ui-fx": patch`);
    writeChangeset('b.md', '@flare-engine/math: patch');
    expect(readPendingChangesets(root)).toEqual([
      { file: 'a.md', packages: ['@flare-engine/math', '@flare-engine/ui-fx'] },
      { file: 'b.md', packages: ['@flare-engine/math'] },
    ]);
  });

  it('ignores a body line shaped like a frontmatter entry', () => {
    writeChangeset(
      'prose.md',
      "'@flare-engine/math': patch",
      "'@flare-engine/ecs': mentioned in prose\n@flare-engine/scene: also prose",
    );
    expect(readPendingChangesets(root)).toEqual([
      { file: 'prose.md', packages: ['@flare-engine/math'] },
    ]);
  });

  it('an empty changeset names nothing', () => {
    writeFileSync(join(root, '.changeset', 'empty.md'), '---\n---\n');
    expect(readPendingChangesets(root)).toEqual([{ file: 'empty.md', packages: [] }]);
  });
});

describe('findPrivateChangesetEntries — a private package needs no changeset', () => {
  it('refuses a changeset naming a private package, naming the file and the package', () => {
    writeChangeset('quiet-pool.md', "'@flare-engine/ui-fx': patch");
    expect(findPrivateChangesetEntries(root)).toEqual([
      { file: 'quiet-pool.md', name: '@flare-engine/ui-fx' },
    ]);
  });

  it('passes a changeset naming only a public package', () => {
    writeChangeset('fast-lerp.md', "'@flare-engine/math': patch");
    expect(findPrivateChangesetEntries(root)).toEqual([]);
  });

  it('refuses the private entry of a mixed changeset', () => {
    writeChangeset('mixed.md', `'@flare-engine/math': patch\n'@flare-engine/ui-fx': patch`);
    expect(findPrivateChangesetEntries(root)).toEqual([
      { file: 'mixed.md', name: '@flare-engine/ui-fx' },
    ]);
  });

  it('passes once the package drops "private": true', () => {
    writePackage('packages/ui-fx', { name: '@flare-engine/ui-fx', version: '0.4.19' });
    writeChangeset('go-public.md', "'@flare-engine/ui-fx': patch");
    expect(findPrivateChangesetEntries(root)).toEqual([]);
  });

  it('passes with no pending changeset', () => {
    expect(findPrivateChangesetEntries(root)).toEqual([]);
  });

  it('passes with no .changeset directory', () => {
    rmSync(join(root, '.changeset'), { recursive: true });
    expect(findPrivateChangesetEntries(root)).toEqual([]);
  });
});

describe('readPublishablePackages', () => {
  it('keys public @flare-engine packages by short name, skipping private ones', () => {
    writePackage('packages/ecs', { name: '@flare-engine/ecs', version: '0.4.18' });
    writePackage('packages/stray', { name: 'unscoped-stray', version: '1.0.0' });
    mkdirSync(join(root, 'packages', 'no-manifest'));
    expect(readPublishablePackages(root)).toEqual({
      math: { name: '@flare-engine/math', version: '0.4.19' },
      ecs: { name: '@flare-engine/ecs', version: '0.4.18' },
    });
  });

  it('skips the ignored benchmarks package even when it is public', () => {
    writePackage('packages/benchmarks', { name: '@flare-engine/benchmarks', version: '0.4.19' });
    expect(readPublishablePackages(root)).toEqual({
      math: { name: '@flare-engine/math', version: '0.4.19' },
    });
  });
});

describe('findUncovered — changed publishable src needs a changeset or a version bump', () => {
  const PKGS = {
    math: { name: '@flare-engine/math', version: '0.4.19' },
    ecs: { name: '@flare-engine/ecs', version: '0.4.19' },
  };
  const released = (versions: Record<string, string>) => (short: string) => versions[short] ?? null;
  const AT_TAG = released({ math: '0.4.19', ecs: '0.4.19' });

  it('reports a changed package with no changeset whose version still equals its tag', () => {
    expect(
      findUncovered({
        changedFiles: ['packages/math/src/vec2.ts'],
        pkgs: PKGS,
        pendingChangesets: [],
        releasedVersion: AT_TAG,
      }),
    ).toEqual({ changedPkgs: ['math'], uncovered: ['math'] });
  });

  it('a pending changeset naming the package covers it, and only it', () => {
    expect(
      findUncovered({
        changedFiles: ['packages/math/src/vec2.ts', 'packages/ecs/src/world.ts'],
        pkgs: PKGS,
        pendingChangesets: [{ packages: ['@flare-engine/math'] }],
        releasedVersion: AT_TAG,
      }),
    ).toEqual({ changedPkgs: ['math', 'ecs'], uncovered: ['ecs'] });
  });

  it('an empty changeset names no package, so it covers none', () => {
    expect(
      findUncovered({
        changedFiles: ['packages/math/src/vec2.ts'],
        pkgs: PKGS,
        pendingChangesets: [{ packages: [] }],
        releasedVersion: AT_TAG,
      }),
    ).toEqual({ changedPkgs: ['math'], uncovered: ['math'] });
  });

  it('a changeset naming the bare short name, without the scope, does not cover', () => {
    expect(
      findUncovered({
        changedFiles: ['packages/math/src/vec2.ts'],
        pkgs: PKGS,
        pendingChangesets: [{ packages: ['math'] }],
        releasedVersion: AT_TAG,
      }).uncovered,
    ).toEqual(['math']);
  });

  it('exempts a package whose version is already ahead of its release tag', () => {
    expect(
      findUncovered({
        changedFiles: ['packages/math/src/vec2.ts'],
        pkgs: PKGS,
        pendingChangesets: [],
        releasedVersion: released({ math: '0.4.18' }),
      }),
    ).toEqual({ changedPkgs: ['math'], uncovered: [] });
  });

  it('exempts a package that has never been released', () => {
    expect(
      findUncovered({
        changedFiles: ['packages/math/src/vec2.ts'],
        pkgs: PKGS,
        pendingChangesets: [],
        releasedVersion: released({}),
      }),
    ).toEqual({ changedPkgs: ['math'], uncovered: [] });
  });

  it('counts only packages/<pkg>/src/ paths of a publishable package', () => {
    expect(
      findUncovered({
        changedFiles: [
          'packages/math/tests/vec2.test.ts',
          'packages/math/package.json',
          'packages/math/README.md',
          'packages/ui-fx/src/index.ts',
          'apps/bench-web/packages/math/src/index.ts',
          'scripts/packages/math/src/x.ts',
          '',
        ],
        pkgs: PKGS,
        pendingChangesets: [],
        releasedVersion: AT_TAG,
      }),
    ).toEqual({ changedPkgs: [], uncovered: [] });
  });

  it('a private package, absent from the publishable set read off disk, is never uncovered', () => {
    expect(
      findUncovered({
        changedFiles: ['packages/ui-fx/src/index.ts', 'packages/math/src/vec2.ts'],
        pkgs: readPublishablePackages(root),
        pendingChangesets: [],
        releasedVersion: released({ math: '0.4.19', 'ui-fx': '0.4.19' }),
      }),
    ).toEqual({ changedPkgs: ['math'], uncovered: ['math'] });
  });

  it('lists each package once and sorts the uncovered names', () => {
    expect(
      findUncovered({
        changedFiles: [
          'packages/math/src/vec2.ts',
          'packages/ecs/src/world.ts',
          'packages/math/src/mat3.ts',
        ],
        pkgs: PKGS,
        pendingChangesets: [],
        releasedVersion: AT_TAG,
      }),
    ).toEqual({ changedPkgs: ['math', 'ecs'], uncovered: ['ecs', 'math'] });
  });
});

describe('the CLI, run from a copy inside a throwaway git repo', () => {
  const git = (...args: string[]): void => {
    execFileSync(
      'git',
      [
        '-c',
        'user.name=test',
        '-c',
        'user.email=test@example.test',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'tag.gpgsign=false',
        '-c',
        `core.hooksPath=${join(root, 'no-hooks')}`,
        ...args,
      ],
      { cwd: root, encoding: 'utf8' },
    );
  };

  // The script resolves its repo root from its own location, so it runs from a copy.
  const run = (extraEnv: Record<string, string> = {}) => {
    const script = join(root, 'scripts', 'check-changeset.mjs');
    const { CHECK_CHANGESET_ALLOW_NO_TAGS: _dropped, ...inherited } = process.env;
    const r = spawnSync(process.execPath, [script], {
      cwd: root,
      encoding: 'utf8',
      env: { ...inherited, ...extraEnv },
    });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  };

  const writeSrc = (pkg: string, body: string): void => {
    mkdirSync(join(root, 'packages', pkg, 'src'), { recursive: true });
    writeFileSync(join(root, 'packages', pkg, 'src', 'index.ts'), body);
  };

  beforeEach(() => {
    mkdirSync(join(root, 'scripts'));
    copyFileSync(
      join(import.meta.dir, '..', 'check-changeset.mjs'),
      join(root, 'scripts', 'check-changeset.mjs'),
    );
    writeSrc('math', 'export const a = 1;\n');
    writeSrc('ui-fx', 'export const b = 1;\n');
    git('init', '-q', '-b', 'main');
    git('add', '-A');
    git('commit', '-q', '-m', 'release');
  });

  it('exits 1 when the repo has no release tag, naming the cause and the fix', () => {
    writeSrc('math', 'export const a = 2;\n');
    expect(run()).toEqual({
      status: 1,
      stdout: '',
      stderr:
        '\ncheck-changeset: FAILED — no release tag matches @flare-engine/*@*.\n' +
        '\nThe check needs full history and tags to find the last release. Likely cause: tags were' +
        '\nnot fetched (a shallow clone), or git cannot run here. Fix: `git fetch --tags --unshallow`,' +
        '\nor `fetch-depth: 0` on actions/checkout. For a repo with no release yet, set' +
        '\nCHECK_CHANGESET_ALLOW_NO_TAGS=1.\n\n',
    });
  });

  it('skips with exit 0 on no release tag only when CHECK_CHANGESET_ALLOW_NO_TAGS=1', () => {
    writeSrc('math', 'export const a = 2;\n');
    expect(run({ CHECK_CHANGESET_ALLOW_NO_TAGS: '1' })).toEqual({
      status: 0,
      stdout:
        'check-changeset: no release tags yet — skipping (CHECK_CHANGESET_ALLOW_NO_TAGS=1).\n',
      stderr: '',
    });
    expect(run({ CHECK_CHANGESET_ALLOW_NO_TAGS: '0' }).status).toBe(1);
    expect(run({ CHECK_CHANGESET_ALLOW_NO_TAGS: '' }).status).toBe(1);
  });

  it('still refuses a private-package changeset when the opt-in is set', () => {
    writeChangeset('quiet-pool.md', "'@flare-engine/ui-fx': patch");
    const r = run({ CHECK_CHANGESET_ALLOW_NO_TAGS: '1' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('a changeset names a private package');
  });

  it('exits 1 when the newest tag resolves to no commit, opt-in or not', () => {
    // A tag on a tree: it matches the pattern, but there is no commit to diff against.
    git('tag', '@flare-engine/math@0.4.19', 'HEAD^{tree}');
    writeSrc('math', 'export const a = 2;\n');
    const expected = {
      status: 1,
      stdout: '',
      stderr:
        '\ncheck-changeset: FAILED — cannot resolve @flare-engine/math@0.4.19 to a commit.\n' +
        '\nThe check needs full history and tags to find the last release. Likely cause: a shallow' +
        '\nclone that fetched the tag without its commit. Fix: `git fetch --tags --unshallow`, or' +
        '\n`fetch-depth: 0` on actions/checkout.\n\n',
    };
    expect(run()).toEqual(expected);
    expect(run({ CHECK_CHANGESET_ALLOW_NO_TAGS: '1' })).toEqual(expected);
  });

  it('exits 1 naming the package when tagged src changed with no changeset', () => {
    git('tag', '@flare-engine/math@0.4.19');
    writeSrc('math', 'export const a = 2;\n');
    expect(run()).toEqual({
      status: 1,
      stdout: '',
      stderr:
        '\ncheck-changeset: FAILED — publishable src changed with no changeset:\n' +
        '  @flare-engine/math  — add one with `bunx changeset`\n' +
        '\nA src change needs a changeset that names its package, even when nothing a consumer' +
        '\nsees changed. An empty changeset (`bunx changeset --empty`) names no package and' +
        '\ncovers none.\n\n',
    });
  });

  it('still exits 1 when the only changeset is an empty one, and says it covers nothing', () => {
    git('tag', '@flare-engine/math@0.4.19');
    writeSrc('math', 'export const a = 2;\n');
    writeFileSync(join(root, '.changeset', 'empty.md'), '---\n---\n');
    const { status, stderr } = run();
    expect(status).toBe(1);
    expect(stderr).toContain('  @flare-engine/math  — add one with `bunx changeset`\n');
    expect(stderr).toContain('An empty changeset (`bunx changeset --empty`) names no package');
  });

  it('exits 0 once a changeset names the changed package', () => {
    git('tag', '@flare-engine/math@0.4.19');
    writeSrc('math', 'export const a = 2;\n');
    writeChangeset('fast-lerp.md', "'@flare-engine/math': patch");
    expect(run()).toEqual({
      status: 0,
      stdout: 'check-changeset: OK — 1 changed package(s), all covered.\n',
      stderr: '',
    });
  });

  it('exits 0 when only a private package changed since the tag', () => {
    git('tag', '@flare-engine/math@0.4.19');
    writeSrc('ui-fx', 'export const b = 2;\n');
    expect(run()).toEqual({
      status: 0,
      stdout: 'check-changeset: no publishable src changed since last release — OK.\n',
      stderr: '',
    });
  });
});
