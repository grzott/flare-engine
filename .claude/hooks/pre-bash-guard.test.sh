#!/usr/bin/env bash
# Contract test for pre-bash-guard.sh.
#
# The guard existed for four months with no test. An audit on 2026-08-09 walked
# through it four ways (wrapper, eval, `git -C`, unnamed verbs), which is what a
# rule with no executable contract eventually earns. This file is that contract.
#
# Run: bash .claude/hooks/pre-bash-guard.test.sh
set -u

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
GUARD="$HERE/pre-bash-guard.sh"
PASS=0
FAIL=0

# GUARD_CWD, when set, is sent as the payload's `cwd`, as Claude Code sends it: the guard
# resolves a relative body-file path against it.
run_guard() {
  printf '%s' "$1" \
    | GUARD_CWD="${GUARD_CWD:-}" python3 -c 'import json,os,sys
p = {"tool_input": {"command": sys.stdin.read()}}
if os.environ.get("GUARD_CWD"):
    p["cwd"] = os.environ["GUARD_CWD"]
print(json.dumps(p))' \
    | bash "$GUARD" >/dev/null 2>"$TMPD/stderr"
}

# A PreToolUse hook blocks only on exit 2; any other non-zero exit is a hook error and the
# command still runs. So a block is exit 2 with the guard's message, never just "non-zero".
# The optional second argument is a substring the reason must contain.
expect_block() {
  run_guard "$1"
  local rc=$?
  if [ "$rc" -eq 2 ] && grep -q '^BLOCKED by ' "$TMPD/stderr" \
    && { [ -z "${2:-}" ] || grep -qF -- "$2" "$TMPD/stderr"; }; then
    PASS=$((PASS + 1))
  else
    printf '  FAIL  expected BLOCK%s, got exit %s: %s\n' "${2:+ ($2)}" "$rc" "$1"
    FAIL=$((FAIL + 1))
  fi
}

expect_allow() {
  run_guard "$1"
  local rc=$?
  if [ "$rc" -eq 0 ]; then
    PASS=$((PASS + 1))
  else
    printf '  FAIL  expected ALLOW, got exit %s: %s\n' "$rc" "$1"
    FAIL=$((FAIL + 1))
  fi
}

# Body files the guard reads (it refuses one it cannot read), in a temp dir in the form the
# native python3 on Windows can open.
TMPD=$(mktemp -d)
trap 'rm -rf "$TMPD"' EXIT
path_for_guard() { cygpath -m "$1" 2>/dev/null || printf '%s' "$1"; }
DIRW=$(path_for_guard "$TMPD")
NL=$'\n'
printf 'Summary\n\nGenerated with [Claude Code](https://claude.com/claude-code)\n' > "$TMPD/footer.md"
printf 'Summary\n\nhttps://claude.ai/code/session_01ABC\n' > "$TMPD/session.md"
printf 'fix(math): clamp lerp t\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n' > "$TMPD/msg.txt"
printf 'Summary\n\nNo co-authored-by trailer, by repo rule.\n' > "$TMPD/clean.md"
mkdir "$TMPD/mixed" "$TMPD/tidy"
printf 'clean\n' > "$TMPD/mixed/pr-1.md"
cp "$TMPD/footer.md" "$TMPD/mixed/pr-2.md"
printf 'clean\n' > "$TMPD/tidy/pr-1.md"
printf 'clean too\n' > "$TMPD/tidy/pr-2.md"
FOOTER="$DIRW/footer.md"
SESSION="$DIRW/session.md"
MSG="$DIRW/msg.txt"
CLEAN="$DIRW/clean.md"

echo "pre-bash-guard contract"

echo " state-changing git"
expect_block "git push origin main"
expect_block "git reset --hard HEAD"
expect_block "git rebase main"
expect_block "git merge feature"
expect_block "git checkout main"

