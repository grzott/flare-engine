---
'@flare-engine/core': patch
---

**Fixed:** a coroutine whose body throws ends `failed`, like one that lets a rejected
`yield Promise` propagate: its handle reports `done` and `failed`, and `error` is the thrown value.
**The throw no longer escapes `CoroutineManager.update()` or `start()`** — a game that relied on
catching it around `update()` must check `handle.failed` instead. Previously the throw escaped
`update()`, the coroutines not yet advanced in that update were skipped for that frame, and the
next `update()` ended the handle as a clean finish (`failed: false`, `error: undefined`). A body
that threw before its first `yield` made `start()` throw and return no handle; `start()` now
returns a handle that is already `done` and `failed`.
