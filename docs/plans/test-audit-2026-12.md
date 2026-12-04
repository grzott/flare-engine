# Test audit 2026-12

A read-only audit of every engine test at `169304dc`, run before the 0.5.0 cut. Each finding was
re-checked against the code by a second reader. The findings are filed as issues #708–#742, one
issue per severity and package group, and the docs site's sync tests as flare-engine-page#186:

- **#708–#713:** defects the audit found in package source (#708–#711) and in the pre-bash guard
  (#713), and one JSDoc correction (#712).
- **#714–#719:** critical: tests that pass while the behaviour they name is broken.
- **#720–#732:** important: missing contract cases and vacuous tests.
- **#733–#742:** moderate: test hygiene.

This file is the `Design:` line for the `size:l` issues in that range (`/start` Step 3). An issue's
body lists its items; this file holds the rules every item follows, so the bodies do not repeat
them.

## Rules for every item

1. **Test files only.** `**/tests/**`, `*.test.*`, test support and fixtures. Nothing under
   `packages/*/src` or `benchmarks/src` changes: those paths make the perf lanes stale. An item that
   needs a source change, or whose rewritten test fails on `main` because the source is wrong, is
   left out and named in the PR so it can be filed on its own.
2. **The second reader wins.** Where an item's "Second reader" note disagrees with its finding, the
   note is right. A detail the note is silent on is unverified: confirm it at HEAD before relying
   on it. An item the code has already fixed or removed since `169304dc` is skipped and named in
   the PR.
3. **Prove each rewritten or added test.** Apply a temporary one-line source mutation that breaks
   the behaviour the test names, see the test fail, revert, see it pass. The PR lists each test,
   its mutation and the failure seen. No mutation is committed. A rename, a comment fix or a
   duplicate removed needs no mutation; the PR says which items those were.
4. **Never weaken.** Do not delete an assertion that can still fail. Replace a vacuous one with one
   that fails when the behaviour breaks. Deleting a whole test file holds the PR for the owner
   (the risk classifier holds any deletion); say in the PR why the file carried nothing.
5. **Bench items wait.** Items under `benchmarks/` and `apps/bench-web/` are taken only after the
   owner's benchmark rewrite merges, against the new code. Until then the PR names them and says
   `Refs #<n>`, under the `/start` Step 6 rules for a PR that leaves its issue open.

## Size

One PR per issue, covering every item. These issues hold 13 to 61 items and a runner session has
90 minutes, so commit and push the branch after each package's items pass their tests. A session
that times out then leaves its work on `origin`, and the next run resumes the branch (`/start`
Steps 1 and 4) instead of starting over. The gate runs once, before the PR opens.