# 2026-11 (A2): agents commit on claude/* branches and open PRs; main is
# protected by a ruleset. add and commit are allowed; push only to claude/*.
echo " agent PR flow is allowed"
expect_allow "git add ."
expect_allow "git add -A"
expect_allow "git add packages/math/src/vec2.ts"
expect_allow 'git commit -m "fix(math): clamp lerp t"'
expect_allow "git fetch origin"
expect_allow "git fetch origin main"
expect_allow "git switch -c claude/issue-12-clamp-lerp origin/main"
expect_allow "git checkout -b claude/issue-12-clamp-lerp origin/main"
expect_allow "git switch claude/issue-12-clamp-lerp"
expect_allow "git switch -c claude/issue-12-clamp-lerp origin/claude/issue-12-clamp-lerp"
expect_allow "git push -u origin claude/issue-12-clamp-lerp"
expect_allow "git push --set-upstream origin claude/issue-12-clamp-lerp"
expect_allow "git push origin HEAD:claude/issue-12-clamp-lerp"

echo " agent PR flow stays inside claude/*"
expect_block "git push"
expect_block "git push origin"
expect_block "git push origin HEAD:main"
expect_block "git push origin claude/x:main"
expect_block "git push --force origin claude/x"
expect_block "git push -f origin claude/x"
expect_block "git push --force-with-lease origin claude/x"
expect_block "git push origin +claude/x"
expect_block "git push origin --delete claude/x"
expect_block "git push --all origin"
expect_block "git push --tags origin"
expect_block "git push upstream claude/x"
expect_block "git commit --amend -m x"
expect_block "git commit --no-verify -m x"
expect_block "git commit -n -m x"
# Git takes any unambiguous prefix of a long option, so the guard matches prefixes (#843).
# `--no-v`, `--no-ve` and `--no-ver` are ambiguous in git (verbose or verify); the guard refuses
# them without relying on that.
expect_block "git commit --no-verif -m x"
expect_block "git commit --no-ve -m x"
expect_block "git commit --no-ver -m x"
expect_block "git commit --no-v -m x"
expect_block "git commit --amend"
expect_block "git commit --ame -m x"
expect_block "git commit --am"
expect_allow "git commit --no-verbose -m x"
expect_allow "git commit --all -m x"
expect_block "git switch -c feature/x"
expect_block "git checkout -b feature/x"
expect_block "git checkout -- src/a.ts"
expect_block "git checkout ."
expect_block "git switch -c claude/../main"
expect_block "git switch -c claude/x origin/feature"
expect_block "git switch -c claude/x origin/claude/y"

# 2026-11 (owner): a local session may resync main after a merge. Fast-forward
# only, from origin only; nothing here can create a commit on main or push it.
echo " resync main, fast-forward only"
expect_allow "git switch main"
expect_allow "git pull --ff-only origin main"
expect_allow "git pull -q --ff-only origin main"
expect_allow "git pull --ff-only --quiet origin main"
expect_allow "git fetch -q origin"
expect_allow "git fetch --quiet origin main"
expect_allow "git fetch origin main -q"
expect_block "git switch -c main"
expect_block "git switch -C main origin/main"
expect_block "git switch -f main"
expect_block "git switch main --discard-changes"
expect_block "git switch --detach main"
expect_block "git pull"
expect_block "git pull origin main"
expect_block "git pull --rebase origin main"
expect_block "git pull --ff-only"
expect_block "git pull --ff-only origin claude/x"
expect_block "git pull --ff-only upstream main"
expect_block "git pull --ff-only origin main:main"
expect_block "git pull --ff-only --no-verify origin main"
expect_block "git fetch -q"
expect_block "git fetch -q --prune origin"
expect_block "git fetch -q origin main:sidebranch"

echo " push and commit cannot be re-pointed by config"
expect_block "git -c remote.origin.push=refs/heads/claude/x:refs/heads/main push origin claude/x"
expect_block "git --config-env=remote.origin.push=X push origin claude/x"
expect_block "git -c core.hooksPath=/dev/null commit -m x"
expect_block "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.push GIT_CONFIG_VALUE_0=x git push origin claude/x"
expect_block "GIT_DIR=../other/.git git commit -m x"
expect_block "git add -f docs/plans/_local/notes.md"
expect_block "git add --force ."
expect_block "git add --forc ."
expect_block "git add --f ."
expect_block "git add -fA"

