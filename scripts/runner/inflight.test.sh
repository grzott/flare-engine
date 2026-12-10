#!/usr/bin/env bash
# Contract test for inflight.sh. A `gh` stub on PATH stands in for GitHub: it maps each API path the
# probe asks for to a canned JSON file and runs the probe's own --jq filter over it with jq, so the
# filters are exercised as well as the decision. Needs jq, and GNU date (`date -d`), which
# inflight.sh itself depends on.
#
# Run: bash scripts/runner/inflight.test.sh
set -u

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
PROBE="$HERE/inflight.sh"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
PASS=0
FAIL=0

mkdir "$TMP/bin"
cat > "$TMP/bin/gh" <<'GH_EOF'
#!/usr/bin/env bash
# gh api <path> --jq <filter>
[ "$1" = "api" ] && [ "$3" = "--jq" ] || { echo "gh stub: unexpected call: $*" >&2; exit 1; }
echo "$2" >> "$GH_DIR/calls"
case "$2" in
  'repos/{owner}/{repo}/pulls?state=open&per_page=100') file=pulls.json; empty='[]' ;;
  'repos/{owner}/{repo}/issues?state=open&labels=status:in-progress&per_page=100') file=issues.json; empty='[]' ;;
  'repos/{owner}/{repo}/issues/'*/events)
    n=${2#'repos/{owner}/{repo}/issues/'}
    file="events-${n%/events}.json"; empty='[]' ;;
  'repos/{owner}/{repo}/commits/'*/check-runs)
    sha=${2#'repos/{owner}/{repo}/commits/'}
    file="checks-${sha%/check-runs}.json"; empty='{"check_runs":[]}' ;;
  *) echo "gh stub: unexpected path: $2" >&2; exit 1 ;;
esac
[ -f "$GH_DIR/$file" ] || printf '%s' "$empty" > "$GH_DIR/$file"
jq -r "$4" "$GH_DIR/$file"
GH_EOF
chmod +x "$TMP/bin/gh"

GH_DIR="$TMP/gh"

reset() {
  rm -rf "$GH_DIR"
  mkdir "$GH_DIR"
}

# pulls LOGIN:BRANCH:SHA:LABEL[,LABEL...]...  — the open PRs, in the order GitHub lists them.
pulls() {
  local rows=() login branch sha labels
  for spec in "$@"; do
    IFS=: read -r login branch sha labels <<< "$spec"
    rows+=("$(jq -n --arg l "$login" --arg b "$branch" --arg s "$sha" --arg n "$labels" \
      '{number: 7, user: {login: $l}, head: {ref: $b, sha: $s}, labels: ($n | split(",") | map({name: .}))}')")
  done
  printf '%s\n' "${rows[@]}" | jq -s . > "$GH_DIR/pulls.json"
}

# failed SHA NAME...  — the check runs on SHA that concluded in failure; "ok" always passes.
failed() {
  local sha=$1
  shift
  printf '%s\n' "$@" | jq -R '{name: ., conclusion: "failure"}' \
    | jq -s '{check_runs: (. + [{name: "ok", conclusion: "success"}])}' > "$GH_DIR/checks-$sha.json"
}

ago() { date -u -d "$1 ago" +%Y-%m-%dT%H:%M:%SZ; }

# claimed NUMBER WHEN [pr]  — an open status:in-progress item whose label went on WHEN ago.
claimed() {
  local n=$1 when=$2 extra='{}'
  [ "${3:-}" = "pr" ] && extra='{"pull_request": {"url": "x"}}'
  [ -f "$GH_DIR/issues.json" ] || echo '[]' > "$GH_DIR/issues.json"
  jq --argjson n "$n" --argjson extra "$extra" '. + [{number: $n} + $extra]' "$GH_DIR/issues.json" \
    > "$GH_DIR/issues.tmp" && mv "$GH_DIR/issues.tmp" "$GH_DIR/issues.json"
  jq -n --arg at "$(ago "$when")" \
    '[{event: "labeled", label: {name: "status:in-progress"}, created_at: $at}]' > "$GH_DIR/events-$n.json"
}

# expect NAME WANT_OUTPUT [WANT_EXIT=0]
expect() {
  local name=$1 want=$2 want_exit=${3:-0} got rc
  got=$(GH_DIR="$GH_DIR" PATH="$TMP/bin:$PATH" FLARE_BOT_ENV="$TMP/no-env-file" \
    BOT_LOGIN="${LOGIN-flare-bot}" bash "$PROBE" 2>"$TMP/stderr")
  rc=$?
  if [ "$got" = "$want" ] && [ "$rc" = "$want_exit" ]; then
    PASS=$((PASS + 1))
  else
    printf '  FAIL  %s: printed "%s" (want "%s"), exit %s (want %s)\n' "$name" "$got" "$want" "$rc" "$want_exit"
    sed 's/^/        /' "$TMP/stderr"
    FAIL=$((FAIL + 1))
  fi
}

