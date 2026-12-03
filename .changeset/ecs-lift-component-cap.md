---
'@flare-engine/ecs': minor
---

**Breaking:** `ComponentDef.id` and `ComponentDef.bit` are removed (#173, ADR-0012 row 2), both
`@deprecated` since 0.4.14. A `ComponentDef` is now `{ name, create() }`, and the definition object
itself is the key. Reading either member fails to compile, and so does a hand-built definition
literal that still lists them.

**Breaking:** `Query.requiredMask`, `Query.excludedMask`, the `Query` constructor and
`Query.matches()` leave the public API (#173, ADR-0012 row 3), all `@deprecated` since 0.4.14.
`Query` is now an abstract class: `new Query(…)` does not compile, and the published types carry no
mask member. A query a `World` returns is still an `instanceof Query`.

The 32-type cap is lifted. Masks are sized per `World`: a `World` registers a definition the first
time it is used there and holds as many 32-bit mask words per entity as its registered types need,
so a 33rd type neither throws from `defineComponent` nor from `World`. How many words a `World`
holds is internal and not part of the contract. A `World` can grow past 32 types while entities and
queries exist; both stay correct.

**Migration:**

- Key by the `ComponentDef` object, for example in a `Map<ComponentDef<unknown>, …>`, wherever you
  keyed by `id` or `bit`. Drop `id` and `bit` from any definition you build by hand.
- Build queries with `world.query()` or `world.queryBuilder()`, and test membership with
  `query.has(entity)`.

Three more things change with the representation:

- A `World` gives a definition its mask bit in the order it first meets it. It no longer starts
  from the definition's own `bit`.
- `QueryBuilder.build()` throws on a builder made with `new QueryBuilder(register)`. Such a builder
  used to OR each definition's `bit`; only a `World` can turn definitions into a `Query` now, so
  get the builder from `world.queryBuilder()`.
- The `@internal` methods `Query._check` and `Query._remove`, which a `World` called, are no longer
  in the published types.

<!-- symbols-ok: ComponentDef.id, ComponentDef.bit, Query.requiredMask, Query.excludedMask, Query.matches, Query._check, Query._remove -->
<!-- Each is a member this changeset removes from the published surface of `@flare-engine/ecs`. -->
