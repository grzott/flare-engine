import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { YAML } from 'bun';

type Step = { id?: string; uses?: string; run?: string; with?: Record<string, unknown> };
type Job = {
  if?: string;
  needs?: string | string[];
  permissions?: Record<string, string>;
  outputs?: Record<string, string>;
  env?: Record<string, string>;
  steps?: Step[];
};
type Workflow = { permissions?: Record<string, string>; jobs: Record<string, Job> };

const dir = join(import.meta.dir, '..', '..', '.github', 'workflows');
const load = (name: string) => YAML.parse(readFileSync(join(dir, name), 'utf8')) as Workflow;
// A GitHub expression, spelled so that it does not read as a template placeholder.
const expression = (body: string) => `$\{{ ${body} }}`;

const gate = load('gate.yml');
const workflowNames = readdirSync(dir).filter((name) => /\.ya?ml$/.test(name));
const agentJobs = workflowNames.flatMap((name) => {
  const workflow = load(name);
  return Object.entries(workflow.jobs)
    .filter(([, job]) =>
      job.steps?.some((s) => s.uses?.startsWith('anthropics/claude-code-action')),
    )
    .map(([id, job]) => ({
      name: `${name} ${id}`,
      // No block at either level means the repository default, which may write.
      permissions: job.permissions ?? workflow.permissions ?? { all: 'default' },
    }));
});

describe('the workflow token of a job that runs an agent', () => {
  it('is checked for the reviewer and the runner', () => {
    expect(agentJobs.map((job) => job.name).sort()).toEqual(['gate.yml review', 'runner.yml run']);
  });

  it('is read-only everywhere but in the review job, which posts its findings', () => {
    const writers = agentJobs
      .filter((job) => Object.values(job.permissions).some((level) => level !== 'read'))
      .map((job) => job.name);
    expect(writers).toEqual(['gate.yml review']);
  });
});

describe("the reviewer's verdict", () => {
  it('leaves the review job as an output of the step that checks it', () => {
    const review = gate.jobs.review;
    expect(review?.outputs?.verdict).toBe(expression('steps.verdict.outputs.verdict'));
    expect(review?.steps?.find((s) => s.id === 'verdict')?.run).toContain(
      'echo "verdict=$verdict" >> "$GITHUB_OUTPUT"',
    );
  });

  it('reaches risk-gate through that output', () => {
    const riskGate = gate.jobs['risk-gate'];
    expect(riskGate?.needs).toBe('review');
    expect(riskGate?.env?.REVIEW_VERDICT).toBe(expression('needs.review.outputs.verdict'));
  });

  it('is judged against the spec at the base commit, not the copy the PR may change', () => {
    const prompt = readFileSync(join(dir, '..', 'review-prompt.md'), 'utf8');
    expect(prompt).toContain('git show <base>:docs/design/api-specs.md');
  });
});

it('gate-review re-runs the gate for reviews by the owner only', () => {
  expect(load('gate-review.yml').jobs['rerun-risk-gate']?.if).toContain(
    "github.event.review.user.login == 'grzott'",
  );
});

