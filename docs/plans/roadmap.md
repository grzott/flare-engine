# Flare Roadmap

Flare is a 2D engine that runs the same code on Web and React Native: animation, gamification,
interactive UI, and games. This page says where the engine stands and how its work is tracked. The
work itself lives in [GitHub issues](https://github.com/grzott/flare-engine/issues).

## Where things stand

- **Public since 2026-10-26.** The repo and all 43 scoped `@flare-engine/*` packages are public;
  every release since `0.4.5` is published from CI with npm provenance, and since `0.4.6` through npm
  Trusted Publishing. Read [CHANGELOG.md](../../CHANGELOG.md) for the current version.
- **One version line.** The 43 packages move in lockstep (Changesets `fixed`). The `0.5.x` line takes
  patches; breaking changes wait for `0.6.0`, the next planned minor, each behind an accepted ADR
  ([versioning-and-announcements.md](versioning-and-announcements.md)).
- **Architecture.** Layered packages with downward-only dependencies. The tier map lives once, in
  [architecture.md](../design/architecture.md#layer-diagram); the rule is stated in
  [AGENTS.md](../../AGENTS.md) and enforced by `bun run check:deps`. The API contract is
  [api-specs.md](../design/api-specs.md).
- **Consumers.** [flareengine.dev](https://flareengine.dev) runs four playable demos and five
  animations on the published packages in the browser. Pan Tvardowski, a private game in alpha,
  consumes the engine from npm on Android. What consumers asked for is recorded in the
  `docs/plans/*-needs-*.md` documents.

## How work is tracked

- **One issue, one PR.** Every piece of engine work is an issue with a type, a scope, a size and a
  priority label, in a milestone ([work-tracking standard](../work-tracking.md)).
- **The owner approves a milestone's work** by labelling its issues `status:ready`, except
  `owner-action` issues, which are the owner's own. `/start next` takes the next approved issue in milestone
  due-date order and opens one PR on a `claude/*` branch.
- **PRs merge through the gate:** `ci` and `risk-gate` must pass; held changes
  ([risk-policy.json](../../.github/risk-policy.json)) wait for the owner.
- **History:** merged PR descriptions. `todo.md` was the queue until 2026-11-04; its last full
  version is `f5464ae`, and `SESSION_LOG.md` is frozen as of 2026-10-30.

## Milestones

| Milestone | What it holds |
| --- | --- |
| [0.5.2](https://github.com/grzott/flare-engine/milestone/17) | Defects found in 0.5.0 and 0.5.1, the fixes from the audit of every package, sound file loading in `audio`, and the two ui-fx issues that block the company page launch |
| [0.5.3](https://github.com/grzott/flare-engine/milestone/18) | Effects that play as a page scrolls, after the first part of the [web effects design](ui-fx-web-2026-12.md) |
| [TypeScript 7](https://github.com/grzott/flare-engine/milestone/14) | The typecheck gates and tooling on the Go-native TypeScript 7 compiler; shipped JS and `.d.ts` stay byte-identical |
| [0.5.4](https://github.com/grzott/flare-engine/milestone/19) | Sand presets, the endless strip and optional light-page colours |
| [Company page](https://github.com/grzott/flare-engine/milestone/12) | The web effects the owner's company page needs from ui-fx; the page is ui-fx's dogfood |
| [February patch](https://github.com/grzott/flare-engine/milestone/20) | A `0.5.x` patch with the groundwork for `0.6.0` and the announcements of its breaking changes |
| [Consumer asks](https://github.com/grzott/flare-engine/milestone/6) | Additive features a named consumer asked for |
| [0.6.0](https://github.com/grzott/flare-engine/milestone/21) | The breaking changes that settle the `ui-fx` API while it is Beta, under one ADR |
| [Adoption basics](https://github.com/grzott/flare-engine/milestone/8) | Quickstart, the documentation standard, TSDoc coverage, first issues |
| [Skia 3 and Graphite](https://github.com/grzott/flare-engine/milestone/15) | Getting ready for react-native-skia 3.x: Graphite measured on the Pixel 7, additive API changes, the ADR; the move itself waits for an Expo SDK that bundles 3.x |
| [Perf](https://github.com/grzott/flare-engine/milestone/7) | Benchmark suites, device lanes, perf-protocol automation |
| [Owned devices](https://github.com/grzott/flare-engine/milestone/13) | Work that waits on the owner's Mac, iPhone or a floor Android phone |
| [UI Canvas](https://github.com/grzott/flare-engine/milestone/11) | `@flare-engine/ui-canvas`, Skia-drawn components on the UI thread, animated by ui-fx and built on `ui` ([plan](ui-canvas-2026-11.md)) |

In due-date order; a milestone with no due date comes last. The dates live on the
[milestones page](https://github.com/grzott/flare-engine/milestones); they are targets, and the owner
moves them.

## Epics

Larger work with no milestone yet. Each item becomes its own issues once it has a design and, for a
new module, a named consumer.

- [#180](https://github.com/grzott/flare-engine/issues/180) Desktop builds and Steam (ADR-0005,
  [desktop-steam-2026-09.md](desktop-steam-2026-09.md)).
- [#181](https://github.com/grzott/flare-engine/issues/181) Devtools inspector, typed manifests, docs
  playground.
- [#182](https://github.com/grzott/flare-engine/issues/182) Engine modules waiting for a named
  consumer ([roadmap-post-flip.md](roadmap-post-flip.md)).
- [#420](https://github.com/grzott/flare-engine/issues/420) UI FX. The package is published as Beta
  since 0.5.0; the epic stays open for its three device checks (#379, #380 and #418), which are in
  the Owned devices milestone.

## Records

- The launch: [road-to-oss-2026-09.md](road-to-oss-2026-09.md), [flip-runbook.md](flip-runbook.md),
  [manual-test-protocol.md](manual-test-protocol.md).
- Engine phases 0–9: [docs/history/build-plan-archive.md](../history/build-plan-archive.md).
- Conventions: [AGENTS.md](../../AGENTS.md). Design decisions: the ADRs in [docs/design](../design).
