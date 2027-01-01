/**
 * Type surface for `risk-gate.mjs`, hand-written because the implementation
 * is plain ESM like its sibling `scripts/*.mjs` gates.
 */
import type { RiskVerdict } from './classify-pr-risk.mjs';

export type Review = {
  user: string;
  state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED' | 'PENDING';
  commitId: string;
};

/** One commit of the PR, as GitHub reports it. A login is empty when GitHub knows no account. */
export type PrCommit = { sha: string; author: string; committer: string; verified: boolean };

export type ReviewVerdict = 'pass' | 'changes' | 'held';

export type GateInput = {
  verdict: RiskVerdict;
  author: string;
  botLogin: string;
  ownerLogin: string;
  headSha: string;
  reviews: Review[];
  reviewVerdict: ReviewVerdict | null;
  /** The PR's commits, oldest first. Read only when Dependabot opened the PR. */
  commits: PrCommit[];
  labels: string[];
  requestedReviewers: string[];
};

export type GateDecision = {
  risk: 'auto' | 'held';
  reasons: string[];
  pass: boolean;
  summary: string;
  labelsToAdd: string[];
  labelsToRemove: string[];
  requestOwnerReview: boolean;
  ownerAuthored: boolean;
};

export declare function decideGate(input: GateInput): GateDecision;

export declare function gateMessage(decision: GateDecision): { title: string; body: string };

export declare function readReviewVerdict(value: string | undefined): ReviewVerdict | null;
