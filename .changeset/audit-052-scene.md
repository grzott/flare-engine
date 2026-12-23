---
'@flare-engine/scene': patch
---

`SceneManager` now handles `go()`, `push()` and `destroy()` calls that overlap a scene still being loaded. With no transition set, which is the default, or with no current scene, `go()` and `push()` wait for the target's `onPreload` and then enter it, and until now nothing checked that the target was still wanted. Every call waits at least one microtask, so two calls made without awaiting the first were enough, as when React StrictMode runs an effect twice or a button is tapped twice.

- **`go()` after `go()`.** The later call wins. The earlier target gets `onDestroy` and never `onInit` or `onEnter`, as a target superseded during a fade-out already did. Before, both scenes ended on the stack. `go()` to the same name twice entered one instance twice, the first time before its `onInit` when `onPreload` was asynchronous; it now builds a fresh instance for the second call, so `onPreload` runs once for each.
- **`destroy()` during a load.** The scene being loaded gets `onDestroy` and is not entered. Before, it was initialized and entered on the destroyed manager once its preload resolved.
- **`go()` or `destroy()` during a `push()`.** The pushed scene gets `onDestroy` and is not put on the stack. If the scene below is still current when the preload settles, as it is while an animated `go()` fades out, it gets `onEnter()` with no data to balance the `onExit` the push gave it.
- **`push()` of a scene that is still loading.** The second call adds nothing: it settles when that load does, and its `data` and `options` are not used. Before, the scene below got `onExit` twice and the pushed scene was entered twice, once before its `onInit`, and was on the stack twice.
- **`push()` twice in one tick of a scene that is already initialized.** The same rule holds for a scene popped with `keep: true`, as when a pause button is tapped twice: the second call adds nothing and settles after the first has entered the scene. Before, the scene below got `onExit` twice and the kept scene was entered twice and was on the stack twice.

A superseded call still resolves, or rejects with the `onPreload` error, when its preload settles. Calls that are awaited one after the other behave as before.

One order changes for calls that overlap and both land. A scene's `onInit` now runs immediately before its own `onEnter`, so another call's `onInit` no longer runs between the two. `go('game')` followed in the same tick by an overlay `push('hud')` called `onInit` on both scenes and then `onEnter` on both; it now runs `game` `onInit` and `onEnter`, then `hud` `onInit` and `onEnter`. The same holds for a `push()` made from a scene's `onInit` and for two `push()` calls of different scenes. The stack ends the same.

A scene is no longer drawn after its own `onUpdate` took it off the stack. `go()` with no transition, or `pop()`, called from `onUpdate` destroys the scene at once, and the manager then called `onDraw` on it in the same `update()`. `onDraw` is now skipped for a scene that is no longer at its place on the stack. A scene that started a `push()` or an animated `go()` is still on the stack and is still drawn.

<!-- symbols-ok: onPreload, onInit, onEnter, onExit, onDestroy, onUpdate, onDraw -->
