import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { classifyLine, isDetectorSource, isSensitivePath, redact } from '../scan-history.mjs';

// Fixtures are assembled at runtime so this file never contains a contiguous
// token-shaped string itself — the scanner would otherwise flag its own test.
const fakeNpmToken = `npm_${'A1b2C3d4E5'.repeat(3)}abcdef`;
const fakeGhToken = `ghp_${'Zz9Yy8Xx7W'.repeat(3)}abcdef`;
const fakePrivateKeyHeader = ['-----BEGIN RSA ', 'PRIVATE KEY', '-----'].join('');
const fakeApiKey = ['sk', 'Qq1Ww2Ee3R'.repeat(3)].join('-');

describe('classifyLine', () => {
  it('reports an npm token as a secret and redacts it', () => {
    const { secrets } = classifyLine(`//registry.npmjs.org/:_authToken=${fakeNpmToken}`);
    const categories = secrets.map((s) => s.category).sort();
    expect(categories).toEqual(['auth-token-literal', 'npm-token']);
    for (const s of secrets) expect(s.value).not.toContain(fakeNpmToken.slice(4, 20));
  });

  it('reports a GitHub token as a secret', () => {
    expect(classifyLine(`token: ${fakeGhToken}`).secrets.map((s) => s.category)).toEqual([
      'gh-token',
    ]);
  });

  it('redacts a GitHub token to its first four characters and its length', () => {
    expect(classifyLine(`token: ${fakeGhToken}`).secrets).toEqual([
      { category: 'gh-token', value: `ghp_…[${fakeGhToken.length} chars]` },
    ]);
  });

  it('reports a private key header as a secret and redacts it', () => {
    const r = classifyLine(fakePrivateKeyHeader);
    expect(r.secrets).toEqual([
      { category: 'private-key', value: `----…[${fakePrivateKeyHeader.length} chars]` },
    ]);
    expect(r.exposure).toEqual([]);
  });

  it('reports an API key as a secret and redacts it', () => {
    const r = classifyLine(`const key = "${fakeApiKey}";`);
    expect(r.secrets).toEqual([
      { category: 'api-key', value: `${fakeApiKey.slice(0, 4)}…[${fakeApiKey.length} chars]` },
    ]);
    expect(r.exposure).toEqual([]);
  });

  it('treats an env-var reference as exposure, not a secret', () => {
    const envRef = ['$', '{NPM_TOKEN}'].join('');
    const r = classifyLine(`//registry.npmjs.org/:_authToken=${envRef}`);
    expect(r.secrets).toEqual([]);
    expect(r.exposure).toContain('auth-token-ref');
  });

  it('treats a placeholder CI value as exposure, not a secret', () => {
    const r = classifyLine('TESTINGBOT_KEY=your-key-here');
    expect(r.secrets).toEqual([]);
    expect(r.exposure).toContain('ci-secret');
  });

  it('flags a literal CI secret assignment', () => {
    const r = classifyLine(`TESTINGBOT_SECRET=${'q7Rk2mWp9Lx4'.repeat(2)}`);
    expect(r.secrets.map((s) => s.category)).toEqual(['ci-secret-literal']);
  });

  it('inventories game vocabulary without calling it a secret', () => {
    const r = classifyLine('// Pan Tvardowski boss banter');
    expect(r.secrets).toEqual([]);
    expect(r.exposure).toEqual(['pt-vocab']);
  });

  it('returns nothing for an ordinary line', () => {
    expect(classifyLine('export const add = (a: number, b: number) => a + b;')).toEqual({
      secrets: [],
      exposure: [],
    });
  });
});

describe('isSensitivePath', () => {
  it('matches .npmrc and real .env files at any depth', () => {
    expect(isSensitivePath('.npmrc')).toBe(true);
    expect(isSensitivePath('apps/game/.npmrc')).toBe(true);
    expect(isSensitivePath('.env')).toBe(true);
    expect(isSensitivePath('apps/game/.env.local')).toBe(true);
  });

  it('ignores example and template env files', () => {
    expect(isSensitivePath('apps/bench-web/.env.testingbot.example')).toBe(false);
    expect(isSensitivePath('.env.example')).toBe(false);
    expect(isSensitivePath('.env.template')).toBe(false);
  });

  it('does not match look-alikes', () => {
    expect(isSensitivePath('docs/npmrc-notes.md')).toBe(false);
    expect(isSensitivePath('src/environment.ts')).toBe(false);
  });
});

describe('isDetectorSource', () => {
  it('recognises the detectors and their tests, nothing else', () => {
    expect(isDetectorSource('scripts/audit-tarballs.mjs')).toBe(true);
    expect(isDetectorSource('scripts/lib/leak-patterns.mjs')).toBe(true);
    expect(isDetectorSource('scripts/tests/scan-history.test.ts')).toBe(true);
    expect(isDetectorSource('scripts/check-perf.mjs')).toBe(false);
    expect(isDetectorSource('packages/core/src/index.ts')).toBe(false);
    expect(isDetectorSource('apps/x/scripts/audit-tarballs.mjs')).toBe(false);
  });
});

