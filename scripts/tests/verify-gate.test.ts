import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

// verify.sh runs for real in a throwaway repo. Only the gates are stubs: a `bun` first on PATH, and
// the two bash suites it calls by path.
const VERIFY = join(import.meta.dir, '..', '..', '.claude', 'hooks', 'verify.sh');

/** Claude Code cuts a Bash result at 30,000 characters by default. */
const TOOL_RESULT_LIMIT = 30_000;

// Every gate is a process, which on Windows outlasts the default 5 s.
setDefaultTimeout(60_000);

const BUN_STUB = `#!/usr/bin/env bash
if [ "$1" = "--version" ]; then echo 9.9.9; exit 0; fi
echo "$2" >> calls.log
echo "output of $2"
if [ "$2" = "\${FAIL_GATE:-}" ]; then cat failure.txt; exit 1; fi
`;

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

interface Run {
  status: number | null;
  output: string;
  lines: string[];
  /** The `bun run` scripts in the order they ran. */
  calls: string[];
  root: string;
}

function verify(scope: string, failure?: { gate: string; output: string }): Run {
  const root = mkdtempSync(join(tmpdir(), 'flare-verify-'));
  roots.push(root);
  for (const dir of ['.claude/hooks', 'scripts/runner', 'bin']) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  copyFileSync(VERIFY, join(root, '.claude/hooks/verify.sh'));
  const suite = '#!/usr/bin/env bash\necho "output of a bash suite"\n';
  writeFileSync(join(root, '.claude/hooks/pre-bash-guard.test.sh'), suite);
  writeFileSync(join(root, 'scripts/runner/loop.test.sh'), suite);
  writeFileSync(join(root, 'bin/bun'), BUN_STUB, { mode: 0o755 });
  writeFileSync(join(root, 'package.json'), '{ "packageManager": "bun@9.9.9" }\n');
  writeFileSync(join(root, 'calls.log'), '');
  writeFileSync(join(root, 'failure.txt'), failure?.output ?? '');
  spawnSync('git', ['init', '--quiet'], { cwd: root });

  const run = spawnSync('bash', ['.claude/hooks/verify.sh', scope], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}`,
      FAIL_GATE: failure?.gate ?? '',
    },
  });
  const output = `${run.stdout}${run.stderr}`;
  return {
    status: run.status,
    output,
    lines: output.split('\n').filter((line) => line.trim() !== ''),
    calls: readFileSync(join(root, 'calls.log'), 'utf8').split('\n').filter(Boolean),
    root,
  };
}

describe('verify.sh when every gate passes', () => {
  test('prints one line per gate and then that all are green', () => {
    const run = verify('engine');

    expect(run.status).toBe(0);
    expect(run.lines.at(-1)).toBe('all gates green');
    const gates = run.lines.slice(0, -1);
    expect(gates.filter((line) => !/^==> \S+ ok \(\d+s\)$/.test(line))).toEqual([]);
    // bun-pin and the two bash suites are gates without a `bun run`.
    expect(gates).toHaveLength(run.calls.length + 3);
  });

  test('builds before it tests, as ci.yml does', () => {
    const { calls } = verify('engine');

    expect(calls).toContain('build');
    expect(calls.indexOf('build')).toBeLessThan(calls.indexOf('test'));
  });

  test('tests a game scope without a build', () => {
    const run = verify('game');

    expect(run.status).toBe(0);
    expect(run.calls).toContain('test');
    expect(run.calls).not.toContain('build');
  });
});

describe('verify.sh when a gate fails', () => {
  const filler = (count: number, text: string) => `${`${text} ${'x'.repeat(400)}\n`.repeat(count)}`;

  test('names the gate before anything the gate printed', () => {
    const run = verify('engine', { gate: 'test', output: 'boom\n' });

    expect(run.status).toBe(1);
    const named = run.lines.indexOf('GATE FAILED: test');
    expect(named).toBeGreaterThan(-1);
    expect(named).toBeLessThan(run.lines.findIndex((line) => line.includes('boom')));
  });

  test('runs no gate after it', () => {
    const run = verify('engine', { gate: 'test', output: 'boom\n' });

    expect(run.calls.at(-1)).toBe('test');
    expect(run.output).not.toContain('all gates green');
  });

  test('shows a failing test from the middle of a long log within one tool result', () => {
    const run = verify('engine', {
      gate: 'test',
      output: [
        filler(2000, '@flare-engine/a:test: (pass) passes'),
        '@flare-engine/b:test: (fail) adds two numbers [1.00ms]\n',
        filler(2000, '@flare-engine/c:test: (pass) passes'),
        'the last line\n',
      ].join(''),
    });

    expect(run.output).toContain('(fail) adds two numbers');
    expect(run.output).toContain('the last line');
    expect(run.output.length).toBeLessThan(TOOL_RESULT_LIMIT);
  });

  test('is not misled by errors that passing tests print', () => {
    const run = verify('engine', {
      gate: 'test',
      output: [
        filler(200, 'error: printed by a test that passes'),
        '(fail) adds two numbers [1.00ms]\n',
        filler(200, '(pass) passes'),
      ].join(''),
    });

    expect(run.output).toContain('(fail) adds two numbers');
  });

  test('shows an error from the middle of a long log that has no failing test', () => {
    const run = verify('engine', {
      gate: 'build',
      output: `${filler(200, 'built')}error: Could not resolve "./gone.js"\n${filler(200, 'built')}`,
    });

    expect(run.output).toContain('error: Could not resolve "./gone.js"');
  });

  test('points at the whole log', () => {
    const body = filler(300, 'a line');
    const run = verify('engine', { gate: 'typecheck:tests', output: body });

    const path = run.output.match(/^full log: (\S+)$/m)?.[1];
    expect(path).toBeDefined();
    expect(readFileSync(join(run.root, path ?? ''), 'utf8')).toBe(
      `output of typecheck:tests\n${body}`,
    );
  });
});

test('verify.sh refuses an unknown scope with exit code 2', () => {
  const run = verify('everything');

  expect(run.status).toBe(2);
  expect(run.calls).toEqual([]);
});