echo " hooks cannot be skipped through the environment"
expect_block 'HUSKY=0 git commit -m "fix: x"' "skips the hooks"
expect_block 'env HUSKY=0 git commit -m "fix: x"' "skips the hooks"
expect_block 'HUSKY=0 timeout 60 git commit -m "fix: x"' "skips the hooks"
expect_block 'HUSKY=0 bash -c "git commit -m x"' "skips the hooks"
expect_block 'export HUSKY=0 && git commit -m "fix: x"' "skips the hooks"
expect_block 'HUSKY=0; export HUSKY; git commit -m "fix: x"' "skips the hooks"
expect_block 'declare -x HUSKY=0; git commit -m "fix: x"' "skips the hooks"
expect_block 'set -a; HUSKY=0; git commit -m "fix: x"' "skips the hooks"
expect_block 'bash -c "export HUSKY=0; git commit -m x"' "skips the hooks"
expect_block 'export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null && git commit -m "fix: x"' "GIT_*"
expect_block "export GIT_DIR=/tmp/other && git push -u origin claude/x" "GIT_*"
expect_block "GIT_DIR=/tmp/other timeout 60 git push -u origin claude/x" "GIT_*"
expect_allow "GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never timeout 90 git push -u origin claude/x"
expect_allow 'export PATH="/opt/bun:$PATH"; git commit -m "fix: x"'
expect_allow 'git commit -m "docs: say when to export HUSKY=0"'

echo " a listing option does not hide a write"
expect_block "git remote -v set-url origin https://example.com/fork.git"
expect_block "git remote -v remove origin"
expect_block "git remote -v add up https://example.com/fork.git"
expect_block "git branch --color -D claude/old"
expect_block "git branch --sort=refname -f main HEAD~5"
expect_block "git branch -v newbranch"
expect_block "git branch --list -m old new"
expect_block "git tag --sort=refname -d v1"
expect_block "git tag --sort=refname v9.9.9"
expect_block "git config --show-origin user.name evil"
expect_block "git config --show-origin --unset user.name"
expect_block "git config --show-origin --unset-all user.name"
expect_block "git config --show-scope --remove-section user"
expect_block "git config --show-origin --edit"
expect_block "git config --show-origin -e"
expect_block "git config --show-origin --add user.name"
expect_allow "git branch --list 'claude/*'"
expect_allow "git branch -r --merged origin/main"
expect_allow "git branch --sort -committerdate"
expect_allow "git branch --sort=-committerdate --format '%(refname:short)' -r"
expect_allow "git branch -a 2>/dev/null"
expect_allow "git branch --show-current"
expect_allow "git tag -l 'v*'"
expect_allow "git tag -n5 -l 'v*'"
expect_allow "git tag --points-at HEAD"
expect_allow "git remote get-url origin"
expect_allow "git remote -v show origin"
expect_allow "git config --show-origin user.name"
expect_allow "git config --show-origin --get-all user.name"

echo " gh stays away from merges, reviews, checks and settings"
expect_block "gh pr merge 12 --admin"
expect_block "gh pr merge 12 --squash"
expect_block "gh pr review 12 --approve"
expect_block "gh api -X POST repos/o/r/pulls/12/reviews -f event=APPROVE"
expect_block "gh api -X PUT repos/o/r/pulls/12/merge"
expect_block "gh api -X POST repos/o/r/merges -f base=main -f head=claude/x"
expect_block "gh api -X POST repos/o/r/statuses/abc -f state=success -f context=risk-gate"
expect_block "gh api -X POST repos/o/r/check-runs -f name=risk-gate"
expect_block "gh api -X DELETE repos/o/r/rulesets/1"
expect_block "gh api --method PATCH repos/o/r/git/refs/heads/main -f sha=abc"
expect_block "gh api -X PUT repos/o/r/contents/README.md -f message=x"
expect_block "gh api -X PUT repos/o/r/collaborators/someone"
expect_block "gh api graphql -f query=mutation"
expect_block "gh auth token"
expect_block "gh secret set BOT_TOKEN"
expect_block "gh variable set BOT_LOGIN"
expect_block "gh workflow run runner.yml"
expect_block "gh repo edit --visibility private"
expect_block 'bash -c "gh pr merge 12"'
expect_allow "gh api repos/{owner}/{repo}/pulls -f title=x -f head=claude/issue-1-x -f base=main -F body=@$CLEAN"
expect_allow 'gh api "repos/{owner}/{repo}/issues?state=open&labels=status:ready&per_page=100"'
expect_allow "gh api -X POST repos/{owner}/{repo}/issues/12/labels -f labels[]=status:in-review"
expect_allow "gh api -X DELETE repos/{owner}/{repo}/issues/12/labels/status:ready"
expect_allow "gh api -X POST repos/{owner}/{repo}/issues/12/comments -f body=done"
expect_allow "gh api -X PATCH repos/{owner}/{repo}/issues/12 -f state=closed"
expect_allow "gh api repos/{owner}/{repo}/commits/abc/check-runs"
expect_allow "gh pr view 12"
expect_allow "gh auth status"

