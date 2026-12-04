---
'@flare-engine/testing': patch
---

**Fixed:** calling `end()` again on a `BenchSession` that has already restored `Math.random` is now
a silent no-op. Previously the repeat call logged the "end() called out of order" `console.warn`,
although nothing was out of order. An `end()` that really is out of order — another session's patch
is installed on top — still warns and leaves `Math.random` untouched, and can still be called again
later to restore.