describe('the perf freshness check', () => {
  it('is no step of the release workflow, where a stale capture would hold back the version PR', () => {
    const steps = Object.values(load('release.yml').jobs).flatMap((job) => job.steps ?? []);
    expect(steps.some((step) => step.run === 'bun run check:perf')).toBe(true);
    expect(steps.filter((step) => step.run?.includes('perf-freshness'))).toEqual([]);
  });

  it('stops the script that publishes before it reaches changeset publish', () => {
    const { scripts } = JSON.parse(
      readFileSync(join(import.meta.dir, '..', '..', 'package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };
    const release = scripts.release ?? '';
    const commands = release.split(' && ');
    expect(release).not.toMatch(/[;|]/);
    expect(commands).toContain('bun run check:perf-freshness');
    expect(commands.at(-1)).toBe('changeset publish');
  });

  it('covers the publish, because the changesets step runs that script', () => {
    const step = load('release.yml').jobs.release?.steps?.find((s) => s.id === 'changesets');
    expect(step?.with?.publish).toBe('bun run release');
  });
});

const publishJobs = workflowNames.flatMap((name) => {
  const workflow = load(name);
  return Object.entries(workflow.jobs)
    .filter(([, job]) => {
      const permissions = job.permissions ?? workflow.permissions;
      return String(permissions) === 'write-all' || permissions?.['id-token'] === 'write';
    })
    .map(([id, job]) => ({ name: `${name} ${id}`, job }));
});
const runs = (job: Job | undefined) => (job?.steps ?? []).flatMap((step) => step.run ?? []);

// These cases read the steps of the workflow file and nothing behind them. The publish script,
// `bun run release`, builds the packages and runs its own checks before `changeset publish`
// (see 'the perf freshness check' above); they stay in the publish job and are not looked at here.
describe('the job that may ask npm for a publish token', () => {
  const release = load('release.yml').jobs;

  it('is the release job of release.yml, and no other job', () => {
    expect(publishJobs.map((job) => job.name)).toEqual(['release.yml release']);
  });

  it('has no lint, typecheck, test or check step of its own', () => {
    const checks = publishJobs.flatMap(({ job }) =>
      runs(job).filter((run) => /\b(lint|typecheck|test|check:)/.test(run)),
    );
    expect(checks).toEqual([]);
    expect(runs(release.release)).not.toContain('bun run build');
  });

  it('starts only after a read-only job has run them', () => {
    expect(release.release?.needs).toBe('verify');
    expect(release.verify?.if).toBe(release.release?.if as string);
    expect(release.verify?.permissions).toEqual({ contents: 'read' });
    expect(runs(release.verify)).toEqual([
      'bun install --frozen-lockfile',
      'bun run lint',
      'bun run typecheck',
      'bun run build',
      'bun run test',
      'bun run check:exports',
      'bun run check:exported-types',
      'bun run check:nodenext',
      'bun run check:perf',
      'bun run check:perf-bytes',
    ]);
  });

  it('shares no secret and no saved checkout token with that job', () => {
    expect(release.verify).toBeDefined();
    expect(JSON.stringify(release.verify)).not.toContain('secrets.');
    for (const job of [release.verify, release.release]) {
      const checkout = job?.steps?.find((step) => step.uses?.startsWith('actions/checkout@'));
      expect(checkout?.with).toEqual({ 'fetch-depth': 0, 'persist-credentials': false });
    }
  });
});

describe('an action from outside actions/*', () => {
  const uses = workflowNames.flatMap((name) =>
    readFileSync(join(dir, name), 'utf8')
      .split(/\r?\n/)
      .flatMap((line) => {
        const match = /^\s*(?:-\s+)?uses:\s*(\S+)\s*(.*)$/.exec(line);
        return match ? [{ name, action: match[1] ?? '', comment: match[2] ?? '' }] : [];
      }),
  );
  const thirdParty = uses.filter(
    ({ action }) => !action.startsWith('actions/') && !action.startsWith('./'),
  );

  it('is found by reading the lines, for every step that uses one', () => {
    const steps = workflowNames.flatMap((name) =>
      Object.values(load(name).jobs).flatMap((job) =>
        (job.steps ?? []).flatMap((step) => step.uses ?? []),
      ),
    );
    expect(uses.map(({ action }) => action).sort()).toEqual(steps.sort());
    expect(thirdParty.length).toBeGreaterThan(0);
  });

  it('is pinned to a full commit id, with the version in a comment', () => {
    const loose = thirdParty
      .filter(
        ({ action, comment }) =>
          !/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(action) || !/^# v\d+\.\d+\.\d+$/.test(comment),
      )
      .map(({ name, action, comment }) => `${name}: ${action} ${comment}`.trim());
    expect(loose).toEqual([]);
  });
});

describe('Dependabot', () => {
  type Entry = { 'package-ecosystem': string; cooldown?: { 'default-days'?: number } };
  const { updates } = YAML.parse(readFileSync(join(dir, '..', 'dependabot.yml'), 'utf8')) as {
    updates: Entry[];
  };

  it('offers a new version of a package or an action only after seven days', () => {
    expect(
      updates.map((entry) => [entry['package-ecosystem'], entry.cooldown?.['default-days']]),
    ).toEqual([
      ['bun', 7],
      ['github-actions', 7],
    ]);
  });
});
