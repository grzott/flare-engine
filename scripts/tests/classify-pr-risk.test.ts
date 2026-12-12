import { afterAll, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ChangedFile, ClassifyInput, RiskPolicy, RiskVerdict } from '../classify-pr-risk.mjs';
import { classifyPrRisk, collectInput, isMajorBump } from '../classify-pr-risk.mjs';

const livePolicy: RiskPolicy = JSON.parse(
  readFileSync(join(import.meta.dir, '..', '..', '.github', 'risk-policy.json'), 'utf8'),
);

// The mechanism tests run on this fixture, so an edit to the live policy cannot break or
// satisfy them. What the live policy holds is pinned by the table at the end of this file.
const policy: RiskPolicy = {
  heldGlobs: ['**/.claude/**', '**/CLAUDE.md'],
  manifestGlobs: ['**/package.json', 'bun.lock'],
  dependencyBots: ['dependabot[bot]'],
  exportScopeGlobs: ['packages/*/src/**'],
};

function file(
  path: string,
  status: ChangedFile['status'],
  added: string[] = [],
  removed: string[] = [],
): ChangedFile {
  return { path, status, added, removed };
}

function input(overrides: Partial<ClassifyInput>): ClassifyInput {
  return {
    files: [],
    changesetLevels: [],
    depChanges: [],
    manifestFieldChanges: [],
    labels: [],
    author: 'flare-bot',
    ...overrides,
  };
}

describe('classifyPrRisk — manifests and agent rules', () => {
  it('holds a nested CLAUDE.md, which agents load as rules', () => {
    const verdict = classifyPrRisk(input({ files: [file('packages/x/CLAUDE.md', 'A')] }), policy);
    expect(verdict.reasons).toContain('held path packages/x/CLAUDE.md');
  });

  it('holds any package manifest change by the agent bot', () => {
    const verdict = classifyPrRisk(
      input({ files: [file('packages/cli/package.json', 'M')] }),
      policy,
    );
    expect(verdict.reasons).toContain('manifest change packages/cli/package.json');
  });

  it('holds a lockfile change by the agent bot', () => {
    const verdict = classifyPrRisk(input({ files: [file('bun.lock', 'M')] }), policy);
    expect(verdict.reasons).toContain('manifest change bun.lock');
  });

  it('lets a dependabot minor bump through', () => {
    const verdict = classifyPrRisk(
      input({
        author: 'dependabot[bot]',
        files: [file('package.json', 'M'), file('bun.lock', 'M')],
        depChanges: [{ manifest: 'package.json', name: 'turbo', from: '^2.9.6', to: '^2.11.10' }],
      }),
      policy,
    );
    expect(verdict).toEqual({ risk: 'auto', reasons: [] });
  });

  it('holds a dependency that dependabot adds', () => {
    const verdict = classifyPrRisk(
      input({
        author: 'dependabot[bot]',
        depChanges: [{ manifest: 'package.json', name: 'left-pad', from: null, to: '^1.3.0' }],
      }),
      policy,
    );
    expect(verdict.reasons).toContain('adds dependency left-pad');
  });

  it('holds a non-dependency manifest field change even from dependabot', () => {
    const verdict = classifyPrRisk(
      input({ author: 'dependabot[bot]', manifestFieldChanges: ['packages/cli/package.json'] }),
      policy,
    );
    expect(verdict.reasons).toContain('manifest fields changed in packages/cli/package.json');
  });
});

