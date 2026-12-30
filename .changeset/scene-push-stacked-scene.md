---
'@flare-engine/scene': patch
---

`SceneManager.push()` now ignores a scene that is already on the stack.

Before, a `push()` of a stacked scene put the same instance on the stack a second time, unless the earlier `push()` was made in the same tick. A later `pop()` then gave that scene `onExit` and `onDestroy` and left it as the current scene, where it kept getting `onUpdate` and `onDraw`. The scene below got no `onEnter` until a second `pop()`. A pause button tapped on two frames was enough to reach this.

Now such a `push()` adds nothing, whether the scene is on top of the stack or lower in it: no scene gets a lifecycle call, `stackSize` and `current` are unchanged, and the call's `data` and `options` are not used. It logs a warning with `console.warn` when `__DEV__` is set.

What this changes for existing code: a `push()` of a stacked scene no longer runs that scene's `onEnter` again, so it can no longer be used to hand new data to a scene that is already showing. To return to a scene lower on the stack, use `pop()`, which passes `options.data` to the scene it reveals. To start a scene again from a fresh instance, use `go()`.
