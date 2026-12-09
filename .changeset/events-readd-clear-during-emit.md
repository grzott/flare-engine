---
'@flare-engine/events': patch
---

**Fixed:** a handler removed and then added again during an emit stays subscribed. `Signal.add` and
`EventEmitter.on` (for the same event) now cancel the handler's pending removal; before, the
removal still ran when the outermost emit ended and the handler never fired again. Removing it
again after the re-add still removes it.

**Changed:** clearing during an emit follows the `remove` / `off` rule. `Signal.clear()`,
`EventEmitter.removeAll()` and `removeAll(event)` called during an emit remove every handler
subscribed at that moment once the outermost emit completes; until then those handlers still run,
in that emit and in any nested emit. A handler added after the call stays subscribed. Before,
`Signal.clear()` skipped the handlers the running emit had not reached yet. `EventEmitter.removeAll`
already let the running emit finish, but an emit nested after it reached no handlers, and a handler
added after it first ran on the next emit instead of in the running one. Outside an emit all three
behave as before.

**Docs:** a `once()` subscription is removed only through the `Unsubscribe` it returns.
`remove(handler)` and `off(event, handler)` do not find it. No behaviour change.