describe('classifyPrRisk', () => {
  it('auto for a src fix with no export line', () => {
    const verdict = classifyPrRisk(
      input({ files: [file('packages/math/src/vec2.ts', 'M', ['  return a * t;'])] }),
      policy,
    );
    expect(verdict).toEqual({ risk: 'auto', reasons: [] });
  });

  it('held when a file is deleted', () => {
    const verdict = classifyPrRisk(input({ files: [file('packages/x/src/a.ts', 'D')] }), policy);
    expect(verdict.risk).toBe('held');
    expect(verdict.reasons).toContain('deletes packages/x/src/a.ts');
  });

  it('held when a rename removes a path', () => {
    const verdict = classifyPrRisk(input({ files: [file('packages/x/src/a.ts', 'R')] }), policy);
    expect(verdict.risk).toBe('held');
    expect(verdict.reasons).toContain('renames packages/x/src/a.ts');
  });

  it('held for a held path', () => {
    const verdict = classifyPrRisk(
      input({ files: [file('.claude/hooks/pre-bash-guard.sh', 'M')] }),
      policy,
    );
    expect(verdict.risk).toBe('held');
    expect(verdict.reasons).toContain('held path .claude/hooks/pre-bash-guard.sh');
  });

  it('held when an export line changes in package src', () => {
    const verdict = classifyPrRisk(
      input({
        files: [
          file('packages/math/src/vec2.ts', 'M', [
            'export function lerp(a: number, b: number, t: number): number {',
          ]),
        ],
      }),
      policy,
    );
    expect(verdict.risk).toBe('held');
    expect(verdict.reasons.some((r) => r.startsWith('export change'))).toBe(true);
  });

  it('held when an export line is removed from a file that stays', () => {
    const verdict = classifyPrRisk(
      input({
        files: [
          file('packages/math/src/vec2.ts', 'M', [], ['export const EPSILON = 1e-6;']),
          file('packages/math/src/mat3.ts', 'M', [], ['  const det = a * d - b * c;']),
        ],
      }),
      policy,
    );
    expect(verdict).toEqual({
      risk: 'held',
      reasons: ['export change in packages/math/src/vec2.ts'],
    });
  });

  it('auto when export text changes outside src scope', () => {
    const verdict = classifyPrRisk(
      input({ files: [file('docs/recipes/x.md', 'M', ['export const a = 1'])] }),
      policy,
    );
    expect(verdict).toEqual({ risk: 'auto', reasons: [] });
  });

  it('interface member change without export stays auto (reviewer must catch)', () => {
    const verdict = classifyPrRisk(
      input({ files: [file('packages/ecs/src/query.ts', 'M', ['  readonly mask: Int32Array;'])] }),
      policy,
    );
    expect(verdict.risk).toBe('auto');
  });

  it('held for a minor changeset', () => {
    const verdict = classifyPrRisk(input({ changesetLevels: ['patch', 'minor'] }), policy);
    expect(verdict.risk).toBe('held');
    expect(verdict.reasons).toContain('changeset level minor');
  });

  it('held for a major dependency bump', () => {
    const verdict = classifyPrRisk(
      input({
        depChanges: [
          { manifest: 'packages/cli/package.json', name: 'sharp', from: '^0.34.5', to: '^0.35.5' },
        ],
      }),
      policy,
    );
    expect(verdict.risk).toBe('held');
    expect(verdict.reasons).toContain('major bump sharp ^0.34.5 -> ^0.35.5');
  });

  it('held when a dependency is removed, even by dependabot', () => {
    const verdict = classifyPrRisk(
      input({
        author: 'dependabot[bot]',
        depChanges: [
          { manifest: 'packages/cli/package.json', name: 'sharp', from: '^0.34.5', to: null },
        ],
      }),
      policy,
    );
    expect(verdict).toEqual({ risk: 'held', reasons: ['removes dependency sharp'] });
  });

  it('held stays held when the risk:held label is present', () => {
    const verdict = classifyPrRisk(input({ labels: ['risk:held'] }), policy);
    expect(verdict.risk).toBe('held');
    expect(verdict.reasons).toContain('risk:held label');
  });
});

