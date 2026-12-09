---
'@flare-engine/events': patch
---

**Docs:** the `Signal.emit` and `EventEmitter.emit` JSDoc no longer say "Zero-alloc on the hot
path". Nothing measures that, and both take rest parameters. They now say what the code does:
`emit` iterates the handler set live, with no per-emit copy. The README no longer says `Unsubscribe`
returns are zero-alloc: every `on()`, `add()` and `once()` returns a new closure. No behaviour
changes.
