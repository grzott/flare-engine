#!/usr/bin/env bun
/**
 * risk-gate — the one merge gate for agent PRs. It combines three inputs and
 * exits 0 (pass) or 1 (blocked); the job's own check run is what the `main`
 * ruleset requires, pinned to the GitHub Actions app so no personal token can
 * forge it:
 *
 *   1. the classify-pr-risk verdict (scripts run from the PR's BASE commit, so a
 *      PR cannot weaken the rules that judge it);
 *   2. the agent reviewer's verdict, which gate.yml passes in from the `review` job of the
 *      same run (`REVIEW_VERDICT`); comments are never read, since other jobs can post them;
 *   3. the owner's approval of the current head commit.
 *
 * Auto PRs pass on a `pass` review; held PRs pass only on the owner's approval,
 * which also overrides a reviewer's `changes`. A Dependabot PR needs no reviewer while
 * every commit in it is Dependabot's own, signed by GitHub, and it changes only manifests
 * and the lockfile; anything else in it is held.
 * Labels and the owner review request are notification only — the gate never
 * reads a label, so removing one changes nothing.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { classifyPrRisk, collectInput } from './classify-pr-risk.mjs';

const DEPENDENCY_BOT = 'dependabot[bot]';
// GitHub makes and signs Dependabot's commits, so this is their committer, also after a rebase.
const DEPENDENCY_BOT_COMMITTER = 'web-flow';
const REVIEW_VERDICTS = ['pass', 'changes', 'held'];
const WORKFLOW_REASON = 'held path .github/workflows/';

export function readReviewVerdict(value) {
  return REVIEW_VERDICTS.includes(value) ? value : null;
}

/** Why the commits of a Dependabot PR are not all Dependabot's own; empty when they are. */
function foreignCommitReasons(commits, headSha) {
  const reasons = commits
    .filter(
      (c) => c.author !== DEPENDENCY_BOT || c.committer !== DEPENDENCY_BOT_COMMITTER || !c.verified,
    )
    .map((c) => `commit ${c.sha.slice(0, 8)} is not a verified dependabot commit`);
  // The list is read when the gate runs, and the branch may have moved since the run started.
  if (commits.at(-1)?.sha !== headSha) {
    reasons.push('the commit list does not end at the head commit');
  }
  return reasons;
}

// A blocked gate is a red check either way; the title is what tells "waiting for you" apart
// from "something is wrong".
export function gateMessage(decision) {
  if (decision.pass) return { title: `Pass: ${decision.summary}`, body: decision.summary };
  if (decision.risk === 'held') {
    const body = decision.reasons.join('; ');
    // GitHub lets nobody approve their own PR, so "approve this PR" is the wrong advice for the
    // owner's. Its way to green is a PR opened by the bot; a workflow file is the one change the
    // bot cannot push.
    if (decision.ownerAuthored) {
      return decision.reasons.some((reason) => reason.startsWith(WORKFLOW_REASON))
        ? { title: 'Owner-authored workflow change: merge as admin', body }
        : { title: 'Owner-authored: reopen from the bot lane', body };
    }
    return { title: 'Held: approve this PR to merge', body };
  }
  if (decision.summary === 'review requested changes') {
    return { title: 'Blocked: the review asked for changes', body: decision.summary };
  }
  return { title: `Waiting: ${decision.summary}`, body: decision.summary };
}

export function decideGate(input) {
  const reasons = [...input.verdict.reasons];
  const isDependabot = input.author === DEPENDENCY_BOT;
  if (input.author !== input.botLogin && !isDependabot)
    reasons.push('not authored by the agent bot');
  if (isDependabot) reasons.push(...foreignCommitReasons(input.commits, input.headSha));
  if (input.reviewVerdict === 'held') reasons.push('reviewer: breaking or owner-only change');
  const risk = reasons.length > 0 ? 'held' : 'auto';

  const ownerReviews = input.reviews.filter(
    (r) => r.user === input.ownerLogin && r.state !== 'COMMENTED' && r.state !== 'PENDING',
  );
  const latest = ownerReviews.at(-1);
  const ownerApproved = latest?.state === 'APPROVED' && latest.commitId === input.headSha;
  const reviewOk = isDependabot || input.reviewVerdict === 'pass';

  let pass = false;
  let summary;
  if (ownerApproved) {
    pass = true;
    summary = 'approved by owner';
  } else if (risk === 'held') {
    summary = `held, waiting for the owner: ${reasons.join('; ')}`;
  } else if (reviewOk) {
    pass = true;
    summary = 'auto: classifier and review passed';
  } else if (input.reviewVerdict === 'changes') {
    summary = 'review requested changes';
  } else {
    summary = 'no review verdict for this commit yet';
  }

  const wanted = `risk:${risk}`;
  const stale = risk === 'held' ? 'risk:auto' : 'risk:held';
  return {
    risk,
    reasons,
    pass,
    summary,
    labelsToAdd: input.labels.includes(wanted) ? [] : [wanted],
    labelsToRemove: input.labels.includes(stale) ? [stale] : [],
    ownerAuthored: input.author === input.ownerLogin,
    requestOwnerReview:
      !pass &&
      risk === 'held' &&
      input.author !== input.ownerLogin &&
      !input.requestedReviewers.includes(input.ownerLogin),
  };
}

