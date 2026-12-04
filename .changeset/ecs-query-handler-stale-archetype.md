---
'@flare-engine/ecs': patch
---

**Fixed:** a query stays correct when an `onEntityAdded` / `onEntityRemoved` handler changes the
entity it is being told about (#762). The `World` notifies its queries in creation order; when a
handler called `world.add` or `world.remove` on that same entity, the queries created after the
handler's query were then settled against the components the entity held before the handler ran.
A query could end up without an entity that matches it, or holding one that no longer does, and
fire `onEntityAdded` / `onEntityRemoved` for that wrong result. In a `World` with more than 32
component types this happened only when the handler's change was to one of the first 32 types
registered.

A handler that called `world.destroy` on that entity had the same cause: the queries created after
the handler's query took the destroyed entity back and kept its id in `entities`.

Handlers that leave the notified entity alone, including ones that change other entities, behave
as before.
