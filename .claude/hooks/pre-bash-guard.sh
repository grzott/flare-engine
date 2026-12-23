#!/usr/bin/env bash
# PreToolUse (Bash) guard - keeps agents inside the claude/* PR lane: blocks history
# rewrites, pushes outside claude/*, other state-changing git, and non-bun package managers.
#
# Defense in depth: settings.json `deny` is the primary gate; this hook catches the
# variants a prefix matcher misses.
#
# 2026-08-09 rewrite. The previous version was a `case` over start-anchored globs
# naming seven git verbs. An audit walked through it four ways:
#   bash -c 'git commit -m x'   -> allowed (wrapper hid the verb)
#   eval "git commit -m x"      -> allowed (same)
#   git -C . commit -m x        -> allowed (global option displaced the verb)
#   git revert / cherry-pick / rm / restore / stash -> allowed (never named)
# A blocklist of verbs can only refuse the verbs someone remembered to write down,
# so this is now an ALLOWLIST of read-only git subcommands: anything not proven
# read-only is refused, and a git call reached through a wrapper is unwrapped first.
#
# Protocol: exit 0 -> allow. Exit 2 + stderr message -> block with that reason. Any other
# non-zero exit is a hook error, and Claude Code runs the command anyway.
set -u

INPUT=$(cat)

# The AI-attribution markers are shared with ci (scripts/check-attribution.mjs). `pwd -W` gives
# Git Bash on Windows a path the native python3 can open; elsewhere it fails and `pwd` answers.
HOOK_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && { pwd -W 2>/dev/null || pwd; })
MARKERS="$HOOK_DIR/../../.github/attribution-markers.json"