describe('collectInput — a real diff between two commits', () => {
  const root = mkdtempSync(join(tmpdir(), 'classify-pr-risk-'));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const git = (...args: string[]) =>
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
        'core.autocrlf=false',
        '-c',
        `core.hooksPath=${join(root, 'no-hooks')}`,
        ...args,
      ],
      { cwd: repo, encoding: 'utf8' },
    ).trim();
  const write = (path: string, body: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), body);
  };
  const manifest = (fields: Record<string, unknown>) => `${JSON.stringify(fields, null, 2)}\n`;

  const MOVED = ['export const one = 1;', 'export const two = 2;', 'export const three = 3;'];

  git('init', '-q', '-b', 'main');
  write('packages/a/src/old.ts', `${MOVED.join('\n')}\n`);
  write('packages/a/src/gone.ts', 'export const gone = 0;\n');
  write('packages/a/src/kept.ts', 'export const kept = 1;\nconst inner = 2;\n');
  write(
    'packages/a/package.json',
    manifest({
      name: 'a',
      scripts: { build: 'tsc' },
      dependencies: { bumped: '^1.2.0', removed: '^3.0.0', steady: '^5.0.0' },
    }),
  );
  write(
    'packages/b/package.json',
    manifest({ name: 'b', scripts: { build: 'tsc' }, peerDependencies: { react: '^18.0.0' } }),
  );
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  const base = git('rev-parse', 'HEAD');

  git('mv', 'packages/a/src/old.ts', 'packages/a/src/new.ts');
  git('rm', '-q', 'packages/a/src/gone.ts');
  write('packages/a/src/kept.ts', 'export const kept = 1;\nconst inner = 3;\n');
  write(
    'packages/a/package.json',
    manifest({
      name: 'a',
      scripts: { build: 'tsup' },
      dependencies: { bumped: '^2.0.0', steady: '^5.0.0' },
      devDependencies: { added: '^0.1.0' },
    }),
  );
  write(
    'packages/b/package.json',
    manifest({ name: 'b', scripts: { build: 'tsc' }, peerDependencies: { react: '^19.0.0' } }),
  );
  write('.changeset/lf.md', "---\n'a': minor\n---\n\nnot frontmatter: major\n");
  write('.changeset/crlf.md', "---\r\n'a': minor\r\n'b': patch\r\n---\r\n\r\nbody\r\n");
  write('.changeset/README.md', "---\n'a': major\n---\n");
  git('add', '-A');
  git('commit', '-q', '-m', 'head');
  const head = git('rev-parse', 'HEAD');

  // collectInput reads the repository in the working directory, as it does in CI.
  const cwd = process.cwd();
  process.chdir(repo);
  let collected: ClassifyInput;
  try {
    collected = collectInput(base, head, ['risk:auto'], undefined);
  } finally {
    process.chdir(cwd);
  }
  const fileAt = (path: string) => collected.files.filter((f) => f.path === path);

  it('reports a rename as the old path renamed plus the new path added in full', () => {
    expect(fileAt('packages/a/src/old.ts')).toEqual([
      { path: 'packages/a/src/old.ts', status: 'R', added: [], removed: [] },
    ]);
    expect(fileAt('packages/a/src/new.ts')).toEqual([
      { path: 'packages/a/src/new.ts', status: 'A', added: MOVED, removed: [] },
    ]);
  });

  it('reports a deletion without lines and a modification with both sides', () => {
    expect(fileAt('packages/a/src/gone.ts')).toEqual([
      { path: 'packages/a/src/gone.ts', status: 'D', added: [], removed: [] },
    ]);
    expect(fileAt('packages/a/src/kept.ts')).toEqual([
      {
        path: 'packages/a/src/kept.ts',
        status: 'M',
        added: ['const inner = 3;'],
        removed: ['const inner = 2;'],
      },
    ]);
  });

  it('lists every changed path once', () => {
    expect(collected.files.map((f) => `${f.status} ${f.path}`).sort()).toEqual([
      'A .changeset/README.md',
      'A .changeset/crlf.md',
      'A .changeset/lf.md',
      'A packages/a/src/new.ts',
      'D packages/a/src/gone.ts',
      'M packages/a/package.json',
      'M packages/a/src/kept.ts',
      'M packages/b/package.json',
      'R packages/a/src/old.ts',
    ]);
  });

  it('reads changeset levels from LF and CRLF frontmatter only, skipping the README', () => {
    expect([...collected.changesetLevels].sort()).toEqual(['minor', 'minor', 'patch']);
  });

  it('diffs each dependency map: an addition, a bump and a removal', () => {
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    expect([...collected.depChanges].sort(byName)).toEqual([
      { manifest: 'packages/a/package.json', name: 'added', from: null, to: '^0.1.0' },
      { manifest: 'packages/a/package.json', name: 'bumped', from: '^1.2.0', to: '^2.0.0' },
      { manifest: 'packages/b/package.json', name: 'react', from: '^18.0.0', to: '^19.0.0' },
      { manifest: 'packages/a/package.json', name: 'removed', from: '^3.0.0', to: null },
    ]);
  });

  it('flags only the manifest whose non-dependency fields changed', () => {
    expect(collected.manifestFieldChanges).toEqual(['packages/a/package.json']);
  });

  it('passes labels through and defaults a missing author to the empty string', () => {
    expect(collected.labels).toEqual(['risk:auto']);
    expect(collected.author).toBe('');
  });

  it('classifies to held with a reason from each parsed class', () => {
    const { risk, reasons } = classifyPrRisk(collected, policy);
    expect(risk).toBe('held');
    expect(reasons).toEqual(
      expect.arrayContaining([
        'renames packages/a/src/old.ts',
        'deletes packages/a/src/gone.ts',
        'export change in packages/a/src/new.ts',
        'changeset level minor',
        'adds dependency added',
        'removes dependency removed',
        'major bump bumped ^1.2.0 -> ^2.0.0',
        'major bump react ^18.0.0 -> ^19.0.0',
        'manifest fields changed in packages/a/package.json',
      ]),
    );
  });
});

