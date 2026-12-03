---
'@flare-engine/ecs': minor
---

**Breaking:** `_resetComponentIds` is removed (#172, ADR-0012 row 1). It was marked `@internal`,
documented as for testing only, and `@deprecated` since 0.4.14. `@flare-engine/ecs` no longer
exports it, so an import of it fails to compile.

**Migration:** delete the call and its import. A `World` keys component storage by the
`ComponentDef` object, so a new `World` per test starts with no component data.

There is no id counter left to rewind: the same release removes `ComponentDef.id` and the cap on
component definitions (#173, ADR-0012 rows 2 and 3), so a test can call `defineComponent` in its
body as often as it likes.

<!-- symbols-ok: ComponentDef.id -->
<!-- `ComponentDef.id` is the member the #173 changeset removes in this same release. -->
