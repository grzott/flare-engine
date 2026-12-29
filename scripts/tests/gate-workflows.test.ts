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
const agentJobs = readdirSync(dir)
  .filter((name) => /\.ya?ml$/.test(name))
  .flatMap((name) => {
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