describe('the live risk policy', () => {
  // One row per held glob, with a root and a nested path where the glob spans directories.
  const HELD: [glob: string, paths: string[]][] = [
    ['**/.claude/**', ['.claude/settings.json', 'packages/x/.claude/agents/a.md']],
    ['**/AGENTS.md', ['AGENTS.md', 'packages/x/AGENTS.md']],
    ['**/CLAUDE.md', ['CLAUDE.md', 'packages/x/CLAUDE.md']],
    ['.github/**', ['.github/risk-policy.json', '.github/workflows/ci.yml']],
    ['.husky/**', ['.husky/pre-commit']],
    ['docs/design/adr-*.md', ['docs/design/adr-0007-scaffolder-rename.md']],
    ['.changeset/config.json', ['.changeset/config.json']],
    ['LICENSE', ['LICENSE']],
    ['**/LICENSE', ['packages/x/LICENSE']],
    ['NOTICE', ['NOTICE']],
    ['**/NOTICE', ['packages/x/NOTICE']],
    ['TRADEMARK.md', ['TRADEMARK.md']],
    ['README.md', ['README.md']],
    ['SECURITY.md', ['SECURITY.md']],
    ['**/CHANGELOG.md', ['CHANGELOG.md', 'packages/x/CHANGELOG.md']],
    ['biome.json', ['biome.json']],
    ['tsconfig.json', ['tsconfig.json']],
    ['turbo.json', ['turbo.json']],
    ['.perf-baseline.json', ['.perf-baseline.json']],
    ['api/**', ['api/math.api.md', 'api/engine.headless.api.md']],
    ['scripts/check-*.mjs', ['scripts/check-deps-tiers.mjs']],
    ['scripts/classify-pr-risk.mjs', ['scripts/classify-pr-risk.mjs']],
    ['scripts/risk-gate.mjs', ['scripts/risk-gate.mjs']],
    ['scripts/audit-tarballs.mjs', ['scripts/audit-tarballs.mjs']],
    ['scripts/scan-history.mjs', ['scripts/scan-history.mjs']],
    ['scripts/runner/**', ['scripts/runner/loop.sh']],
  ];

  it.each(HELD.flatMap(([glob, paths]) => paths.map((path) => [path, glob])))(
    'holds %s (%s)',
    (path, glob) => {
      const change = input({ files: [file(path, 'M')] });
      const held: RiskVerdict = { risk: 'held', reasons: [`held path ${path}`] };
      expect(classifyPrRisk(change, livePolicy)).toEqual(held);
      // Globs overlap (`LICENSE` and `**/LICENSE`), so also show this row's glob holds it alone.
      expect(classifyPrRisk(change, { ...livePolicy, heldGlobs: [glob] })).toEqual(held);
    },
  );

  it('has a row above for every held glob, so a new glob cannot go unpinned', () => {
    expect(HELD.map(([glob]) => glob).sort()).toEqual([...livePolicy.heldGlobs].sort());
  });

  it.each([
    'packages/math/src/vec2.ts',
    'packages/math/tests/vec2.test.ts',
    'docs/design/architecture.md',
    'docs/plans/roadmap.md',
    'packages/x/README.md',
    'scripts/tests/check-deps-tiers.test.ts',
    'scripts/sync-labels.mjs',
  ])('leaves %s to the checks', (path) => {
    expect(classifyPrRisk(input({ files: [file(path, 'M')] }), livePolicy)).toEqual({
      risk: 'auto',
      reasons: [],
    });
  });
});

describe('isMajorBump', () => {
  it.each([
    ['^0.34.5', '^0.35.5', true],
    ['^1.2.0', '^1.3.0', false],
    ['^1.2.0', '^2.0.0', true],
    ['~57.0.0', '~58.0.0', true],
    ['0.4.5', '0.4.6', false],
    ['workspace:*', 'workspace:*', false],
    ['github:a/b', 'github:a/c', true],
  ])('%s -> %s is %p', (from, to, expected) => {
    expect(isMajorBump(from, to)).toBe(expected);
  });
});