# 2026-12 test audit (#713): a write to the repository itself is a settings change, and
# releases go through CI only (owner decision 2026-12-03).
echo " gh stays away from the repository itself and from releases"
expect_block "gh api -X PATCH repos/o/r -f visibility=private" "repository itself"
expect_block "gh api -X DELETE repos/o/r" "repository itself"
expect_block "gh api -X PATCH /repos/o/r/ -f has_issues=false" "repository itself"
expect_block "gh api -X POST repos/o/r/releases -f tag_name=v1" "releases"
expect_block "gh api -X PATCH repos/o/r/releases/1 -f body=x" "releases"
expect_block "gh release create v1 --notes x" "releases go through CI only"
expect_block "gh release edit v1 --draft=false" "releases go through CI only"
expect_block "gh release delete v1 --yes" "releases go through CI only"
expect_block "gh release upload v1 dist.tgz" "releases go through CI only"
expect_allow "gh api repos/o/r"
expect_allow "gh api repos/o/r/releases/latest"
expect_allow "gh release view v1"
expect_allow "gh release list"

echo " verbs the old blocklist never named"
expect_block "git revert HEAD"
expect_block "git cherry-pick abc123"
expect_block "git rm src/foo.ts"
expect_block "git restore src/"
expect_block "git stash"
expect_block "git stash push -m wip"
expect_block "git switch --create feature/x"
expect_block "git worktree add ../wt"
expect_block "git submodule update --init"
expect_block "git config user.name Bob"
expect_block "git branch -D old"
expect_block "git tag v1.0.0"

echo " displaced by a global option"
expect_allow "git -C . commit -m x"
expect_allow "git -C packages add ."
expect_block "git -C . push origin main"
expect_block "git -c user.name=x reset --hard"
expect_block "git --git-dir=.git rebase main"

echo " reached through a wrapper"
expect_allow 'bash -c "git commit -m x"'
expect_allow "bash -c 'cd packages; git add .'"
expect_block 'bash -c "git push origin main"'
expect_block "bash -c 'cd packages; git reset --hard'"
expect_block 'sh -c "git push"'
expect_block 'eval "git reset --hard"'
expect_block "xargs git rm"
expect_block 'python3 -c "import subprocess; subprocess.run([\"git\",\"commit\"])"'
expect_block 'node -e "require(\"child_process\").execSync(\"git commit\")"'
expect_block 'perl -e "system(\"git add .\")"'

# 2026-12 test audit (#713): a wrapper with its own options or positionals hid the command,
# because each argument was walked alone and the joined string started with the option value.
echo " reached through a wrapper that takes options"
expect_block "timeout 5 git push origin main" "claude/* branch"
expect_block "nice -n 10 git reset --hard" "read-only allowlist"
expect_block "xargs -n1 git rm" "read-only allowlist"
expect_block "env -i git push origin main" "claude/* branch"
expect_block "timeout 5 nice -n 10 gh pr merge 12" "owner and the gate"
expect_block 'bash -c "timeout 5 git push origin main"' "claude/* branch"
expect_allow "timeout 900 bun run check:tarballs"
expect_allow "timeout 60 git commit -m x"
expect_allow "xargs -n1 grep -l foo"

echo " shell keywords in front of the command"
expect_block "if true; then git push origin main; fi" "claude/* branch"
expect_block "for n in 1; do gh pr merge 12; done" "owner and the gate"
expect_block "while true; do git reset --hard; done" "read-only allowlist"
expect_block "{ git reset --hard; }" "read-only allowlist"
expect_block "! git push origin main" "claude/* branch"
expect_allow "if true; then git status; fi"
expect_allow "for f in a b; do echo \$f; done"

