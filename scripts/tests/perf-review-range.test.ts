import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { reconcileReviews } from '../lib/perf-gate.mjs';
import { resolveBaseRef, reviewRange } from '../lib/perf-review-range.mjs';

const root = mkdtempSync(join(tmpdir(), 'perf-review-range-'));
const hooks = join(root, 'no-hooks');
mkdirSync(hooks);
afterAll(() => rmSync(root, { recursive: true, force: true }));

const REVIEW = { date: '2026-11-01', reason: 'flush split moves drawAtlas 1000 to 8 calls' };
const ZERO_SHA = '0000000000000000000000000000000000000000';

/**
 * The shape GitHub checks out for a pull request: a merge ref whose first
 * parent is `main` and whose second parent is the PR head.
 *
 *   A ── B (main: another PR's data-only baseline edit, no review) ── M
 *    \                                                               /
 *     P (this PR: shipped src, plus a baseline edit when asked) ────┘
 *
 * Returns the repo path and A, the stale `pull_request.base.sha`.
 */
function mergeRef(name: string, prEditsBaseline: boolean) {
  const { repo, git, write } = emptyRepo(name);

  write('.perf-baseline.json', baseline({}));
  write('packages/x/src/index.ts', 'export const x = 1;\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'A');
  const a = git('rev-parse', 'HEAD');

  git('switch', '-q', '-c', 'pr');
  write('packages/x/src/index.ts', 'export const x = 2;\n');
  if (prEditsBaseline) write('.perf-baseline.json', baseline({ counters: { draws: 8 } }));
  git('add', '-A');
  git('commit', '-q', '-m', 'P');

  git('switch', '-q', 'main');
  write('.perf-baseline.json', baseline({ freshness: { capturedAt: 'b' } }));
  git('add', '-A');
  git('commit', '-q', '-m', 'B');

  git('merge', '-q', '--no-ff', '-m', 'M', 'pr');
  return { repo, staleBase: a };
}

const baseline = (extra: Record<string, unknown>) =>
  `${JSON.stringify({ counters: {}, reviews: [REVIEW], ...extra }, null, 2)}\n`;

/** An initialised repository with no commits under the temp root, and its helpers. */
function emptyRepo(name: string) {
  const repo = join(root, name);
  mkdirSync(repo);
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
        `core.hooksPath=${hooks}`,
        ...args,
      ],
      { cwd: repo, encoding: 'utf8' },
    ).trim();
  const write = (path: string, body: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), body);
  };
  const commit = (message: string) => {
    git('add', '-A');
    git('commit', '-q', '-m', message);
  };
  git('init', '-q', '-b', 'main');
  return { repo, git, write, commit };
}

function guard(requested: string | undefined, repo: string) {
  const range = reviewRange(requested, repo);
  const head = JSON.parse(readFileSync(join(repo, '.perf-baseline.json'), 'utf8'));
  return { range, problems: reconcileReviews({ ...range, newReviews: head.reviews }) };
}

describe('the rubber-stamp guard on a pull request merge ref', () => {
  let repo: string;
  let staleBase: string;
  beforeAll(() => {
    ({ repo, staleBase } = mergeRef('src-only', false));
  });

  it('blames main’s baseline edit on a src-only PR when measured from the stale base.sha', () => {
    const { range, problems } = guard(staleBase, repo);
    expect(range.baselineTouched).toBe(true);
    expect(range.srcTouched).toBe(true);
    expect(problems).toEqual([
      '.perf-baseline.json changed alongside packages/*/src but added no new "reviews" entry — ' +
        'state what moved and why, dated.',
    ]);
  });

  it('sees only the PR’s own change when measured from the merge ref’s first parent', () => {
    const { range, problems } = guard('HEAD^1', repo);
    expect(range.baseRef).toBe('HEAD^1');
    expect(range.baselineTouched).toBe(false);
    expect(range.srcTouched).toBe(true);
    expect(problems).toEqual([]);
  });

  it('falls back to HEAD~1, the same first parent, when no base is given', () => {
    const { range, problems } = guard(undefined, repo);
    expect(range.baseRef).toBe('HEAD~1');
    expect(range.baselineTouched).toBe(false);
    expect(problems).toEqual([]);
  });
});