VERDICT=$(printf '%s' "$INPUT" | python3 -c '
import glob, json, os, re, shlex, shutil, subprocess, sys

RAW = sys.stdin.read()

def emit(reason):
    print(reason)
    sys.exit(0)

if not RAW.strip():
    sys.exit(0)

try:
    PAYLOAD = json.loads(RAW)
    CMD = PAYLOAD.get("tool_input", {}).get("command", "") or ""
    CWD = PAYLOAD.get("cwd") or ""
except Exception:
    # Fail CLOSED. The old hook swallowed a parse error and allowed the call,
    # which made every rule below advisory whenever the payload shape changed.
    emit("could not parse the tool payload - refusing rather than guessing")

if not CMD.strip():
    sys.exit(0)

# Read-only git subcommands. Everything absent from this set is treated as
# state-changing, including subcommands git has not shipped yet.
GIT_READONLY = {
    "status", "diff", "log", "show", "blame", "annotate", "rev-parse", "rev-list",
    "ls-files", "ls-tree", "ls-remote", "cat-file", "describe", "shortlog", "grep",
    "for-each-ref", "name-rev", "merge-base", "diff-tree", "diff-index", "show-ref",
    "var", "check-ignore", "check-attr", "count-objects", "cherry",
    "range-diff", "verify-commit", "verify-tag", "whatchanged", "version", "help",
}
# Read-only only in certain shapes. A bare `git branch` lists; `git branch foo` creates.
GIT_CONDITIONAL = {
    "branch": re.compile(r"^(-a|-r|-v|-vv|-av|-rv|--list|--all|--remotes|--verbose|--show-current|--contains|--no-contains|--merged|--no-merged|--points-at|--sort|--format|--color|--column)\b"),
    "tag": re.compile(r"^(-l|--list|-n\d*|--contains|--no-contains|--merged|--no-merged|--points-at|--sort|--format|--color|--column)\b"),
    "config": re.compile(r"^(--get|--get-all|--get-regexp|--get-urlmatch|-l|--list|--show-origin|--show-scope)\b"),
    "remote": re.compile(r"^(-v|--verbose|show|get-url)\b"),
    "stash": re.compile(r"^(list|show)\b"),
    "notes": re.compile(r"^(list|show)\b"),
    "worktree": re.compile(r"^(list)\b"),
    "submodule": re.compile(r"^(status|summary)\b"),
    "bisect": re.compile(r"^(log|view|visualize)\b"),
    "reflog": re.compile(r"^(show)\b"),
    # `fetch` looks read-only and is not. `git fetch origin main:sidebranch` creates
    # a local ref, and `git fetch --prune` deletes remote-tracking refs. It sat in
    # the read-only set above until a review probe walked through it on 2026-08-09.
    "fetch": re.compile(r"^--dry-run\b"),
    # `git symbolic-ref HEAD refs/heads/x` repoints HEAD. Only the read form is safe.
    "symbolic-ref": re.compile(r"^(-q\s+)?(--short\s+)?[A-Za-z_/-]+\s*$"),
}
# Conditionals whose BARE form still writes. `git stash` with no argument pushes a
# stash and bare `git fetch` updates remote-tracking refs; `git branch` with no
# argument only lists.
GIT_BARE_UNSAFE = {"stash", "fetch"}
# git global options that sit between `git` and the subcommand.
GIT_OPT_WITH_VALUE = {"-C", "-c", "--exec-path", "--git-dir", "--work-tree", "--namespace", "--config-env"}
GIT_OPT_BARE = {"-P", "--no-pager", "--paginate", "--bare", "--literal-pathspecs",
                "--no-replace-objects", "--no-optional-locks", "--icase-pathspecs",
                "--glob-pathspecs", "--noglob-pathspecs"}

# A listing option at the front does not make the rest a listing: `git remote -v set-url` and
# `git branch --color -D x` both write. So past the shape check above, every token is judged.
LISTING_SUBS = {"branch", "tag"}
LISTING_OPTS = {"--list", "--all", "--remotes", "--verbose", "--show-current", "--sort", "--format",
                "--color", "--no-color", "--column", "--no-column", "--abbrev", "--no-abbrev",
                "--ignore-case", "--omit-empty", "--contains", "--no-contains", "--merged",
                "--no-merged", "--points-at"}
LISTING_SHORT = {"branch": re.compile(r"^-[arvi]+$"), "tag": re.compile(r"^-(l|i|n[0-9]*)$")}
# Options whose value may be the next token; the filters among them also turn listing on.
LISTING_FILTERS = {"--contains", "--no-contains", "--merged", "--no-merged", "--points-at"}
LISTING_VALUE = LISTING_FILTERS | {"--sort", "--format"}
CONFIG_READ = {"--get", "--get-all", "--get-regexp", "--get-urlmatch", "-l", "--list"}
# Prefixes, because git takes any unambiguous one: `--unse` is `--unset`.
CONFIG_WRITE = ("--uns", "--rem", "--ren", "--rep", "--ad", "--ed")
REDIRECT = re.compile(r"^[0-9]*[<>]")

def without_redirects(tail):
    out, skip = [], False
    for a in tail:
        if skip:
            skip = False
        elif REDIRECT.match(a):
            skip = bool(re.match(r"^[0-9]*[<>]+$", a))
        else:
            out.append(a)
    return out

def hidden_write(sub, tail):
    """The token that makes a listing-looking command write, or None."""
    tail = without_redirects(tail)
    pos = [a for a in tail if not a.startswith("-")]
    if sub == "remote":
        return pos[0] if pos and pos[0] not in ("show", "get-url") else None
    if sub == "config":
        for a in tail:
            if a == "-e" or a.startswith(CONFIG_WRITE):
                return a
        if len(pos) > 1 and not any(a.split("=", 1)[0] in CONFIG_READ for a in tail):
            return pos[1]
        return None
    if sub not in LISTING_SUBS:
        return None
    listing = any(a in ("--list", "-l") or a.split("=", 1)[0] in LISTING_FILTERS for a in tail)
    takes_value = False
    for i, a in enumerate(tail):
        if i > 0 and tail[i - 1] in ("--sort", "--format"):
            takes_value = False  # always its value, also when it starts with a dash
        elif a.startswith("-"):
            name = a.split("=", 1)[0]
            if name not in LISTING_OPTS and not LISTING_SHORT[sub].match(a):
                return a
            takes_value = a in LISTING_VALUE
        elif takes_value:
            takes_value = False
        elif not listing:
            return a
    return None

FORBIDDEN_PM = {"npm", "npx", "yarn", "pnpm"}

# Commands whose quoted payload is another command, and which therefore have to be
# unwrapped before any of the above means anything.
WRAPPER_FLAG = {
    "bash": {"-c"}, "sh": {"-c"}, "zsh": {"-c"}, "dash": {"-c"}, "ksh": {"-c"},
    "python": {"-c"}, "python3": {"-c"}, "py": {"-c"},
    "node": {"-e", "--eval", "-p", "--print"}, "bun": {"-e", "--eval"},
    "perl": {"-e", "-E"}, "ruby": {"-e"}, "php": {"-r"},
}
WRAPPER_ALL_ARGS = {"eval", "exec", "xargs", "nohup", "time", "sudo", "doas", "command",
                    "nice", "ionice", "stdbuf", "watch", "timeout", "env", "setsid"}
# Wrappers whose payload is a general-purpose language rather than shell.
INTERPRETER = {"python", "python3", "py", "node", "bun", "perl", "ruby", "php"}

def split_segments(text):
    """Split a shell string into command segments at operators and command-substitution
    boundaries, WITHOUT splitting inside quotes.

    Quote-awareness is the whole point. A naive split on `;` cuts
    `python3 -c "import os; os.system(...)"` in half and the payload is never seen
    as a payload.

    Correction 2026-08-10: an earlier version of this docstring said that was
    "exactly how the previous guard was walked through". It was not. The previous
    guard did no splitting at all - it was a `case` over substring globs
    (`*"; git commit"*`), so it never inspected an interpreter payload in the
    first place: python3 -c "import os; os.system(...git commit...)" matched none
    of its patterns and exited 0. Quote-aware splitting is what makes the payload
    check below reachable; it is not a fix for a bug the old hook had.

    NOTE: this whole program is embedded in a single-quoted shell string. A
    literal apostrophe anywhere in it - including in a comment or docstring -
    terminates that string and silently corrupts the guard. Adding one here on
    2026-08-10 broke 26 of the 72 contract cases, including `git status`.
    """
    out, buf = [], []
    i, n = 0, len(text)
    sq = dq = False
    while i < n:
        c = text[i]
        if c == chr(92) and not sq and i + 1 < n:      # backslash escape
            buf.append(c)
            buf.append(text[i + 1])
            i += 2
            continue
        if c == chr(39) and not dq:                     # single quote
            sq = not sq
            buf.append(c)
            i += 1
            continue
        if c == chr(34) and not sq:                     # double quote
            dq = not dq
            buf.append(c)
            i += 1
            continue
        if not sq and not dq:
            two = text[i:i + 2]
            if two in ("&&", "||", ";;"):
                out.append("".join(buf)); buf = []; i += 2; continue
            if two == "$(":
                out.append("".join(buf)); buf = []; i += 2; continue
            if c in ";|&\n()" or c == chr(96):
                out.append("".join(buf)); buf = []; i += 1; continue
        buf.append(c)
        i += 1
    out.append("".join(buf))
    return [s.strip() for s in out if s.strip()]

def tokens(seg):
    try:
        return shlex.split(seg, posix=True)
    except ValueError:
        # Unbalanced quotes. Fall back to whitespace splitting with quotes stripped,
        # so a malformed command cannot slip past by being malformed.
        q = chr(34) + chr(39)
        return [t.strip(q) for t in seg.split() if t.strip(q)]

def basename(tok):
    # Windows resolves git.exe, GIT.EXE and git to the same program.
    name = re.split(r"[\\\\/]", tok)[-1].lower()
    return name[:-4] if name.endswith(".exe") else name

# The agent PR flow (2026-11): agents stage, commit, and push claude/* branches,
# then open a PR. main is protected by a ruleset; these rules keep a local agent
# inside that lane - no history rewrites, no skipped hooks, no other branches.
CLAUDE_BRANCH = re.compile(r"^claude/[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$")
SHORT_FLAG_CLUSTER = re.compile(r"^-[A-Za-z]+$")

def is_claude_branch(name):
    return bool(CLAUDE_BRANCH.match(name)) and ".." not in name and not name.endswith(".lock")

# Git takes any unambiguous prefix of a long option: `--no-verif` is `--no-verify` and `--am` is
# `--amend` (#843). `--no-v`, `--no-ve` and `--no-ver` are ambiguous in git (verbose or verify),
# and refused here all the same.
def is_long_prefix(arg, option, shortest):
    name = arg.split("=", 1)[0]
    return len(name) >= len(shortest) and option.startswith(name)

def check_commit(tail):
    for a in tail:
        if is_long_prefix(a, "--no-verify", "--no-v") or is_long_prefix(a, "--amend", "--am"):
            return "git commit %s rewrites history or skips hooks" % a
        if SHORT_FLAG_CLUSTER.match(a) and "n" in a[1:]:
            return "git commit -n skips the commit hooks"
    return None

def check_branch_move(tail):
    if len(tail) in (2, 3) and tail[0] in ("-c", "-b") and is_claude_branch(tail[1]):
        # Start from main, or resume the same branch from origin after an interrupted run.
        if len(tail) == 2 or tail[2] in ("origin/main", "origin/" + tail[1]):
            return None
    if len(tail) == 1 and is_claude_branch(tail[0]):
        return None
    return "agents may only create or enter a claude/* branch"

def check_push(tail):
    opts = [a for a in tail if a.startswith("-")]
    pos = [a for a in tail if not a.startswith("-")]
    for o in opts:
        if o not in ("-u", "--set-upstream"):
            return "git push %s is not allowed for agents" % o
    if len(pos) != 2 or pos[0] != "origin":
        return "git push must name origin and exactly one claude/* branch"
    ref = pos[1][len("HEAD:"):] if pos[1].startswith("HEAD:") else pos[1]
    if not is_claude_branch(ref):
        return "git push may only target a claude/* branch, never %r" % pos[1]
    return None

# Resyncing main after a merge: fetch from origin, or a fast-forward-only pull of origin main.
# Neither can create a commit on main, and pushing main stays refused above.
QUIET_FLAGS = ("-q", "--quiet")

def is_main_sync(sub, tail):
    opts = [a for a in tail if a.startswith("-") and a not in QUIET_FLAGS]
    pos = [a for a in tail if not a.startswith("-")]
    if sub == "fetch":
        return not opts and pos in (["origin"], ["origin", "main"])
    return opts == ["--ff-only"] and pos == ["origin", "main"]

def check_add(tail):
    for a in tail:
        if is_long_prefix(a, "--force", "--f") or (SHORT_FLAG_CLUSTER.match(a) and "f" in a[1:]):
            return "git add -f stages ignored files - private notes stay out of the repo"
    return None

# gh: agents open PRs and manage issue labels and comments. Merging, reviewing, check runs,
# statuses, refs, contents, rulesets and repo settings belong to the owner and the gate - a
# local session may run on the owner credentials, so these are refused whoever is logged in.
GH_WRITE_FORBIDDEN = re.compile(
    r"/(reviews|merges?|statuses|check-runs|check-suites|rulesets|protection|collaborators"
    r"|hooks|keys|secrets|variables|environments|actions|dispatches|automated-security-fixes"
    r"|git|contents|releases)(/|$|[?])"
)
# A write to repos/<owner>/<repo> itself edits or deletes the repository.
GH_REPO_ROOT = re.compile(r"^/repos/[^/?]+/[^/?]+/?([?].*)?$")
GH_FIELD_FLAGS = {"-f", "-F", "--field", "--raw-field", "--input"}
# Releases go through CI only (AGENTS.md); these gh release subcommands only read.
GH_RELEASE_READ = {"view", "list", "download"}

def check_gh(args):
    if not args:
        return None
    group, rest = args[0], args[1:]
    if group == "auth":
        if rest[:1] == ["status"]:
            return None
        return "gh auth exposes or changes credentials"
    if group in ("secret", "variable", "ruleset", "workflow", "repo"):
        if group == "repo" and rest[:1] == ["view"]:
            return None
        return "gh %s changes repository settings or workflows" % group
    if group == "pr" and rest[:1] and rest[0] in ("merge", "review"):
        return "gh pr %s is for the owner and the gate to decide" % rest[0]
    if group == "release" and rest[:1] and rest[0] not in GH_RELEASE_READ:
        return "gh release %s changes a release - releases go through CI only" % rest[0]
    if group == "api":
        if "graphql" in rest:
            return "gh api graphql is not allowed for agents"
        method = None
        for j, a in enumerate(rest):
            if a in ("-X", "--method") and j + 1 < len(rest):
                method = rest[j + 1].upper()
            elif a.startswith("--method="):
                method = a.split("=", 1)[1].upper()
            elif a.startswith("-X") and len(a) > 2:
                method = a[2:].upper()
        fields = any(
            a in GH_FIELD_FLAGS or a.startswith("--field=") or a.startswith("--raw-field=")
            for a in rest
        )
        if (method is not None and method != "GET") or fields:
            for a in rest:
                if a.startswith("-"):
                    continue
                path = "/" + a.lstrip("/")
                if GH_WRITE_FORBIDDEN.search(path):
                    return "gh api write to %s touches merges, reviews, checks, refs, releases or settings" % a
                if GH_REPO_ROOT.match(path):
                    return "gh api write to %s changes the repository itself - settings belong to the owner" % a
    return None

def check_git(args, env_names=()):
    """args = everything after the `git` token."""
    i = 0
    saw_config = False
    while i < len(args):
        a = args[i]
        if a in ("-c", "--config-env") or a.startswith("--config-env="):
            saw_config = True
        if a in GIT_OPT_WITH_VALUE:
            i += 2
            continue
        if any(a.startswith(o + "=") for o in GIT_OPT_WITH_VALUE):
            i += 1
            continue
        if a in GIT_OPT_BARE:
            i += 1
            continue
        if a.startswith("-C") and len(a) > 2:
            i += 1
            continue
        if a.startswith("-c") and len(a) > 2:
            saw_config = True
            i += 1
            continue
        break
    if i >= len(args):
        return None  # bare `git`, prints usage
    sub = args[i]
    tail = args[i + 1:]
    rest = " ".join(tail)
    if sub in ("push", "commit"):
        if saw_config:
            return "git %s with -c or --config-env can re-point where it goes or skip hooks" % sub
        names = list(env_names) + EXPORTED
        if any(n.startswith("GIT_") for n in names):
            return "git %s with GIT_* environment overrides is not allowed" % sub
        if "HUSKY" in names:
            return "git %s with HUSKY set skips the hooks" % sub
    if sub == "add":
        return check_add(tail)
    if sub == "commit":
        return check_commit(tail)
    if sub == "switch" and tail == ["main"]:
        return None
    if sub in ("switch", "checkout"):
        return check_branch_move(tail)
    if sub == "push":
        return check_push(tail)
    if sub in ("fetch", "pull") and is_main_sync(sub, tail):
        return None
    if sub in GIT_READONLY:
        return None
    if sub in GIT_CONDITIONAL:
        if not rest.strip():
            if sub in GIT_BARE_UNSAFE:
                return "bare %r writes repo state" % ("git " + sub)
            return None
        if GIT_CONDITIONAL[sub].match(rest.strip()):
            hidden = hidden_write(sub, tail)
            if hidden is None:
                return None
            return "git %s with %r writes repo state" % (sub, hidden)
        return "git %s %s writes repo state" % (sub, rest.strip().split()[0])
    return "git subcommand %r is not on the read-only allowlist" % sub

# Keywords that can stand in front of a command once split_segments has cut at ; and newlines:
# `if true; then git push` leaves the segment `then git push`.
SHELL_KEYWORDS = {"if", "then", "elif", "else", "do", "while", "until", "{", "!"}

# Variables a command exports before a later git call. HUSKY=0 and GIT_CONFIG_* skip the hooks
# from there exactly as they do from a VAR=value prefix.
def exported_names(text, depth=0):
    names, allexport = [], False
    if depth > 6:
        return names
    for seg in split_segments(text):
        tok = tokens(seg)
        while tok and tok[0] in SHELL_KEYWORDS:
            tok = tok[1:]
        if not tok:
            continue
        head, args = basename(tok[0]), tok[1:]
        if head == "set" and ("allexport" in args or any(re.match(r"^-[a-z]*a", a) for a in args)):
            allexport = True
        elif head == "export" or (
            head in ("declare", "typeset") and any(re.match(r"^-[A-Za-z]*x", a) for a in args)
        ):
            names += [a.split("=", 1)[0] for a in args if not a.startswith("-")]
        elif allexport and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", tok[0]):
            names += [a.split("=", 1)[0] for a in tok if "=" in a]
        elif head == "eval":
            names += exported_names(" ".join(args), depth + 1)
        elif head in WRAPPER_FLAG and head not in INTERPRETER:
            for j, a in enumerate(args[:-1]):
                if a in WRAPPER_FLAG[head]:
                    names += exported_names(args[j + 1], depth + 1)
    return names

def walk(seg, depth=0, suffixes=True, outer_env=()):
    if depth > 6:
        return None
    tok = tokens(seg)
    if not tok:
        return None
    # Peel leading shell keywords and VAR=value assignments, remembering the names.
    env_names = list(outer_env)
    while tok and (tok[0] in SHELL_KEYWORDS or re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", tok[0])):
        if tok[0] not in SHELL_KEYWORDS:
            env_names.append(tok[0].split("=", 1)[0])
        tok = tok[1:]
    if not tok:
        return None
    head = basename(tok[0])
    args = tok[1:]

    if head in WRAPPER_ALL_ARGS:
        if not suffixes:
            # Reached as a suffix of an outer wrapper, whose own scan covers these arguments.
            return None
        # A prefix in front of the wrapper reaches the command inside it. GIT_TERMINAL_PROMPT only
        # turns the sign-in prompt off, which `timeout 90 git push` needs to fail and not hang.
        inner = [n for n in env_names if n != "GIT_TERMINAL_PROMPT"]
        # Re-analyse everything that follows as a command in its own right.
        for a in args:
            for sub in split_segments(a):
                r = walk(sub, depth + 1, outer_env=inner)
                if r:
                    return r
        # A wrapper takes options and values of its own (timeout 5, nice -n 10, xargs -n1)
        # before the command, and the guard keeps no per-wrapper option table. So every
        # suffix of the arguments is walked as a command: one of them starts at the real one.
        for k in range(len(args)):
            r = walk(shlex.join(args[k:]), depth + 1, suffixes=False, outer_env=inner)
            if r:
                return r
        return None

    if head in WRAPPER_FLAG:
        flags = WRAPPER_FLAG[head]
        for j, a in enumerate(args):
            if a in flags and j + 1 < len(args):
                payload = args[j + 1]
                for sub in split_segments(payload):
                    r = walk(sub, depth + 1, outer_env=env_names)
                    if r:
                        return r
                # A shell payload can be parsed as shell. A python/node/perl payload
                # cannot - `subprocess.run(["git","commit"])` is not a shell command,
                # so the walk above sees nothing. Deciding what arbitrary code will
                # execute is undecidable, so the rule is coarse on purpose: an
                # interpreter payload may not mention git at all.
                if head in INTERPRETER and re.search(r"\bgit\b", payload):
                    return "%s payload mentions git - run git directly so the guard can read it" % head
        # A wrapper invoked without its eval flag is an ordinary command.

    if head == "git":
        return check_git(args, env_names)

    if head == "gh":
        return check_gh(args)

    if head in FORBIDDEN_PM:
        return "this is a bun-only project - use bun equivalents (saw %r)" % head

    if head == "rm":
        joined = " ".join(args)
        if re.search(r"(^|\s)(/|~|\$HOME|\$\{HOME\})/*\*?(\s|$)", joined) or "--no-preserve-root" in joined:
            return "destructive rm against a root or home path"

    return None

# No AI attribution (owner rule, 2026-11-25). A commit, PR, issue or comment written from here
# never carries a generated-by footer, a co-author or session trailer, or a claude.ai session
# link. The markers live in .github/attribution-markers.json, which ci reads too.
#
# A write is checked over the raw command (heredocs included), each argument on a line of its
# own (so a `-m` trailer starts a line, as in the commit), every body text an argument carries,
# and every body file it sends. Variables assigned earlier in the same command are expanded. A
# variable left in the file-name part of a body-file path (a loop variable) becomes a glob, and
# every file it can name is read. What the guard still cannot read is refused, never assumed
# clean: a command substitution, stdin from a pipe, an unknown variable, a missing file.
ATTR_WRITE = re.compile(
    r"\bgit\b[^\n]*\bcommit\b"
    r"|\bgh\s+(pr|issue|release)\s+(create|edit|comment|review|close|reopen)\b"
    r"|\bgh\s+api\b[^\n]*(\s(-X|--method)[=\s]*(POST|PATCH|PUT)\b|\s(-f|-F|--field|--raw-field|--input)[=\s])",
    re.I,
)
ATTR_VAR = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)")
ATTR_ASSIGN = re.compile(r"^([A-Za-z_][A-Za-z0-9_]*)=(.*)$", re.S)
ATTR_CAT = re.compile(r"^\$\(\s*cat\s+([^\s()]+)\s*\)$")
# A flag whose value is a body file, or body text. `-F` names a body file for gh pr, issue and
# release and for git commit; for gh api it is a field (`key=value`, or `key=@file`).
ATTR_FILE_FLAGS = {"--body-file", "--input", "--notes-file", "--file"}
ATTR_TEXT_FLAGS = {"--body", "-b", "--title", "-t", "-m", "--message", "--notes", "--comment", "-c"}
ATTR_FIELD_FLAGS = {"-f", "-F", "--field", "--raw-field"}
ATTR_TEXT_FIELDS = {"body", "title", "message", "notes"}
ATTR_UNREAD = ("the guard cannot read %s (%r), so it cannot check it for AI attribution. "
               "Write the body to a file and pass its literal path.")

def attr_env(cmd):
    env = dict(os.environ)
    for seg in split_segments(cmd):
        tok = tokens(seg)
        if tok[:1] == ["export"]:
            tok = tok[1:]
        for t in tok:
            m = ATTR_ASSIGN.match(t)
            if not m:
                break
            env[m.group(1)] = m.group(2)
    return env

def attr_expand(text, env):
    for _ in range(3):
        nxt = ATTR_VAR.sub(lambda m: env.get(m.group(1) or m.group(2), m.group(0)), text)
        if nxt == text:
            break
        text = nxt
    return text

def attr_text_values(tok):
    """Body text the arguments carry. None stands for a flag whose value was split off."""
    vals = []
    long_text = {"--body", "--title", "--message", "--notes", "--comment"}
    for j, t in enumerate(tok):
        nxt = tok[j + 1] if j + 1 < len(tok) else None
        if t in ATTR_TEXT_FLAGS:
            vals.append(nxt)
        elif "=" in t and t.split("=", 1)[0] in long_text:
            vals.append(t.split("=", 1)[1])
        elif t in ATTR_FIELD_FLAGS:
            if nxt is None:
                vals.append(None)
            elif "=" in nxt and "=@" not in nxt and nxt.split("=", 1)[0] in ATTR_TEXT_FIELDS:
                vals.append(nxt.split("=", 1)[1])
    return vals

def attr_file_refs(tok):
    """Body files the arguments send. None stands for a flag whose value was split off."""
    refs = []
    names = [basename(t) for t in tok]
    gh_body = "gh" in names and any(t in ("pr", "issue", "release") for t in tok)
    commit = "git" in names and "commit" in tok
    for j, t in enumerate(tok):
        nxt = tok[j + 1] if j + 1 < len(tok) else None
        if "=@" in t:
            refs.append(t.split("=@", 1)[1])
        elif t in ATTR_FILE_FLAGS or (t == "-F" and (gh_body or commit)):
            refs.append(nxt)
        elif "=" in t and t.split("=", 1)[0] in ATTR_FILE_FLAGS:
            refs.append(t.split("=", 1)[1])
    return refs

def attr_file_texts(ref, env, cmd):
    """The contents of every file `ref` can name, or the reason it cannot be read."""
    p = attr_expand(ref, env)
    if p == "-":
        return [] if "<<" in cmd else ATTR_UNREAD % ("a body read from stdin", ref)
    if "$(" in p or chr(96) in p:
        return ATTR_UNREAD % ("a body-file path built by a command", ref)
    p = ATTR_VAR.sub("*", p)
    # Only the file name may hold a variable, and never all of it: a bare `$X` would glob the
    # whole working directory and read whatever happens to be there.
    if "$" in p or "*" in os.path.dirname(p) or not os.path.basename(p).replace("*", ""):
        return ATTR_UNREAD % ("a body-file path", ref)
    for cand in attr_paths(p):
        if "*" in cand:
            found = sorted(n for n in glob.glob(cand) if os.path.isfile(n))
        else:
            found = [cand] if os.path.isfile(cand) else []
        if not found:
            continue
        out = []
        for name in found[:5000]:
            try:
                with open(name, encoding="utf-8", errors="replace") as fh:
                    out.append(fh.read(1 << 20))
            except (OSError, ValueError):
                return ATTR_UNREAD % ("a body file", name)
        return out
    return ATTR_UNREAD % ("a body file that does not exist", ref)

def attr_paths(p):
    """Where a body-file path can point: as given, under the session cwd, as a Windows path."""
    cands = [p]
    if CWD and not os.path.isabs(p):
        cands.append(os.path.join(CWD, p))
    m = re.match(r"^/([A-Za-z])/(.*)$", p)
    if m:
        cands.append(m.group(1) + ":/" + m.group(2))
    if p.startswith("/") and shutil.which("cygpath"):
        try:
            out = subprocess.run(["cygpath", "-w", p], capture_output=True, text=True, timeout=5)
            if out.stdout.strip():
                cands.append(out.stdout.strip())
        except Exception:
            pass
    return cands

def attr_reason(cmd):
    # A backslash-newline continues a command, and must not hide a write behind a line break.
    cmd = cmd.replace(chr(92) + "\r\n", " ").replace(chr(92) + "\n", " ")
    if not ATTR_WRITE.search(cmd):
        return None
    try:
        with open(sys.argv[1], encoding="utf-8") as fh:
            pats = [re.compile(p, re.I | re.M) for p in json.load(fh)["patterns"]]
    except Exception:
        return "could not read .github/attribution-markers.json - refusing a commit or GitHub write unchecked"
    env = attr_env(cmd)
    texts = [cmd]
    for seg in split_segments(cmd):
        tok = tokens(seg)
        texts.append("\n".join(tok))
        if not ATTR_WRITE.search(seg):
            continue
        for val in attr_text_values(tok):
            if val is None:
                return ATTR_UNREAD % ("a body built by a command", seg)
            v = attr_expand(val, env)
            cat = ATTR_CAT.match(v.strip())
            if cat:
                got = attr_file_texts(cat.group(1), env, cmd)
                if isinstance(got, str):
                    return got
                texts.extend(got)
            elif ("$(" in v or chr(96) in v) and "<<" not in v:
                return ATTR_UNREAD % ("a body built by a command", val)
            elif ATTR_VAR.search(v):
                return ATTR_UNREAD % ("a body taken from a shell variable", val)
            else:
                texts.append(v)
        for ref in attr_file_refs(tok):
            if ref is None:
                return ATTR_UNREAD % ("a body file named by a command", seg)
            got = attr_file_texts(ref, env, cmd)
            if isinstance(got, str):
                return got
            texts.extend(got)
    for text in texts:
        for pat in pats:
            hit = pat.search(text)
            if hit:
                return ("AI attribution in a commit or GitHub write (%r): this repo never carries a "
                        "generated-by footer, a co-author or session trailer, or a claude.ai session "
                        "link. Remove it and retry." % hit.group(0).strip())
    return None

EXPORTED = exported_names(CMD)
for segment in split_segments(CMD):
    reason = walk(segment)
    if reason:
        emit(reason)

reason = attr_reason(CMD)
if reason:
    emit(reason)

sys.exit(0)
' "$MARKERS" 2>/dev/null)

# If python3 is unavailable the guard cannot reason about the command. Refuse rather
# than allow: an unenforced rule is the failure mode this hook exists to prevent.
if [ $? -ne 0 ] && [ -z "$VERDICT" ]; then
  echo "BLOCKED by .claude/hooks/pre-bash-guard.sh: guard could not run (python3 missing?)" >&2
  echo "Rationale: this hook fails closed - fix the guard rather than bypassing it." >&2
  exit 2
fi

if [ -n "$VERDICT" ]; then
  echo "BLOCKED by .claude/hooks/pre-bash-guard.sh: $VERDICT" >&2
  echo "Rationale: repo contract - agents commit on claude/* branches and open PRs; main is protected by a ruleset." >&2
  echo "Read-only git is allowed (status, diff, log, show, rev-parse, ls-files, ...)." >&2
  exit 2
fi

exit 0
