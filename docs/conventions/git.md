# Git Conventions

## Commit format

Conventional Commits, subject-only, single-line, ≤72 chars, lowercase, no trailing period, no emoji, no body.

```
<type>(<scope>): <subject>
```

Types: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `build`, `ci`, `chore` (enforced by `commitlint.config.ts`).
Scope: package name (e.g. `math`), app name (`bench-dashboard`), or area (`docs`, `plans`, `release`).

Examples:
```
feat(math): add Vec2.normalizeOut zero-alloc helper
test(postfx): cover triggerTimed enable, expiry, retrigger
docs(api-specs): add createBootTrace under @flare-engine/debug
fix(release): concretize workspace deps to caret versions
```

## Constraints

- Never include `Co-Authored-By: Claude` trailer. Repo convention is single-author commits.
- Subject describes WHY the change matters, not just WHAT changed. Imperative mood ("add", "fix", "refactor", not "added" or "fixes").
- Split by concern: separate `feat` / `test` / `docs` commits when changes span concerns.
- Never amend a published commit. Create a new commit instead.

## Workflow

Who commits, on which branch, and how a change reaches `main` is stated once, in
[CLAUDE.md](../../CLAUDE.md#workflow) (Workflow and Boundaries): builders never run `git add` /
`git commit` / `git push`; the `/start` or `/close` session does. Outside contributors follow
[CONTRIBUTING.md](../../CONTRIBUTING.md#development-workflow).

If a commit hook fails, fix the underlying issue, re-stage, create a NEW commit. Never use `--no-verify`.

## Branches

- Main branch: `main`. It takes changes only through pull requests; the rules are in
  [CLAUDE.md](../../CLAUDE.md#boundaries) (Boundaries).
