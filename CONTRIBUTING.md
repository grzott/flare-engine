# Contributing to Flare

Thanks for your interest in Flare! This is a modular 2D engine for React Native + Web (animation, gamification, interactive UI, and games), built on Skia. We welcome bug reports, feature requests, documentation fixes, and code contributions — no contribution is too small.

> **Flare is pre-1.0**, so the public API can still change between minor releases. If you're planning a substantial change, open an issue or discussion first so we can align before you invest the effort.

---

## Quick Start

```bash
bun install          # Install all dependencies
bun run build        # Build all packages (turbo, dependency-ordered)
bun run test         # Run the full test suite
```

First-time setup needs [Bun](https://bun.sh) 1.3.11 — the version pinned in the root
`package.json` `packageManager` field and used by CI. The committed `bun.lock` is the text
lockfile format, which older Bun releases cannot read.

---

## Ways to Contribute

- **Bug reports.** Open a GitHub Issue with a minimal reproduction — a failing `bun test` snippet or a small standalone repo is ideal.
- **Feature requests.** Open a Discussion first so we can scope it against the [roadmap](docs/plans/roadmap.md).
- **Docs.** Typos, clarifications, new examples — all welcome. Docs live under [docs/](docs/README.md) and in each package's README, and follow the [documentation standard](docs/documentation-standard.md).
- **Code.** See the workflow below.

---

## Development Workflow

1. Fork the repo and create a branch: `feat/<short-name>` or `fix/<short-name>`.
2. Read [docs/design/api-specs.md](docs/design/api-specs.md) before touching any public API — it's the source of truth for package contracts.
3. Implement your change in the relevant `packages/<name>/src/` directory. One concept per file.
4. Write tests in `packages/<name>/tests/<module>.test.ts`. Cover edge cases.
5. Run local verification:
   ```bash
   bun run test             # or: cd packages/<name> && bun run test
   bun run typecheck        # per-package, src only
   bun run lint
   bun run build
   bun run typecheck:tests  # your tests' own types — needs the build above
   ```
   `bun run typecheck` is per-package and covers `src` only, so it never looks
   at the file you wrote in step 4. `typecheck:tests` is the one that does. It
   runs against built `dist` type declarations, so run it after `bun run build`.
6. Add a changeset if the change is user-facing:
   ```bash
   bun changeset
   ```
   Pick `patch` unless you have an accepted ADR. Versioning is lockstep, so a `minor` or `major`
   moves all 43 packages at once — `bun run check:bump` refuses an above-patch changeset that does
   not cite an `ADR-NNNN` from `docs/design/` with `Status: Accepted`. If you believe your change
   warrants one, propose the ADR in the PR rather than raising the level and waiting for the gate
   to stop you. See [`docs/design/adr-0000-template.md`](docs/design/adr-0000-template.md).
7. Commit using Conventional Commits (enforced by commitlint): `feat(math): add Vec2.lerp`.
8. Push and open a Pull Request. CI runs more than step 5 does — on top of lint / typecheck /
   test / build / typecheck:tests it gates `check:deps`, `check:changeset`, `check:exports`,
   `check:exported-types`, `check:nodenext`, `check:readme`, `check:api`, `check:ts-floor`,
   `check:changeset-symbols`, `check:perf` and `check:perf-bytes`. Run
   `bun run check:deps && bun run check:changeset && bun run check:exports && bun run check:exported-types && bun run check:nodenext && bun run check:readme`
   locally if you want the same answer before pushing. `check:perf-freshness` does not run on a
   pull request: it blocks the publish (`bun run release`) when the benchmark captures no longer
   match the code.

After a publish, Pan Tvardowski (a private, unreleased consumer game in its own repo) runs a nightly
`Engine Compat` workflow that is the post-publish drift signal — it floats `@flare-engine/*` to the
latest in-range versions and runs PT's full gate. **Engine minor bumps (`0.x` → `0.x+1`) fall
outside PT's caret ranges and silently freeze that guard** — bumping PT's `@flare-engine/*`
ranges is part of every minor release.

---

## How this is built

Flare is built with an **AI-directed agent workflow**. The implementation is written by coding
agents; the architecture, the decisions, the verification and the review are the author's.

- **Agents implement, under contract.** Scoped builder agents work from a written queue, each
  restricted to a directory it may not leave. They are instructed never to run `git add`,
  `git commit` or `git push`: the coordinating session commits, after the gate.
- **No agent puts a change on `main` by its own say.** A guard hook refuses an agent's push to
  anything but a `claude/*` branch, and the `main` ruleset takes changes only through pull requests
  whose `ci` and `risk-gate` checks pass. A written policy
  ([risk-policy.json](.github/risk-policy.json)) sorts each pull request: one it classes as low risk
  merges once CI and an automated review of the diff pass; one that moves the public API, a manifest,
  the harness, a workflow, a licence or the gate itself, or changes the source of a package that
  handles save data or purchases, is held until the owner approves it.
- **Gates decide green, not the agent.** A gate that cannot be made to fail is not a gate, so each
  one is proven able to redden. The gate script is the authoritative list of what must pass.
- **One source per fact.** No mirror rows, no duplicate changelogs. Where two documents disagree, one
  of them is wrong — and that has happened, which is why the rule exists.
- **Decisions include rejections.** `planck.js` was evaluated for physics and never adopted; it
  appears in no `package.json` in this repo, and collision is `@flare-engine/physics` with rigid
  bodies in `@flare-engine/dynamics`. `CoroutineManager` in `@flare-engine/core` was built, shipped
  and then not used by Pan Tvardowski, which runs an FSM instead. Both are the pattern: build,
  measure, reject, and say so.

### What this means for your PR

- **The conventions are enforced, not aspirational.** `bun run check:deps` enforces the tier rule;
  Biome enforces named exports and `import type`; the gate script is the authoritative list of what
  must pass. If a rule is not enforced anywhere, treat it as advice.
- **Docs can be wrong; the code cannot.** Where a document and the code disagree, the code wins —
  please file it. That has happened more than once and the corrections are recorded in place rather
  than quietly overwritten.
- **An audit finding's prose is an argument, not a measurement.** Findings docs carry a defect claim
  that was verified and an impact/severity/fix that often was not. See `AGENTS.md`.
- **Review expectations are the same for everyone.** Agent-written or human-written, the diff has to
  survive the same gates and the same reading.

---

## Project Layout

- [packages/](packages/) — the 43 `@flare-engine/*` packages, the `@flare-engine/create` scaffolder included. See [README.md](README.md#packages) for the layer map.
- Pan Tvardowski — private, unreleased Expo game (alpha) in its own repo; device-verified end-to-end consumer of `@flare-engine/*` from npm.
- [apps/bench-dashboard/](apps/bench-dashboard/) — Next.js visualizer for benchmark results.
- [apps/bench-web/](apps/bench-web/) — the web benchmark app, driven by Playwright; browser tests live here too.
- [benchmarks/](benchmarks/) — perf harness.
- [docs/](docs/README.md) — design, plans, references.

Each package follows the same layout:

```
packages/<name>/
├── package.json
├── tsconfig.json
├── tsdown.config.ts
├── src/
│   ├── index.ts         # Barrel — named exports only
│   └── <module>.ts      # One file per concept
└── tests/
    └── <module>.test.ts # One test file per source file
```

---

## Conventions at a Glance

| Concern       | Rule                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------ |
| TypeScript    | Strict, ES2022, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, no `any`, no `@ts-ignore`    |
| Exports       | Named only. No default exports. No `export *` barrels (except `@flare-engine/engine`).           |
| Dependencies  | Equal-or-lower tier only — layer N may import from layer ≤ N, never higher. No circular imports. Enforced by `scripts/check-deps-tiers.mjs`; tier map: [architecture.md](docs/design/architecture.md#layer-diagram). |
| Hot paths     | Zero-alloc — no `new` inside `update()` / `render()`. Use plain objects + static methods.        |
| Lint + Format | [Biome](https://biomejs.dev). Run `bun run lint:fix` to auto-fix. Never Prettier or ESLint.      |
| Commits       | Conventional Commits, ≤72 chars, no emoji. Example: `feat(ecs): cache archetype bitmask`.        |
| Tests         | `bun run test` (not bare `bun test`: some packages run one process per test file). One test file per source file. Cover `NaN`, `Infinity`, zero, negative, edge inputs. |
| Versioning    | Changesets (lockstep — one shared version across every `@flare-engine/*` package).               |

Longer versions live in [AGENTS.md](AGENTS.md).

---

## Sign-off (DCO)

Outside contributions are accepted under the [Developer Certificate of Origin 1.1](https://developercertificate.org/): by signing off a commit you certify that you wrote it, or otherwise have the right to submit it under the project's license. Sign off every commit with `git commit -s`. It adds a trailer like this:

```text
Signed-off-by: Your Name <you@example.com>
```

The email must match the commit's author email. The `dco` check on your pull request lists any commit without a matching sign-off. To fix commits already pushed, run `git rebase --signoff main` and force-push the branch.

Commits by the maintainer and the project bot are exempt; they follow the repo's commit rules in [AGENTS.md](AGENTS.md). So are the automated commits from Dependabot and from the release workflow (`github-actions[bot]`).

---

## PR Checklist

- [ ] Tests cover the new behavior and edge cases
- [ ] `bun run typecheck` clean
- [ ] `bun run lint` clean
- [ ] `bun run test` green
- [ ] `bun run build` green (verifies the full dep chain)
- [ ] `bun run typecheck:tests` clean (type-checks `tests/`, which `typecheck` does not)
- [ ] Changeset added for user-facing changes
- [ ] Docs updated if the public API moved (`docs/design/api-specs.md`, package README, etc.)
- [ ] Commit subjects follow `type(scope): description` and are ≤72 chars
- [ ] Every commit is signed off (`git commit -s`, see [Sign-off (DCO)](#sign-off-dco))

---

## Code of Conduct

Be kind, assume good intent, and keep discussion focused on the work. This project adopts the [Contributor Covenant 2.1](CODE_OF_CONDUCT.md) — please read it before participating.

---

## License

By contributing you agree that your contributions are licensed under the project's [Apache-2.0 license](LICENSE).