echo "runner in-flight probe contract"

echo " which PRs count"
reset
expect "no open PR and no claimed issue is free" free
reset; pulls "flare-bot:changeset-release/main:aaa:"
expect "the bot's release PR does not count" free
reset; pulls "someone:claude/issue-1-x:aaa:risk:auto"; failed aaa ci
expect "a claude/* PR from another account does not count" free
reset; pulls "flare-bot:feature/claude/x:aaa:"; failed aaa ci
expect "claude/ must start the branch name" free
reset; pulls "flare-bot:changeset-release/main:aaa:" "flare-bot:claude/issue-1-x:bbb:risk:auto"; failed aaa ci
expect "the bot's claude/* PR is found behind its release PR" inflight
reset; pulls "flare-bot:claude/issue-1-x:aaa:risk:auto" "flare-bot:claude/issue-2-y:bbb:risk:auto"; failed bbb ci
expect "the first claude/* PR listed decides" inflight

echo " an open PR: inflight or blocked"
reset; pulls "flare-bot:claude/issue-1-x:aaa:risk:auto"
expect "checks running or green is inflight" inflight
reset; pulls "flare-bot:claude/issue-1-x:aaa:risk:auto"; failed aaa ci
expect "a failed ci is blocked" blocked
reset; pulls "flare-bot:claude/issue-1-x:aaa:risk:held"; failed aaa ci
expect "a failed ci is blocked on a held PR too" blocked
reset; pulls "flare-bot:claude/issue-1-x:aaa:size:m,risk:auto"; failed aaa risk-gate
expect "a failed risk-gate on a risk:auto PR is blocked" blocked
reset; pulls "flare-bot:claude/issue-1-x:aaa:size:m,risk:held"; failed aaa risk-gate
expect "a failed risk-gate on a risk:held PR waits for the owner" inflight
reset; pulls "flare-bot:claude/issue-1-x:aaa:"; failed aaa risk-gate
expect "a failed risk-gate on an unlabelled PR is inflight" inflight
reset; pulls "flare-bot:claude/issue-1-x:aaa:risk:auto"; failed aaa ci-nightly old-risk-gate
expect "only the checks named exactly ci and risk-gate block" inflight
reset; pulls "flare-bot:claude/issue-1-x:aaa:risk:auto"; failed bbb ci
expect "only the PR's head commit is read" inflight
reset; pulls "flare-bot:claude/issue-1-x:aaa:risk:auto"; claimed 5 "10 minutes"
expect "an open PR never reads the issue queue" inflight
if grep -q issues "$GH_DIR/calls"; then
  echo "  FAIL  an open PR never reads the issue queue: gh was asked for issues"
  FAIL=$((FAIL + 1))
else
  PASS=$((PASS + 1))
fi

echo " no PR: an issue claimed in the last 2 hours"
reset; claimed 5 "10 minutes"
expect "a fresh claim is inflight" inflight
reset; claimed 5 "119 minutes"
expect "a claim just inside 2 hours is inflight" inflight
reset; claimed 5 "121 minutes"
expect "a claim just past 2 hours is free" free
reset; claimed 5 "3 days"; claimed 6 "10 minutes"
expect "any fresh claim among several is inflight" inflight
reset; claimed 5 "10 minutes" pr
expect "an in-progress pull request is not a claimed issue" free
reset; claimed 5 "5 hours"
jq --arg at "$(ago "10 minutes")" '. + [{event: "labeled", label: {name: "status:in-progress"}, created_at: $at}]' \
  "$GH_DIR/events-5.json" > "$GH_DIR/events.tmp" && mv "$GH_DIR/events.tmp" "$GH_DIR/events-5.json"
expect "the latest claim of a re-claimed issue counts" inflight
reset; claimed 5 "5 hours"
jq --arg at "$(ago "10 minutes")" \
  '. + [{event: "labeled", label: {name: "size:m"}, created_at: $at}, {event: "unlabeled", label: {name: "status:in-progress"}, created_at: $at}]' \
  "$GH_DIR/events-5.json" > "$GH_DIR/events.tmp" && mv "$GH_DIR/events.tmp" "$GH_DIR/events-5.json"
expect "a later event that is not the claim does not refresh it" free
reset; claimed 5 "10 minutes"; echo '[]' > "$GH_DIR/events-5.json"
expect "an in-progress issue with no claim event is free" free

echo " configuration"
reset; pulls "flare-bot:claude/issue-1-x:aaa:risk:auto"
LOGIN="" expect "an unset BOT_LOGIN fails with no verdict" "" 1

echo
if [ "$FAIL" -eq 0 ]; then
  echo "OK  $PASS/$PASS"
  exit 0
fi
echo "FAILED  $FAIL of $((PASS + FAIL))"
exit 1
