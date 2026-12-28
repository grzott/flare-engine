# Flare Documentation

Entry point for everything under `docs/`. Each subdirectory has a distinct purpose — reach for the right one first.

## Layout

| Folder                     | Purpose                                                                                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [design/](design/)         | Canonical design — architecture, API contracts, dependency rationale, ecosystem landscape, native strategy. **Source of truth for the public API surface.** |
| [plans/](plans/)           | Forward-looking execution plans. The active roadmap lives here; completed phase details move to archival over time.                                         |
| [references/](references/) | Living reference material: benchmarks, CanvasKit parity audit, CLI tooling background.                                                                       |
| [conventions/](conventions/) | Code style and git conventions the builders and the gate enforce.                                                                                          |
| [recipes/](recipes/)       | Task-shaped how-tos for consumers (save migrations, testing ui under bun, tilemap collision, bullet pool, a postfx pass).                                    |
| [history/](history/)       | Archived plans kept for provenance, not for execution.                                                                                                       |

## Files

### Top level

- [work-tracking.md](work-tracking.md) — how work is tracked on GitHub issues: labels, status, milestones, issue shape.
- [documentation-standard.md](documentation-standard.md) — how the documentation is written; a copy of the docs site's master.

### design/

- [api-specs.md](design/api-specs.md) — **Canonical.** Per-package public API tables. Divergence from code is treated as a spec bug.
- [architecture.md](design/architecture.md) — Layer diagram, dependency flow, game-loop order, rendering pipeline, tooling rationale.
- [dependencies.md](design/dependencies.md) — External + peer dep rationale, ECS / physics / audio library comparisons.
- [ecosystem.md](design/ecosystem.md) — Competitive landscape: RN gaming, web TS engines, shipped RN games.
- [native-acceleration.md](design/native-acceleration.md) — Phase-10 strategy for Nitro C++ modules (data-gated, post-Phase-8 benchmarks).
- [lighting-2-5d.md](design/lighting-2-5d.md) — 2.5D lighting strategy: SkSL RuntimeEffect on the existing Skia stack, not WebGPU.
- [shape-atlas-and-sprite-colour.md](design/shape-atlas-and-sprite-colour.md) — the shape atlas and how a sprite takes its colour.
- Architecture decision records: `adr-0001` to `adr-0013`, one file each (`design/adr-NNNN-*.md`), written from [adr-0000-template.md](design/adr-0000-template.md). A breaking change needs an accepted one.

### plans/

- [roadmap.md](plans/roadmap.md) — Where the engine stands, how work is tracked, the milestones and the epics.
- [todo.md](plans/todo.md) — retired 2026-11-04; the queue is [GitHub issues](https://github.com/grzott/flare-engine/issues) by [milestone](https://github.com/grzott/flare-engine/milestones).
- [road-to-oss-2026-09.md](plans/road-to-oss-2026-09.md) — **the launch SoT**: row specs, freeze protocol, flip sequencing.
- Pan Tvardowski — a private, unreleased consumer game (alpha), in its own repo since 2026-06-10. Public showcases: [flareengine.dev](https://flareengine.dev).

### references/

- [benchmarks.md](references/benchmarks.md) — Microbench + device FPS results (regenerated from `benchmarks/results/`).
- [canvaskit-parity.md](references/canvaskit-parity.md) — Audit of CanvasKit web parity for every Skia API Flare uses.
- [cli-image-tooling.md](references/cli-image-tooling.md) — Tooling background for `@flare-engine/cli` (sharp + maxrects-packer decisions).

### conventions/ · recipes/ · history/

- [conventions/code.md](conventions/code.md) · [conventions/git.md](conventions/git.md) — the rules the gate enforces.
- [recipes/save-migrations.md](recipes/save-migrations.md) — versioned save files with `@flare-engine/storage`.
- [recipes/testing-ui-under-bun.md](recipes/testing-ui-under-bun.md) — import `@flare-engine/ui` and `@flare-engine/ui-shop` under `bun test`.
- [recipes/tilemap-collision.md](recipes/tilemap-collision.md) — load a Tiled map, draw it under the sprites, slide a body against its solid tiles.
- [recipes/bullet-pool.md](recipes/bullet-pool.md) — fire and recycle bullets with a pre-allocated `Position` pool and a permanent ECS query.
- [recipes/postfx-pass.md](recipes/postfx-pass.md) — bind a `@flare-engine/postfx` chain to `<GameView>` and drive it at runtime.
- `@flare-engine/ui-fx` (Beta) — one recipe per task:
  - [recipes/ui-fx-shatter-delete-row.md](recipes/ui-fx-shatter-delete-row.md) — shatter a list row when its item is deleted.
  - [recipes/ui-fx-disintegrate-toast.md](recipes/ui-fx-disintegrate-toast.md) — crumble a toast into grains on dismiss.
  - [recipes/ui-fx-tooltip-emerge.md](recipes/ui-fx-tooltip-emerge.md) — a tooltip that emerges from shadow, live or shader.
  - [recipes/ui-fx-custom-sequence.md](recipes/ui-fx-custom-sequence.md) — `sequence`, `parallel`, `stagger`, `delay`, and named presets.
  - [recipes/ui-fx-wrap-ui-components.md](recipes/ui-fx-wrap-ui-components.md) — animate `@flare-engine/ui` components inside a `FlareView`.
  - [recipes/ui-fx-scrub-progress.md](recipes/ui-fx-scrub-progress.md) — drive an effect from scroll or a slider with `progress`.
  - [recipes/ui-fx-flip-card-swap.md](recipes/ui-fx-flip-card-swap.md) — a 3D flip that changes content edge-on with `swap()`.
  - [recipes/ui-fx-iris-theme-switch.md](recipes/ui-fx-iris-theme-switch.md) — an iris that opens on the new theme with `swap()`.
  - [recipes/ui-fx-custom-preset.md](recipes/ui-fx-custom-preset.md) — `defineLivePreset` and `shaderEffect`.
- [history/build-plan-archive.md](history/build-plan-archive.md) — archived build plan; provenance only.

## See also

- [AGENTS.md](../AGENTS.md) — conventions, commands, architecture summary (root of the repo).
- [CONTRIBUTING.md](../CONTRIBUTING.md) — how to contribute.
- [.claude/agents/](../.claude/agents/) — builder subagents (`engine-builder`, `game-builder`).
- [.claude/skills/](../.claude/skills/) — workflow + domain skills (start/close, game-dev, scaffolder, tier-2 stubs).
