---
'@flare-engine/ecs': minor
---

**Breaking:** `_resetComponentIds` is removed (#172, ADR-0012 row 1). It was marked `@internal`,
documented as for testing only, and `@deprecated` since 0.4.14. `@flare-engine/ecs` no longer
exports it, so an import of it fails to compile.

**Migration:** delete the call and its import. A `World` keys component storage by the
`ComponentDef` object, so a new `World` per test starts with no component data whatever ids its
definitions hold.

Nothing rewinds the id counter any more, so every `defineComponent` call spends one of the 32
definitions a copy of the package allows, and the 33rd still throws. A test that called
`defineComponent` in its body after a reset has to define that component once at module scope
instead.
