---
'@flare-engine/debug': minor
---

**Breaking:** the `StatsTracker` class is removed (#177, ADR-0012 row 6). It was `@deprecated` since
0.4.19. `@flare-engine/debug` no longer exports it, so importing it or writing `new StatsTracker()`
fails to compile, and untyped code reads `undefined`.

**Migration:** replace `new StatsTracker()` with `createStatsTracker()`, and a `StatsTracker` type
annotation with `StatsTrackerHandle`. The handle has the same five members — `stats`,
`updateFromClock`, `setEntityCount`, `setDrawCalls` and `reset` — with the same signatures. It is a
plain object, not a class instance, so an `instanceof StatsTracker` check or a subclass has no
replacement.