describe('redact', () => {
  it('keeps four characters and the length', () => {
    expect(redact('abcdefghij')).toBe('abcd…[10 chars]');
  });
});

// The script scans the repository it sits in, so the CLI runs from a copy placed inside a
// scratch repository: `scripts/` stays untracked there and only the fixture commit is scanned.
describe('CLI', () => {
  const SCRIPTS = join(import.meta.dir, '..');
  const scratch: string[] = [];

  afterAll(() => {
    for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
  });

  const scanRepo = (files: Record<string, string>, ...args: string[]) => {
    const repo = mkdtempSync(join(tmpdir(), 'scan-history-'));
    scratch.push(repo);
    const hooks = join(repo, 'no-hooks');
    mkdirSync(hooks);
    const git = (...gitArgs: string[]) => {
      const r = spawnSync(
        'git',
        [
          '-c',
          'user.name=test',
          '-c',
          'user.email=test@example.test',
          '-c',
          'commit.gpgsign=false',
          '-c',
          `core.hooksPath=${hooks}`,
          ...gitArgs,
        ],
        { cwd: repo, encoding: 'utf8' },
      );
      if (r.status !== 0) throw new Error(`git ${gitArgs.join(' ')} failed: ${r.stderr}`);
    };
    git('init', '-q', '-b', 'main');
    for (const [path, body] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), body);
    }
    git('add', '--', ...Object.keys(files));
    git('commit', '-q', '-m', 'fixture');
    mkdirSync(join(repo, 'scripts', 'lib'), { recursive: true });
    cpSync(join(SCRIPTS, 'scan-history.mjs'), join(repo, 'scripts', 'scan-history.mjs'));
    cpSync(
      join(SCRIPTS, 'lib', 'leak-patterns.mjs'),
      join(repo, 'scripts', 'lib', 'leak-patterns.mjs'),
    );
    const r = spawnSync(process.execPath, [join(repo, 'scripts', 'scan-history.mjs'), ...args], {
      cwd: repo,
      encoding: 'utf8',
    });
    const reportPath = join(repo, 'docs', 'plans', '_local', 'f4-history-scan.md');
    return {
      code: r.status,
      out: `${r.stdout}${r.stderr}`,
      report: () => readFileSync(reportPath, 'utf8'),
    };
  };

  describe('a committed private key', () => {
    let run: ReturnType<typeof scanRepo>;
    beforeAll(() => {
      run = scanRepo({ 'config/deploy.pem': `${fakePrivateKeyHeader}\nMIIB\n` });
    });

    it('exits 1', () => {
      expect(run.out).toContain('secret hits: 1 ·');
      expect(run.code).toBe(1);
    });

    it('lists the hit under the path it was added in, redacted', () => {
      const row = run
        .report()
        .split('\n')
        .find((line) => line.startsWith('| private-key |'));
      expect(row).toContain('| config/deploy.pem |');
      expect(row).toContain(`\`----…[${fakePrivateKeyHeader.length} chars]\``);
      expect(run.report()).not.toContain(fakePrivateKeyHeader);
    });
  });

  describe('a history with no secret', () => {
    let run: ReturnType<typeof scanRepo>;
    beforeAll(() => {
      run = scanRepo({
        'src/add.ts': 'export const add = (a: number, b: number) => a + b;\n',
        // A token shape inside a detector's own tests is expected, and is not a secret.
        'scripts/tests/planted.test.ts': `const planted = "${fakeApiKey}";\n`,
        'notes.md': 'tvardowski\n\nok\n',
      });
    });

    it('exits 0', () => {
      expect(run.out).toContain('secret hits: 0 ·');
      expect(run.code).toBe(0);
    });

    it('routes a token shape in a detector source away from the secret hits', () => {
      expect(run.out).toContain('detector self-references: 1 ·');
      expect(run.report()).toContain('- api-key · ');
      expect(run.report()).toContain('· `scripts/tests/planted.test.ts` ·');
    });

    it('counts exposure per category against the path of the file', () => {
      expect(run.report()).toContain('| pt-vocab | 1 | `notes.md` (1) |');
    });

    it('scans added lines of five characters or more, and no diff header', () => {
      // One line each from src/add.ts and planted.test.ts, plus `tvardowski`. The blank line and
      // `ok` in notes.md are too short to hold a secret, and `+++ b/...` is a header.
      expect(run.out).toContain('1 commits, 3 added lines ·');
    });
  });

  it('exits 2 when --since has no revision', () => {
    const run = scanRepo({ 'src/add.ts': 'export const one = 1;\n' }, '--since');
    expect(run.code).toBe(2);
    expect(run.out).toContain('--since needs a revision');
  });
});
