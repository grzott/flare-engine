---
'@flare-engine/ecs': patch
---

**Fixed:** a query created inside an `onEntityAdded` / `onEntityRemoved` handler is now right about
the entity the handler was being told about when creating the query registers the `World`'s 33rd,
65th, … component type, the first of a new block of 32 (#770). The `World` was still notifying its
queries about that entity's change, went on to the new query, and checked it without the mask word
the new type had just added. With the 33rd type, the query's requirement on that type was ignored,
so a query on it took in an entity that lacks it and fired `onEntityAdded`. With the 65th and
later, the check could read another entity's components in place of that word, so the query could
take in an entity that lacks the type, or drop one that a `without()` on the type should keep.
`world.has` was right throughout, and so was the new query for every other entity.

Queries created outside a handler, and queries created in a handler on types the `World` already
knows, behave as before.
