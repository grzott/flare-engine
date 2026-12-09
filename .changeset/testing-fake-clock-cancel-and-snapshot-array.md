---
'@flare-engine/testing': patch
---

**Fixed:** `FakeClock.advance()` no longer runs a frame callback that an earlier callback in the
same `advance()` cancelled with `cancelFrame()`, as a browser skips a frame callback cancelled
before its turn. A callback requested during an `advance()` still waits for the next one. A
`reset()` called from inside a callback now also stops the rest of that `advance()`; before, the
callbacks already queued for it still ran.

**Fixed:** `snapshotsEqual` no longer reports an index-keyed object as equal to an array when the
object is the first argument: `{ 0: 1, 1: 2 }` against `[1, 2]` returned `true`, and `false` with
the arguments swapped. It is `false` both ways now.

**Docs:** the `FakeClock` usage comment said the first `advance()` after `loop.start()` runs one
frame. It does not: that call only gives `GameLoop` its first timestamp, and the second `advance()`
runs the first frame. The `snapshotsEqual` JSDoc now says primitives are compared with `Object.is`,
so `NaN` equals `NaN` and `0` does not equal `-0`.
