---
'@flare-engine/render': patch
---

**Fixed:** `Renderer.begin()` called before `setCanvas()` still throws `Renderer: no canvas set`,
but no longer leaves the renderer in-frame or resets `stats`. Previously the failed call set
`inFrame` to `true`, so once a canvas was set the next `begin()` threw
`begin() called while already in frame` until `end()` was called. Only code that drives `Renderer`
directly could reach this; `<GameView>` was not affected.
