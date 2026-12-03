---
'@flare-engine/ecs': minor
---

**Breaking:** `SystemDef._worldFn` is removed (#175, ADR-0012 row 4). It was `@deprecated` since
0.4.10. `defineSystem` no longer returns it and the `SystemDef` type no longer has it, so reading
it fails to compile, and untyped code reads `undefined`.

**Migration:** replace `._worldFn` with `.worldFn` — the same function reference, so `addSystem`
and `removeSystem` behave the same.