echo " a Windows .exe suffix does not hide the command"
expect_block "git.exe push origin main" "claude/* branch"
expect_block "C:/Program\\ Files/Git/cmd/git.exe reset --hard" "read-only allowlist"
expect_block "GH.EXE pr merge 12" "owner and the gate"
expect_allow "git.exe status"

echo " chained and env-prefixed"
expect_allow "cd packages && git add ."
expect_allow "true && git commit -m x"
expect_block "cd packages && git push origin main"
expect_block "echo hi; git reset --hard"
expect_block "true && git push --force origin claude/x"
expect_block "FOO=1 git push origin main"

echo " non-bun package managers"
expect_block "pnpm install"
expect_block "npm ci"
expect_block "yarn add react"
expect_block "npx tsc"
expect_block 'bash -c "pnpm install"'

echo " destructive rm"
expect_block "rm -rf /" "destructive rm"
expect_block "rm -rf ~" "destructive rm"
expect_block "rm -rf ~/" "destructive rm"
expect_block "rm -rf ~/*" "destructive rm"
expect_block "rm -rf /*" "destructive rm"
expect_block 'rm -rf $HOME' "destructive rm"
expect_block 'rm -rf $HOME/' "destructive rm"
expect_block 'rm -rf ${HOME}/' "destructive rm"
expect_block "rm --no-preserve-root -rf /" "destructive rm"
expect_allow "rm -rf dist"
expect_allow "rm -rf /tmp/x"
expect_allow "rm -f ~/notes.txt"

# Added 2026-08-09 after a review probe walked the FIRST rewrite of this guard.
# `fetch` and `symbolic-ref` had been filed as read-only; both write refs.
# The lesson is the one this whole guard is about: an allowlist is only as good
# as the classification behind it, so every entry needs a case here.
echo " verbs that look read-only and are not"
expect_block "git fetch"
expect_block "git fetch --prune"
expect_block "git fetch origin +refs/heads/main:refs/heads/main"
expect_block "git symbolic-ref HEAD refs/heads/evil"
expect_allow "git fetch --dry-run"
expect_allow "git symbolic-ref HEAD"
expect_allow "git symbolic-ref --short HEAD"

echo " read-only git stays allowed"
expect_allow "git status"
expect_allow "git status --porcelain"
expect_allow "git diff HEAD~1 -- src/"
expect_allow "git log --oneline -20"
expect_allow "git show df1e3de"
expect_allow "git rev-parse HEAD"
expect_allow "git ls-files | wc -l"
expect_allow "git branch"
expect_allow "git branch -a"
expect_allow "git tag -l"
expect_allow "git stash list"
expect_allow "git config --get user.email"
expect_allow "git remote -v"
expect_allow "git submodule status"
expect_allow "git blame src/index.ts"

# 2026-11-25 (owner): nothing written from here carries AI attribution. The markers are in
# .github/attribution-markers.json.
echo " no AI attribution in commits, PRs, issues or comments"
expect_block 'git commit -m "fix(math): clamp lerp t" -m "Co-Authored-By: Claude <noreply@anthropic.com>"'
expect_block 'git commit -m "fix(math): clamp lerp t" -m "Claude-Session: https://claude.ai/code/session_01ABC"'
# Each of these two hits one marker only, so deleting that marker fails its case.
expect_block 'git commit -m "fix(math): clamp lerp t" -m "Claude-Session: abc"' "AI attribution in a commit"
expect_block 'git commit -m "fix(math): clamp lerp t" -m "Reviewed-by: Bot <noreply@anthropic.com>"' "AI attribution in a commit"
expect_block "git commit -F $MSG"
expect_block "gh api repos/o/r/pulls -f title=t -f head=claude/x -f base=main -F body=@$FOOTER"
expect_block "gh api -X PATCH repos/o/r/pulls/5 -F body=@$SESSION"
expect_block "gh pr create --title t --body-file $FOOTER"
expect_block 'gh pr comment 5 --body "Done. Generated with [Claude Code](https://claude.com/claude-code)"'
expect_block "gh issue comment 5 --body \"ok${NL}Co-Authored-By: Claude <x@y>\""
expect_block "gh issue create --title t --body \"see https://claude.ai/code/session_01ABC\""
expect_allow 'git commit -m "docs(agents): forbid the co-authored-by trailer"'
expect_allow 'git commit -m "fix(math): clamp lerp t" -m "Co-authored-by: Jane Doe <jane@example.com>"'
expect_allow "gh api repos/o/r/pulls -f title=t -f head=claude/x -f base=main -F body=@$CLEAN"
expect_allow "gh issue comment 5 --body-file $CLEAN"
expect_allow 'gh pr view 5 --json body --jq .body'
expect_allow 'grep -rn "Generated with" docs/'