describe('the guard still bites from the first parent', () => {
  let repo: string;
  beforeAll(() => {
    ({ repo } = mergeRef('src-and-baseline', true));
  });

  it('fails a PR that edits the baseline beside src without a new review', () => {
    const { range, problems } = guard('HEAD^1', repo);
    expect(range.baselineTouched).toBe(true);
    expect(range.srcTouched).toBe(true);
    expect(range.oldReviews).toEqual([REVIEW]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('added no new "reviews" entry');
  });
});

describe('resolveBaseRef', () => {
  it('never asks git about an all-zero SHA, the base of a branch-creating push', () => {
    const asked: string[] = [];
    const everythingResolves = (...args: string[]) => {
      asked.push(args.at(-1) ?? '');
      return 'resolved';
    };
    expect(resolveBaseRef(ZERO_SHA, everythingResolves)).toBe('HEAD~1');
    expect(asked).toEqual(['HEAD~1^{commit}']);
  });

  it('keeps a requested ref that names a commit, trimmed', () => {
    expect(resolveBaseRef(' abc123\n', () => 'resolved')).toBe('abc123');
  });

  it('returns null when neither the requested ref nor HEAD~1 resolves', () => {
    expect(resolveBaseRef('abc123', () => '')).toBeNull();
  });
});

describe('reviewRange — the base it falls back to', () => {
  let repo: string;
  beforeAll(() => {
    ({ repo } = mergeRef('fallbacks', true));
  });

  it.each([
    ['an all-zero SHA', ZERO_SHA],
    ['a ref that does not resolve', 'nope'],
    ['a blank string', '  '],
  ])('measures from HEAD~1 for %s', (_label, requested) => {
    expect(reviewRange(requested, repo)).toEqual({
      baseRef: 'HEAD~1',
      baselineTouched: true,
      srcTouched: true,
      oldReviews: [REVIEW],
    });
  });
});

describe('reviewRange — a repository with one commit', () => {
  let repo: string;
  beforeAll(() => {
    const made = emptyRepo('single-commit');
    made.write('.perf-baseline.json', baseline({}));
    made.write('packages/x/src/index.ts', 'export const x = 1;\n');
    made.commit('A');
    repo = made.repo;
  });

  it('has no base, so the committed files are not a change', () => {
    expect(reviewRange(undefined, repo)).toEqual({
      baseRef: null,
      baselineTouched: false,
      srcTouched: false,
      oldReviews: [],
    });
  });

  it('has no base even when the one requested is the missing parent', () => {
    expect(reviewRange('HEAD~1', repo).baseRef).toBeNull();
  });
});

describe('reviewRange — the working tree counts', () => {
  /** Two commits whose range touches neither src nor the baseline: only the working tree can. */
  function cleanRepo(name: string) {
    const made = emptyRepo(name);
    made.write('.perf-baseline.json', baseline({}));
    made.write('packages/x/src/index.ts', 'export const x = 1;\n');
    made.write('docs/moved.ts', 'export const moved = 1;\n');
    made.commit('A');
    made.write('docs/notes.md', 'notes\n');
    made.commit('B');
    return made;
  }

  it('sees nothing in a clean tree whose last commit touched neither', () => {
    const { repo } = cleanRepo('clean');
    expect(reviewRange('HEAD~1', repo)).toEqual({
      baseRef: 'HEAD~1',
      baselineTouched: false,
      srcTouched: false,
      oldReviews: [],
    });
  });

  it('counts an unstaged edit to a tracked src file and to the baseline', () => {
    const { repo, write } = cleanRepo('unstaged');
    write('packages/x/src/index.ts', 'export const x = 2;\n');
    write('.perf-baseline.json', baseline({ counters: { draws: 8 } }));
    expect(reviewRange('HEAD~1', repo)).toEqual({
      baseRef: 'HEAD~1',
      baselineTouched: true,
      srcTouched: true,
      oldReviews: [REVIEW],
    });
  });

  it('counts a file in a brand-new untracked src directory', () => {
    const { repo, write } = cleanRepo('untracked');
    write('packages/foo/src/index.ts', 'export const foo = 1;\n');
    const range = reviewRange('HEAD~1', repo);
    expect(range.srcTouched).toBe(true);
    expect(range.baselineTouched).toBe(false);
  });

  it('counts a staged rename by its destination', () => {
    const { repo, git } = cleanRepo('renamed');
    git('mv', 'docs/moved.ts', 'packages/x/src/moved.ts');
    expect(reviewRange('HEAD~1', repo).srcTouched).toBe(true);
  });
});

describe('reviewRange — a baseline the change creates', () => {
  let repo: string;
  beforeAll(() => {
    const made = emptyRepo('baseline-created');
    made.write('packages/x/src/index.ts', 'export const x = 1;\n');
    made.commit('A');
    made.write('packages/x/src/index.ts', 'export const x = 2;\n');
    made.write('.perf-baseline.json', baseline({}));
    made.commit('P');
    repo = made.repo;
  });

  it('has no old reviews, so the entry it ships with counts as new', () => {
    const { range, problems } = guard('HEAD~1', repo);
    expect(range).toEqual({
      baseRef: 'HEAD~1',
      baselineTouched: true,
      srcTouched: true,
      oldReviews: [],
    });
    expect(problems).toEqual([]);
  });
});
