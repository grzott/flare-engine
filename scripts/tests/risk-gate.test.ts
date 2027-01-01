import { describe, expect, it } from 'bun:test';
import type { GateInput, PrCommit, Review } from '../risk-gate.mjs';
import { decideGate, gateMessage, readReviewVerdict } from '../risk-gate.mjs';

const HEAD = 'abc123';

function gate(overrides: Partial<GateInput>): GateInput {
  return {
    verdict: { risk: 'auto', reasons: [] },
    author: 'flare-bot',
    botLogin: 'flare-bot',
    ownerLogin: 'grzott',
    headSha: HEAD,
    reviews: [],
    reviewVerdict: 'pass',
    commits: [],
    labels: [],
    requestedReviewers: [],
    ...overrides,
  };
}

const held = { risk: 'held' as const, reasons: ['held path AGENTS.md'] };

// What GitHub reports for the one commit of a Dependabot PR, before and after a rebase by Dependabot.
function bump(overrides: Partial<PrCommit> = {}): PrCommit {
  return {
    sha: HEAD,
    author: 'dependabot[bot]',
    committer: 'web-flow',
    verified: true,
    ...overrides,
  };
}

function review(state: Review['state'], commitId = HEAD, user = 'grzott'): Review {
  return { user, state, commitId };
}

describe('decideGate', () => {
  it('auto bot PR with a passing review passes and adds risk:auto', () => {
    const d = decideGate(gate({}));
    expect(d.pass).toBe(true);
    expect(d.summary).toBe('auto: classifier and review passed');
    expect(d.labelsToAdd).toEqual(['risk:auto']);
    expect(d.requestOwnerReview).toBe(false);
  });

  it('auto PR without a review verdict fails closed', () => {
    const d = decideGate(gate({ reviewVerdict: null }));
    expect(d.pass).toBe(false);
    expect(d.summary).toContain('no review verdict');
  });

  it('auto PR whose review asks for changes fails', () => {
    const d = decideGate(gate({ reviewVerdict: 'changes' }));
    expect(d.pass).toBe(false);
    expect(d.summary).toContain('review requested changes');
  });

  it('a reviewer hold makes the PR held and requests the owner', () => {
    const d = decideGate(gate({ reviewVerdict: 'held' }));
    expect(d.risk).toBe('held');
    expect(d.pass).toBe(false);
    expect(d.reasons).toContain('reviewer: breaking or owner-only change');
    expect(d.requestOwnerReview).toBe(true);
  });

  it('held PR without approval fails and requests owner review', () => {
    const first = decideGate(gate({ verdict: held }));
    expect(first.pass).toBe(false);
    expect(first.requestOwnerReview).toBe(true);
  });

  it('held PR whose owner review is already requested fails without asking again', () => {
    const again = decideGate(gate({ verdict: held, requestedReviewers: ['grzott'] }));
    expect(again.pass).toBe(false);
    expect(again.requestOwnerReview).toBe(false);
  });

  it('owner approval of the head commit passes a held PR, even over a changes verdict', () => {
    const d = decideGate(
      gate({ verdict: held, reviewVerdict: 'changes', reviews: [review('APPROVED')] }),
    );
    expect(d.pass).toBe(true);
    expect(d.summary).toBe('approved by owner');
    expect(d.requestOwnerReview).toBe(false);
  });

  it('an approval of an older commit does not count', () => {
    expect(decideGate(gate({ verdict: held, reviews: [review('APPROVED', 'old')] })).pass).toBe(
      false,
    );
  });

  it('the latest owner review wins', () => {
    const d = decideGate(
      gate({ verdict: held, reviews: [review('APPROVED'), review('CHANGES_REQUESTED')] }),
    );
    expect(d.pass).toBe(false);
  });

  it.each(['COMMENTED', 'PENDING'] as const)(
    'an owner %s review after the approval does not withdraw it',
    (state) => {
      const d = decideGate(gate({ verdict: held, reviews: [review('APPROVED'), review(state)] }));
      expect(d.pass).toBe(true);
      expect(d.summary).toBe('approved by owner');
    },
  );

  it('a comment on the head commit does not revive an approval of an older one', () => {
    const d = decideGate(
      gate({ verdict: held, reviews: [review('APPROVED', 'old'), review('COMMENTED')] }),
    );
    expect(d.pass).toBe(false);
  });

  it('a dismissed review alone does not pass', () => {
    expect(decideGate(gate({ verdict: held, reviews: [review('DISMISSED')] })).pass).toBe(false);
  });

  it('a dismissal after an earlier approval withdraws it', () => {
    const d = decideGate(
      gate({ verdict: held, reviews: [review('APPROVED'), review('DISMISSED')] }),
    );
    expect(d.pass).toBe(false);
    expect(d.summary).toBe('held, waiting for the owner: held path AGENTS.md');
  });

  it('an approval by anyone but the owner does not count', () => {
    const d = decideGate(gate({ verdict: held, reviews: [review('APPROVED', HEAD, 'flare-bot')] }));
    expect(d.pass).toBe(false);
  });

  it('a PR not authored by the bot or dependabot is held', () => {
    const d = decideGate(gate({ author: 'someone' }));
    expect(d.pass).toBe(false);
    expect(d.reasons).toContain('not authored by the agent bot');
  });

  it('an owner-authored PR is held without a self-review request', () => {
    const d = decideGate(gate({ author: 'grzott' }));
    expect(d.pass).toBe(false);
    expect(d.requestOwnerReview).toBe(false);
  });

  it('dependabot needs no review verdict when the classifier says auto', () => {
    const d = decideGate(
      gate({ author: 'dependabot[bot]', reviewVerdict: null, commits: [bump()] }),
    );
    expect(d.pass).toBe(true);
    expect(d.reasons).toEqual([]);
  });

  it.each([
    ['by the owner', { author: 'grzott' }],
    ['by the agent bot', { author: 'flare-bot' }],
    ['by nobody GitHub knows', { author: '' }],
    ['committed by someone else', { committer: 'grzott' }],
    ['without a verified signature', { verified: false }],
  ])('holds a dependabot PR with a commit %s', (_, overrides) => {
    const d = decideGate(
      gate({
        author: 'dependabot[bot]',
        reviewVerdict: null,
        commits: [bump({ sha: 'first00000' }), bump(overrides)],
      }),
    );
    expect(d.pass).toBe(false);
    expect(d.risk).toBe('held');
    expect(d.reasons).toEqual(['commit abc123 is not a verified dependabot commit']);
    expect(d.requestOwnerReview).toBe(true);
  });

  it('holds a dependabot PR whose listed commits do not end at the judged head', () => {
    for (const commits of [[], [bump({ sha: 'other' })]]) {
      const d = decideGate(gate({ author: 'dependabot[bot]', reviewVerdict: null, commits }));
      expect(d.pass).toBe(false);
      expect(d.reasons).toEqual(['the commit list does not end at the head commit']);
    }
  });

  it('owner approval passes a dependabot PR with a commit by someone else', () => {
    const d = decideGate(
      gate({
        author: 'dependabot[bot]',
        reviewVerdict: null,
        commits: [bump({ author: 'grzott' })],
        reviews: [review('APPROVED')],
      }),
    );
    expect(d.pass).toBe(true);
    expect(d.summary).toBe('approved by owner');
  });

  it('does not judge the commits of a PR that dependabot did not open', () => {
    expect(decideGate(gate({ commits: [bump({ author: 'flare-bot' })] })).pass).toBe(true);
  });

  it('swaps a stale risk label and never re-adds a present one', () => {
    const swap = decideGate(gate({ verdict: held, labels: ['risk:auto'] }));
    expect(swap.labelsToAdd).toEqual(['risk:held']);
    expect(swap.labelsToRemove).toEqual(['risk:auto']);
    const steady = decideGate(gate({ labels: ['risk:auto'] }));
    expect(steady.labelsToAdd).toEqual([]);
    expect(steady.labelsToRemove).toEqual([]);
  });
});