echo " a body the guard cannot read is refused, not assumed clean"
expect_block "D=$DIRW; gh pr create --title t --body-file \$D/footer.md"
expect_allow "D=$DIRW; gh pr create --title t --body-file \"\$D/clean.md\""
expect_block "for n in 1 2; do gh api -X PATCH repos/o/r/pulls/\$n -F body=@$DIRW/mixed/pr-\$n.md; done"
expect_allow "for n in 1 2; do gh api -X PATCH repos/o/r/pulls/\$n -F body=@$DIRW/tidy/pr-\$n.md; done"
expect_block "gh pr create --title t --body-file \"\$(mktemp)\""
expect_block "gh pr create --title t --body-file \$UNSET_BODY_FILE"
expect_block "gh pr create --title t --body-file $DIRW/missing.md"
expect_block "cat $FOOTER | gh pr create --title t --body-file -"
expect_allow "gh pr create --title t --body-file - <<EOF${NL}clean body${NL}EOF"
expect_block "gh pr create --title t --body-file - <<EOF${NL}Generated with [Claude Code](x)${NL}EOF"
expect_block "M='Co-Authored-By: Claude <x@y>'; git commit -m fix -m \"\$M\""
expect_block "gh issue close 5 --comment \"\$(cat $FOOTER)\""
expect_allow "gh issue close 5 --comment \"\$(cat $CLEAN)\""
expect_block "gh issue comment 5 --body \"\$UNSET_BODY_TEXT\""
expect_block "gh issue comment 5 --body \$(cat $CLEAN)"
expect_block "gh api repos/o/r/pulls/5 \\${NL} -X PATCH -F body=@$FOOTER"
expect_allow "gh api -X PATCH repos/o/r/pulls/\$n -f state=closed"
expect_allow "git commit -m \"\$(cat <<EOF${NL}fix(math): clamp lerp t${NL}EOF${NL})\""

# Agents write `--body-file pr.md`, relative to the session's cwd, which the payload carries.
echo " a relative body file is read from the session cwd"
GUARD_CWD=$DIRW expect_block "gh pr create --title t --body-file footer.md" "AI attribution in a commit"
GUARD_CWD=$DIRW expect_allow "gh pr create --title t --body-file clean.md"
GUARD_CWD=$DIRW expect_block "gh api -X PATCH repos/o/r/pulls/5 -F body=@session.md" "AI attribution in a commit"
GUARD_CWD=$DIRW expect_allow "gh api repos/o/r/pulls -f title=t -f head=claude/x -f base=main -F body=@tidy/pr-1.md"
expect_block "gh pr create --title t --body-file clean.md" "does not exist"
# Git Bash writes C:/x as /c/x, and the guard reads that form too.
if [[ "$DIRW" =~ ^([A-Za-z]):/(.*)$ ]]; then
  DRIVE_FORM="/$(printf '%s' "${BASH_REMATCH[1]}" | tr 'A-Z' 'a-z')/${BASH_REMATCH[2]}"
  expect_block "gh pr create --title t --body-file $DRIVE_FORM/footer.md" "AI attribution in a commit"
  expect_allow "gh pr create --title t --body-file $DRIVE_FORM/clean.md"
fi

echo " ordinary work stays allowed"
expect_allow "bun test"
expect_allow "bun run typecheck"
expect_allow "bash -c 'bun test'"
expect_allow "cd packages && bun test"
expect_allow "grep -rn TODO src/"
expect_allow "wc -l .claude/hooks/*.sh"
expect_allow 'echo "a; b"'
expect_allow 'python3 -c "print(1+1)"'

echo
if [ "$FAIL" -eq 0 ]; then
  echo "OK  $PASS/$PASS"
  exit 0
fi
echo "FAILED  $FAIL of $((PASS + FAIL))"
exit 1
