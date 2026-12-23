---
'@flare-engine/ecs': patch
---

`World.step()` no longer skips a system when a system calls `removeSystem` during the step. Removing the running system, or one that had already run, moved the next system into the slot just visited, so that system did not run in that step: with systems `once`, `move` and `render`, where `once` removes itself, the first step ran `once` and `render` only. Every remaining system now runs. A system removed during a step does not run again in it, and removing a later system still keeps it from running in that step.

A query with no required component now holds entities spawned after it was built. `world.query()` with no arguments and a `queryBuilder()` with only `without(...)` match an entity that has no component, but `spawn()` did not tell queries about the new entity: it joined such a query only once a component was added to it or removed from it, while an entity spawned before the query was built was in it from the start. `spawn()` now adds the entity and the query's `onEntityAdded` fires then, not at the first `add`. `spawn()` walks the registered queries only while a query of this kind is registered; without one it does a single extra check.