function gh(args) {
  return execFileSync('gh', ['api', ...args], { encoding: 'utf8' });
}

function lines(text) {
  return text.split('\n').filter(Boolean);
}

if (import.meta.main) {
  const env = process.env;
  const repo = env.GITHUB_REPOSITORY;
  const pr = env.PR;
  const headSha = env.HEAD_SHA;
  const ownerLogin = env.OWNER_LOGIN ?? 'grzott';
  if (!repo || !pr || !env.BASE_SHA || !headSha || !env.AUTHOR || !env.BOT_LOGIN) {
    console.error(
      'risk-gate: GITHUB_REPOSITORY, PR, BASE_SHA, HEAD_SHA, AUTHOR, BOT_LOGIN are required',
    );
    process.exit(2);
  }

  const labels = lines(gh([`repos/${repo}/issues/${pr}/labels`, '--jq', '.[].name']));
  const reviews = lines(
    gh([
      '--paginate',
      `repos/${repo}/pulls/${pr}/reviews`,
      '--jq',
      '.[] | [.user.login, .state, .commit_id] | @tsv',
    ]),
  ).map((row) => {
    const [user, state, commitId] = row.split('\t');
    return { user, state, commitId };
  });
  // Only a Dependabot PR is judged by its commits.
  const commits =
    env.AUTHOR === DEPENDENCY_BOT
      ? lines(
          gh([
            '--paginate',
            `repos/${repo}/pulls/${pr}/commits`,
            '--jq',
            '.[] | [.sha, .author.login // "", .committer.login // "", .commit.verification.verified] | @tsv',
          ]),
        ).map((row) => {
          const [sha, author, committer, verified] = row.split('\t');
          return { sha, author, committer, verified: verified === 'true' };
        })
      : [];
  const requestedReviewers = lines(
    gh([`repos/${repo}/pulls/${pr}/requested_reviewers`, '--jq', '.users[].login']),
  );

  const policy = JSON.parse(readFileSync(env.POLICY ?? '.github/risk-policy.json', 'utf8'));
  const verdict = classifyPrRisk(collectInput(env.BASE_SHA, headSha, labels, env.AUTHOR), policy);
  const decision = decideGate({
    verdict,
    author: env.AUTHOR,
    botLogin: env.BOT_LOGIN,
    ownerLogin,
    headSha,
    reviews,
    reviewVerdict: readReviewVerdict(env.REVIEW_VERDICT),
    commits,
    labels,
    requestedReviewers,
  });

  // Notification only: a failure here must not change the gate's answer.
  try {
    for (const name of decision.labelsToRemove)
      gh(['-X', 'DELETE', `repos/${repo}/issues/${pr}/labels/${name}`]);
    for (const name of decision.labelsToAdd)
      gh(['-X', 'POST', `repos/${repo}/issues/${pr}/labels`, '-f', `labels[]=${name}`]);
    if (decision.requestOwnerReview) {
      gh([
        '-X',
        'POST',
        `repos/${repo}/pulls/${pr}/requested_reviewers`,
        '-f',
        `reviewers[]=${ownerLogin}`,
      ]);
    }
  } catch (err) {
    console.error(`risk-gate: notification step failed (${err.message}); the gate result stands`);
  }

  console.log(JSON.stringify(decision));
  const message = gateMessage(decision);
  console.log(`risk-gate: ${decision.pass ? 'PASS' : 'BLOCKED'} — ${decision.summary}`);
  if (!decision.pass) console.log(`::error title=${message.title}::${message.body}`);
  if (env.GITHUB_STEP_SUMMARY) {
    appendFileSync(env.GITHUB_STEP_SUMMARY, `### ${message.title}\n\n${message.body}\n`);
  }
  process.exit(decision.pass ? 0 : 1);
}