describe('readReviewVerdict', () => {
  it.each(['pass', 'changes', 'held'] as const)('takes %s from the review job', (verdict) => {
    expect(readReviewVerdict(verdict)).toBe(verdict);
  });

  // An unset job output arrives as an empty string: the review was skipped or cancelled.
  it.each([undefined, '', 'PASS', 'pass\n', 'approved'])('reads %j as no verdict', (value) => {
    expect(readReviewVerdict(value)).toBeNull();
  });
});

describe('gateMessage', () => {
  it('names a held PR as waiting for the owner, not as broken', () => {
    const m = gateMessage(decideGate(gate({ verdict: held })));
    expect(m.title).toBe('Held: approve this PR to merge');
    expect(m.body).toContain('held path AGENTS.md');
  });

  it('sends an owner-authored PR to the bot lane, since its author cannot approve it', () => {
    const d = decideGate(gate({ author: 'grzott' }));
    expect(d.pass).toBe(false);
    expect(d.ownerAuthored).toBe(true);
    const m = gateMessage(d);
    expect(m.title).toBe('Owner-authored: reopen from the bot lane');
    expect(m.body).toContain('not authored by the agent bot');
  });

  it('gives the bot-lane title to an owner-authored PR on a held path too', () => {
    const m = gateMessage(decideGate(gate({ author: 'grzott', verdict: held })));
    expect(m.title).toBe('Owner-authored: reopen from the bot lane');
    expect(m.body).toContain('held path AGENTS.md');
  });

  it('names an owner-authored workflow change as an admin merge, not a bot-lane PR', () => {
    const workflow = {
      risk: 'held' as const,
      reasons: ['held path AGENTS.md', 'held path .github/workflows/ci.yml'],
    };
    const d = decideGate(gate({ author: 'grzott', verdict: workflow }));
    expect(d.pass).toBe(false);
    const m = gateMessage(d);
    expect(m.title).toBe('Owner-authored workflow change: merge as admin');
    expect(m.body).toContain('held path .github/workflows/ci.yml');
  });

  it('keeps the approve title for an author who is neither the owner nor the bot', () => {
    const d = decideGate(gate({ author: 'someone' }));
    expect(d.ownerAuthored).toBe(false);
    expect(gateMessage(d).title).toBe('Held: approve this PR to merge');
  });

  it('keeps the approve title for a bot PR that changes a workflow', () => {
    const workflow = { risk: 'held' as const, reasons: ['held path .github/workflows/ci.yml'] };
    const d = decideGate(gate({ verdict: workflow }));
    expect(d.ownerAuthored).toBe(false);
    expect(gateMessage(d).title).toBe('Held: approve this PR to merge');
  });

  it('names an auto PR blocked by its review as needing changes', () => {
    const m = gateMessage(decideGate(gate({ reviewVerdict: 'changes' })));
    expect(m.title).toBe('Blocked: the review asked for changes');
  });

  it('names a missing review verdict as still waiting for the review', () => {
    const m = gateMessage(decideGate(gate({ reviewVerdict: null })));
    expect(m.title).toBe('Waiting: no review verdict for this commit yet');
  });

  it('names a passing gate', () => {
    expect(gateMessage(decideGate(gate({}))).title).toBe(
      'Pass: auto: classifier and review passed',
    );
  });
});
