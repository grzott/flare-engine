---
'@flare-engine/events': patch
---

A `once` handler added during an emit now waits for the next emit, so a handler that subscribes itself again with `once` no longer keeps `emit` from returning.

`Signal.once` and `EventEmitter.once` make a new subscription on every call, and `emit` visits handlers added while it runs. A handler that called `once` with itself, the usual way to say "run me again on the next event", was therefore called again and again inside the same `emit`, which never returned.

What changes:

- A subscription made with `once` during an emit first fires in the next emit that starts after the call. That can be a nested emit started later in the same handler.
- This holds for every `once` called during an emit, not only for a handler that subscribes itself. Code that relied on such a handler running in the emit that was already in progress now sees it one emit later.
- `Signal.add` and `EventEmitter.on` are unchanged: a handler added with them during an emit still runs in that same emit.
