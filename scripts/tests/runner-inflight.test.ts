import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const CONTRACT = join(import.meta.dir, '..', 'runner', 'inflight.test.sh');

// The contract is a bash suite, like loop.test.sh. Running it from here puts it in `test:scripts`,
// which the local gate and ci both run. Its gh stub evaluates the probe's --jq filters with jq, so
// a machine without jq skips it; ci has jq. The suite spawns many processes, which on Windows
// outlasts the default 5 s test timeout.
test.skipIf(Bun.which('jq') === null)(
  'inflight.sh passes its bash contract suite',
  () => {
    const run = spawnSync('bash', [CONTRACT], { encoding: 'utf8' });
    expect(`${run.stdout}${run.stderr}`).toContain('OK  ');
    expect(run.status).toBe(0);
  },
  60_000,
);
