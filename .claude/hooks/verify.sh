#!/usr/bin/env bash
# Gate script. Runs the full gate sequence below (bun-pin, lint, typecheck, build, test,
# typecheck:tests, check:exported-types, test:scripts, check:deps, check:changeset, check:peers,
# check:bump, hook-guard, runner-loop, check:perf, check:perf-bytes — the run_gate calls are the authoritative,
# order-accurate list). It only gates: since the 2026-11 PR workflow the agent
# commits on a claude/* branch, and the PR description carries the session
# record that SESSION_LOG.md used to hold.
#
# check:perf-freshness is deliberately NOT here. A cloud session cannot
# re-capture the perf lanes, so freshness is a publish-time gate
# (`bun run release`), batched for the workstation.
#
# CI runs ten more checks that this script leaves out:
# - check-attribution and check-pr-refs read the PR's title, body and commits, so they need a PR.
#   Locally the guard checks each commit and GitHub write for AI attribution instead.
# - check:exports, check:nodenext, check:readme, check:scaffold and check:tarballs each take
#   minutes: they lint and resolve every package's exports, typecheck the docs' code samples,
#   scaffold the templates from packed tarballs, and scan the tarballs. Before a hand PR, run
#   by hand the ones that cover what it changes.
# - check:api and check:ts-floor read the built dist. check:api compares each package's exported
#   surface with the committed api/*.api.md reports; check:ts-floor typechecks the shipped
#   declarations with the oldest TypeScript a consumer may use. After changing an exported
#   signature, run check:api by hand.
# - check:changeset-symbols reads the built dist and the release tags: every backticked name in a
#   pending changeset or an ADR must be a real symbol. After writing either, run it by hand.
#
# Usage: bash .claude/hooks/verify.sh <engine|game|mixed>
#
# Exit codes:
#   0  -> all gates green
#   1  -> a gate failed (its name first, then its failing lines, the end of its output and the
#         path of the full log)
#   2  -> argument error or git not initialised

set -u

SCOPE="${1:-}"

case "$SCOPE" in
  engine|game|mixed) ;;
  *) echo "usage: verify.sh <engine|game|mixed>" >&2; exit 2;;
esac

ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "not a git repo" >&2; exit 2; }
cd "$ROOT"

# Gitignored, and inside the repo so that an agent may read it. Holds the last run only.
LOG_DIR=".superpowers/verify"
mkdir -p "$LOG_DIR"
rm -f "$LOG_DIR"/*.log

# An agent's tool result is cut at 30,000 characters, and turbo alone prints more than that. So a
# gate's output goes to its log, and a failure prints at most 100 lines of it, the name first.
run_gate() {
  local name="$1" log="$LOG_DIR/${1//:/-}.log" start=$SECONDS
  shift
  printf '==> %s' "$name"
  if "$@" >"$log" 2>&1; then
    echo " ok ($((SECONDS - start))s)"
    return
  fi
  echo ""
  echo "GATE FAILED: $name"
  echo ""
  echo "--- failing lines"
  failing_lines "$log" | head -n 40 | cut -c1-200
  echo "--- end of the output"
  tail -n 60 "$log" | cut -c1-200
  echo ""
  echo "full log: $log"
  exit 1
}

# A passing test may print an error, so any other error counts only when no line names a failure.
failing_lines() {
  grep -nE '\(fail\)|error TS[0-9]+|FAIL' "$1" || grep -niE 'error' "$1"
}

# A gate on a Bun other than the pin fails on tests that pass in CI (run 41632397559 ran 1.4.4),
# so name the skew first instead of letting it surface as an unrelated red test.
check_bun_pin() {
  local want have
  want=$(sed -n 's/.*"packageManager": *"bun@\([^"]*\)".*/\1/p' package.json)
  have=$(bun --version)
  [ -n "$want" ] && [ "$have" = "$want" ] && return 0
  echo "bun $have is running, package.json pins bun@$want"
  return 1
}

run_gate "bun-pin"   check_bun_pin
run_gate "lint"      bun run lint
run_gate "typecheck" bun run typecheck

# Build only for engine + mixed (game apps don't always have a build script). It runs before test,
# as in ci.yml: turbo's `test` depends on `build`, so on a fresh checkout the tests would
# otherwise run while the packages still build.
if [ "$SCOPE" != "game" ]; then
  run_gate "build" bun run build
fi

run_gate "test" bun run test

if [ "$SCOPE" != "game" ]; then
  # `turbo typecheck` is per-package and src-only, so nothing type-checks the
  # files under packages/*/tests. The root tsconfig is the only config that
  # includes them.
  #
  # It runs AFTER build on purpose: a test importing a sibling by package name
  # (@flare-engine/render) resolves to that package's dist/*.d.mts, not its src.
  # Run before build and the probes measure the previous build.
  run_gate "typecheck:tests" bun run typecheck:tests

  # A type an exported signature reaches must itself be exported (#156). It reads the
  # built dist/*.d.mts, so it runs after build. ci.yml runs it too; running it here
  # keeps it from becoming another CI-only gate that drifts.
  run_gate "exported-types" bun run check:exported-types
fi

# The repo's own tooling tests (risk classifier, gate, label sync, history scan).
run_gate "test:scripts" bun run test:scripts

# Guardrails: dependency/tier graph + changelog (changeset) coverage.
run_gate "deps"      bun run check:deps
run_gate "changeset" bun run check:changeset

# An undeclared transitive peer is a stranger's install failure, not ours —
# bun installs optional peers, npm/pnpm/yarn do not.
run_gate "peers"     bun run check:peers

# Versioning is lockstep, so one word in one changeset moves all 42 packages: a
# `minor` opens the next 0.x line, a `major` publishes 1.0.0. check:changeset
# gates coverage, never level. This gates level, and the only way through is an
# accepted ADR — deliberately not an env var, because a published major is not
# recoverable.
run_gate "bump"      bun run check:bump

# The contract suite for the sibling hook that keeps agents in the claude/* PR
# lane. It covers the documented bypasses (wrapper, eval, `git -C`, unnamed verbs).
run_gate "hook-guard" bash .claude/hooks/pre-bash-guard.test.sh

# The workstation runner's contract (scripts/runner/loop.sh) against a scripted stub.
run_gate "runner-loop" bash scripts/runner/loop.test.sh

# Perf counters (Track A) and published package sizes. Engine + mixed only: a game-scope
# change cannot move an engine counter, and both gates need built dists. perf-bytes packs all
# 42 packages (~60 s); it runs here too so an agent sees size growth before opening a PR —
# PR #32 found it only in CI. Raising a ceiling stays an owner decision (a hand edit).
if [ "$SCOPE" != "game" ]; then
  run_gate "perf" bun run check:perf
  run_gate "perf-bytes" bun run check:perf-bytes
fi

echo ""
echo "all gates green"
